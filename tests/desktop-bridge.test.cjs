const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync('desktop/web/bridge.js', 'utf8');

function harness(t, { seed = {}, send = async () => true, electron = false, importFiles, restoreCopy,
  saveChanges = false, encoder = TextEncoder, hostExtras = {} } = {}) {
  const calls = [], notices = [], imported = [], locks = [], timers = new Set(), externals = [];
  const context = {
    window: { __typelightSeed: seed, webkit: { messageHandlers: { typelight: {
      postMessage(message) { calls.push(message); return send(message); },
    } } } },
    document: { getElementById: () => null, documentElement: {} },
    MutationObserver: class { observe() {} },
    File, Uint8Array, atob, TextEncoder: encoder,
    setTimeout(fn, ms) {
      const timer = setTimeout(() => { timers.delete(timer); fn(); }, ms);
      timers.add(timer);
      return timer;
    },
    clearTimeout(timer) { timers.delete(timer); clearTimeout(timer); },
  };
  if (electron) {
    context.window.typelightHost = { seed, saveChanges, postMessage: context.window.webkit.messageHandlers.typelight.postMessage,
      ...hostExtras };
    delete context.window.webkit;
    delete context.window.__typelightSeed;
  }
  t.after(() => { for (const timer of timers) clearTimeout(timer); });
  vm.runInNewContext(source, context);
  const bridge = context.window.typelightDesktop;
  bridge.attach({ persist() {}, command() {}, notice: text => notices.push(text),
    external: () => externals.push({ text: bridge.get('typelight.text'), drawer: bridge.get('typelight.drawer') }),
    lock: value => locks.push(value), importFiles: importFiles || (files => imported.push(...files)), restoreCopy });
  return { bridge, calls, notices, imported, locks, externals };
}

test('saves a complete snapshot including hydrated documents and Unicode', async t => {
  const { bridge, calls } = harness(t, { seed: { 'typelight.drawer': '{"v":1,"pile":[],"bin":[]}' } });
  bridge.set('typelight.text', 'Příliš žluťoučký kůň');
  bridge.set('typelight.title', 'Night writing');
  await bridge.flush();
  const saves = calls.filter(x => x.type === 'save');
  assert.equal(saves.length, 1);
  assert.equal(saves[0].values['typelight.text'], 'Příliš žluťoučký kůň');
  assert.equal(saves[0].values['typelight.drawer'], '{"v":1,"pile":[],"bin":[]}');
});

test('empty documents survive and unchanged values do not write again', async t => {
  const { bridge, calls } = harness(t, { seed: { 'typelight.text': 'Old' } });
  bridge.set('typelight.text', '');
  await bridge.flush();
  bridge.set('typelight.text', '');
  await bridge.flush();
  assert.equal(calls.filter(x => x.type === 'save').length, 1);
  assert.equal(bridge.get('typelight.text'), '');
});

test('rejects unsupported keys and invalid types', async t => {
  const { bridge, calls } = harness(t);
  assert.equal(bridge.set('password', 'secret'), false);
  assert.equal(bridge.set('typelight.text', 12), false);
  assert.equal(bridge.get('password'), null);
  await bridge.flush();
  assert.equal(calls.filter(x => x.type === 'save').length, 0);
});

test('a failed disk save rejects close flush and retains the text for retry', async t => {
  let fail = true;
  const { bridge, calls } = harness(t, { send: async message => {
    if (message.type === 'save' && fail) throw new Error('Disk full');
    return true;
  } });
  bridge.set('typelight.text', 'Keep this sentence');
  await assert.rejects(bridge.flush(), /Disk full/);
  assert.equal(bridge.get('typelight.text'), 'Keep this sentence');
  fail = false;
  await bridge.flush();
  assert.equal(calls.filter(x => x.type === 'save').length, 2);
});

test('edits made during an in-flight save are flushed in order', async t => {
  let acknowledge;
  const { bridge, calls } = harness(t, { send: message => {
    if (message.type === 'save' && !acknowledge) return new Promise(resolve => { acknowledge = resolve; });
    return Promise.resolve(true);
  } });
  bridge.set('typelight.text', 'First');
  const flushing = bridge.flush();
  await Promise.resolve();
  bridge.set('typelight.text', 'Second');
  acknowledge(true);
  await flushing;
  assert.deepEqual(calls.filter(x => x.type === 'save').map(x => x.values['typelight.text']), ['First', 'Second']);
});

test('file import preserves raw bytes for the editor encoding detection', async t => {
  const bytes = Buffer.from('Český text', 'utf8');
  const { bridge, imported } = harness(t, { send: async message => message.type === 'open'
    ? [{ name: 'writing.txt', data: bytes.toString('base64'), type: 'text/plain', modified: 1234 }] : true });
  await bridge.openFiles();
  assert.equal(imported.length, 1);
  assert.equal(imported[0].name, 'writing.txt');
  assert.deepEqual(Buffer.from(await imported[0].arrayBuffer()), bytes);
});

test('canceling the open panel leaves the current editor alone', async t => {
  const { bridge, imported, notices } = harness(t, { send: async message => message.type === 'open' ? [] : true });
  await bridge.openFiles();
  assert.equal(imported.length, 0);
  assert.equal(notices.length, 0);
});

test('unreadable import reports the failure without importing anything', async t => {
  const { bridge, imported, notices } = harness(t, { send: async message => {
    if (message.type === 'open') throw new Error('Permission denied');
    return true;
  } });
  await bridge.openFiles();
  assert.equal(imported.length, 0);
  assert.match(notices[0], /Permission denied/);
});

test('export acknowledges the name returned by the native save panel', async t => {
  const { bridge, notices } = harness(t, { send: async message => message.type === 'export'
    ? { saved: true, name: 'Renamed.txt' } : true });
  await bridge.download('Draft.txt', 'Words', 'text/plain');
  assert.equal(notices[0], 'Saved Renamed.txt.');
});

test('canceled export never claims the text was saved', async t => {
  const { bridge, notices } = harness(t, { send: async message => message.type === 'export' ? { saved: false } : true });
  await bridge.download('Draft.txt', '', 'text/plain');
  assert.equal(notices.length, 0);
});

test('failed export remains visible to the writer', async t => {
  const { bridge, notices } = harness(t, { send: async message => {
    if (message.type === 'export') throw new Error('Read-only disk');
    return true;
  } });
  await bridge.download('Draft.txt', 'Do not lose this', 'text/plain');
  assert.match(notices[0], /Could not export: Read-only disk/);
});

test('the bridge leaves ordinary browser sessions untouched', () => {
  const context = { window: {} };
  vm.runInNewContext(source, context);
  assert.equal(context.window.typelightDesktop, undefined);
});

test('close flush freezes editing until the native window is reopened', async t => {
  const { bridge, locks } = harness(t);
  bridge.set('typelight.text', 'Last sentence before closing');
  await bridge.flush();
  assert.deepEqual(locks, [true]);
  bridge.unlock();
  assert.deepEqual(locks, [true, false]);
});

test('closing an unchanged document also prevents late input', async t => {
  const { bridge, calls, locks } = harness(t, { seed: { 'typelight.text': 'Existing' } });
  await bridge.flush();
  assert.deepEqual(locks, [true]);
  assert.equal(calls.filter(x => x.type === 'save').length, 0);
});

test('failed close flush unlocks the editor for exporting or retrying', async t => {
  const { bridge, locks } = harness(t, { send: async message => {
    if (message.type === 'save') throw new Error('Unavailable volume');
    return true;
  } });
  bridge.set('typelight.text', 'Recover me');
  await assert.rejects(bridge.flush(), /Unavailable volume/);
  assert.deepEqual(locks, [true, false]);
});

test('Electron hydrates the same snapshot and saves through its isolated host', async t => {
  const { bridge, calls } = harness(t, { electron: true, seed: { 'typelight.text': 'Původní text' } });
  assert.equal(bridge.get('typelight.text'), 'Původní text');
  bridge.set('typelight.text', 'Nový text');
  await bridge.flush();
  assert.equal(calls.find(x => x.type === 'save').values['typelight.text'], 'Nový text');
});

test('close waits for an ongoing file import before persisting', async t => {
  let finish, closed = false;
  const { bridge } = harness(t, { electron: true, importFiles: () => new Promise(resolve => { finish = resolve; }) });
  const importing = bridge.importFiles([]);
  await Promise.resolve();
  const closing = bridge.flush().then(() => { closed = true; });
  await Promise.resolve();
  assert.equal(closed, false);
  finish();
  await importing;
  await closing;
  assert.equal(closed, true);
});

test('a failed ongoing import prevents closing and unlocks the editor', async t => {
  let reject;
  const { bridge, locks } = harness(t, { electron: true, importFiles: () => new Promise((_, fail) => { reject = fail; }) });
  const importing = bridge.importFiles([]);
  const imported = assert.rejects(importing, /Unreadable/);
  await Promise.resolve();
  const closing = assert.rejects(bridge.flush(), /Unreadable/);
  reject(new Error('Unreadable file'));
  await Promise.all([imported, closing]);
  assert.deepEqual(locks, [true, false]);
});

test('capacity preflight combines pending preferences and document values without saving or mutating them', t => {
  const { bridge, calls } = harness(t, { seed: { 'typelight.text': 'Keep', 'typelight.prefs': '{"sound":true}' } });
  assert.equal(bridge.canStore({ 'typelight.drawer': '{"v":1,"pile":[],"bin":[]}', 'typelight.text': 'Příběh 🐎' }), true);
  assert.equal(bridge.get('typelight.text'), 'Keep');
  assert.equal(bridge.get('typelight.drawer'), null);
  assert.equal(calls.filter(call => call.type === 'save').length, 0);
});

test('capacity preflight uses the exact UTF-8 snapshot boundary including JSON escaping and metadata', t => {
  const maximum = 50 * 1024 * 1024;
  const prefs = '{"sound":true}';
  const drawer = '{"v":1,"pile":[],"bin":[{"id":"bin","text":"Discarded"}]}';
  const seed = { 'typelight.prefs': prefs, 'typelight.drawer': drawer, 'typelight.title': 'Český 🐎',
    'typelight.edited': '123', 'typelight.text': '\n"\\🐎' };
  const overhead = Buffer.byteLength(JSON.stringify({ version: 1, values: seed }));
  const { bridge } = harness(t, { seed });
  const exact = seed['typelight.text'] + 'x'.repeat(maximum - overhead);
  assert.equal(bridge.canStore({ 'typelight.text': exact }), true);
  assert.equal(bridge.canStore({ 'typelight.text': exact + 'x' }), false);
  assert.equal(bridge.get('typelight.text'), seed['typelight.text']);
});

test('capacity preflight rejects unsupported values and accounts for pending state before saves finish', t => {
  const { bridge } = harness(t);
  for (const replacement of [null, [], { password: 'unknown' }, { 'typelight.text': 3 },
    { get 'typelight.text'() { throw new Error('Unavailable value'); } }]) {
    assert.equal(bridge.canStore(replacement), false);
  }
  bridge.set('typelight.prefs', 'x'.repeat(50 * 1024 * 1024));
  assert.equal(bridge.canStore({ 'typelight.text': 'Small import' }), false);
});

test('history restoration creates a copy through the editor and waits for persistence before success', async t => {
  const document = { text: 'Earlier text', title: 'Earlier', at: 1 };
  const h = harness(t, { send: async message => message.type === 'history-document' ? document : true,
    restoreCopy(item) {
      assert.equal(item, document);
      h.bridge.set('typelight.drawer', JSON.stringify({ v: 1, pile: [{ id: 'copy', ...item }], bin: [] }));
      return { restored: true };
    } });
  const result = await h.bridge.historyRestore('library-1-test.json', 0, 'a'.repeat(64));
  assert.equal(result.saved, true);
  assert.ok(h.calls.some(call => call.type === 'save'));
});

test('a history copy that cannot be saved remains distinguishable from a failed import', async t => {
  const h = harness(t, { send: async message => {
    if (message.type === 'save') throw new Error('Disk full');
    return { text: 'Recover me' };
  }, restoreCopy() {
    h.bridge.set('typelight.text', 'Recover me');
    return { restored: true };
  } });
  const result = await h.bridge.historyRestore('library-1-test.json', 0, 'a'.repeat(64));
  assert.equal(result.restored, true);
  assert.equal(result.saved, false);
  assert.match(result.error, /Disk full/);
  assert.equal(h.bridge.get('typelight.text'), 'Recover me');
});

test('unavailable or rejected history documents do not claim a successful restoration', async t => {
  let imports = 0;
  const h = harness(t, { send: async message => {
    if (message.type === 'history-document') throw new Error('Snapshot changed');
    return true;
  }, restoreCopy() { imports++; return { restored: true }; } });
  await assert.rejects(h.bridge.historyRestore('library-1-test.json', 0, 'a'.repeat(64)), /Snapshot changed/);
  assert.equal(imports, 0);
  const refused = harness(t, { restoreCopy: () => ({ restored: false }) });
  await assert.rejects(refused.bridge.historyRestore('library-1-test.json', 0, 'a'.repeat(64)), /could not be restored/);
});

test('incremental hosts receive only changed values while unchanged documents remain available', async t => {
  const { bridge, calls } = harness(t, { electron: true, saveChanges: true,
    seed: { 'typelight.text': 'Before', 'typelight.drawer': 'Large unchanged drawer' } });
  bridge.set('typelight.text', 'After');
  await bridge.flush();
  const saves = calls.filter(call => call.type === 'save-changes');
  assert.deepEqual(Object.keys(saves[0].changes), ['typelight.text']);
  assert.equal(saves[0].changes['typelight.text'], 'After');
  assert.equal(bridge.get('typelight.drawer'), 'Large unchanged drawer');
  await bridge.flush();
  assert.equal(calls.filter(call => call.type === 'save-changes').length, 1);
});

test('incremental saves include a reverted edit made while its previous value is being written', async t => {
  let acknowledge;
  const { bridge, calls } = harness(t, { electron: true, saveChanges: true, seed: { 'typelight.text': 'Original' },
    send: message => message.type === 'save-changes' && !acknowledge
      ? new Promise(resolve => { acknowledge = resolve; }) : Promise.resolve(true) });
  bridge.set('typelight.text', 'Temporary');
  const flushed = bridge.flush();
  await Promise.resolve();
  bridge.set('typelight.text', 'Original');
  acknowledge(true);
  await flushed;
  assert.deepEqual(calls.filter(call => call.type === 'save-changes').map(call => call.changes['typelight.text']),
    ['Temporary', 'Original']);
});

test('failed incremental writes retain every unacknowledged field for retry', async t => {
  let fail = true;
  const { bridge, calls } = harness(t, { electron: true, saveChanges: true, send: async message => {
    if (message.type === 'save-changes' && fail) throw new Error('Disk full');
    return true;
  } });
  bridge.set('typelight.text', 'Keep');
  bridge.set('typelight.title', 'Draft');
  await assert.rejects(bridge.flush(), /Disk full/);
  bridge.set('typelight.title', 'Updated draft');
  fail = false;
  await bridge.flush();
  const retry = calls.filter(call => call.type === 'save-changes').at(-1).changes;
  assert.equal(retry['typelight.text'], 'Keep');
  assert.equal(retry['typelight.title'], 'Updated draft');
});

test('capacity checks reuse unchanged field sizes and invalidate them when pending data changes', t => {
  const encoded = [];
  class CountingEncoder extends TextEncoder {
    encode(value) { encoded.push(value); return super.encode(value); }
  }
  const drawer = 'x'.repeat(10000);
  const { bridge } = harness(t, { seed: { 'typelight.drawer': drawer }, encoder: CountingEncoder });
  assert.equal(bridge.canStore({ 'typelight.text': 'First' }), true);
  assert.equal(bridge.canStore({ 'typelight.text': 'Second' }), true);
  assert.equal(encoded.filter(value => value.includes(drawer)).length, 1);
  bridge.set('typelight.drawer', 'y'.repeat(50 * 1024 * 1024));
  assert.equal(bridge.canStore({ 'typelight.text': '' }), false);
});

test('texts changed in the folder are taken up while edits made meanwhile are kept and saved next', async t => {
  let answer;
  const { bridge, calls, externals, notices } = harness(t, { electron: true, saveChanges: true,
    seed: { 'typelight.text': 'Mine', 'typelight.drawer': 'old drawer', 'typelight.title': 'Old' },
    send: message => message.type === 'save-changes' && !answer
      ? new Promise(resolve => { answer = resolve; }) : Promise.resolve(true) });
  bridge.set('typelight.title', 'Renamed');
  const flushed = bridge.flush();
  await Promise.resolve();
  bridge.set('typelight.text', 'Mine, typed during the save');
  answer({ values: { 'typelight.text': 'Mine', 'typelight.drawer': 'drawer from disk', 'typelight.title': 'Renamed' },
    notices: ['“Kept.txt” changed.'], places: { a: 'Desktop' } });
  await flushed;
  assert.equal(bridge.get('typelight.drawer'), 'drawer from disk', 'a value untouched here comes from the files');
  assert.equal(bridge.get('typelight.text'), 'Mine, typed during the save', 'an edit made meanwhile is not lost');
  assert.deepEqual(externals, [{ text: 'Mine, typed during the save', drawer: 'drawer from disk' }]);
  assert.equal(bridge.placeOf('a'), 'Desktop');
  assert.equal(bridge.placeOf('missing'), '');
  assert.deepEqual(notices, ['“Kept.txt” changed.']);
  const saves = calls.filter(call => call.type === 'save-changes');
  assert.deepEqual(Object.keys(saves.at(-1).changes), ['typelight.text'], 'only the local edit is sent again');
});

test('a folder change notice from the host asks for a sync even with nothing to save', async t => {
  let changed;
  const { bridge, calls } = harness(t, { electron: true, saveChanges: true,
    hostExtras: { onChanged(callback) { changed = callback; } } });
  changed();
  await bridge.flush();
  assert.deepEqual(calls.filter(call => call.type === 'save-changes').map(call => Object.keys(call.changes)), [[]]);
  await bridge.flush();
  assert.equal(calls.filter(call => call.type === 'save-changes').length, 1, 'no repeated empty syncs');
});

test('saving now says which file holds the text, and a failure says it was not saved', async t => {
  let fail = false;
  const { bridge, notices } = harness(t, { electron: true, saveChanges: true, send: async message => {
    if (message.type === 'where') return { file: 'Dopis domů.txt' };
    if (message.type === 'save-changes' && fail) throw new Error('Disk full');
    return true;
  } });
  bridge.set('typelight.text', 'Text');
  await bridge.saveNow();
  assert.deepEqual(notices, ['Saved in “Dopis domů.txt”.']);
  fail = true;
  bridge.set('typelight.text', 'More');
  await assert.rejects(bridge.saveNow(), /Disk full/);
  assert.match(notices.at(-1), /^Not saved — Disk full/);
});

test('dropped files with known paths are opened in place; others are imported as copies', async t => {
  const { bridge, calls, imported } = harness(t, { electron: true, saveChanges: true,
    hostExtras: { pathForFile: file => file.name === 'copy.txt' ? '' : '/Users/me/' + file.name },
    send: async message => message.type === 'open-paths'
      ? message.paths.map(file => ({ name: file.split('/').pop(), data: btoa('Text'), type: 'text/plain', id: 'id-1' }))
      : true });
  await bridge.importFiles([new File(['Text'], 'Dopis.txt')]);
  assert.deepEqual(calls.find(call => call.type === 'open-paths').paths, ['/Users/me/Dopis.txt']);
  assert.equal(imported[0].typelightId, 'id-1');
  await bridge.importFiles([new File(['Text'], 'copy.txt')]);
  assert.equal(calls.filter(call => call.type === 'open-paths').length, 1);
  assert.equal(imported[1].name, 'copy.txt');
  assert.equal(imported[1].typelightId, undefined);
});
