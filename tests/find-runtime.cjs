'use strict';

const assert = require('node:assert/strict');

async function checkFind(window, command) {
  const evaluate = script => window.webContents.executeJavaScript(script, true);
  const text = () => evaluate('document.getElementById("ta").value');
  const seed = 'Život and z\u030civot. A second život.';
  await evaluate(`{
    const input = document.getElementById('ta');
    input.value = ${JSON.stringify(seed)};
    input.setSelectionRange(0, 0);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }`);
  await command('replace');
  await evaluate(`{
    document.getElementById('findIn').value = 'zivot';
    document.getElementById('findIn').dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('replaceIn').value = '$&';
  }`);
  assert.equal(await evaluate('document.getElementById("findN").textContent'), '1 of 3');
  assert.equal(await evaluate('document.getElementById("replaceRow").hidden'), false);
  // Find is glass that blurs the page: it has the dialogs' blur, and nothing round it stops
  // the blur at itself (a backdrop filter, filter, mask, blend, or opacity below 1).
  const glass = JSON.parse(await evaluate(`{
    const find = document.getElementById('find');
    const blur = getComputedStyle(document.documentElement).getPropertyValue('--ui-blur').trim();
    const stops = [];
    for (let e = find.parentElement; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backdropFilter !== 'none' || s.filter !== 'none' || s.maskImage !== 'none' ||
        s.mixBlendMode !== 'normal' || Number(s.opacity) < 1) stops.push(e.id || e.className);
    }
    JSON.stringify({ own: getComputedStyle(find).backdropFilter, blur, stops });
  }`));
  assert.ok(glass.own.startsWith('blur(34px)') && glass.blur.startsWith('blur(34px)'),
    'Find has the dialogs’ blur: ' + glass.own);
  assert.deepEqual(glass.stops, [], 'Nothing round Find stops its blur at the toolbar');
  // The arrows step through the places, round from the last to the first, and keep focus in the query.
  await evaluate('document.getElementById("findIn").focus(); document.getElementById("findNext").click()');
  assert.equal(await evaluate('document.getElementById("findN").textContent'), '2 of 3');
  await evaluate('document.getElementById("findPrev").click(); document.getElementById("findPrev").click()');
  assert.equal(await evaluate('document.getElementById("findN").textContent'), '3 of 3');
  await evaluate('document.getElementById("findNext").click()');
  assert.equal(await evaluate('document.getElementById("findN").textContent'), '1 of 3');
  assert.equal(await evaluate('document.getElementById("findFoot").hidden'), false, 'Replace explains its scope');
  await evaluate(`{ const q = document.getElementById('findIn'); q.value = 'nowhere';
    q.dispatchEvent(new Event('input', { bubbles: true })); }`);
  assert.equal(await evaluate('document.getElementById("findN").textContent'), 'Not in this text');
  assert.equal(await evaluate('document.getElementById("findNext").disabled'), true, 'Nothing to step through');
  await evaluate(`{ const q = document.getElementById('findIn'); q.value = 'zivot';
    q.dispatchEvent(new Event('input', { bubbles: true })); }`);
  await evaluate('document.getElementById("replaceAll").click()');
  assert.equal(await text(), '$& and $&. A second $&.');
  assert.match(await evaluate('document.getElementById("replaceStatus").textContent'), /3 occurrences/);
  await command('undo');
  assert.equal(await text(), seed, 'One undo must restore all replacements');
  await command('redo');
  assert.equal(await text(), '$& and $&. A second $&.');
  await command('undo');

  await command('replace');
  await evaluate('document.getElementById("replaceIn").value = "story"; document.getElementById("replaceOne").click()');
  assert.equal(await text(), 'story and z\u030civot. A second život.');
  await command('undo');
  assert.equal(await text(), seed, 'Replace one must also be a separate undo step');

  await command('replace');
  await command('bDrawer');
  assert.equal(await evaluate('document.getElementById("replaceAll").disabled'), true);
  await evaluate('document.getElementById("replaceAll").click()');
  assert.equal(await text(), seed, 'Finding in the drawer cannot replace other documents');
  await command('bDrawer');

  await evaluate(`{
    document.getElementById('findIn').value = '';
    document.getElementById('findIn').dispatchEvent(new Event('input', { bubbles: true }));
  }`);
  assert.equal(await evaluate('document.getElementById("replaceOne").disabled'), true);
  assert.equal(await text(), seed);
  window.setSize(900, 580);
  window.webContents.setZoomFactor(2);
  await new Promise(resolve => setTimeout(resolve, 100));
  // (measured once its transitions have settled: see editor/motion.css)
  await evaluate(`Promise.all(document.getElementById('find').getAnimations({ subtree: true }).map(a => a.finished.catch(() => {})))`);
  const bounds = await evaluate(`(() => {
    const r = document.getElementById('find').getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: innerWidth, height: innerHeight };
  })()`);
  assert.ok(bounds.left >= -1 && bounds.right <= bounds.width + 1 && bounds.top >= -1 && bounds.bottom <= bounds.height + 1,
    'Find and replace stays within the viewport at 200% zoom: ' + JSON.stringify(bounds));
  window.webContents.setZoomFactor(1);
  window.setSize(1180, 820);
  await evaluate('document.getElementById("findClose").click()');
  assert.equal(await evaluate('document.activeElement.id'), 'ta');
}

module.exports = { checkFind };
