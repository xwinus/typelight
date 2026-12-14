const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const showcase = require('../editor/showcase.js');

// Timers run by hand: wait() queues, advance() runs whatever is due.
function clock() {
  let now = 0, next = 1;
  const due = new Map();
  return {
    wait: (fn, ms) => { const id = next++; due.set(id, { fn, at: now + ms }); return id; },
    clear: id => due.delete(id),
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const [id, t] = [...due].sort((a, b) => a[1].at - b[1].at)[0] || [];
        if (!t || t.at > until) break;
        due.delete(id); now = t.at; t.fn();
      }
      now = until;
    },
    get pending() { return due.size; },
  };
}

// A window inside a frame, and the page around it.
function framedView() {
  const listeners = {}, told = [];
  const parent = { postMessage: (data, origin) => told.push({ data, origin }) };
  const view = {
    parent, location: { origin: 'https://typelight.example' },
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    requestAnimationFrame: fn => { fn(); return 1; },
  };
  const fire = (type, event) => (listeners[type] || []).forEach(fn => fn(event));
  return { view, parent, told, fire };
}

function previewFrames() {
  const { view, parent, told, fire } = framedView();
  const frames = [], lines = [];
  view.requestAnimationFrame = callback => frames.push(callback);
  showcase.install({ view, type: text => lines.push(text), reduce: true });
  const show = text => fire('message', { source: parent, origin: view.location.origin,
    data: { typelight: 'type', text } });
  return { frames, lines, show, messages: () => told.map(item => item.data.typelight) };
}

test('the preview waits for a paint with the opening text before revealing the editor', () => {
  const preview = previewFrames();
  preview.show('First line\nSecond line');
  assert.deepEqual(preview.lines, ['First line\nSecond line']);
  preview.frames.shift()();
  assert.deepEqual(preview.messages(), ['ready']);
  preview.frames.shift()();
  assert.deepEqual(preview.messages(), ['ready', 'shown']);
});

test('a repeated greeting between frames cannot restart the preview', () => {
  const preview = previewFrames();
  preview.show('Original');
  preview.frames.shift()();
  preview.show('Duplicate');
  preview.frames.shift()();
  assert.deepEqual(preview.lines, ['Original']);
  assert.equal(preview.frames.length, 0);
  assert.deepEqual(preview.messages(), ['ready', 'shown']);
});

test('an invalid title never schedules a reveal of an empty editor', () => {
  const preview = previewFrames();
  preview.show(null);
  assert.deepEqual(preview.lines, []);
  assert.equal(preview.frames.length, 0);
  assert.deepEqual(preview.messages(), ['ready']);
});

test('the headline is typed out a character at a time, and the rest goes down at once when the visitor takes over', () => {
  const t = clock(), typed = [];
  let finished = 0;
  const run = showcase.typeOut('Hi.\nYo', ch => typed.push(ch),
    { lead: 100, delays: [10, 10, 10, 10, 10, 10], wait: t.wait, clear: t.clear, done: () => finished++ });
  t.advance(105);
  assert.deepEqual(typed, []);
  t.advance(15);
  assert.deepEqual(typed, ['H', 'i']);
  assert.equal(run.running, true);
  run.finish();
  assert.deepEqual(typed, ['H', 'i', '.\nYo'], 'the rest in one go, in order');
  assert.equal(run.running, false);
  run.finish();
  t.advance(1000);
  assert.equal(finished, 1, 'done once, however it ended');
  assert.equal(t.pending, 0);

  const gaps = showcase.cadence([...'a. b\nc'], () => 0);
  assert.equal(gaps.length, 6);
  assert.ok(gaps[2] > gaps[1], 'a breath after a full stop');
  assert.ok(gaps[5] > gaps[3], 'a longer one after a return');
  const empty = [];
  showcase.typeOut('', ch => empty.push(ch), { wait: t.wait, clear: t.clear, done: () => empty.push('done') });
  assert.deepEqual(empty, ['done'], 'nothing to type is done at once');
});

test('starting to write clears the headline once and cancels its pending animation', () => {
  const { view, parent, told, fire } = framedView();
  let text = '', resets = 0;
  const bridge = showcase.install({ view, type: ch => { text += ch; }, reset: () => { text = ''; resets++; } });
  const welcome = () => fire('message', { source: parent, origin: view.location.origin,
    data: { typelight: 'type', text: 'First line\nSecond line' } });
  welcome();
  assert.equal(text, 'First line\n');
  assert.equal(bridge.typing, true);
  const event = { isTrusted: true, target: { id: 'ta' } };
  fire('beforeinput', { ...event, isTrusted: false });
  assert.equal(resets, 0);
  fire('compositionstart', event);
  assert.equal(bridge.typing, false);
  assert.equal(text, '');
  text += 'ž';
  fire('beforeinput', event);
  welcome();
  assert.equal(text, 'ž');
  assert.equal(resets, 1);
  assert.deepEqual(told.map(x => x.data.typelight), ['ready', 'shown', 'typed']);
});

test('only the page around the frame, on the same site, is listened to, and only for what it may ask', () => {
  const parent = {}, origin = 'https://typelight.example';
  const from = (data, more = {}) => showcase.command({ data, origin, source: parent, ...more }, { origin, parent });
  assert.deepEqual(from({ typelight: 'type', text: 'A quiet place' }), { kind: 'type', text: 'A quiet place' });
  assert.deepEqual(from({ typelight: 'key', key: 'Enter' }), null);
  assert.deepEqual(from({ typelight: 'key', key: 'ž' }), { kind: 'key', text: 'ž' });
  assert.deepEqual(from({ typelight: 'sound', on: false }), { kind: 'sound', on: false });
  assert.deepEqual(from({ typelight: 'focus' }), { kind: 'focus' });
  assert.deepEqual(from({ typelight: 'hello' }), { kind: 'hello' });

  assert.equal(from({ typelight: 'type', text: 'x' }, { origin: 'https://elsewhere.example' }), null, 'another site');
  assert.equal(from({ typelight: 'type', text: 'x' }, { source: {} }), null, 'another window');
  assert.equal(from({ typelight: 'key', key: 'Backspace' }), null, 'a key that is not a character');
  assert.equal(from({ typelight: 'type', text: 'x'.repeat(401) }), null, 'more than a headline');
  assert.equal(from({ typelight: 'sound', on: 'yes' }), null);
  assert.equal(from({ typelight: 'erase' }), null);
  assert.equal(from('type'), null);
  assert.equal(showcase.command(null, { origin, parent }), null);

  assert.equal(from({ typelight: 'card', actions: [] }), null);
});

test('in the frame the editor says it is ready, types what it is asked, and tells the page when the visitor types', () => {
  const { view, parent, told, fire } = framedView();
  const typed = [], sound = [];
  let focused = 0;
  const bridge = showcase.install({ view, type: text => typed.push(text), setSound: on => sound.push(on),
    focus: () => focused++, reset() { typed.length = 0; }, reduce: true });
  assert.ok(bridge);
  assert.deepEqual(told.map(x => x.data), [{ typelight: 'ready' }]);
  assert.ok(told.every(x => x.origin === 'https://typelight.example'), 'told on this site only');
  const say = data => fire('message', { data, origin: 'https://typelight.example', source: parent });
  say({ typelight: 'type', text: 'A quiet place' });
  assert.deepEqual(typed, ['A quiet place'], 'with reduced motion, all at once');
  say({ typelight: 'key', key: 'W' });
  assert.deepEqual(typed.at(-1), 'W');
  assert.equal(focused, 1, 'a key from the page also gives the sheet the focus');
  say({ typelight: 'sound', on: false });
  assert.deepEqual(sound, [false]);
  fire('message', { data: { typelight: 'key', key: 'X' }, origin: 'https://evil.example', source: parent });
  assert.equal(typed.length, 1, 'a message from another site does nothing');

  fire('beforeinput', { isTrusted: true, target: { id: 'ta' } });
  assert.deepEqual(told.filter(x => x.data.typelight === 'typed').length, 1, 'the first time only');

  const alone = { parent: null, location: { origin: 'x' }, addEventListener() { throw new Error('not here'); } };
  alone.parent = alone;
  assert.equal(showcase.install({ view: alone, type() {}, setSound() {}, focus() {}, measure: () => ({}) }), null,
    'opened on its own, there is no page to talk to');
  const store = showcase.memoryStore();
  assert.equal(store.get('typelight.text'), null);
  assert.equal(store.set('typelight.text', 12), true);
  assert.equal(store.get('typelight.text'), '12');
  assert.equal(showcase.is('#ShowCase'), true);
  assert.equal(showcase.is('#demo'), false);
});

test('the frame cancels Escape before asking the page to leave the editor', () => {
  const { view, parent, fire } = framedView();
  const order = [];
  parent.postMessage = data => order.push(data.typelight);
  showcase.install({ view });
  fire('keydown', {
    key: 'Escape',
    preventDefault() { order.push('cancel'); },
    stopImmediatePropagation() { order.push('stop'); },
  });
  assert.deepEqual(order, ['ready', 'cancel', 'stop', 'leave']);
});

test('holding Escape consumes repeats without another request to leave', () => {
  const { view, fire, told } = framedView();
  showcase.install({ view });
  const event = {
    key: 'Escape', repeat: true,
    preventDefault() { this.defaultPrevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
  };
  fire('keydown', event);
  assert.ok(event.defaultPrevented && event.stopped);
  assert.deepEqual(told.map(item => item.data.typelight), ['ready']);
});

test('cancelled keys, text composition and modified shortcuts cannot dismiss the preview', () => {
  for (const flags of [{ defaultPrevented: true }, { isComposing: true }, { keyCode: 229 },
    { metaKey: true }, { altKey: true }, { ctrlKey: true }, { shiftKey: true }, { key: 'Enter' }]) {
    assert.equal(showcase.handleEscape({ key: 'Escape', ...flags }, assert.fail), false);
  }
});

test('the offline cache keeps the app page and leaves the website beside it to the network', () => {
  const source = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
  // Older service workers must fetch the new frame protocol before they update.
  const editor = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const site = fs.readFileSync(path.join(__dirname, '../site/index.html'), 'utf8');
  for (const asset of ['editor/demo.js', 'editor/showcase.js']) {
    const script = editor.split('src="' + asset)[1].split('"')[0];
    assert.match(script, /^\?v=\d+$/);
    assert.ok(source.includes("'" + asset + script + "'"));
    assert.ok(site.includes('../' + asset + script));
  }
  const handlers = {};
  const self = { registration: { scope: 'https://typelight.example/app/' }, addEventListener: (type, fn) => { handlers[type] = fn; } };
  vm.runInNewContext(source, { self, location: new URL('https://typelight.example/app/sw.js'), URL, caches: {}, fetch() {} });
  const answered = (url, mode = 'navigate') => {
    let used = false;
    handlers.fetch({ request: { method: 'GET', url, mode }, respondWith: answer => { used = true; answer.catch(() => {}); } });
    return used;
  };
  assert.equal(answered('https://typelight.example/app/'), true);
  assert.equal(answered('https://typelight.example/app/index.html'), true);
  assert.equal(answered('https://typelight.example/app/site/'), false, 'the website is never kept as the app');
  assert.equal(answered('https://typelight.example/app/site/index.html'), false);
  assert.equal(answered('https://typelight.example/app/site/site.js', 'no-cors'), false);
  assert.equal(answered('https://typelight.example/app/editor/demo.js', 'no-cors'), true);
});

function coverPreview(reduce = false) {
  const { view, parent, fire } = framedView();
  const classes = new Set();
  view.document = { documentElement: { classList: {
    add(name) { classes.add(name); },
    remove(name) { classes.delete(name); },
  } } };
  let text = '';
  const say = (data, origin = view.location.origin) => fire('message', { source: parent, origin, data });
  view.document.getElementById = () => ({ value: text });
  showcase.install({ view, reduce, type: ch => { text += ch; }, reset: () => { text = ''; }, focus() {} });
  return { say, fire, text: () => text, covered: () => classes.has('cover') };
}

test('the introductory lighting ends with the first keystroke', () => {
  const preview = coverPreview();
  preview.say({ typelight: 'type', text: 'Intro' });
  assert.equal(preview.covered(), true);
  preview.say({ typelight: 'key', key: 'Ř' });
  assert.equal(preview.covered(), false);
  assert.equal(preview.text(), 'Ř');
});

test('a keystroke during the animation cancels it and a late greeting cannot restore it', () => {
  const preview = coverPreview();
  const intro = { typelight: 'type', text: 'First\nSecond' };
  preview.say(intro);
  preview.say({ typelight: 'key', key: '🌒' });
  preview.say(intro);
  assert.equal(preview.covered(), false);
  assert.equal(preview.text(), '🌒');
});

test('an invalid or cross-origin title cannot change the visible sheet', () => {
  const preview = coverPreview();
  preview.say({ typelight: 'type', text: 42 });
  preview.say({ typelight: 'type', text: 'Other' }, 'https://other.example');
  assert.equal(preview.covered(), false);
  assert.equal(preview.text(), '');
});

test('a starter replaces the introduction and leaves space for the next word', () => {
  const preview = coverPreview(true);
  preview.say({ typelight: 'type', text: 'Intro' });
  preview.say({ typelight: 'starter', text: 'It was late.' });
  assert.equal(preview.covered(), false);
  assert.equal(preview.text(), 'It was late. ');
  preview.say({ typelight: 'starter', text: 'Another.' });
  assert.equal(preview.text(), 'It was late. ');
});

test('taking over while a starter is typing finishes it before the next character', () => {
  const preview = coverPreview();
  preview.say({ typelight: 'type', text: 'Intro\nLine' });
  preview.say({ typelight: 'starter', text: 'It was late.' });
  preview.say({ typelight: 'starter', text: 'Interrupted.' });
  preview.fire('beforeinput', { isTrusted: true, target: { id: 'ta' } });
  preview.say({ typelight: 'key', key: 'Č' });
  assert.equal(preview.text(), 'It was late. Č');
});

test('invalid, foreign or late starters cannot overwrite the introduction or visitor text', () => {
  const preview = coverPreview(true);
  preview.say({ typelight: 'starter', text: 'Too early.' });
  preview.say({ typelight: 'type', text: 'Intro' });
  for (const text of [null, ' ', 'a'.repeat(121)]) preview.say({ typelight: 'starter', text });
  preview.say({ typelight: 'starter', text: 'Foreign.' }, 'https://other.example');
  assert.equal(preview.text(), 'Intro');
  preview.say({ typelight: 'key', key: 'A' });
  preview.say({ typelight: 'starter', text: 'Too late.' });
  assert.equal(preview.text(), 'A');
});

test('activating the page prepares a blank sheet even while the headline is typing', () => {
  const preview = coverPreview();
  preview.say({ typelight: 'type', text: 'Intro\nStill typing' });
  preview.say({ typelight: 'focus' });
  assert.equal(preview.covered(), false);
  assert.equal(preview.text(), '');
  preview.say({ typelight: 'starter', text: 'One evening.' });
  preview.fire('blur', { target: { id: 'ta' } });
  assert.equal(preview.text(), 'One evening. ');
});

test('leaving an empty sheet restores the cover once and reopening clears it again', () => {
  const preview = coverPreview(true);
  preview.say({ typelight: 'type', text: 'Intro' });
  preview.say({ typelight: 'focus' });
  preview.say({ typelight: 'restore' });
  preview.say({ typelight: 'restore' });
  assert.equal(preview.covered(), true);
  assert.equal(preview.text(), 'Intro');
  preview.say({ typelight: 'focus' });
  assert.equal(preview.text(), '');
  preview.say({ typelight: 'restore' }, 'https://other.example');
  assert.equal(preview.covered(), false);
});

test('a late restore or focus cannot replace any writing, including whitespace', () => {
  for (const key of [' ', 'Ž']) {
    const preview = coverPreview(true);
    preview.say({ typelight: 'type', text: 'Intro' });
    preview.say({ typelight: 'key', key });
    preview.say({ typelight: 'restore' });
    preview.say({ typelight: 'focus' });
    assert.equal(preview.text(), key);
    assert.equal(preview.covered(), false);
  }
});
