'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { LibraryStore } = require('../desktop/electron/library-store.cjs');
const { seed, hashes } = require('./upgrade-fixtures.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'typelight-upgrade-unit-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const values = seed(directory);
  return { directory, values, original: hashes(directory), store: new LibraryStore(directory) };
}

function assertRecoveryFiles(directory, original) {
  const current = hashes(directory);
  for (const [file, digest] of Object.entries(original)) {
    if (file !== 'library.json') assert.equal(current[file], digest, file);
  }
}

test('opening a legacy library preserves every field and does not rewrite files', t => {
  const { directory, values, original, store } = fixture(t);
  assert.deepEqual(store.values, values);
  assert.deepEqual(hashes(directory), original);
  const pile = JSON.parse(store.values['typelight.drawer']).pile;
  assert.equal(pile[0].text, pile[1].text);
  assert.notEqual(pile[0].id, pile[1].id);
});

test('first upgraded save adds document position and keeps the legacy snapshot', t => {
  const { directory, values, original, store } = fixture(t);
  const bytes = fs.readFileSync(store.filePath);
  const metadata = JSON.stringify({ id: 'upgraded-draft', anchor: 2, caret: 8, view: 1 });
  store.patch({ 'typelight.document': metadata });
  assert.deepEqual(new LibraryStore(directory).values, { ...values, 'typelight.document': metadata });
  assertRecoveryFiles(directory, original);
  assert.ok(fs.readdirSync(store.backupsDirectory).some(name =>
    fs.readFileSync(path.join(store.backupsDirectory, name)).equals(bytes)));
});

test('invalid first upgraded save leaves the legacy library and recovery files untouched', t => {
  const { directory, values, original, store } = fixture(t);
  assert.throws(() => store.patch({ 'typelight.document': '{invalid' }), /invalid document position/);
  assert.throws(() => store.patch({ 'typelight.document': JSON.stringify({
    id: 'upgraded-draft', anchor: -1, caret: 8, view: 1,
  }) }), /invalid document position/);
  assert.deepEqual(store.values, values);
  assert.deepEqual(hashes(directory), original);
});

for (const stage of ['partial-write', 'before-rename', 'after-rename']) {
  test(`interrupted first upgrade at ${stage} preserves a complete library and old snapshot`, t => {
    const { directory, values, original, store } = fixture(t);
    const bytes = fs.readFileSync(store.filePath);
    const child = spawnSync(process.execPath,
      [path.join(__dirname, 'fixtures/interrupted-save.cjs'), directory, stage, 'upgrade'],
      { encoding: 'utf8', timeout: 10_000 });
    assert.ifError(child.error);
    assert.notEqual(child.status, 0);
    assert.equal(child.stdout, `Interrupted at ${stage}`);
    assert.equal(child.stderr, '');
    const reopened = new LibraryStore(directory);
    const expected = stage === 'after-rename' ? {
      ...values, 'typelight.text': 'Replacement after interrupted save 🐎',
      'typelight.document': JSON.stringify({ id: 'upgraded-draft', anchor: 2, caret: 8, view: 1 }),
    } : values;
    assert.deepEqual(reopened.values, expected);
    assertRecoveryFiles(directory, original);
    assert.ok(fs.readdirSync(store.backupsDirectory).some(name =>
      fs.readFileSync(path.join(store.backupsDirectory, name)).equals(bytes)));
    reopened.patch({ 'typelight.text': 'Writing continues after the interrupted upgrade.' });
    assert.deepEqual(new LibraryStore(directory).values,
      { ...expected, 'typelight.text': 'Writing continues after the interrupted upgrade.' });
  });
}
