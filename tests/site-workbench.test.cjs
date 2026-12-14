const test = require('node:test');
const assert = require('node:assert/strict');
const { demonstration, travel } = require('../site/workbench.js');
const { planFor } = require('../site/line.js');
const { toolPreview } = require('../editor/showcase.js');
const { replacement } = require('../editor/find.js');

function preview() {
  const calls = [], timers = new Map(), labels = [];
  const commands = ['reset', 'append', 'undo', 'redo', 'find', 'replace', 'pages', 'reading'];
  const editor = Object.fromEntries(commands.map(name => [name, (...args) => calls.push([name, ...args])]));
  const opening = planFor(false).story.replaceAll('\n', ' ');
  const demo = demonstration(editor, opening, (text, label) => labels.push(label),
    (callback, ms) => { timers.set(callback, ms); return callback; }, callback => timers.delete(callback));
  function advance() {
    const [next] = timers.keys();
    timers.delete(next);
    next();
  }
  return { demo, calls, labels, timers, advance, opening };
}

test('the first edit reverses and restores one sentence, then stops', () => {
  const { demo, calls, timers, labels, advance, opening } = preview();
  demo.select('undo');
  demo.play();
  assert.deepEqual(calls, [['reset', opening], ['append', ' She still had the key.']]);
  advance();
  advance();
  assert.deepEqual(calls.slice(-2), [['undo'], ['redo']]);
  assert.deepEqual(labels, ['Undo', 'Redo', 'Undo']);
  assert.equal(timers.size, 0);
});

test('manual redo takes over before the scheduled restore, even when clicked immediately', () => {
  const { demo, calls, timers, advance } = preview();
  demo.select('undo');
  demo.play();
  advance();
  demo.toggle();
  assert.equal(timers.size, 0);
  assert.deepEqual(calls.at(-1), ['redo']);
  demo.toggle();
  assert.deepEqual(calls.at(-1), ['undo']);
});

test('a late or invalid scene selection cancels the previous operation', () => {
  const { demo, calls, timers, opening } = preview();
  demo.select('find');
  demo.play();
  demo.select('__proto__');
  assert.equal(timers.size, 0);
  assert.deepEqual(calls.at(-2), ['reset', opening]);
  assert.ok(calls.every(call => call[0] !== 'replace'));
});

test('replacing a destination can be undone and repeated without a timer', () => {
  const { demo, calls, timers } = preview();
  demo.select('find');
  demo.toggle();
  demo.toggle();
  demo.toggle();
  assert.deepEqual(calls.slice(1), [
    ['find', 'Vienna', 'Prague'], ['replace'], ['undo'], ['find', 'Vienna', 'Prague'], ['replace'],
  ]);
  assert.equal(timers.size, 0);
});

function findExample(text, word, value) {
  const state = { text }, painted = [];
  const fields = {
    findIn: { value: word }, replaceIn: { value }, replaceStatus: { textContent: '' },
    replaceOne: { click() { Object.assign(state, replacement(state.text, word, value)); } },
  };
  const bridge = toolPreview({ state, get: id => fields[id], repaint: () => painted.push(state.found) });
  return { bridge, painted, status: fields.replaceStatus };
}

test('the preview marks the replacement and keeps both destinations in the confirmation', () => {
  const { bridge, painted, status } = findExample('One way to Vienna.', 'Vienna', 'Prague');
  assert.equal(bridge.replace(), true);
  assert.deepEqual(painted, [{ hits: [{ s: 11, e: 17 }], cur: 0 }]);
  assert.match(status.textContent, /Vienna.*Prague/);
});

test('the replacement highlight follows the edited occurrence even if the new word already exists', () => {
  const { bridge, painted } = findExample('Rome to Vienna.', 'Vienna', 'Rome');
  assert.equal(bridge.replace(), true);
  assert.deepEqual(painted[0].hits, [{ s: 8, e: 12 }]);
});

test('a missing match cannot produce a false confirmation or an undo prompt', () => {
  const { bridge, painted, status } = findExample('One way to Paris.', 'Vienna', 'Prague');
  const labels = [];
  const demo = demonstration({ reset() {}, find() {}, replace: bridge.replace }, '', (_, label) => labels.push(label));
  demo.select('find');
  demo.toggle();
  assert.deepEqual(labels, ['Replace']);
  assert.deepEqual(painted, []);
  assert.equal(status.textContent, '');
});

test('the reading light uses the editor command and ignores redundant changes', () => {
  const state = { reading: false };
  const calls = [];
  const editor = toolPreview({ state, accessibility: {
    command(name) { calls.push(name); state.reading = !state.reading; },
  } });
  editor.reading(true);
  editor.reading(true);
  assert.equal(state.reading, true);
  editor.reading(false);
  assert.equal(state.reading, false);
  assert.deepEqual(calls, ['readingMode', 'readingMode']);
});

test('page overview uses a longer version of the same draft and opens at the first page', () => {
  const { demo, calls, opening } = preview();
  demo.select('pages');
  const [, text, caret] = calls[0];
  assert.ok(text.startsWith(opening) && text.length > 2000);
  assert.ok(text.slice(0, caret).endsWith('the key.'));
  demo.toggle();
  demo.toggle();
  assert.deepEqual(calls.slice(1), [['pages', true], ['pages', false], ['pages', true]]);
});

test('switching from a pending edit to reading mode never changes the words', () => {
  const { demo, calls, timers } = preview();
  demo.select('undo');
  demo.play();
  demo.select('reading');
  demo.toggle();
  assert.equal(timers.size, 0);
  assert.deepEqual(calls.slice(-2), [['reading', true], ['reading', false]]);
});

test('the camera travels once the carriage returns and reaches the editor before the next heading passes', () => {
  assert.equal(travel(-160, 800, false, 1200), 0);
  assert.ok(Math.abs(travel(-432, 800, false, 1200) - .5) < 1e-6);
  assert.equal(travel(-800, 800, false, 1200), 1);
});

test('the travelling sheet types the exact undo edit before the two editors exchange places', () => {
  const { demo, calls, opening } = preview();
  demo.select('undo');
  const edit = calls[1][1];
  const frames = Array.from({ length: 101 }, (_, i) => demo.sentenceAt(i / 100));
  assert.equal(frames[0], '');
  assert.equal(opening + frames[90], calls[0][1] + edit);
  assert.deepEqual([...new Set(frames)], Array.from({ length: edit.length + 1 }, (_, i) => edit.slice(0, i)));
  assert.deepEqual(frames.reverse(), frames.map((_, i) => demo.sentenceAt((100 - i) / 100)));
});

test('returning from undo preserves the missing sentence until redo restores it', () => {
  const { demo } = preview();
  demo.select('undo');
  const halfway = demo.sentenceAt(.5);
  assert.ok(halfway.length > 0);
  demo.toggle();
  assert.equal(demo.sentenceAt(1), '');
  assert.equal(demo.sentenceAt(.5), '');
  demo.toggle();
  assert.equal(demo.sentenceAt(.5), halfway);
});

test('skipped or invalid camera travel never adds text to the standalone line or audio sample', () => {
  const { demo } = preview();
  demo.select('undo');
  for (const value of [null, undefined, NaN, Infinity, '1', -.5, 0]) {
    assert.equal(demo.sentenceAt(value), '');
  }
});

test('short screens, touch layouts and reduced motion skip the camera transition', () => {
  assert.equal(travel(-400, 800, true, 1200), 0);
  assert.equal(travel(-400, 800, false, 900), 0);
  assert.equal(travel(-400, 540, false, 1300), 0);
});

test('missing or invalid layout measurements leave the two illustrations in place', () => {
  for (const bad of [NaN, Infinity, undefined, '800']) {
    assert.equal(travel(bad, 800, false, 1200), 0);
    assert.equal(travel(-400, bad, false, 1200), 0);
    assert.equal(travel(-400, 800, false, bad), 0);
  }
});
