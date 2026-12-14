const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const demo = require('../editor/demo.js');

const KEYS = { text: 'typelight.text', at: 'typelight.edited', title: 'typelight.title',
  document: 'typelight.document', pile: 'typelight.drawer', prefs: 'typelight.prefs' };
const SAMPLES = [{ text: 'The ferry left at six.', title: 'The ferry' }, { text: 'Dear Marta,', title: '' }];

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => { data.set(key, String(value)); },
  };
}

// A store whose deferred writes run when flush() is called, as the microtask would.
function storeOver(storage, changed = () => {}) {
  const queue = [];
  const store = demo.createStore({ keys: KEYS, samples: () => SAMPLES, storage, changed, defer: fn => queue.push(fn) });
  return { store, flush: () => { while (queue.length) queue.shift()(); } };
}

// The editor's save of the text in the machine: four keys, one after the other.
function saveMachine(store, { id, text, title = '', at = 1000 }) {
  return [store.set(KEYS.text, text), store.set(KEYS.at, String(at)), store.set(KEYS.title, title),
    store.set(KEYS.document, JSON.stringify({ id, anchor: text.length, caret: text.length, view: 0 }))];
}

test('the draft is written down as it is typed and comes back in the machine on the next visit', () => {
  const storage = memoryStorage();
  const first = storeOver(storage);
  assert.equal(first.store.get(KEYS.title), 'Your draft', 'a first visit starts with a named, empty draft');
  const pile = JSON.parse(first.store.get(KEYS.pile)).pile;
  assert.deepEqual(pile.map(x => x.id), ['sample-0', 'sample-1']);
  assert.ok(pile.every(x => demo.isSample(x.id)), 'every text in the drawer is a sample');
  assert.equal(pile[0].title, 'The ferry');
  assert.equal(pile[1].title, undefined, 'an unnamed sample stays unnamed');

  assert.deepEqual(saveMachine(first.store, { id: demo.DRAFT_ID, text: 'It was raining in Brno.', title: 'Rain' }), [true, true, true, true]);
  first.flush();
  const kept = JSON.parse(storage.getItem(demo.DRAFT_KEY));
  assert.equal(kept.text, 'It was raining in Brno.');
  assert.equal(kept.title, 'Rain');
  assert.equal(kept.position.caret, 23);

  const second = storeOver(storage);
  assert.equal(second.store.get(KEYS.text), 'It was raining in Brno.');
  assert.equal(second.store.get(KEYS.title), 'Rain');
  assert.equal(JSON.parse(second.store.get(KEYS.document)).id, demo.DRAFT_ID);
  assert.equal(JSON.parse(second.store.get(KEYS.pile)).pile[0].text, 'The ferry left at six.',
    'the samples are fresh on every visit');
});

test('a sample in the machine is never written down as the draft, and the draft is found in the drawer or on the floor', () => {
  const storage = memoryStorage();
  const { store, flush } = storeOver(storage);
  saveMachine(store, { id: demo.DRAFT_ID, text: 'My own words.' });
  flush();
  // Taking a sample out: the sample's text is saved while the old id is still there, then the
  // sample's id, then the drawer with the draft on top. Only the finished state counts.
  saveMachine(store, { id: 'sample-0', text: 'The ferry left at six, edited.' });
  store.set(KEYS.pile, JSON.stringify({ v: 1, pile: [{ id: demo.DRAFT_ID, text: 'My own words.', title: 'Your draft', at: 5 }], bin: [] }));
  flush();
  assert.equal(JSON.parse(storage.getItem(demo.DRAFT_KEY)).text, 'My own words.');

  store.set(KEYS.pile, JSON.stringify({ v: 1, pile: [], bin: [{ id: demo.DRAFT_ID, text: 'My own words, thrown away.', gone: 9 }] }));
  flush();
  assert.equal(JSON.parse(storage.getItem(demo.DRAFT_KEY)).text, 'My own words, thrown away.',
    'a draft thrown on the floor is still kept');
  assert.equal(storeOver(storage).store.get(KEYS.text), 'My own words, thrown away.',
    'and is back in the machine on the next visit');

  store.set(KEYS.pile, JSON.stringify({ v: 1, pile: [], bin: [] }));
  flush();
  assert.equal(JSON.parse(storage.getItem(demo.DRAFT_KEY)).text, '', 'a swept floor leaves an empty draft');
  assert.equal(demo.findDraft({ [KEYS.pile]: '{"pile":[]}' }, KEYS), null);
});

test('a browser that will not store says so, and damaged saved data starts a fresh draft', () => {
  const told = [];
  const refusing = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('QuotaExceededError'); } };
  const { store, flush } = storeOver(refusing, ok => told.push(ok));
  assert.equal(store.get(KEYS.text), '', 'unreadable storage gives an empty draft, not an error');
  assert.equal(store.get(KEYS.prefs), null);
  assert.equal(store.set(KEYS.prefs, '{}'), false);
  assert.equal(store.set(KEYS.text, 'Words'), true, 'the first answer is given before anything was tried');
  flush();
  assert.deepEqual(told, [false], 'the editor is told as soon as the draft could not be written');
  assert.equal(store.saved, false);
  assert.equal(store.set(KEYS.text, 'More words'), false, 'and every save after says it is not kept');

  const damaged = memoryStorage({ [demo.DRAFT_KEY]: '{"text": "unterminated' });
  const draft = demo.readDraft(damaged, 42);
  assert.deepEqual(draft, { id: demo.DRAFT_ID, text: '', title: 'Your draft', at: 42 });
  const wrongShape = memoryStorage({ [demo.DRAFT_KEY]: JSON.stringify({ text: 7, title: ['x'] }) });
  assert.equal(demo.readDraft(wrongShape).text, '');
});

test('the draft written in another tab is taken up wherever it lies here', () => {
  const storage = memoryStorage();
  const { store, flush } = storeOver(storage);
  saveMachine(store, { id: 'sample-1', text: 'Dear Marta,' });
  store.set(KEYS.pile, JSON.stringify({ v: 1, pile: [{ id: demo.DRAFT_ID, text: 'old', title: 'Your draft', at: 1 }], bin: [] }));
  flush();
  storage.setItem(demo.DRAFT_KEY, JSON.stringify({ v: 1, id: demo.DRAFT_ID, text: 'newer, from the other tab', title: 'Your draft', at: 2 }));
  store.refresh();
  assert.equal(JSON.parse(store.get(KEYS.pile)).pile[0].text, 'newer, from the other tab');
  assert.equal(store.get(KEYS.text), 'Dear Marta,', 'the sample in the machine is left as it is');
});

test('sound follows the landing page in both directions without changing other preferences or documents', () => {
  const prefs = { sound: false, lamp: 1, reading: true, zoom: 1.1, volume: .4 };
  const storage = memoryStorage({ [demo.PREF_KEY]: JSON.stringify(prefs),
    [KEYS.prefs]: '{"sound":false}', [demo.DRAFT_KEY]: '{"text":"Kept"}' });
  const { store } = storeOver(storage);
  assert.equal(demo.writeSound(storage, true), true);
  assert.equal(store.sound, true);
  assert.deepEqual(JSON.parse(store.get(KEYS.prefs)), { ...prefs, sound: true });
  store.set(KEYS.prefs, JSON.stringify(prefs));
  assert.equal(demo.readSound(storage), false);
  assert.equal(storage.getItem(KEYS.prefs), '{"sound":false}');
  assert.equal(storage.getItem(demo.DRAFT_KEY), '{"text":"Kept"}');
});

test('a fresh demo starts muted and honors a legacy site choice until the visitor sets a new one', () => {
  const storage = memoryStorage({ [KEYS.prefs]: '{"sound":true}' });
  const { store } = storeOver(storage);
  assert.equal(store.sound, false);
  storage.setItem('typelight-site-sound', 'on');
  assert.equal(store.sound, true);
  demo.writeSound(storage, false);
  assert.equal(store.sound, false);
});

test('damaged or blocked preferences fail quietly and invalid sound values do not overwrite them', () => {
  for (const value of ['{', '[]', '{"sound":"yes"}']) {
    const storage = memoryStorage({ [demo.PREF_KEY]: value });
    assert.equal(demo.readSound(storage), false);
    assert.equal(demo.writeSound(storage, 'on'), false);
    assert.equal(storage.getItem(demo.PREF_KEY), value);
    assert.equal(demo.writeSound(storage, true), true);
    assert.equal(demo.readSound(storage), true);
  }
  const blocked = { getItem() { throw new Error('SecurityError'); } };
  assert.equal(demo.readSound(blocked), false);
  assert.equal(demo.writeSound(blocked, true), false);
  assert.equal(demo.writeSound({ getItem: () => '{}', setItem() { throw new Error('QuotaExceededError'); } }, true), false);
});

function demoTag() {
  let tag;
  const timers = new Map();
  const brand = {
    ownerDocument: { createElement: name => ({
      name, setAttribute(key, value) { this[key] = value; }, append(...children) { this.children = children; },
      classList: { add() {}, remove() {} },
    }) },
    after(node) { tag = node; },
  };
  const notify = demo.installTag(brand, (fn, ms) => { timers.set(ms, fn); return ms; }, ms => timers.delete(ms));
  const [status, link] = tag.children;
  return { notify, tag, status, link, timers };
}

test('the demo has a live status and a direct link to the desktop offer', () => {
  const { status, link } = demoTag();
  assert.equal(status.role, 'status');
  assert.match(status.textContent, /One draft/);
  assert.equal(link.name, 'a');
  assert.equal(link.href, 'site/#desktop');
  assert.equal(link.textContent, 'Desktop app');
});

test('a limit notice keeps the same link available when feedback expires', () => {
  const { notify, tag, status, link, timers } = demoTag();
  notify('Only one draft.', 6000, true);
  assert.equal(status.textContent, 'Only one draft.');
  assert.equal(link.textContent, 'Desktop beta');
  timers.get(6000)();
  assert.match(status.textContent, /One draft/);
  assert.equal(link.textContent, 'Desktop app');
  assert.equal(tag.children[1], link);
});

test('a newer error replaces a pending notice and is always rendered as text', () => {
  const { notify, status, timers } = demoTag();
  notify('Draft restored', 2600);
  notify('Cannot open <file>', 6000, true);
  assert.equal(timers.has(2600), false);
  assert.equal(status.textContent, 'Cannot open <file>');
});

function demoControls(documentId = demo.DRAFT_ID, bin = []) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const between = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
  const notices = [], controls = {};
  const state = { documentId, text: 'My words' };
  const context = {
    DEMO: true, TypelightDemo: demo, S: state, PILE_KEY: KEYS.pile,
    store: { get: () => JSON.stringify({ bin }) },
    drawer: { swap(id) { if (!bin.length) state.documentId = id; } },
    ta: { focus() {} }, wake() {}, saveFile() {},
    demoNotice: (...args) => notices.push(args),
    demoOffer: reason => notices.push([reason]),
    $: id => ({ addEventListener(type, handler) { controls[id] = handler; }, click() { controls[id](); } }),
    pile: { addEventListener(type, handler) { controls.leaf = handler; } },
    dragged: false, busy: false, set(open) { state.drawerOpen = open; },
  };
  vm.runInNewContext(between("pile.addEventListener('click'", "pile.addEventListener('keydown'") +
    between('function pickFiles()', "window.addEventListener('dragover'") +
    between('function flash(msg', "room.addEventListener('pointermove', wake)"), context);
  controls.blankSheet = () => controls.leaf({ target: { closest: () => ({ dataset: {}, querySelector: () => null }) } });
  return { controls, notices, state };
}

test('opening a file in the demo immediately explains the limit without requesting access to a file', () => {
  const { controls, notices, state } = demoControls();
  controls.bOpen();
  assert.deepEqual(notices, [['open']]);
  assert.equal(state.text, 'My words');
});

test('New text returns to the personal draft from a sample and preserves it when pressed again', () => {
  const { controls, notices, state } = demoControls('sample-0');
  controls.blankSheet();
  assert.equal(state.drawerOpen, false);
  assert.equal(state.documentId, demo.DRAFT_ID);
  assert.equal(notices[0][2], false);
  controls.bNew();
  assert.deepEqual(notices[1], ['new']);
  assert.equal(state.text, 'My words');
});

test('the drawer’s blank sheet cannot start a second draft that would disappear on reload', () => {
  const { controls, notices, state } = demoControls();
  controls.blankSheet();
  assert.deepEqual(notices, [['new']]);
  assert.equal(state.documentId, demo.DRAFT_ID);
  assert.equal(state.text, 'My words');
});

test('a discarded draft gets recovery instructions instead of a desktop prompt', () => {
  const { controls, notices, state } = demoControls('sample-1', [{ id: demo.DRAFT_ID }]);
  controls.blankSheet();
  assert.match(notices[0][0], /Open the drawer/);
  assert.equal(notices[0][2], false);
  assert.equal(state.documentId, 'sample-1');
});
