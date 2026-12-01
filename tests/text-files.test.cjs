'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const files = require('../desktop/electron/text-files.cjs');
const { decodeText, titleFromName } = require('../editor/import.js');

test('names keep Unicode and drop only what file systems refuse', () => {
  assert.equal(files.cleanName('Příliš: žluťoučký / kůň?'), 'Příliš žluťoučký kůň');
  assert.equal(files.cleanName('  ..Notes.. '), 'Notes');
  assert.equal(files.cleanName('CON'), 'CON_');
  assert.equal(files.cleanName('\u0000\t'), '');
  const long = files.cleanName('ž'.repeat(200));
  assert.ok(Buffer.byteLength(long) <= 180);
  assert.equal(long, 'ž'.repeat(90));
});

test('an unnamed text is called after its first written line, once that line is finished', () => {
  assert.equal(files.openingName('\n\n  The ferry   left at six.\nMore', false), 'The ferry left at six', 'a trailing dot is not allowed on Windows');
  assert.equal(files.openingName('Still typing', false), null);
  assert.equal(files.openingName('Still typing', true), 'Still typing');
  assert.equal(files.openingName('   \n\n', false), '');
  const long = files.openingName('word '.repeat(30) + '\n', false);
  assert.ok(long.length <= 60 && !long.endsWith(' ') && long.startsWith('word word'));
});

test('unique names number a taken name and let a file keep its own', () => {
  const taken = new Set(['notes.txt', 'notes 2.txt'].map(files.nameKey));
  assert.equal(files.uniqueName('Notes', '.txt', taken), 'Notes 3.txt');
  assert.equal(files.uniqueName('Notes', '.txt', taken, 'Notes 2.txt'), 'Notes 2.txt');
  assert.equal(files.uniqueName('Notes', '.txt', new Set()), 'Notes.txt');
});

test('texts are written back in their own encoding, byte order mark and line endings', () => {
  const crlf = decodeText(Buffer.from('﻿Jedna\r\n\tdvě', 'utf8'));
  assert.deepEqual(crlf, { text: 'Jedna\n    dvě', encoding: 'utf-8', bom: true, eol: '\r\n' });
  assert.equal(files.encodeText('Jedna\ndvě', crlf).bytes.toString('utf8'), '﻿Jedna\r\ndvě');
  const legacy = decodeText(Buffer.from([0x9A, 0x0A]));
  assert.equal(legacy.encoding, 'windows-1250');
  assert.deepEqual([...files.encodeText('šč', legacy).bytes], [0x9A, 0xE8]);
  const widened = files.encodeText('š 🐎', legacy);
  assert.equal(widened.format.encoding, 'utf-8');
  assert.equal(widened.bytes.toString('utf8'), 'š 🐎');
  assert.throws(() => decodeText(Buffer.from([0x41, 0x00, 0x42])), /not plain text/);
});

test('file names give titles unless Typelight dated them', () => {
  assert.equal(titleFromName('Dopis domů.txt'), 'Dopis domů');
  assert.equal(titleFromName('typelight-2026-12-01.txt'), '');
  assert.equal(titleFromName('x'.repeat(130) + '.md').length, 120);
});

test('the folder listing finds text files only, and writing never leaves a partial file', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'typelight-text-files-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  for (const name of ['a.txt', 'b.MD', '.hidden.txt', '~$lock.txt', 'image.png']) fs.writeFileSync(path.join(folder, name), 'x');
  fs.mkdirSync(path.join(folder, 'sub.txt'));
  assert.deepEqual(files.listTexts(folder).sort(), ['a.txt', 'b.MD']);
  assert.deepEqual(files.listTexts(path.join(folder, 'missing')), []);
  const file = path.join(folder, 'a.txt');
  fs.chmodSync(file, 0o640);
  files.writeText(file, Buffer.from('new'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o640);
  assert.deepEqual(fs.readdirSync(folder).filter(name => name.endsWith('.tmp')), []);
  assert.throws(() => files.createText(file, Buffer.from('again')), { code: 'EEXIST' });
  assert.throws(() => files.moveFile(path.join(folder, 'b.MD'), file), /already exists/);
  fs.truncateSync(path.join(folder, 'image.png'), 8_000_001);
  assert.throws(() => files.readText(path.join(folder, 'image.png')), /larger than 8 MB/);
  assert.equal(files.readText(path.join(folder, 'missing.txt')), null);
});
