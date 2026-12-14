const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { lineAt, planFor } = require('../site/line.js');
const { score, progressAt } = require('../site/playback.js');

test('each keystroke prints exactly one character and the bell rings eight places before the margin', () => {
  for (const compact of [false, true]) {
    const plan = planFor(compact);
    const events = score(plan);
    let last = lineAt(events[0].progress, compact).text;
    assert.equal(events.filter(e => e.sample === 'bell-01').length, 1);
    assert.equal(events.filter(e => e.sample === 'return-01').length, 1);
    for (const event of events.slice(1)) {
      if (event.sample) assert.ok(fs.existsSync('site/assets/sounds/' + event.sample + '.flac'));
      const { text } = lineAt(progressAt(events, event.at), compact);
      if (event.sample === 'bell-01') assert.equal(text.length, plan.margin - 8);
      if (/^(key|space)/.test(event.sample)) {
        assert.equal(text.length, last.length + 1);
        assert.equal(text.endsWith(' '), event.sample === 'space-01');
      }
      last = text;
    }
    assert.equal(last, plan.story);
    assert.ok(events.at(-1).at < 4);
  }
});

test('the carriage moves continuously with the recording and lands before the next key', () => {
  const events = score(planFor(false));
  const { at } = events.find(e => e.sample === 'return-01');
  const times = JSON.parse(fs.readFileSync('sounds/manifest.json')).return[0];
  const frame = offset => lineAt(progressAt(events, at + offset));
  assert.equal(frame(times.start).returning, 0);
  assert.ok(Math.abs(frame((times.start + times.thud) / 2).returning - .5) < .001);
  assert.equal(frame(times.thud).text, frame(0).text + '\n');
  assert.equal(frame(times.thud).returning, 0);
  assert.equal(progressAt(events, 60), 1);
});

test('a malformed story or invalid audio clock cannot trigger a stray keystroke', () => {
  for (const input of [null, {}, { story: 'No return' }, { ...planFor(false), landing: -1 }]) {
    assert.deepEqual(score(input), []);
  }
  assert.equal(progressAt(null, .5), 0);
  assert.equal(progressAt([], .5), 0);
  assert.equal(progressAt(score(planFor(true)), NaN), 0);
});

test('both layouts use the exact same strikes and timing for the shared MP3', () => {
  const sounds = compact => score(planFor(compact)).filter(e => e.sample)
    .map(({ at, sample, gain }) => ({ at, sample, gain }));
  assert.deepEqual(sounds(true), sounds(false));
  assert.ok(fs.statSync('site/assets/sounds/preview.mp3').size > 0);
});

function playbackFixture() {
  const label = {}, error = {}, players = [], timers = new Set(), frames = [], positions = [];
  const button = {
    querySelector: name => name === 'span' ? label : { setAttribute() {} },
    addEventListener(name, callback) { this[name] = callback; }
  };
  const document = {
    querySelector: name => name === '[data-listen]' ? button : error,
    addEventListener(name, callback) { this[name] = callback; }
  };
  class Audio {
    constructor(src) {
      this.src = src;
      this.currentTime = 0;
      this.requests = [];
      players.push(this);
    }
    play() {
      this.requests.push(this.src);
      return new Promise((resolve, reject) => {
        this.start = resolve;
        this.reject = reject;
      });
    }
    pause() { this.paused = true; }
  }
  const window = { addEventListener() {} };
  vm.runInNewContext(fs.readFileSync('site/playback.js', 'utf8'), {
    window, document, Audio, innerHeight: 900,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    setTimeout: fn => { timers.add(fn); return fn; },
    clearTimeout: fn => timers.delete(fn),
    requestAnimationFrame: fn => frames.push(fn),
  });
  const product = { getBoundingClientRect: () => ({ top: 100, height: 300 }) };
  const playback = window.typelightPlayback(product, planFor, value => positions.push(value));
  return { button, label, error, document, players, timers, playback, frames, positions };
}

test('the click starts native playback synchronously and the lamp follows the media clock', async () => {
  const { button, players, frames, positions, label, timers } = playbackFixture();
  const pending = button.click();
  const [audio] = players;
  assert.deepEqual(audio.requests, ['assets/sounds/preview.mp3']);
  assert.equal(positions.length, 0);
  audio.start();
  await pending;
  audio.currentTime = 2.4;
  frames.shift()();
  assert.equal(positions.at(-1), progressAt(score(planFor(false)), 2.4));
  audio.onended();
  assert.equal(positions.at(-1), 1);
  assert.equal(label.textContent, 'Hear it in action');
  assert.equal(timers.size, 0);
});

test('hiding the tab pauses the player and the next click starts from the beginning', async () => {
  const { button, document, players, playback, timers, error } = playbackFixture();
  for (let i = 0; i < 2; i++) {
    const pending = button.click();
    assert.equal(players[i].currentTime, 0);
    players[i].start();
    await pending;
    assert.ok(playback.active);
    players[i].currentTime = 1.5;
    document.hidden = true;
    document.visibilitychange();
    assert.ok(players[i].paused);
    assert.equal(timers.size, 0);
    assert.equal(error.textContent, '');
    document.hidden = false;
    document.visibilitychange();
    assert.ok(!playback.active);
  }
});

test('a transient network failure retries the MP3 once on the same player', async () => {
  const { button, players, playback, error } = playbackFixture();
  const pending = button.click();
  players[0].reject(Error('Network error'));
  await new Promise(setImmediate);
  assert.deepEqual(players[0].requests, ['assets/sounds/preview.mp3', 'assets/sounds/preview.mp3?retry=1']);
  players[0].start();
  await pending;
  assert.ok(playback.active);
  assert.equal(error.textContent, '');
});

test('a blocked gesture is reported without a second attempt', async () => {
  const { button, players, playback, error } = playbackFixture();
  const pending = button.click();
  players[0].reject(Object.assign(Error('Blocked'), { name: 'NotAllowedError' }));
  await pending;
  assert.equal(players[0].requests.length, 1);
  assert.ok(!playback.active);
  assert.match(error.textContent, /Audio unavailable/);
});

test('a stalled start times out and its late rejection cannot stop the next playback', async () => {
  const { button, label, error, players, timers, playback } = playbackFixture();
  const first = button.click();
  [...timers][0]();
  assert.ok(players[0].paused);
  assert.equal(label.textContent, 'Hear it in action');
  assert.match(error.textContent, /Audio unavailable/);
  const second = button.click();
  players[1].start();
  await second;
  players[0].reject(Error('Interrupted'));
  await first;
  assert.ok(playback.active);
  assert.equal(error.textContent, '');
});

test('a frozen clock or media error resets playback even when no ended event arrives', async () => {
  for (const fail of ['timeout', 'error']) {
    const { button, error, players, timers, playback } = playbackFixture();
    const pending = button.click();
    players[0].start();
    await pending;
    if (fail === 'timeout') [...timers][0]();
    else players[0].onerror();
    assert.ok(!playback.active);
    assert.ok(players[0].paused);
    assert.match(error.textContent, /Audio unavailable/);
  }
});
