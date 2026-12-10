const assert = require('node:assert/strict');

async function checkToolbarStability(window, command) {
  const evaluate = source => window.webContents.executeJavaScript(source, true);
  const bounds = () => evaluate(`(() => {
    const box = element => {
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return Object.fromEntries(['hud', 'bDrawer', 'bPages', 'bNew', 'bFind', 'bRead', 'bSound']
      .map(id => [id, box(document.getElementById(id))]));
  })()`);
  const baseline = await bounds();
  const counts = await evaluate(`(() => {
    const text = document.getElementById('ta').value;
    const pile = JSON.parse(window.typelightDesktop.get('typelight.drawer') || '{"pile":[]}').pile;
    const words = text => (text.match(/\\S+/g) || []).length;
    return { words: words(text), texts: pile.length + (text.trim() ? 1 : 0),
      libraryWords: pile.reduce((total, sheet) => total + words(sheet.text), words(text)) };
  })()`);
  const editorCount = await evaluate('document.getElementById("count").textContent');
  assert.equal(editorCount, counts.words + (counts.words === 1 ? ' word' : ' words'));
  // Texts | find | the room; opening, exporting, and the lamp are in the menus and Settings.
  const tools = ['bDrawer', 'bPages', 'bNew', 'bFind', 'bRead', 'bSound'];
  const visibleTools = () => evaluate(`Array.from(document.querySelectorAll('#hud nav button'))
    .filter(b => !b.hidden).sort((a,b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map(b => b.id)`);
  assert.deepEqual(await visibleTools(), tools, 'Every primary action has a visible icon, with no reserved holes');
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#hud nav button'), b => b.id)"), tools,
    'Keyboard and accessibility order must match the visual order');
  const steps = tools.slice(1).map((id, i) => baseline[id].x - baseline[tools[i]].x);
  assert.deepEqual(steps, [39, 39, 53, 53, 39], 'Icons are evenly spaced within groups, with a hairline between groups');
  // Nothing is written over the paper: no title line. The save status is a dot on the drawer's
  // tool, outside the tools' grid; the name button is out of sight, worked by the menu.
  const chrome = await evaluate(`(() => {
    const hud = document.getElementById('hud'), dot = hud.querySelector(':scope > .desktop-status');
    const drawer = document.getElementById('bDrawer').getBoundingClientRect(), r = dot?.getBoundingClientRect();
    return { titleLine: Boolean(document.querySelector('.title-line')), dot: Boolean(dot),
      onDrawer: Boolean(r) && r.left > drawer.left + drawer.width / 2 && r.right < drawer.right + 2 &&
        r.top >= drawer.top - 2 && r.bottom < drawer.top + drawer.height / 2,
      dotShown: dot ? (() => {   // (saved, read at once and unanimated: real saves come and go)
        dot.style.transition = 'none';
        window.dispatchEvent(new CustomEvent('typelight:state', { detail: { error: '', saving: false } }));
        const shown = Number(getComputedStyle(dot).opacity);
        dot.style.transition = '';
        return shown;
      })() : -1,
      nameShown: document.getElementById('docName').offsetParent !== null,
      countInHud: hud.contains(document.getElementById('count')) };
  })()`);
  assert.equal(chrome.titleLine, false, 'There is no title over the paper');
  assert.equal(chrome.dot && chrome.onDrawer, true, 'The save dot sits on the drawer tool\'s upper corner');
  assert.equal(chrome.dotShown, 0, 'A saved text shows no dot');
  assert.equal(chrome.nameShown, false, 'The name button is out of sight');
  assert.equal(chrome.countInHud, false, 'The toolbar keeps no count of its own');
  // The name and the length are pencilled at the top of the first sheet, above the text.
  const head = await evaluate(`(() => {
    const sheet = document.querySelector('#pages > .sheet[data-page="0"]');
    const rh = sheet.querySelector('.rh'), pn = sheet.querySelector('.pn');
    const s = sheet.getBoundingClientRect(), a = rh.getBoundingClientRect(), b = pn.getBoundingClientRect();
    const line = document.querySelector('#lines .ln')?.getBoundingClientRect();
    return { name: rh.textContent, folio: pn.textContent, docName: document.getElementById('docName').textContent,
      hidden: rh.getAttribute('aria-hidden') === 'true' && pn.getAttribute('aria-hidden') === 'true',
      inside: a.left > s.left && b.right < s.right && a.top > s.top,
      apart: a.right < b.left, aboveText: !line || Math.max(a.bottom, b.bottom) <= line.top + 1 };
  })()`);
  assert.equal(head.name, head.docName, 'The first sheet is headed with the text\'s name');
  assert.equal(head.folio, counts.words ? counts.words.toLocaleString('en-US') + (counts.words === 1 ? ' word' : ' words') : '',
    'and, in the other corner, how long it is');
  assert.ok(head.hidden && head.inside && head.apart && head.aboveText, 'The head lies in the top margin: ' + JSON.stringify(head));
  // A word said for a moment shows above the toolbar, and goes.
  const said = await evaluate(`(async () => {
    const count = document.getElementById('count'), hud = document.getElementById('hud').getBoundingClientRect();
    const before = getComputedStyle(count).visibility;
    count.dataset.said = 'true';
    getComputedStyle(count).opacity;
    await Promise.all(count.getAnimations().map(a => a.finished.catch(() => {})));
    const r = count.getBoundingClientRect(), shown = getComputedStyle(count).visibility;
    delete count.dataset.said;
    return { before, shown, above: r.bottom <= hud.top, centred: Math.abs(r.left + r.width / 2 - innerWidth / 2) < 1 };
  })()`);
  assert.deepEqual(said, { before: 'hidden', shown: 'visible', above: true, centred: true }, 'A message shows above the toolbar');
  // The lamp's light catches the toolbar's top edge where the lamp stands.
  const light = await evaluate(`(async () => {
    await new Promise(resolve => setTimeout(resolve, 200));
    const hud = document.getElementById('hud'), r = hud.getBoundingClientRect();
    const caret = document.querySelector('#head .caret').getBoundingClientRect();
    return { spot: parseFloat(hud.style.getPropertyValue('--lamp-x')),
      expected: Math.max(-25, Math.min(125, (caret.left + caret.width / 2 - r.left) / r.width * 100)) };
  })()`);
  assert.ok(Math.abs(light.spot - light.expected) < 1.5, 'The light follows the lamp: ' + JSON.stringify(light));
  assert.equal(await evaluate(`['bOpen', 'bSave', 'bLamp'].every(id => document.getElementById(id).offsetParent === null)`), true,
    'File and lamp tools are off the toolbar');
  assert.equal(await evaluate('document.getElementById("bPages").disabled'), true,
    'Single-page documents keep a visible, disabled page overview');
  await command('bPages');
  assert.equal(await evaluate('document.documentElement.classList.contains("pages-open")'), false,
    'An unavailable page overview must not open');

  await command('bDrawer');
  const countState = await evaluate(`(async () => {
    await new Promise(resolve => setTimeout(resolve, 100));
    const count = document.getElementById('count');
    return { label: count.textContent, title: count.title,
      heading: document.querySelector('.drawer-actions > span').textContent };
  })()`);
  const textCount = counts.texts.toLocaleString('en-US') + (counts.texts === 1 ? ' text' : ' texts');
  const librarySummary = textCount + ' · ' + counts.libraryWords.toLocaleString('en-US') +
    (counts.libraryWords === 1 ? ' word' : ' words');
  assert.equal(countState.label, textCount, 'Drawer shows a complete short text count');
  assert.equal(countState.heading, librarySummary, 'The exact summary belongs in the drawer header');
  assert.equal(countState.title, librarySummary, 'The full count remains available on hover');
  assert.deepEqual(await bounds(), baseline, 'Opening Drawer must not move controls or resize the panel');
  assert.deepEqual(await visibleTools(), tools, 'Opening Drawer cannot hide or replace primary actions');
  assert.equal(await evaluate(`Boolean(document.querySelector('#drawer .drawer-actions #bFolder:not([hidden])'))`), true,
    'The drawer header opens the texts folder, separate from current-text export');
  assert.equal(await evaluate(`document.getElementById('bBackup').offsetParent === null`), true,
    'The portable library backup stays in the File menu, out of the drawer header');
  assert.equal(await evaluate(`(() => {
    const header = document.querySelector('.drawer-actions').getBoundingClientRect();
    const well = document.getElementById('well').getBoundingClientRect();
    const actionsAboveLight = Number(getComputedStyle(document.querySelector('.drawer-actions')).zIndex) >
      Number(getComputedStyle(document.querySelector('.drawer-gl')).zIndex);
    return header.height > 0 && well.top >= header.bottom - 1 && actionsAboveLight;
  })()`), true, 'Drawer actions must not cover the documents');
  // (read at once, unanimated: the real saves report again soon after)
  assert.equal(await evaluate(`(() => {
    const dot = document.querySelector('.desktop-status');
    dot.style.transition = 'none';
    window.dispatchEvent(new CustomEvent('typelight:state', { detail: { error: 'Disk full', saving: false } }));
    const shown = Number(getComputedStyle(dot).opacity);
    dot.style.transition = '';
    return shown;
  })()`), 1, 'A failed save shows its dot, with the drawer out too');
  await evaluate(`window.dispatchEvent(new CustomEvent('typelight:state', { detail: { error: '', saving: false } }))`);
  await command('bDrawer');
  assert.deepEqual(await bounds(), baseline, 'Closing Drawer must keep the same targets');
  assert.equal(await evaluate('document.getElementById("count").textContent'), editorCount);

  const fit = await evaluate(`(() => {
    const count = document.getElementById('count'), previous = count.textContent;
    const results = [0, 1, 999, 1000, 12400, 999999, 12345678, 1000000000].map(value => {
      count.textContent = window.typelightCounts.countLabel(value, 'word', true);
      return { label: count.textContent, fits: count.scrollWidth <= count.clientWidth };
    });
    count.textContent = previous;
    return results;
  })()`);
  assert.ok(fit.every(result => result.fits), 'Compact counts must fit completely: ' + JSON.stringify(fit));

  const previous = await evaluate(`(() => {
    const count = document.getElementById('count'), pages = document.getElementById('bPages');
    const previous = { text: count.textContent, disabled: pages.disabled };
    count.textContent = '999 texts, 999,999 words in all — a very long status';
    pages.disabled = !pages.disabled;
    return previous;
  })()`);
  assert.deepEqual(await bounds(), baseline, 'Long counts and page availability must not move controls');
  await evaluate(`document.getElementById('count').textContent = ${JSON.stringify(previous.text)};
    document.getElementById('bPages').disabled = ${previous.disabled};`);

  await evaluate(`window.dispatchEvent(new CustomEvent('typelight:state', {
    detail: { error: 'Disk full', saving: false, title: 'Test' }
  }))`);
  assert.deepEqual(await bounds(), baseline, 'A save error must not displace the recovery controls');
  await evaluate(`window.dispatchEvent(new CustomEvent('typelight:state', {
    detail: { error: '', saving: false, title: 'Test' }
  }))`);

  // Writing quiets the toolbar; it stays usable, and the pointer brings it back.
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  // (the glass and the tools fade, never the toolbar itself: that would stop Find blurring the page)
  const opacity = () => evaluate(`{ const hud = document.getElementById('hud');
    const own = Number(getComputedStyle(hud).opacity);
    if (own !== 1) throw new Error('The toolbar itself must stay opaque: ' + own);
    const parts = [getComputedStyle(hud, '::before'), getComputedStyle(hud.querySelector('nav'))]
      .map(style => Number(style.opacity));
    if (new Set(parts).size !== 1) throw new Error('The glass and the tools fade together: ' + parts);
    parts[0]; }`);
  const written = await evaluate("document.getElementById('ta').value");
  const write = value => evaluate(`{ const t = document.getElementById('ta'); t.focus(); t.value = ${JSON.stringify(value)};
    t.setSelectionRange(t.value.length, t.value.length); t.dispatchEvent(new Event('input')); }`);
  await write(written + ' quiet');
  await pause(700);
  assert.ok(await opacity() < .5, 'Writing quiets the toolbar');
  assert.equal(await evaluate("getComputedStyle(document.getElementById('hud')).pointerEvents"), 'auto',
    'A quiet toolbar can still be clicked');
  await write(written);                    // (the text as it was, for the checks that follow)
  await pause(700);
  window.webContents.sendInputEvent({ type: 'mouseMove', x: 300, y: 300 });
  await pause(400);
  assert.equal(await opacity(), 1, 'Moving the pointer brings the toolbar back: ' +
    await evaluate("document.getElementById('hud').className"));
}

module.exports = { checkToolbarStability };
