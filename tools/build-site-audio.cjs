// Run with Node and FFmpeg after changing the preview score or its source recordings.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { score } = require('../site/playback.js');
const { planFor } = require('../site/line.js');

const root = path.resolve(__dirname, '..');
const rate = 48000;
const pcm = ['-ar', String(rate), '-ac', '2', '-f', 'f32le'];
const samples = new Map();

function recording(name) {
  if (!samples.has(name)) {
    const data = execFileSync('ffmpeg', ['-v', 'error', '-i', 'site/assets/sounds/' + name + '.flac',
      ...pcm, '-'], { cwd: root });
    samples.set(name, new Float32Array(data.buffer, data.byteOffset, data.length / 4));
  }
  return samples.get(name);
}

const strikes = score(planFor(false)).filter(event => event.sample).map(({ at, sample, gain }) => ({
  offset: Math.round(at * rate) * 2, data: recording(sample), gain: gain * .9,
}));
const mix = new Float32Array(Math.max(...strikes.map(({ offset, data }) => offset + data.length)));
for (const { offset, data, gain } of strikes) {
  for (let i = 0; i < data.length; i++) mix[offset + i] += data[i] * gain;
}
if (mix.some(value => Math.abs(value) >= 1)) throw Error('Preview audio clips');

execFileSync('ffmpeg', ['-v', 'error', '-y', ...pcm, '-i', '-', '-c:a', 'libmp3lame',
  '-b:a', '192k', 'site/assets/sounds/preview.mp3'], { cwd: root, input: mix });
