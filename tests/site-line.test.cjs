const test = require('node:test');
const assert = require('node:assert/strict');
const { lineAt } = require('../site/line.js');
const { linePreview } = require('../editor/showcase.js');

test('scrolling finishes one line, returns once and types the final two words', () => {
  for (const compact of [false, true]) {
    const final = lineAt(1, compact).text;
    const rows = final.split('\n');
    assert.equal(rows.length, 5);
    assert.equal(rows.at(-1), 'the river.');
    assert.ok(final.length - lineAt(0, compact).text.length < 50);
    assert.ok(rows.every(row => row.length <= (compact ? 47 : 62)));
    let previous = lineAt(0, compact);
    assert.equal(previous.text.split('\n').length, 4);
    let returns = 0;
    for (let i = 1; i <= 1000; i++) {
      const current = lineAt(i / 1000, compact);
      assert.ok(current.text.startsWith(previous.text));
      if (current.returning > 0) {
        if (!previous.returning) returns++;
        assert.ok(current.returning > previous.returning && current.returning <= 1);
        assert.equal(current.text, previous.text);
      }
      previous = current;
    }
    assert.equal(returns, 1);
    assert.equal(previous.returning, 0);
  }
});

test('scrolling back recovers the same partial line and overscroll stops at the endpoints', () => {
  const before = lineAt(.7);
  assert.ok(before.returning > 0 && before.returning < 1);
  assert.deepEqual(lineAt(1.03), lineAt(1));
  assert.deepEqual(lineAt(.7), before);
  assert.deepEqual(lineAt(-.5), lineAt(0));
});

test('invalid scroll positions leave a readable opening with a stationary head', () => {
  for (const value of [undefined, NaN, Infinity, '0.5']) assert.deepEqual(lineAt(value), lineAt(0));
});

function preview() {
  const state = { text: '' }, ta = {}, calls = [];
  const print = linePreview({
    state, ta,
    layout(...args) { calls.push(['layout', ...args]); },
    place(move, feed, ease, returning) { calls.push(['place', move, feed, returning]); },
    renderLines() { calls.push(['ink']); },
  });
  return { print, state, ta, calls };
}

test('the preview positions the carriage independently while the printed letters stay put', () => {
  const { print, state, ta, calls } = preview();
  print('Letters', 0);
  print('Letters', .4);
  assert.equal(ta.value, 'Letters');
  assert.equal(state.caret, 7);
  assert.deepEqual(calls, [
    ['layout', 0, 0, 7], ['place', 0, 0, 0], ['ink'], ['place', 0, 0, .4],
  ]);
});

test('reversing across a newline and switching to a shorter mobile story recalculate the changed suffix', () => {
  const { print, calls, state } = preview();
  print('A line\nmore', 0);
  print('A line', .6);
  print('A word', 0);
  assert.deepEqual(calls.filter(([kind]) => kind === 'layout'), [
    ['layout', 0, 0, 11], ['layout', 6, 5, 0], ['layout', 2, 4, 4],
  ]);
  assert.equal(state.anchor, 6);
});

test('malformed text and invalid carriage positions cannot move or clear the sheet', () => {
  const { print, calls, ta } = preview();
  print('Ready', 0);
  calls.length = 0;
  for (const text of ['', null, {}, 'x'.repeat(401)]) print(text, 0);
  for (const position of [-.1, 1.01, NaN, '0']) print('Changed', position);
  assert.equal(ta.value, 'Ready');
  assert.deepEqual(calls, []);
});
