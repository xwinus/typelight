const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { transfer, firstKey, excerpt } = require('../site/site.js');
const { samples, drawerText } = require('../site/stories.js');
const { lightAt, cameraAt } = require('../site/light.js');
const demo = require('../editor/demo.js');

function storage(initial = null) {
  return {
    value: initial,
    getItem(key) { assert.equal(key, demo.DRAFT_KEY); return this.value; },
    setItem(key, value) { assert.equal(key, demo.DRAFT_KEY); this.value = value; },
  };
}

test('continue opens a personal demo draft at the end of the visitor’s own Unicode text', () => {
  const store = storage();
  const text = 'Příběh\n🌒';
  assert.equal(transfer(store, demo, text).status, 'open');
  const draft = demo.readDraft(store);
  assert.equal(draft.text, text);
  assert.equal(draft.position.caret, text.length);
  assert.equal(transfer(store, demo, text).status, 'open');
  assert.equal(demo.readDraft(store).text, text);
});

test('appending requires confirmation of the latest saved draft, even after a concurrent edit', () => {
  const store = storage(JSON.stringify({ v: 1, text: 'A', title: 'Notes' }));
  const prompt = transfer(store, demo, 'B');
  assert.equal(prompt.status, 'confirm');
  assert.equal(demo.readDraft(store).text, 'A');
  store.value = JSON.stringify({ v: 1, text: 'C', title: 'Notes' });
  assert.equal(transfer(store, demo, 'B', prompt.current).status, 'confirm');
  assert.equal(demo.readDraft(store).text, 'C');
  assert.equal(transfer(store, demo, 'B', store.value).status, 'open');
  assert.equal(demo.readDraft(store).text, 'C\n\nB');
  assert.equal(demo.readDraft(store).title, 'Notes');
});

test('a damaged or unavailable draft blocks navigation and cannot be overwritten', () => {
  for (const raw of ['{', 'null', '{"text":"legacy"}', '{"v":1,"text":4}']) {
    const store = storage(raw);
    assert.equal(transfer(store, demo, 'My new text').status, 'blocked');
    assert.equal(store.value, raw);
  }
  assert.equal(transfer({ getItem() { throw Error('unavailable'); } }, demo, 'x').status, 'blocked');
  assert.equal(transfer({ ...storage(), setItem() { throw Error('quota'); } }, demo, 'x').status, 'blocked');
  assert.equal(transfer({}, demo, '').status, 'open');
});

test('an unmodified letter or number can start the sheet', () => {
  for (const key of ['A', 'ž', '新', '1']) assert.ok(firstKey({ key }));
});
test('Space, Enter and navigation keys keep their browser meanings', () => {
  for (const key of [' ', 'Enter', 'Tab', 'ArrowDown', 'Escape']) assert.equal(firstKey({ key }), false);
});
test('shortcuts, dead keys, composition and malformed keys stay out of the editor', () => {
  for (const item of [{ key: 'a', metaKey: true }, { key: 's', ctrlKey: true }, { key: 'a', isComposing: true },
    { key: 'Dead' }, { key: null }]) assert.equal(firstKey(item), false);
});

test('the drawer shows the opening sentence of each draft even before scripts load', () => {
  const html = fs.readFileSync('site/index.html', 'utf8');
  const previews = [...html.matchAll(/class="draft">([^<]+)</g)].map(match => match[1]);
  assert.deepEqual(previews, samples.map(([, text]) => drawerText(text, false)));
  assert.equal(previews.at(-1), 'Do you remember that little blue house?');
  for (const [, text] of samples) assert.equal(drawerText(text, true), text);
});

test('a poem retains its line breaks when opened and its first verse when closed', () => {
  const poem = 'První řádek\r\nDruhý řádek';
  assert.equal(drawerText(poem, false), 'První řádek');
  assert.equal(drawerText(poem, true), poem);
});

test('invalid drawer copy is never printed as an object or undefined', () => {
  for (const value of [undefined, null, {}, 5]) {
    assert.equal(drawerText(value, false), '');
    assert.equal(drawerText(value, true), '');
  }
});

test('the lamp follows a smooth path between chapters', () => {
  assert.equal(lightAt([[0, .25], [100, .75]], 50), .5);
});
test('the lamp rests at either end without overshooting', () => {
  const stops = [[0, .2], [100, .7]];
  assert.equal(lightAt(stops, -50), .2);
  assert.equal(lightAt(stops, 500), .7);
});
test('an unmeasured page uses a centred light', () => {
  assert.equal(lightAt([], 4), .5);
  assert.equal(lightAt([[0, .2]], NaN), .5);
});

test('the camera approaches the carriage gradually as the visitor explores', () => {
  const shot = cameraAt(.5, false, 1440);
  assert.equal(shot.reveal, .5);
  assert.ok(shot.zoom > 1 && shot.zoom < cameraAt(1, false, 1440).zoom);
  assert.ok(shot.x < 0 && shot.y < 0);
});

test('motion preferences and narrow screens keep the paper still', () => {
  const still = cameraAt(0, false, 1440);
  assert.deepEqual(cameraAt(1, true, 1440), still);
  assert.deepEqual(cameraAt(1, false, 900), still);
  assert.deepEqual(cameraAt(7, false, 1440), cameraAt(1, false, 1440));
});

test('an invalid camera measurement cannot send the editor offscreen', () => {
  const still = { reveal: 0, zoom: 1, x: 0, y: 0 };
  for (const [t, width] of [[NaN, 1440], [1, Infinity], [undefined, 1920]]) {
    assert.deepEqual(cameraAt(t, false, width), still);
  }
});

test('the closing sheet shows a compact excerpt without changing the original', () => {
  assert.equal(excerpt('  The train\n   left at dawn.  '), 'The train left at dawn.');
  assert.equal(excerpt('a'.repeat(100)), 'a'.repeat(100));
});
test('a long excerpt leaves the last Unicode character intact', () => {
  const prefix = 'a'.repeat(99) + '🌒';
  assert.equal(excerpt(prefix + 'B'), prefix + '…');
});
test('invalid or empty excerpts leave the generic closing message in place', () => {
  for (const value of [null, 1, {}, '  ', undefined]) assert.equal(excerpt(value), '');
});

test('the preview inherits the paper geometry, type size and rail from the editor', () => {
  const css = fs.readFileSync('editor/showcase.css', 'utf8');
  const app = fs.readFileSync('index.html', 'utf8');
  assert.doesNotMatch(css, /--fs\s*:|font-size\s*:|\.rail\b|\.block\b/);
  const measure = app.slice(app.indexOf('function measure()'), app.indexOf('  spread.size();', app.indexOf('function measure()')));
  assert.doesNotMatch(measure, /SHOWCASE/);
  assert.doesNotMatch(app, /TOP_ROWS\s*=\s*SHOWCASE/);
});

test('the desk and navigation use the original monogram even if the WebGL light is unavailable', () => {
  const mark = fs.readFileSync('editor/desk-mark.css', 'utf8');
  assert.match(mark, /mask: url\('\.\.\/logo-mark\.svg'\)/);
  assert.match(fs.readFileSync('site/site.css', 'utf8'), /\.\.\/logo-mark\.svg/);
  const shell = fs.readFileSync('sw.js', 'utf8');
  for (const asset of ['logo-mark.svg', 'editor/desk-mark.css']) {
    assert.ok(fs.existsSync(asset) && shell.includes("'" + asset + "'"));
  }
});

test('a missing editor frame leaves a sentence instead of a large printed wordmark', () => {
  const html = fs.readFileSync('site/index.html', 'utf8');
  assert.match(html, /<h1 [^>]*data-headline>Typelight is a digital typewriter for your first draft\.\s+Hear the keys\. Follow the light\. Write without distractions\./);
  assert.doesNotMatch(fs.readFileSync('editor/showcase.css', 'utf8'), /content:\s*["']Typelight/);
});
