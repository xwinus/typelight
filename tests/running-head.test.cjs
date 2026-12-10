const assert = require('node:assert/strict');
const test = require('node:test');
const { headFor, pencil } = require('../desktop/web/running-head.js');

test('the first page carries the name and how long the text is, the rest the name and their number', () => {
  assert.deepEqual(headFor(0, 'Letters home', 1234), { name: 'Letters home', folio: '1,234 words' });
  assert.deepEqual(headFor(0, 'Letters home', 1), { name: 'Letters home', folio: '1 word' });
  assert.deepEqual(headFor(2, 'Letters home', 1234), { name: 'Letters home', folio: '3' });
});

test('an empty text has no count yet, and a name is pencilled on one line', () => {
  assert.deepEqual(headFor(0, '  A  long\\n name ', 0), { name: 'A long\\n name', folio: '' });
  assert.deepEqual(headFor(0, 'Untitled text', NaN), { name: 'Untitled text', folio: '' });
  assert.deepEqual(headFor(0, 'Untitled text', -4), { name: 'Untitled text', folio: '' });
  assert.equal(headFor(1, null, 10).name, '', 'A missing name pencils nothing');
});

test('a sheet that is not numbered gets no head', () => {
  assert.equal(headFor(-1, 'A', 3), null);
  assert.equal(headFor(NaN, 'A', 3), null);
  assert.equal(headFor(1.5, 'A', 3), null);
  assert.equal(headFor(undefined, 'A', 3), null);
});

function sheetMock(page) {
  const children = [];
  return {
    dataset: { page: String(page) }, children,
    ownerDocument: { createElement: () => {
      const classes = new Set();
      return { textContent: '', setAttribute(key, value) { this[key] = value; },
        set className(value) { classes.clear(); classes.add(value); }, get className() { return [...classes][0]; },
        classList: { contains: name => classes.has(name), toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); } } };
    } },
    querySelector(selector) { return children.find(child => selector.endsWith('.' + child.className)) || null; },
    append(child) { children.push(child); },
  };
}

test('every sheet on the table is pencilled, and again when the name changes; stopping lets go', () => {
  const observers = [], frames = [];
  const view = {
    MutationObserver: class { constructor(callback) { this.callback = callback; observers.push(this); }
      observe(target, options) { this.target = target; this.options = options; } disconnect() { this.off = true; } },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; }, cancelAnimationFrame() {},
  };
  const sheets = [sheetMock(0), sheetMock(1)];
  const pages = { querySelectorAll: () => sheets };
  const classes = new Set();
  const nameEl = { textContent: 'Night shift', classList: { contains: name => classes.has(name) } };
  const countEl = { dataset: { words: '42' } };
  const stop = pencil(pages, nameEl, countEl, view);
  frames.shift()();
  const text = sheet => sheet.children.map(child => child.className + ':' + child.textContent);
  assert.deepEqual(text(sheets[0]), ['rh:Night shift', 'pn:42 words']);
  assert.deepEqual(text(sheets[1]), ['rh:Night shift', 'pn:2']);
  assert.equal(sheets[0].children[0]['aria-hidden'], 'true', 'The head belongs to the paper and is not read out again');
  nameEl.textContent = 'Untitled text'; classes.add('untitled');
  observers[1].callback(); frames.shift()();
  assert.deepEqual(text(sheets[1]), ['rh:Untitled text', 'pn:2']);
  assert.equal(sheets[1].children[0].classList.contains('untitled'), true);
  assert.equal(sheets[0].children.length, 2, 'Painting again reuses the notes');
  stop();
  assert.ok(observers.every(observer => observer.off));
  assert.equal(typeof pencil(null, nameEl, countEl, view), 'function', 'Without the pages there is nothing to pencil');
});
