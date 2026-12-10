const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');

function chrome() {
  const elements = [], listeners = {};
  const count = { id: 'count', textContent: '999 texts', dataset: { exactCount: '999 texts · 999,999 words' } };
  const backup = { setAttribute(key, value) { this[key] = value; } };
  const drawer = { prepend(element) { this.actions = element; } };
  const desk = { append(element) { this.stamp = element; } };
  const nav = { children: [], append(element) { this.children.push(element); } };
  const hud = { children: [], querySelector: selector => selector === 'nav' ? nav : null,
    append(...children) { this.children.push(...children); } };
  const named = {};
  const document = {
    body: { appended: [], append(...children) { this.appended.push(...children); } }, documentElement: { dataset: {} },
    createElement() {
      const element = { dataset: {}, append(...children) { (this.children ||= []).push(...children); },
        getAttribute(key) { return this[key] ?? null; },
        setAttribute(key, value) { this[key] = value; } };
      elements.push(element);
      return element;
    },
    getElementById(id) {
      return { count, bBackup: backup, drawer, desk, hud }[id] || (named[id] ||= { id });
    },
  };
  const window = { typelightHost: { platform: 'darwin' },
    TypelightAccessibility: require('../editor/accessibility.js'),
    addEventListener(name, callback) { listeners[name] = callback; } };
  vm.runInNewContext(fs.readFileSync('desktop/web/chrome.js', 'utf8'), { window, document });
  const status = elements.find(element => element.className === 'desktop-status');
  return { document, status, report: detail => listeners['typelight:state']({ detail }) };
}

test('saved state keeps an accessible description beside the word count', () => {
  const ui = chrome();
  ui.report({ title: 'My text', saving: false, error: '', librarySummary: '999 texts · 999,999 words' });
  assert.equal(ui.status.role, 'img');
  assert.equal(ui.status['aria-live'], 'off');
  assert.equal(ui.document.getElementById('desk').stamp.className, 'desk-mark');
  assert.equal(ui.document.getElementById('desk').stamp['aria-hidden'], 'true');
  assert.equal(ui.status.textContent, 'Saved on this device');
  assert.equal(ui.status.dataset.error, 'false');
  assert.equal(ui.document.title, 'My text — Typelight');
  assert.equal(ui.document.getElementById('count').title, '999 texts · 999,999 words');
  assert.equal(ui.document.getElementById('drawer').actions.children[0].textContent, '999 texts · 999,999 words');
  const [, folder, kept] = ui.document.getElementById('drawer').actions.children;
  assert.equal(folder.textContent, 'Show in Finder');
  assert.equal(folder.id, 'bFolder');
  assert.match(folder['aria-label'], /folder that holds your texts/);
  assert.equal(kept.hidden, true);
  assert.equal(kept.children[0], ui.document.getElementById('bBackup'));
  assert.deepEqual(ui.document.getElementById('hud').querySelector('nav').children.map(b => b.id),
    ['bDrawer', 'bPages', 'bNew', 'bFind', 'bRead', 'bSound']);
});

test('file and lamp tools leave the toolbar but stay reachable from the menus', () => {
  const ui = chrome();
  const offToolbar = ui.document.body.appended.find(element => element.className === 'off-toolbar');
  assert.ok(offToolbar, 'The tools moved off the toolbar are kept in the page');
  assert.equal(offToolbar.hidden, true);
  assert.deepEqual(offToolbar.children.map(b => b.id), ['bOpen', 'bSave', 'bLamp', 'docName'],
    'With them the name button, which Rename Current Text… works');
});

test('no tool is both on the toolbar and kept off it', () => {
  const ui = chrome();
  const shown = ui.document.getElementById('hud').querySelector('nav').children.map(b => b.id);
  const kept = ui.document.body.appended.find(element => element.className === 'off-toolbar').children.map(b => b.id)
    .filter(id => id !== 'docName');
  assert.equal(shown.filter(id => kept.includes(id)).length, 0);
  assert.equal(new Set([...shown, ...kept]).size, 9, 'Every one of the nine tools is somewhere');
});

test('an unnamed text can show pending save status without a permanent second line', () => {
  const ui = chrome();
  ui.report({ saving: true });
  assert.equal(ui.status.dataset.saving, 'true');
  assert.equal(ui.status.textContent, 'Saving…');
  assert.equal(ui.document.title, 'Untitled — Typelight');
});

test('save errors stay explicit and clear after a successful retry', () => {
  const ui = chrome();
  ui.report({ error: 'Disk full', saving: false });
  assert.equal(ui.status.dataset.error, 'true');
  assert.equal(ui.status.title, 'Disk full');
  assert.equal(ui.status.textContent, 'Not saved — export a copy');
  ui.report({ error: '', saving: false });
  assert.equal(ui.status.dataset.error, 'false');
  assert.equal(ui.status.textContent, 'Saved on this device');
});

test('nothing is written over the paper: the name and the count are off to one side', () => {
  const ui = chrome();
  assert.equal(ui.document.body.appended.some(element => element.className === 'title-line'), false);
  const off = ui.document.body.appended.find(element => element.className === 'off-toolbar');
  assert.ok(off.hidden && off.children.some(element => element.id === 'docName'),
    'The name button stays out of sight, worked by the menu');
  assert.ok(ui.document.body.appended.includes(ui.document.getElementById('count')),
    'The count stands alone, to show a word said for a moment');
});

test('the save status is a dot on the toolbar, outside its tools', () => {
  const ui = chrome();
  const hud = ui.document.getElementById('hud');
  assert.ok(hud.children.includes(ui.status), 'The dot is in the toolbar');
  const nav = hud.querySelector('nav');
  assert.equal(nav.children.some(element => element === ui.status || element.id === 'count'), false,
    'The tools keep their grid: neither the dot nor the count is one of them');
  assert.deepEqual(nav.children.map(element => element.id), ['bDrawer', 'bPages', 'bNew', 'bFind', 'bRead', 'bSound']);
});
