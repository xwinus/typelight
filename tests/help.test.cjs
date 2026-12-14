'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { keyCaps, groups, content } = require('../editor/help.js');

test('shortcuts print as the platform prints them, in its modifier order', () => {
  assert.deepEqual(keyCaps('mod+shift+F', { mac: true }), { caps: ['⇧', '⌘', 'F'], spoken: 'Shift Command F' });
  assert.deepEqual(keyCaps('ctrl+alt+shift+mod+Z', { mac: true }).caps, ['⌃', '⌥', '⇧', '⌘', 'Z']);
  assert.deepEqual(keyCaps('mod+shift+F'), { caps: ['Ctrl', 'Shift', 'F'], spoken: 'Control Shift F' });
  assert.deepEqual(keyCaps('alt+Letter').caps, ['Alt', 'A–Z']);
});

test('named keys differ by platform where their keyboards differ', () => {
  assert.deepEqual(keyCaps('Enter', { mac: true }).caps, ['Return']);
  assert.deepEqual(keyCaps('Enter').caps, ['Enter']);
  assert.deepEqual(keyCaps('PageUpDown').caps, ['PgUp / PgDn']);
  assert.deepEqual(keyCaps('F12').caps, ['F12']);
  assert.deepEqual(keyCaps(' mod + Bracket ', { mac: true }).caps, ['⌘', ']']);
});

test('unknown keys, modifiers, and empty shortcuts fail instead of printing nonsense', () => {
  for (const spec of ['', '   ', undefined, null, 42]) assert.throws(() => keyCaps(spec), /at least one key/);
  assert.throws(() => keyCaps('hyper+Z'), /Unknown modifier: hyper/);
  assert.throws(() => keyCaps('mod+Spacebar'), /Unknown key: Spacebar/);
  assert.throws(() => keyCaps('mod+z'), /Unknown key: z/);
});

test('every listed shortcut renders on every platform, and desktop-only keys stay on the desktop', () => {
  for (const desktop of [true, false]) {
    for (const mac of [true, false]) {
      for (const group of groups({ desktop, mac })) {
        assert.ok(group.items.length > 0, group.title);
        for (const [, specs] of group.items) for (const spec of specs) keyCaps(spec, { mac });
      }
      const html = content({ desktop, mac });
      assert.equal(/Settings<\/dt>/.test(html), desktop, 'Only the desktop menu has a Settings shortcut');
      assert.equal(html.includes('Copy the entire text'), desktop);
    }
  }
});

test('help says where texts are kept for the browser, the desktop, and the demo', () => {
  assert.match(content(), /in this browser only/);
  assert.match(content({ desktop: true }), /file in your texts folder/);
  assert.match(content({ demo: true }), /draft is saved as you write, in this browser only/);
  assert.doesNotMatch(content(), /<input|<output/, 'Help holds no settings');
});
