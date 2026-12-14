const test = require('node:test');
const assert = require('node:assert/strict');
const { disclosure } = require('../site/product.js');

function question({ reduced = false, fail = false } = {}) {
  const summary = new EventTarget();
  const animations = [];
  const answer = {
    inert: false,
    getBoundingClientRect: () => ({ height: 118.5 }),
    animate(frames) {
      if (fail) throw Error('Animation unavailable');
      const effect = {
        frames, reversed: false,
        reverse() { this.reversed = !this.reversed; },
        cancel() { this.oncancel?.(); },
      };
      animations.push(effect);
      return effect;
    },
  };
  const details = {
    open: false,
    querySelector: selector => selector === 'summary' ? summary : answer,
  };
  const show = disclosure(details, { matches: reduced });
  function click() {
    const native = summary.dispatchEvent(new Event('click', { cancelable: true }));
    if (native) details.open = !details.open;
    return native;
  }
  return { details, answer, animations, click, show };
}

test('FAQ uses the measured height and keeps the answer visible until closing finishes', () => {
  const { click, details, answer, animations } = question();
  click();
  assert.equal(details.open, true);
  assert.deepEqual(animations[0].frames.map(frame => frame.height), ['0px', '118.5px']);
  animations[0].onfinish();
  click();
  assert.deepEqual(animations[1].frames.map(frame => frame.height), ['118.5px', '0px']);
  assert.ok(details.open && answer.inert);
  animations[1].onfinish();
  assert.ok(!details.open && !answer.inert);
});

test('rapid clicks and a footer link reverse the current transition without restarting it', () => {
  const { click, details, animations, show } = question();
  click();
  click();
  assert.ok(animations[0].reversed);
  show(true);
  show(true);
  assert.equal(animations.length, 1);
  assert.equal(animations[0].reversed, false);
  animations[0].onfinish();
  assert.ok(details.open);
});

test('reduced motion keeps native toggles and direct links immediate', () => {
  const { click, show, details, animations } = question({ reduced: true });
  assert.equal(click(), true);
  assert.ok(details.open);
  click();
  assert.ok(!details.open);
  show(true);
  assert.ok(details.open);
  assert.equal(animations.length, 0);
});

test('failed or cancelled animations still leave a usable disclosure', () => {
  const failed = question({ fail: true });
  failed.click();
  assert.ok(failed.details.open && !failed.answer.inert);
  failed.click();
  assert.ok(!failed.details.open && !failed.answer.inert);

  const cancelled = question();
  cancelled.click();
  cancelled.animations[0].cancel();
  assert.ok(cancelled.details.open);
  cancelled.click();
  cancelled.animations[1].cancel();
  assert.ok(!cancelled.details.open && !cancelled.answer.inert);
});
