const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { firstLine, demoAction, milestones, previewGuard } = require('../site/site.js');
const { launchMail } = require('../site/product.js');
const { viewFor } = require('../site/workbench.js');
const demo = require('../editor/demo.js');

test('an empty preview can offer a first sentence without repeating the previous one', () => {
  const opening = firstLine('', null, () => 0);
  assert.match(opening, /\.$/);
  assert.notEqual(firstLine('', opening, () => 0), opening);
});

test('a whitespace-only draft belongs to its writer too', () => {
  for (const value of [' ', '\n', 'Řeka']) assert.equal(firstLine(value), null);
});

test('a missing sheet never gets an opening, and invalid random values fall back to a real sentence', () => {
  assert.equal(firstLine(undefined), null);
  assert.equal(firstLine('', null, () => NaN), firstLine('', null, () => 0));
});

test('each editor choice has a corresponding screenshot on the site', () => {
  const html = fs.readFileSync('site/index.html', 'utf8');
  const choices = [...html.matchAll(/data-view="(\w+)"/g)].map(match => match[1]);
  assert.deepEqual(choices, ['undo', 'find', 'pages', 'reading']);
  const images = [...html.matchAll(/<img src="assets\/img\/(\w+)\.jpg"/g)].map(match => match[1]);
  assert.deepEqual(images, choices.slice(1));
  assert.ok(html.includes('href="assets/img/app-writing.webp"'));
  for (const name of choices) {
    assert.equal(viewFor(name), name);
    const image = name === 'undo' ? 'app-writing.webp' : name + '.jpg';
    assert.ok(fs.existsSync('site/assets/img/' + image));
  }
});

test('undo is the default editor scene', () => {
  for (const choice of [undefined, '', 'other']) assert.equal(viewFor(choice), 'undo');
});

test('prototype names and objects cannot select an editor scene', () => {
  for (const choice of ['toString', '__proto__', ['reading']]) assert.equal(viewFor(choice), 'undo');
});

const page = 'https://example.org/app/site/?source=private#question';

test('a configured recipient gets a prefilled beta request without the visitor URL', () => {
  const mail = launchMail('beta+launch@example.org', page);
  const url = new URL(mail.href);
  assert.equal(url.pathname, 'beta+launch@example.org');
  assert.match(url.searchParams.get('body'), /email me.*desktop beta/);
  assert.doesNotMatch(mail.href, /private|question/);
  assert.match(mail.note, /Send the prepared email/);
});

test('no recipient offers a link for later without promising a notification', () => {
  const mail = launchMail('', page);
  const url = new URL(mail.href);
  assert.equal(url.protocol, 'mailto:');
  assert.equal(url.pathname, '');
  assert.equal(mail.label, 'Email the link');
  assert.ok(url.searchParams.get('body').endsWith('https://example.org/app/site/#desktop'));
  assert.doesNotMatch(mail.href, /private|question/);
});

test('a malformed recipient cannot add new headers or recipients', () => {
  for (const recipient of ['a@example.org?bcc=b@example.org', 'a@example.org\r\ncc:b@example.org', null]) {
    assert.deepEqual(launchMail(recipient, page), launchMail('', page));
  }
});

const saved = { getItem: () => JSON.stringify({ text: 'Private draft' }) };

test('returning visitors can resume a draft without revealing its contents', () => {
  assert.equal(demoAction('', saved, demo), 'Resume your draft');
  assert.equal(demoAction('', { getItem: () => null }, demo), 'Try the free demo');
});

test('new preview words take precedence over a previously saved draft', () => {
  assert.equal(demoAction('A', saved, demo), 'Continue writing online');
  assert.equal(demoAction(' ', saved, demo), 'Continue writing online');
});

test('unavailable storage still offers the free demo', () => {
  assert.equal(demoAction('', { getItem() { throw Error('disabled'); } }, demo), 'Try the free demo');
});

test('milestones provide local names without passing on extra arguments', () => {
  const seen = [];
  const mark = milestones((...args) => seen.push(args));
  mark('visit');
  mark('first-input', 'My words');
  assert.deepEqual(seen, [['visit'], ['first-input']]);
});

test('only the first occurrence of a milestone counts on the page', () => {
  const seen = [];
  const mark = milestones(name => seen.push(name));
  mark('desktop');
  mark('desktop');
  mark('email-link');
  assert.deepEqual(seen, ['desktop', 'email-link']);
});

test('unknown or malformed milestones never escape the allowlist', () => {
  const mark = milestones(() => assert.fail('Unexpected signal'));
  mark('user@example.org');
  mark({ name: 'visit' });
  mark(null);
});

function previewWindow(initial, hasCopy = () => false) {
  const view = new EventTarget();
  let text = initial;
  const protect = previewGuard(view, () => text, hasCopy);
  const leaving = () => view.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  return { protect, leaving, edit(value) { text = value; } };
}

test('unsaved preview text requests confirmation until the transfer succeeds', () => {
  const preview = previewWindow('First line.');
  preview.protect(true);
  preview.protect(true);
  assert.equal(preview.leaving(), false);
  preview.protect(false);
  assert.equal(preview.leaving(), true);
});

test('the guard checks the current preview and lets empty or already saved text leave', () => {
  const preview = previewWindow('Saved.', value => value === 'Saved.');
  preview.protect(true);
  assert.equal(preview.leaving(), true);
  preview.edit('Saved. More.');
  assert.equal(preview.leaving(), false);
  preview.edit('');
  assert.equal(preview.leaving(), true);
});

test('unreadable draft storage must not silence an unsaved preview warning', () => {
  const storage = { getItem() { throw Error('disabled'); } };
  const preview = previewWindow('My words', value => demo.readDraft(storage).text === value);
  preview.protect(true);
  assert.equal(preview.leaving(), false);
});
