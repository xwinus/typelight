const assert = require('node:assert/strict');
const test = require('node:test');
const { lampSpot, lampCentre, follow } = require('../desktop/web/lamp-light.js');

test('the light falls on the toolbar where the lamp stands', () => {
  assert.equal(lampSpot(500, 400, 400), 25);
  assert.equal(lampSpot(600, 400, 400), 50);
  assert.equal(lampSpot(800, 400, 400), 100);
});

test('past either end the light slides off the edge but never jumps to the other side', () => {
  assert.equal(lampSpot(0, 400, 400), -25);
  assert.equal(lampSpot(5000, 400, 400), 125);
  assert.equal(lampSpot(350, 400, 400), -12.5);
});

test('an unmeasured toolbar or lamp leaves the light where it was', () => {
  assert.equal(lampSpot(500, 400, 0), null);
  assert.equal(lampSpot(null, 400, 400), null);
  assert.equal(lampSpot(NaN, 400, 400), null);
  assert.equal(lampSpot(500, undefined, 400), null);
});

test('the lamp is measured where it is going, at the middle of the caret', () => {
  const head = { style: { transform: 'translate3d(212.5px,300px,0)' },
    parentElement: { getBoundingClientRect: () => ({ left: 10 }) },
    querySelector: () => ({ offsetWidth: 12 }) };
  assert.equal(lampCentre(head), 228.5);
  head.style.transform = '';
  assert.equal(lampCentre(head), null, 'A lamp not yet placed has no position');
});

test('following the lamp sets the toolbar\'s light, and stops cleanly', () => {
  let observed, disconnected = false, frames = [];
  const view = {
    MutationObserver: class { constructor(callback) { observed = callback; } observe() {} disconnect() { disconnected = true; } },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
    cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {},
  };
  const values = {};
  const head = { style: { transform: 'translate3d(590px,0px,0)' },
    parentElement: { getBoundingClientRect: () => ({ left: 0 }) }, querySelector: () => ({ offsetWidth: 20 }) };
  const hud = { getBoundingClientRect: () => ({ left: 400, width: 400 }),
    style: { setProperty(name, value) { values[name] = value; } } };
  const stop = follow(head, hud, view);
  frames.shift()();
  assert.equal(values['--lamp-x'], '50%');
  head.style.transform = 'translate3d(390px,0px,0)';
  observed(); frames.shift()();
  assert.equal(values['--lamp-x'], '0%');
  stop();
  assert.equal(disconnected, true);
  assert.equal(typeof follow(null, hud, view), 'function', 'Without a lamp there is nothing to follow');
});
