'use strict';

/* What the texts folder keeps beside the library: texts.json, which file holds which text,
   and a watch on the folder for changes made outside Typelight. */

const fs = require('node:fs');
const path = require('node:path');
const { atomicWrite } = require('./library-store.cjs');
const { nameKey } = require('./text-files.cjs');

const STATE_NAME = 'texts.json';
const OWN_WRITE_MS = 1500;              // folder events this soon after writing a file are our own
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validEntry(entry) {
  return isObject(entry) && typeof entry.path === 'string' && path.isAbsolute(entry.path) &&
    typeof entry.external === 'boolean' && typeof entry.named === 'boolean' && typeof entry.title === 'string' &&
    typeof entry.hash === 'string' && typeof entry.stat === 'string' && isObject(entry.format) &&
    ['utf-8', 'windows-1250'].includes(entry.format.encoding) && ['\n', '\r\n', '\r'].includes(entry.format.eol);
}

// A damaged texts.json is put aside: the texts are then matched to their files again by
// what is in them.
function readState(directory) {
  const file = path.join(directory, STATE_NAME);
  let data;
  try { data = fs.readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  try {
    const state = JSON.parse(data);
    if (!isObject(state) || state.v !== 1 || typeof state.folder !== 'string' || !isObject(state.docs) ||
        !Object.values(state.docs).every(validEntry)) throw new Error('invalid');
    return state;
  } catch {
    fs.renameSync(file, `${file}.damaged-${Date.now()}`);
    return null;
  }
}

function writeState(directory, folder, docs) {
  const kept = Object.fromEntries(Object.entries(docs).map(([id, { pending, ...entry }]) => [id, entry]));
  atomicWrite(path.join(directory, STATE_NAME), JSON.stringify({ v: 1, folder, docs: kept }));
}

// The first time texts become files, the library as it was is kept aside as well.
function keepOriginalLibrary(directory) {
  const original = path.join(directory, 'library.json');
  if (!fs.existsSync(original)) return;
  const aside = path.join(directory, 'Before Text Files');
  fs.mkdirSync(aside, { recursive: true, mode: 0o700 });
  fs.copyFileSync(original, path.join(aside, `library-${Date.now()}.json`), fs.constants.COPYFILE_EXCL);
}

// Calls onChange a moment after a file in the folder changes, other than by our own writes.
// Where a folder cannot be watched, changes are still found when the window is focused.
class FolderWatch {
  #watcher = null;
  #own = new Map();                     // file name → when it was last written here
  #timer = null;

  constructor(onChange) { this.onChange = onChange; }

  watch(folder) {
    this.close();
    try {
      this.#watcher = fs.watch(folder, { persistent: false }, (_type, name) => {
        const file = name ? String(name) : '';
        if (file.startsWith('.')) return;
        if (file && Date.now() - (this.#own.get(nameKey(file)) || 0) < OWN_WRITE_MS) return;
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => this.onChange(), 300);
      });
      this.#watcher.on('error', () => this.close());
    } catch { this.#watcher = null; }
  }

  written(file) {
    const now = Date.now();
    this.#own.set(nameKey(path.basename(file)), now);
    for (const [name, at] of this.#own) if (now - at > OWN_WRITE_MS) this.#own.delete(name);
  }

  close() {
    clearTimeout(this.#timer);
    this.#watcher?.close();
    this.#watcher = null;
  }
}

module.exports = { STATE_NAME, readState, writeState, keepOriginalLibrary, FolderWatch };
