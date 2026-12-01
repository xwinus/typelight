'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { app, dialog } = require('electron');
const { oldEdit, newEdit, hashes } = require('./upgrade-fixtures.cjs');

const [phase, directory, source] = process.argv.slice(2);
if (!['old', 'upgrade', 'reopen', 'failed-save', 'downgrade'].includes(phase) || !directory || !source) {
  throw new Error('Expected upgrade phase, isolated data directory and application source.');
}
const { start } = require(path.join(source, 'desktop/electron/main.cjs'));
const { LibraryStore } = require(path.join(source, 'desktop/electron/library-store.cjs'));
const original = new Map(Object.entries(hashes(directory)));
const originalBytes = fs.readFileSync(path.join(directory, 'library.json'));
const before = JSON.parse(originalBytes).values;
let finished = false, refuseSave = phase === 'failed-save', recoveryPrompts = 0;
const errors = [], pageErrors = [];
const rename = fs.renameSync;
fs.renameSync = (from, to) => {
  if (refuseSave && to === path.join(directory, 'library.json')) throw new Error('Simulated unavailable upgrade storage');
  return rename(from, to);
};
app.on('before-quit', event => { if (!finished) event.preventDefault(); });
dialog.showErrorBox = (title, message) => errors.push({ title, message });
dialog.showMessageBox = async options => {
  assert.equal(phase, 'downgrade', 'A supported upgrade must not need recovery');
  assert.match(options.detail, /unknown storage keys/);
  recoveryPrompts++;
  return { response: 2 };
};
const deadline = setTimeout(() => finish(new Error('Upgrade runtime timed out: ' + phase)), 30000);

function finish(error) {
  if (finished) return;
  finished = true;
  clearTimeout(deadline);
  fs.renameSync = rename;
  if (error) console.error(error);
  else console.log('PASS upgrade runtime: ' + phase);
  app.exit(error ? 1 : 0);
}

async function waitFor(check, message) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(message);
}

function preservedFiles() {
  const after = hashes(directory);
  for (const [file, digest] of original) {
    if (file !== 'library.json') assert.equal(after[file], digest, 'Existing recovery file changed: ' + file);
  }
}

async function run() {
  const runtime = await start({ dataDirectory: directory, show: false });
  if (phase === 'downgrade') {
    assert.equal(runtime, null);
    assert.equal(recoveryPrompts, 1);
    assert.deepEqual(hashes(directory), Object.fromEntries(original), 'Refusing downgrade must preserve the entire library');
    finish(); return;
  }
  assert.ok(runtime);
  const window = runtime.getWindow(), contents = window.webContents;
  contents.on('preload-error', (_event, _path, error) => pageErrors.push(String(error)));
  contents.on('console-message', ({ level, message }) => { if (level === 'error') pageErrors.push(message); });
  if (contents.isLoadingMainFrame()) await once(contents, 'did-finish-load');
  const evaluate = code => contents.executeJavaScript(code, true);
  await waitFor(() => evaluate('Boolean(window.typelightDesktop && document.getElementById("ta"))'), 'Editor did not load');
  assert.equal(await evaluate('document.getElementById("ta").value'), before['typelight.text']);
  assert.equal(await evaluate('window.typelightDesktop.get("typelight.title")'), before['typelight.title']);
  assert.deepEqual(JSON.parse(await evaluate('window.typelightDesktop.get("typelight.prefs")')),
    JSON.parse(before['typelight.prefs']));
  assert.deepEqual(JSON.parse(await evaluate('window.typelightDesktop.get("typelight.drawer")')),
    JSON.parse(before['typelight.drawer']));
  assert.equal(contents.getZoomFactor(), JSON.parse(before['typelight.prefs']).zoom);

  if (phase === 'reopen') {
    const metadata = JSON.parse(before['typelight.document']);
    assert.deepEqual(await evaluate(`({ start: document.getElementById('ta').selectionStart,
      end: document.getElementById('ta').selectionEnd })`),
    { start: Math.min(metadata.anchor, metadata.caret), end: Math.max(metadata.anchor, metadata.caret) });
  } else {
    const addition = phase === 'old' ? oldEdit : newEdit;
    await evaluate(`{ const t = document.getElementById('ta'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }`);
    await contents.insertText(addition);
    assert.equal(await evaluate('document.getElementById("ta").value'), before['typelight.text'] + addition);
  }

  if (phase === 'failed-save') {
    const rejected = await evaluate(`window.typelightDesktop.flush().then(() => false, () => true)`);
    assert.equal(rejected, true);
    assert.deepEqual(fs.readFileSync(path.join(directory, 'library.json')), originalBytes);
    window.close();
    await waitFor(() => errors.length > 0, 'Failed first upgraded save did not prevent closing');
    assert.equal(window.isDestroyed(), false);
    await waitFor(() => evaluate('!document.getElementById("ta").disabled'), 'Failed save left writing locked');
    assert.deepEqual(fs.readFileSync(path.join(directory, 'library.json')), originalBytes);
    assert.ok(errors.every(error => error.message.includes('Simulated unavailable upgrade storage')));
    refuseSave = false;
  }

  await evaluate('(async () => { await window.typelightDesktop.flush(); window.typelightDesktop.unlock(); })()');
  if (phase === 'upgrade') {
    const id = JSON.parse(runtime.library.values['typelight.document']).id;
    await runtime.command('bDrawer');
    await evaluate('document.querySelector(".leaf[data-id=story-one]").click()');
    assert.equal(await evaluate('document.getElementById("ta").value'), 'A saved drawer text. 🐎');
    await runtime.command('bDrawer');
    await evaluate(`document.querySelector('.leaf[data-id="${id}"]').click()`);
    assert.equal(await evaluate('document.getElementById("ta").value'), before['typelight.text'] + newEdit);
    await runtime.command('settings');
    await evaluate(`{
      const volume = document.getElementById('writingVolume'); volume.value = '35';
      volume.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('closeSettings').click();
      const text = document.getElementById('ta'); text.setSelectionRange(2, 8, 'backward');
      text.dispatchEvent(new Event('select'));
    }`);
  }
  const closed = once(window, 'closed'); window.close(); await closed;
  const saved = new LibraryStore(directory).values;
  assert.equal(saved['typelight.text'], before['typelight.text'] + (phase === 'reopen' ? '' : phase === 'old' ? oldEdit : newEdit));
  assert.equal(saved['typelight.title'], before['typelight.title']);
  const parked = JSON.parse(saved['typelight.drawer']);
  const previous = JSON.parse(before['typelight.drawer']);
  assert.equal(parked.pile.length, previous.pile.length);
  for (const item of previous.pile) {
    const actual = parked.pile.find(x => x.id === item.id);
    for (const key of ['text', 'title', 'at']) assert.equal(actual[key], item[key]);
  }
  assert.deepEqual(parked.bin, previous.bin);
  const prefs = JSON.parse(saved['typelight.prefs']);
  for (const [key, value] of Object.entries(JSON.parse(before['typelight.prefs']))) assert.equal(prefs[key], value);
  if (phase === 'upgrade') assert.equal(prefs.volume, .35);
  preservedFiles();
  assert.deepEqual(pageErrors, []);
  if (phase !== 'failed-save') assert.deepEqual(errors, []);
  finish();
}

run().catch(finish);
