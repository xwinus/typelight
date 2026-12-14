const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const css = fs.readFileSync('site/navigation.css', 'utf8');
const layers = [...css.matchAll(/mask-image: linear-gradient\(to top, transparent, ([^;]+)\);/g)];
const fades = layers.map(([, gradient]) => {
  const stops = [...gradient.matchAll(/(black|#000[0-9a-f]{1,5}) (\d+)px/g)];
  return [[0, 0], ...stops.map(([, color, px]) => {
    const alpha = color === 'black' ? 'ff' : color.length === 5 ? color.at(-1).repeat(2) : color.slice(-2);
    return [Number(px), parseInt(alpha, 16)];
  })];
});

test('both layers ease out over at least 60px without a hard seam', () => {
  assert.equal(fades.length, 2);
  for (const stops of fades) {
    assert.ok(stops.at(-1)[0] >= 60);
    assert.equal(stops.at(-1)[1], 255);
    for (let i = 1; i < stops.length; i++) {
      const distance = stops[i][0] - stops[i - 1][0];
      const rise = stops[i][1] - stops[i - 1][1];
      assert.ok(distance > 0 && rise >= 0 && rise / distance < 7);
    }
  }
});

test('the light blur persists longer than the dark tint at the lower edge', () => {
  const [light, dark] = fades;
  assert.ok(light[1][1] / light[1][0] > dark[1][1] / dark[1][0]);
  assert.ok(dark.at(-1)[0] > light.at(-1)[0]);
});

test('no displacement filter can double the letters passing beneath the menu', () => {
  assert.doesNotMatch(css, /backdrop-filter:[^;]*(url\(|--lens)/);
  assert.doesNotMatch(fs.readFileSync('site/index.html', 'utf8'), /feDisplacementMap/);
});

const hero = fs.readFileSync('site/hero.css', 'utf8');
const cue = fs.readFileSync('site/index.html', 'utf8').match(/<a [^>]+class="explore"[^>]*>(.*?)<\/a>/s)[1];

test('the scroll cue moves down by exactly one chevron so the loop has no jump', () => {
  const rows = [...cue.matchAll(/<path d="M5 (-?\d+)/g)].map(match => Number(match[1]));
  const step = Number(hero.match(/@keyframes scroll-cue[^@]*?translateY\((\d+)px\)/)[1]);
  assert.ok(step > 0);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.slice(0, -1).map(y => y + step), rows.slice(1));
});

test('the cue still invites a visitor who pauses to read the entire introduction', () => {
  assert.match(hero, /animation: scroll-cue [^;]* infinite;/);
  assert.match(hero, /@keyframes scroll-cue\s*\{\s*\d+%, 100%/);
});

test('without animation the extra chevron is hidden and the link stays usable', () => {
  assert.match(cue, /<path [^>]*opacity="0"/);
  assert.match(hero, /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.explore path/);
  assert.doesNotMatch(hero, /\.explore\s*\{[^}]*(pointer-events: none|display: none)/);
});
