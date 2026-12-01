'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LibraryStore } = require('../desktop/electron/library-store.cjs');
const { TextFolder } = require('../desktop/electron/text-folder.cjs');

const position = (id, extra = {}) => JSON.stringify({ id, anchor: 0, caret: 0, view: 0, ...extra });
const drawer = (pile, bin = []) => JSON.stringify({ v: 1, pile, bin });
const pileOf = values => JSON.parse(values['typelight.drawer']).pile;

function setup(t, values = null, { failTrash = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'typelight-texts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data'), folder = path.join(root, 'Texts'), trash = path.join(root, 'Trash');
  fs.mkdirSync(data);
  fs.mkdirSync(trash);
  if (values) fs.writeFileSync(path.join(data, 'library.json'), JSON.stringify({ version: 1, values }));
  const trashed = [];
  const open = () => {
    const library = new LibraryStore(data);
    const texts = new TextFolder({ library, directory: data, folder, trash: async file => {
      if (failTrash) throw new Error('No Trash here');
      trashed.push(path.basename(file));
      fs.renameSync(file, path.join(trash, path.basename(file)));
    } });
    return { library, texts };
  };
  const names = () => fs.readdirSync(folder).filter(name => !name.startsWith('.')).sort();
  const read = name => fs.readFileSync(path.join(folder, name), 'utf8');
  return { root, data, folder, trash, trashed, open, names, read };
}

// Changes a file as another application would, unmistakably later than it was.
function touch(file, content) {
  fs.writeFileSync(file, content);
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(file, later, later);
}

test('an existing library becomes plain files named after titles and opening lines', async t => {
  const h = setup(t, {
    'typelight.text': 'The ferry left at six.\nNobody knew.', 'typelight.title': '', 'typelight.edited': '5',
    'typelight.document': position('machine'),
    'typelight.drawer': drawer([{ id: 'a', text: 'Kůň skákal.', title: 'Příliš: žluťoučký?', at: 1 },
      { id: 'b', text: '   \n\nSecond thoughts on the harbour', at: 2 }]),
  });
  const { texts } = h.open();
  const result = await texts.sync();
  assert.deepEqual(h.names(), ['Příliš žluťoučký.txt', 'Second thoughts on the harbour.txt', 'The ferry left at six.txt']);
  assert.equal(h.read('Příliš žluťoučký.txt'), 'Kůň skákal.');
  assert.equal(result.values, null);
  assert.equal(fs.readdirSync(path.join(h.data, 'Before Text Files')).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(h.data, 'texts.json'), 'utf8')).folder, h.folder);
});

test('a new text is called Untitled until its first line is written, then after it', async t => {
  const h = setup(t);
  const { texts } = h.open();
  await texts.sync();
  assert.deepEqual(h.names(), []);
  await texts.sync({ 'typelight.text': 'A', 'typelight.document': position('one') });
  assert.deepEqual(h.names(), ['Untitled.txt']);
  await texts.sync({ 'typelight.text': 'A letter home' });
  assert.deepEqual(h.names(), ['Untitled.txt']);
  await texts.sync({ 'typelight.text': 'A letter home\nDear all,' });
  assert.deepEqual(h.names(), ['A letter home.txt']);
  assert.equal(h.read('A letter home.txt'), 'A letter home\nDear all,');
  await texts.sync({ 'typelight.text': 'A letter home\nDear all, more' });
  assert.deepEqual(h.names(), ['A letter home.txt']);
});

test('a name given in Typelight renames the file, numbering it beside a taken name', async t => {
  const h = setup(t);
  const { texts } = h.open();
  await texts.sync({ 'typelight.text': 'first\n', 'typelight.document': position('one'),
    'typelight.drawer': drawer([{ id: 'two', text: 'other', title: 'Notes', at: 1 }]) });
  await texts.sync({ 'typelight.title': 'Notes' });
  assert.deepEqual(h.names(), ['Notes 2.txt', 'Notes.txt']);
  assert.equal(h.read('Notes 2.txt'), 'first\n');
  await texts.sync({ 'typelight.title': '' });
  assert.deepEqual(h.names(), ['Notes.txt', 'first.txt']);
});

test('changes made outside Typelight come into the drawer and the machine', async t => {
  const h = setup(t);
  const { texts } = h.open();
  await texts.sync({ 'typelight.text': 'mine\n', 'typelight.document': position('m'),
    'typelight.drawer': drawer([{ id: 'd', text: 'drawer text', title: 'Kept', at: 1 }]) });
  touch(path.join(h.folder, 'Kept.txt'), 'edited elsewhere');
  touch(path.join(h.folder, 'mine.txt'), 'mine, edited elsewhere\n');
  fs.writeFileSync(path.join(h.folder, 'Arrived.md'), 'from another app');
  texts.markStale();
  const result = await texts.sync();
  const pile = pileOf(result.values);
  assert.equal(result.values['typelight.text'], 'mine, edited elsewhere\n');
  assert.equal(pile.find(item => item.id === 'd').text, 'edited elsewhere');
  assert.deepEqual({ text: pile[0].text, title: pile[0].title }, { text: 'from another app', title: 'Arrived' });
  assert.equal((await texts.sync()).values, null);
});

test('a file changed outside while its text was being written keeps both versions', async t => {
  const h = setup(t);
  const { texts } = h.open();
  await texts.sync({ 'typelight.text': 'Story\nbegins', 'typelight.title': 'Story', 'typelight.document': position('m') });
  touch(path.join(h.folder, 'Story.txt'), 'Story\nchanged on another computer');
  const result = await texts.sync({ 'typelight.text': 'Story\nbegins, and goes on' });
  assert.deepEqual(h.names(), ['Story (Typelight copy).txt', 'Story.txt']);
  assert.equal(h.read('Story.txt'), 'Story\nchanged on another computer');
  assert.equal(h.read('Story (Typelight copy).txt'), 'Story\nbegins, and goes on');
  assert.equal(result.values['typelight.title'], 'Story (Typelight copy)');
  assert.equal(pileOf(result.values)[0].text, 'Story\nchanged on another computer');
  assert.match(result.notices.join(' '), /changed outside Typelight while you were writing/);
});

test('deleted and renamed files leave or follow the drawer; the machine text is written again', async t => {
  const h = setup(t);
  const { texts } = h.open();
  await texts.sync({ 'typelight.text': 'in the machine', 'typelight.title': 'Machine', 'typelight.document': position('m'),
    'typelight.drawer': drawer([{ id: 'gone', text: 'gone', title: 'Gone', at: 1 },
      { id: 'moved', text: 'moved', title: 'Old name', at: 2 }]) });
  fs.unlinkSync(path.join(h.folder, 'Gone.txt'));
  fs.unlinkSync(path.join(h.folder, 'Machine.txt'));
  fs.renameSync(path.join(h.folder, 'Old name.txt'), path.join(h.folder, 'New name.txt'));
  texts.markStale();
  const result = await texts.sync();
  const pile = pileOf(result.values);
  assert.deepEqual(pile.map(item => [item.id, item.title]), [['moved', 'New name']]);
  assert.deepEqual(h.names(), ['Machine.txt', 'New name.txt']);
  assert.equal(h.read('Machine.txt'), 'in the machine');
});

test('throwing a text away moves its file to the Trash; smoothing it out writes it again', async t => {
  const h = setup(t);
  const { texts } = h.open();
  const item = { id: 'x', text: 'crumpled', title: 'Draft', at: 1 };
  await texts.sync({ 'typelight.document': position('m'), 'typelight.drawer': drawer([item]) });
  await texts.sync({ 'typelight.drawer': drawer([], [{ ...item, gone: 2 }]) });
  assert.deepEqual(h.trashed, ['Draft.txt']);
  assert.deepEqual(h.names(), []);
  await texts.sync({ 'typelight.drawer': drawer([item]) });
  assert.deepEqual(h.names(), ['Draft.txt']);
});

test('without a system Trash, a thrown-away file is kept in the library folder', async t => {
  const h = setup(t, null, { failTrash: true });
  const { texts } = h.open();
  const item = { id: 'x', text: 'crumpled', title: 'Draft', at: 1 };
  await texts.sync({ 'typelight.document': position('m'), 'typelight.drawer': drawer([item]) });
  await texts.sync({ 'typelight.drawer': drawer([], [{ ...item, gone: 2 }]) });
  const aside = fs.readdirSync(path.join(h.data, 'Thrown Away'));
  assert.equal(aside.length, 1);
  assert.match(aside[0], /Draft\.txt$/);
});

test('an empty sheet put away is discarded, but a text the drawer forgot comes back', async t => {
  const h = setup(t);
  const { texts } = h.open();
  await texts.sync({ 'typelight.text': 'short\n', 'typelight.document': position('m'),
    'typelight.drawer': drawer([{ id: 'keep', text: 'Never lose me', title: 'Keep', at: 1 }]) });
  await texts.sync({ 'typelight.text': '' });
  const result = await texts.sync({ 'typelight.document': position('next'), 'typelight.drawer': drawer([]) });
  assert.deepEqual(h.trashed, ['short.txt']);
  assert.deepEqual(pileOf(result.values).map(item => item.text), ['Never lose me']);
  assert.deepEqual(h.names(), ['Keep.txt']);
});

test('a file opened from elsewhere is edited where it lies, in its own encoding and line endings', async t => {
  const h = setup(t);
  const outside = path.join(h.root, 'Desktop');
  fs.mkdirSync(outside);
  const file = path.join(outside, 'Dopis.txt');
  const original = Buffer.from([0x50, 0xF8, 0xED, 0x6C, 0x69, 0x9A, 0x0D, 0x0A, 0x09, 0x6B, 0xF9, 0xF2]);  // windows-1250
  fs.writeFileSync(file, original);
  const { texts } = h.open();
  await texts.sync({ 'typelight.document': position('m') });
  const { id } = texts.register(file, original);
  assert.deepEqual(texts.places(), { [id]: 'Desktop' });
  await texts.sync({ 'typelight.text': 'Příliš\n    kůň', 'typelight.title': 'Dopis', 'typelight.document': position(id) });
  assert.deepEqual(fs.readFileSync(file), original, 'opening must not rewrite the file');
  await texts.sync({ 'typelight.text': 'Příliš\n    kůň!' });
  assert.equal(new TextDecoder('windows-1250').decode(fs.readFileSync(file)), 'Příliš\r\n    kůň!');
  const result = await texts.sync({ 'typelight.text': 'Příliš\n    kůň 🐎' });
  assert.equal(fs.readFileSync(file, 'utf8'), 'Příliš\r\n    kůň 🐎');
  assert.match(result.notices.join(' '), /now saved as UTF-8/);
  assert.deepEqual(h.names(), []);
  await texts.sync({ 'typelight.text': '', 'typelight.title': '', 'typelight.document': position('next'),
    'typelight.drawer': drawer([], [{ id, text: 'Příliš\n    kůň 🐎', title: 'Dopis', at: 1, gone: 2 }]) });
  assert.ok(fs.existsSync(file), 'a file from elsewhere is only forgotten, never thrown away');
  assert.deepEqual(h.trashed, []);
});

test('a lost texts.json is rebuilt by matching texts to their files, without copies', async t => {
  const h = setup(t);
  let { texts } = h.open();
  await texts.sync({ 'typelight.text': 'one\n', 'typelight.document': position('m'),
    'typelight.drawer': drawer([{ id: 'b', text: 'two', title: 'Two', at: 1 }]) });
  fs.writeFileSync(path.join(h.data, 'texts.json'), '{broken');
  ({ texts } = h.open());
  const result = await texts.sync();
  assert.deepEqual(h.names(), ['Two.txt', 'one.txt']);
  assert.equal(result.values, null);
  assert.ok(fs.readdirSync(h.data).some(name => name.startsWith('texts.json.damaged-')));
});

test('a texts folder that has gone is made again with every text in it', async t => {
  const h = setup(t);
  const { texts } = h.open();
  await texts.sync({ 'typelight.text': 'one\n', 'typelight.document': position('m'),
    'typelight.drawer': drawer([{ id: 'b', text: 'two', title: 'Two', at: 1 }]) });
  fs.renameSync(h.folder, path.join(h.root, 'Renamed'));
  texts.markStale();
  const result = await texts.sync();
  assert.deepEqual(h.names(), ['Two.txt', 'one.txt']);
  assert.deepEqual(pileOf(result.values ?? h.open().library.values).map(item => item.id), ['b']);
  assert.match(result.notices.join(' '), /folder was missing/);
});

test('choosing another folder shows its files and leaves the old ones where they are', async t => {
  const h = setup(t);
  const { texts, library } = h.open();
  await texts.sync({ 'typelight.text': 'one\n', 'typelight.document': position('m'),
    'typelight.drawer': drawer([{ id: 'b', text: 'two', title: 'Two', at: 1 }]) });
  const other = path.join(h.root, 'Other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'Found.txt'), 'found');
  await texts.useFolder(other);
  assert.equal(texts.folder, other);
  assert.deepEqual(h.names(), ['Two.txt', 'one.txt']);
  assert.equal(library.values['typelight.text'], '');
  assert.deepEqual(pileOf(library.values).map(item => item.title), ['Found']);
});

test('unreadable files are reported once and a failed write leaves the library unchanged', async t => {
  const h = setup(t);
  const { texts, library } = h.open();
  fs.mkdirSync(h.folder, { recursive: true });
  fs.writeFileSync(path.join(h.folder, 'Image.txt'), Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x00, 0x01]));
  const first = await texts.sync();
  assert.match(first.notices.join(' '), /Image\.txt.*left out of the drawer/);
  texts.markStale();
  assert.deepEqual((await texts.sync()).notices, []);
  if (process.platform === 'win32' || process.getuid?.() === 0) return;
  fs.chmodSync(h.folder, 0o500);
  try {
    await assert.rejects(texts.sync({ 'typelight.text': 'cannot be written\n', 'typelight.document': position('m') }));
    assert.equal(library.values['typelight.text'], undefined);
  } finally { fs.chmodSync(h.folder, 0o700); }
});

test('after a failed first save, later edits are never replaced by the older file', async t => {
  const h = setup(t, { 'typelight.text': 'Old draft\n', 'typelight.document': position('m') });
  const { texts, library } = h.open();
  const replace = library.replace.bind(library);
  let refuse = true;
  library.replace = values => { if (refuse) throw new Error('Simulated unavailable storage'); return replace(values); };
  await assert.rejects(texts.sync(), /Simulated/);
  await assert.rejects(texts.sync({ 'typelight.text': 'Old draft\nNew line' }), /Simulated/);
  refuse = false;
  const result = await texts.sync({ 'typelight.text': 'Old draft\nNew line' });
  assert.equal(result.values, null);
  assert.equal(library.values['typelight.text'], 'Old draft\nNew line');
  assert.equal(h.read('Old draft.txt'), 'Old draft\nNew line');
});

test('a text whose identity changed before it was ever saved keeps its file, without a copy', async t => {
  const h = setup(t, { 'typelight.text': 'Draft without an identity\n' });
  const { texts, library } = h.open();
  const replace = library.replace.bind(library);
  let refuse = true;
  library.replace = values => { if (refuse) throw new Error('Simulated unavailable storage'); return replace(values); };
  await assert.rejects(texts.sync(), /Simulated/);
  refuse = false;
  const result = await texts.sync({ 'typelight.document': position('renderer-id') });
  assert.deepEqual(h.names(), ['Draft without an identity.txt']);
  assert.equal(result.values, null);
  assert.equal(texts.fileOf('renderer-id'), path.join(h.folder, 'Draft without an identity.txt'));
});
