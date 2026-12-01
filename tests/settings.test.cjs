'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { folderLabel, content, LAMP_LEVELS } = require('../editor/settings.js');

test('the texts folder is shown from the home folder, its last parts kept whole', () => {
  assert.equal(folderLabel('/Users/ada/Documents/Typelight', '/Users/ada'), '~/Documents/Typelight');
  assert.equal(folderLabel('/Volumes/Disk/Work/Writing/Drafts/Typelight', '/Users/ada'), '…/Writing/Drafts/Typelight');
  assert.equal(folderLabel('C:\\Users\\ada\\Documents\\Typelight', 'C:\\Users\\ada'), '~\\Documents\\Typelight');
});

test('a folder beside the home folder, or with a trailing separator, is not mistaken for it', () => {
  assert.equal(folderLabel('/Users/adam/Texts', '/Users/ada'), '/Users/adam/Texts');
  assert.equal(folderLabel('/Users/ada/Texts/', '/Users/ada'), '~/Texts');
  assert.equal(folderLabel('/', ''), '/');
});

test('a missing folder gives nothing to show rather than a broken path', () => {
  for (const folder of [undefined, null, '', '   ', 42, {}]) assert.equal(folderLabel(folder, '/Users/ada'), '');
});

test('settings hold every option, with the controls for where texts are kept per platform', () => {
  const web = content(), desk = content({ desktop: true, platform: 'darwin' }), demo = content({ demo: true });
  for (const html of [web, desk, demo]) {
    for (const id of ['readingMode', 'zoomIn', 'zoomOut', 'zoomReset', 'writingSoundEnabled', 'writingVolume']) {
      assert.match(html, new RegExp(`id="${id}"`), id);
    }
    assert.equal(html.match(/name="settingsLamp"/g).length, LAMP_LEVELS.length);
  }
  assert.match(web, /id="settingsBackup"/); assert.doesNotMatch(web, /settingsChooseFolder/);
  assert.match(desk, /id="settingsChooseFolder"/); assert.match(desk, />Show in Finder</);
  assert.match(content({ desktop: true, platform: 'win32' }), />Show in Explorer</);
  assert.doesNotMatch(demo, /settingsBackup|settingsChooseFolder/);
  assert.match(desk, /Interface size/); assert.match(web, /Text size/);
});
