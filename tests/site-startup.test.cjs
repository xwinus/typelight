const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { renderEnding } = require('../site/site.js');
const { versionAssets } = require('../tools/version-site.cjs');

function page(...selectors) {
  const elements = new Map(selectors.map(selector => [selector, {}]));
  const actions = [{}, {}];
  return {
    actions,
    querySelector: selector => elements.get(selector) ?? null,
    querySelectorAll: () => actions,
  };
}

test('the closing sheet displays a preview and clears it when the draft is empty', () => {
  const doc = page('.last .label', '.last blockquote', '.last h2', '.intro .fine');
  const quote = doc.querySelector('.last blockquote');
  renderEnding(doc, 'First line.\nSecond line.', 'Continue writing online');
  assert.equal(quote.textContent, 'First line. Second line.');
  assert.equal(quote.hidden, false);
  renderEnding(doc, '', 'Try the free demo');
  assert.equal(quote.textContent, '');
  assert.equal(quote.hidden, true);
  assert.equal(doc.querySelector('.last .label').textContent, 'Typelight Desktop');
});

test('a missing closing label cannot interrupt the other updates on load or pageshow', () => {
  const doc = page('.last blockquote', '.last h2', '.intro .fine');
  for (let i = 0; i < 2; i++) renderEnding(doc, '', 'Resume your draft');
  assert.equal(doc.querySelector('.intro .fine').textContent, 'Saved in this browser');
  assert.ok(doc.actions.every(action => action.textContent === 'Resume your draft'));
});

test('the demo links still work without the closing section or intro note', () => {
  const doc = page();
  renderEnding(doc, 'Some text', 'Continue writing online');
  assert.ok(doc.actions.every(action => action.textContent === 'Continue writing online'));
});

test('the deployed page uses current versions of its local styles and scripts', () => {
  const html = fs.readFileSync('site/index.html', 'utf8');
  assert.match(html, /src="site\.js\?v=[0-9a-f]{12}"/);
  assert.equal(versionAssets(html), html, 'Refresh the site URLs with node tools/version-site.cjs');
});

test('stale URLs are replaced once without changing shared editor or external assets', () => {
  const shared = '<script src="../editor/demo.js?v=19"></script><link href="https://example.com/a.css">';
  const html = '<script src="site.js?v=old"></script><link href="hero.css">' + shared;
  const result = versionAssets(html);
  assert.match(result, /site\.js\?v=[0-9a-f]{12}/);
  assert.match(result, /hero\.css\?v=[0-9a-f]{12}/);
  assert.ok(result.endsWith(shared));
  assert.equal(versionAssets(result), result);
});

test('a broken local script reference fails the version check', () => {
  assert.throws(() => versionAssets('<script src="missing-script.js"></script>'), { code: 'ENOENT' });
});
