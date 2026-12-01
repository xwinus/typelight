'use strict';

/* Plain text files in the texts folder: their names, reading them as the editor holds
   them, and writing them back in the encoding and line endings they already had. */

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { decodeText, TEXT_BYTES } = require('../../editor/import.js');

const EXTENSIONS = new Set(['.txt', '.text', '.md', '.markdown']);
const NAME_BYTES = 180;                 // well inside the 255-byte limit of common file systems
const OPENING_CHARACTERS = 60;          // an unnamed text is called after this much of its first line
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const FORMAT = Object.freeze({ encoding: 'utf-8', bom: false, eol: '\n' });

const hashText = text => createHash('sha256').update(text, 'utf8').digest('hex');
const nameKey = name => name.normalize('NFC').toLowerCase();
const stemOf = file => path.basename(file, path.extname(file));
const statKey = stat => `${stat.ino}:${stat.size}:${stat.mtimeMs}`;

// A name that every supported file system accepts, or '' when nothing is left of it.
function cleanName(value) {
  const tidy = text => text.replace(/^[ .]+|[ .]+$/g, '');
  let name = tidy(String(value ?? '').replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' '));
  if (Buffer.byteLength(name) > NAME_BYTES) {
    let bytes = 0, cut = '';
    for (const character of name) {
      bytes += Buffer.byteLength(character);
      if (bytes > NAME_BYTES) break;
      cut += character;
    }
    name = tidy(cut);
  }
  return RESERVED.test(name) ? name + '_' : name;
}

// The opening words of a text, for the name of a text that has not been given one. While
// the first line is still being written (complete is false) it is not ready: null.
function openingName(text, complete) {
  for (let start = 0; ;) {
    let end = text.indexOf('\n', start);
    const last = end < 0;
    if (last) end = text.length;
    const line = text.slice(start, end).trim().replace(/\s+/g, ' ');
    if (line) {
      if (!complete && last) return null;
      if ([...line].length <= OPENING_CHARACTERS) return cleanName(line);
      const short = [...line].slice(0, OPENING_CHARACTERS).join('');
      const space = short.lastIndexOf(' ');
      return cleanName(space > 20 ? short.slice(0, space) : short);
    }
    if (last) return '';
    start = end + 1;
  }
}

// stem.ext, or "stem 2.ext" and so on when that is taken; a file keeps its own name.
function uniqueName(stem, extension, taken, own = null) {
  for (let n = 1; ; n++) {
    const name = (n === 1 ? stem : `${stem} ${n}`) + extension;
    if (own !== null && nameKey(name) === nameKey(own)) return name;
    if (!taken.has(nameKey(name))) return name;
  }
}

const isTextName = name => !name.startsWith('.') && !name.startsWith('~$') &&
  EXTENSIONS.has(path.extname(name).toLowerCase());

// The text files directly in a folder; an absent folder has none.
function listTexts(folder) {
  let entries;
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return entries.filter(entry => (entry.isFile() || entry.isSymbolicLink()) && isTextName(entry.name))
    .map(entry => entry.name);
}

const namesIn = folder => {
  try { return new Set(fs.readdirSync(folder).map(nameKey)); }
  catch (error) { if (error.code === 'ENOENT') return new Set(); throw error; }
};

function statFile(file) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? stat : null;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function readText(file) {
  const stat = statFile(file);
  if (!stat) return null;
  if (stat.size > TEXT_BYTES) throw new Error(`${path.basename(file)} is larger than 8 MB.`);
  const bytes = fs.readFileSync(file);
  if (bytes.length > TEXT_BYTES) throw new Error(`${path.basename(file)} is larger than 8 MB.`);
  const decoded = decodeText(bytes);
  return { ...decoded, stat: fs.statSync(file) };
}

let table1250 = null;
function encode1250(text) {
  if (!table1250) {
    table1250 = new Map();
    const decoder = new TextDecoder('windows-1250');
    for (let byte = 0; byte < 256; byte++) {
      const character = decoder.decode(Uint8Array.of(byte));
      if (character !== '�' && !table1250.has(character)) table1250.set(character, byte);
    }
  }
  const bytes = Buffer.alloc(text.length);
  for (let i = 0; i < text.length; i++) {
    const byte = table1250.get(text[i]);
    if (byte === undefined) return null;
    bytes[i] = byte;
  }
  return bytes;
}

// The bytes of a text in its file's format. A windows-1250 file that has gained a character
// windows-1250 cannot hold is written as UTF-8 from then on.
function encodeText(text, format = FORMAT) {
  let content = format.eol && format.eol !== '\n' ? text.replace(/\n/g, format.eol) : text;
  if (format.encoding === 'windows-1250') {
    const bytes = encode1250(content);
    if (bytes) return { bytes, format: { ...format } };
  }
  if (format.bom) content = '﻿' + content;
  return { bytes: Buffer.from(content, 'utf8'), format: { ...format, encoding: 'utf-8' } };
}

// Written beside the file and renamed over it, so an interrupted write leaves the old file.
// An existing file keeps its permissions.
function writeText(file, bytes) {
  const existing = statFile(file);
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  let descriptor;
  try {
    descriptor = fs.openSync(temporary, 'wx', existing ? existing.mode & 0o777 : 0o644);
    fs.writeFileSync(descriptor, bytes);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(temporary, file);
  } finally {
    if (descriptor !== undefined) {
      try { fs.closeSync(descriptor); } catch { /* preserve the write error */ }
    }
    try { fs.unlinkSync(temporary); } catch { /* renamed, or nothing to clean up */ }
  }
  return fs.statSync(file);
}

// A new file, never over an existing one: the name was free a moment ago, but another
// application may have taken it since.
function createText(file, bytes) {
  const descriptor = fs.openSync(file, 'wx', 0o644);
  try {
    fs.writeFileSync(descriptor, bytes);
    fs.fsyncSync(descriptor);
  } finally { fs.closeSync(descriptor); }
  return fs.statSync(file);
}

// Moves a file, across file systems if it has to, without replacing anything at the target.
function moveFile(from, to) {
  if (statFile(to) && nameKey(path.resolve(from)) !== nameKey(path.resolve(to))) {
    throw new Error(`${path.basename(to)} already exists.`);
  }
  try { fs.renameSync(from, to); }
  catch (error) {
    if (error.code !== 'EXDEV') throw error;
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    fs.unlinkSync(from);
  }
}

// The readable files among names in a folder, by the hash of their text.
function textsByHash(folder, names) {
  const found = new Map();
  for (const name of names) {
    try {
      const read = readText(path.join(folder, name));
      if (read) found.set(hashText(read.text), { name, read });
    } catch { /* left for the folder scan to report */ }
  }
  return found;
}

module.exports = { FORMAT, textsByHash, hashText, nameKey, stemOf, statKey, cleanName, openingName, uniqueName,
  isTextName, listTexts, namesIn, statFile, readText, encodeText, writeText, createText, moveFile };
