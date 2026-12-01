const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const installer = path.resolve(__dirname, '../install.sh');
const ansi = /\x1b\[[0-9;]*m/g;

function run(args, environment = {}, terminal = false) {
  // Simulate only isatty; execute the actual script and all other shell checks.
  const terminalCheck = 'test() { case "$1" in -t) return 0 ;; esac; command test "$@"; }';
  const parameters = terminal
    ? ['-c', `${terminalCheck}\n${fs.readFileSync(installer, 'utf8')}`, installer, ...args]
    : [installer, ...args];
  const result = spawnSync('/bin/sh', parameters, {
    encoding: 'utf8',
    input: '',
    timeout: 10000,
    env: {
      ...process.env,
      TERM: 'xterm-256color',
      COLORTERM: '',
      NO_COLOR: '',
      LANG: 'en_US.UTF-8',
      LC_ALL: '',
      LC_CTYPE: '',
      ...environment
    }
  });
  assert.ifError(result.error);
  return result;
}

test('installer help shows the lit sheet and documents all installation options', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^ {6}Typelight$/m);
  assert.match(result.stdout, /^ {6}A typewriter for the small hours\.$/m);
  assert.match(result.stdout, /^ {2}━{37}▲━{6}$/m);
  for (const option of ['--app', '--destination', '--no-open', '--help', 'NO_COLOR=1']) {
    assert.ok(result.stdout.includes(option));
  }
  assert.equal(result.stderr, '');
});

test('the type head sits under the cell after the last typed letter', () => {
  const lines = run(['--help']).stdout.split('\n');
  const typed = lines.find(line => line.includes('small hours.'));
  const rail = lines.find(line => line.includes('▲'));
  assert.equal(rail.indexOf('▲'), typed.length);
});

test('help text fits an 80-column terminal', () => {
  const { stdout } = run(['--help'], { COLORTERM: 'truecolor' }, true);
  for (const line of stdout.replace(ansi, '').split('\n')) assert.ok(line.length <= 80, line);
});

test('redirected output stays plain even when the environment supports true color', () => {
  const result = run(['--help'], { COLORTERM: 'truecolor' });
  assert.equal(result.status, 0);
  assert.doesNotMatch(result.stdout, /\x1b|\r/);
});

test('a non-UTF-8 locale falls back to an ASCII rail', () => {
  const result = run(['--help'], { LANG: 'C' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^ {2}={37}\^={6}$/m);
  assert.doesNotMatch(result.stdout, /[^\x00-\x7f]/);
});

test('invalid arguments report a literal, readable error on stderr without success output', () => {
  const result = run(['--unknown=%s\\n']);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '\n  !  Unknown argument: --unknown=%s\\n\n\n');
  assert.doesNotMatch(result.stderr, /\x1b|Ready for your next page/);
});

test('missing option values retain their actionable error messages', () => {
  for (const option of ['--app', '--destination']) {
    const result = run([option]);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`Missing ${option}`));
    assert.equal(result.stdout, '');
  }
});

test('a true-color terminal lights the sheet with paper, ink and a brass head', () => {
  const result = run(['--help'], { COLORTERM: 'truecolor' }, true);
  assert.equal(result.status, 0);
  const backgrounds = [...result.stdout.matchAll(/48;2;(\d+);(\d+);(\d+)m/g)].map(match => match.slice(1).map(Number));
  assert.equal(backgrounds.length, 44 * 4);
  // The pool is brightest at the type head and fades towards the far edge.
  const brightness = ([red, green, blue]) => red + green + blue;
  const lit = backgrounds.reduce((best, color) => Math.max(best, brightness(color)), 0);
  assert.ok(lit >= 690, `lit paper ${lit}`);
  assert.ok(brightness(backgrounds[0]) < lit - 200);
  assert.ok(result.stdout.includes('38;2;28;23;19'));
  assert.ok(result.stdout.includes('\x1b[1;38;2;227;183;107m▲'));
  // Every painted row resets, so the paper never bleeds into the rest of the terminal.
  for (const line of result.stdout.split('\n').filter(row => row.includes('48;2;'))) {
    assert.ok(line.endsWith('\x1b[0m'));
  }
});

test('a 256-color terminal uses the palette approximation', () => {
  const { stdout } = run(['--help'], {}, true);
  assert.match(stdout, /48;5;25[0-5]m/);
  assert.doesNotMatch(stdout, /38;2;|48;2;/);
  assert.ok(stdout.includes('\x1b[1;38;5;179m▲'));
});

test('NO_COLOR and dumb terminals disable styling even with terminal output', () => {
  for (const environment of [{ NO_COLOR: '1' }, { TERM: 'dumb' }]) {
    const result = run(['--help'], environment, true);
    assert.equal(result.status, 0);
    assert.doesNotMatch(result.stdout, /\x1b/);
    assert.match(result.stdout, /^ {6}Typelight$/m);
  }
});
