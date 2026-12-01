'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const BASELINE = 'd7b8f54e57ee04accf991b63a45c982273097706';
const oldEdit = '\nWritten and saved by the previous version. 🐎';
const newEdit = '\nWriting continues after upgrading. Příliš žluťoučký kůň.';

function seed(directory) {
  fs.mkdirSync(path.join(directory, 'Backups'), { recursive: true });
  fs.mkdirSync(path.join(directory, 'Recovered Originals'), { recursive: true });
  const values = {
    'typelight.text': 'An existing draft.\nŽivot před aktualizací. e\u0301 🐎',
    'typelight.title': 'Původní příběh', 'typelight.edited': '1700000000000',
    'typelight.prefs': JSON.stringify({ sound: false, lamp: 1, reading: true, zoom: 1.25 }),
    'typelight.drawer': JSON.stringify({ v: 1, pile: [
      { id: 'story-one', text: 'A saved drawer text. 🐎', title: 'První příběh', at: 1700000000001 },
      { id: 'story-two', text: 'A saved drawer text. 🐎', title: 'Independent copy', at: 1700000000002 },
    ], bin: [{ id: 'discarded', text: 'A recoverable discarded text.', title: 'Keep on the floor',
      at: 1700000000003, gone: Date.now(), side: 'left', fx: .5, fy: .5 }] }),
  };
  fs.writeFileSync(path.join(directory, 'library.json'), JSON.stringify({ version: 1, values }));
  for (let i = 0; i < 2; i++) fs.writeFileSync(path.join(directory, 'Backups', `library-${1700000000000 + i}-upgrade.json`),
    JSON.stringify({ version: 1, values: { ...values, 'typelight.text': `Earlier saved version ${i}.` } }));
  fs.writeFileSync(path.join(directory, 'Recovered Originals', 'library-1700000000000-damaged.json'), '{damaged original');
  return values;
}

function hashes(directory) {
  const result = {};
  for (const name of ['library.json', 'Backups', 'Recovered Originals']) {
    const entry = path.join(directory, name);
    if (!fs.existsSync(entry)) continue;
    const files = fs.statSync(entry).isDirectory() ? fs.readdirSync(entry).map(child => path.join(name, child)) : [name];
    for (const file of files) result[file] = createHash('sha256').update(fs.readFileSync(path.join(directory, file))).digest('hex');
  }
  return result;
}

function copyLibrary(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const name of ['library.json', 'Backups', 'Recovered Originals']) {
    fs.cpSync(path.join(source, name), path.join(destination, name), { recursive: true });
  }
}

module.exports = { BASELINE, oldEdit, newEdit, seed, hashes, copyLibrary };
