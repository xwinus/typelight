const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { offerFor, returningWriter } = require('../editor/demo.js');
const { sheetCount } = require('../site/stories.js');
const { publicEditor } = require('../tools/build-public.cjs');

const editor = fs.readFileSync('index.html', 'utf8');
const site = fs.readFileSync('site/index.html', 'utf8');

test('the first sheet gives way to three more as the desktop drawer comes into view', () => {
  assert.deepEqual([750, 640, 590, 530].map(top => sheetCount(top, 400, 800, false)), [1, 2, 3, 4]);
  assert.equal(sheetCount(-1, 400, 320, false), 4);
});

test('reduced motion presents the complete drawer immediately', () => {
  assert.equal(sheetCount(790, 400, 800, true), 4);
});

test('missing or invalid drawer measurements leave every example accessible', () => {
  for (const height of [0, -100, undefined, NaN]) assert.equal(sheetCount(800, height, 800, false), 4);
});

test('the second draft offer explains the limit and provides a way back', () => {
  const offer = offerFor('new');
  assert.match(offer.detail, /one personal draft/);
  assert.match(offer.detail, /own file/);
  assert.equal(offer.back, 'Continue this draft');
});

test('the file and version offers explain different features without promising a live sale', () => {
  assert.match(offerFor('open').detail, /paste text/);
  assert.match(offerFor('history').detail, /separate copy/);
  assert.equal(offerFor('history').back, 'Back to settings');
  for (const kind of ['new', 'open', 'history']) assert.doesNotMatch(offerFor(kind).detail, /buy now|purchase/i);
});

test('invalid actions cannot trigger a desktop offer', () => {
  for (const action of [null, {}, '__proto__', 'save', 'export']) assert.equal(offerFor(action), null);
});

function visits(initial) {
  let value = initial;
  return { getItem: () => value, setItem(key, next) { value = next; } };
}

test('returning visitors see the extra drawer hint from the third separate visit', () => {
  const storage = visits();
  assert.equal(returningWriter(storage, 0), false);
  assert.equal(returningWriter(storage, 3600000), false);
  assert.equal(returningWriter(storage, 7200000), true);
  const old = storage.getItem();
  assert.equal(returningWriter(storage, 10800000), true);
  assert.equal(storage.getItem(), old);
});

test('reloading a page repeatedly cannot immediately trigger returning visitor copy', () => {
  const storage = visits();
  for (let i = 0; i < 10; i++) assert.equal(returningWriter(storage, i * 10000), false);
  assert.equal(JSON.parse(storage.getItem()).count, 1);
});

test('storage errors and broken visit counts do not interrupt a demo', () => {
  assert.equal(returningWriter({ getItem() { throw Error('Disabled'); } }), false);
  assert.equal(returningWriter({ getItem() {}, setItem() { throw Error('Full'); } }), false);
  for (const value of ['{', '{"count":99,"at":0}', '{"count":3,"at":-1e99}']) {
    assert.equal(returningWriter(visits(value), 0), false);
  }
});

test('the public entry point opts into demo mode without changing the local editor', () => {
  assert.match(publicEditor(editor), /<html lang="en" data-public-demo>/);
  assert.doesNotMatch(editor, /<html lang="en" data-public-demo>/);
  assert.doesNotMatch(publicEditor(editor), /rel="manifest"/);
});

test('an unrecognised editor template stops the public build', () => {
  for (const source of ['', '<html lang="en">', editor.replace('data-public-demo', 'missing')]) {
    assert.throws(() => publicEditor(source), /public demo/);
  }
});

test('desktop leads the comparison and closing section while the demo remains accessible', () => {
  assert.match(site, /class="offer beta" id="desktop"[\s\S]+class="offer browser"/);
  assert.match(site, /class="last"[\s\S]+class="button primary" href="#desktop"[\s\S]+data-demo/);
  assert.match(site, /One draft · No sign-up/);
  assert.match(site, /Planned one-time beta price/);
});
