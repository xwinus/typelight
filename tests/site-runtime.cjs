// Serve the repository on localhost:8000, then run with Electron.
const assert = require('node:assert/strict');
const checkScroll = require('./site-scroll.cjs');
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'typelight-site-'));
app.setPath('userData', directory);
const fallback = process.argv.includes('--no-site-gl');

const deadline = setTimeout(() => app.exit(1), 60000);

async function check() {
  const window = new BrowserWindow({ show: false, width: 1240, height: 800,
    webPreferences: { webgl: !fallback, partition: 'site-test', backgroundThrottling: false } });
  const web = window.webContents;
  const run = script => web.executeJavaScript(script, true);
  const el = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const frame = el('iframe') + '.contentDocument';
  const sheet = frame + '.getElementById("ta")';
  const escape = target => run(target + '.dispatchEvent(new KeyboardEvent("keydown", ' +
    '{ key: "Escape", bubbles: true, cancelable: true }))');
  const click = selector => run(el(selector) + '.click()');
  async function until(script) {
    for (let i = 0; i < 80; i++) {
      if (await run(script)) return;
      await wait(100);
    }
    throw Error('Timed out waiting for ' + script);
  }
  const geometry = doc => run(`(() => {
    const d = ${doc};
    return ['.sheet', '.ln', '.rail', '.block', '.bulb'].map(selector => {
      const element = d.querySelector(selector);
      const r = element.getBoundingClientRect();
      return [selector, r.left, r.top, r.width, r.height, getComputedStyle(element).fontSize];
    });
  })()`);
  const publicBuild = process.argv.includes('--public');
  const base = 'http://localhost:8000/' + (publicBuild ? 'build/public/' : '');
  const url = base + 'site/';
  const stillOpacity = 'getComputedStyle(' + el('.still') + ').opacity';
  const requests = web.session.webRequest;
  requests.onBeforeRequest((request, respond) => respond({ cancel: request.resourceType === 'subFrame' }));
  await window.loadURL(url);
  assert.equal(await run(stillOpacity), '0', 'The static sheet stays out of the first paint');
  await until(stillOpacity + ' === "1"');
  assert.ok(await run(el('.nudge') + '.hidden'), 'A blocked editor offers no typing controls');
  assert.ok(await run('!document.querySelector(".product.printing")'), 'A blocked illustration keeps its poster');
  await run('document.querySelector(".workbench").scrollIntoView({ behavior: "instant" })');
  await until('!!document.querySelector(".screens iframe")');
  for (const view of ['find', 'pages', 'reading']) {
    await click('[data-view=' + view + ']');
    assert.equal(await run(el('.views [aria-pressed=true]') + '.dataset.view'), view);
    const image = await run(el('.screens img:not([hidden])') + '.src');
    assert.equal(image, url + 'assets/img/' + view + '.jpg');
    assert.equal(await run(el('.poster') + '.href'), image);
    assert.ok(await run('!' + el('.poster') + '.hidden'));
    assert.ok(await run(el('.workbench figcaption') + '.textContent.length > 10'));
  }
  assert.ok(await run(el('[data-edit]') + '.hidden'), 'A blocked editor keeps the screenshot gallery');
  requests.onBeforeRequest(null);
  await window.loadURL(url);
  await until('document.querySelector(".live") !== null');
  const cover = frame + '.documentElement.classList.contains("cover")';
  assert.ok(await run(cover));
  assert.ok(await run(frame + '.querySelector(".rail") && ' + frame + '.querySelector(".head .bulb") !== null'));
  await until('getComputedStyle(' + el('iframe') + ').opacity === "1"');
  const frost = 'getComputedStyle(' + el('.top') + ', "::after").opacity';
  const transparent = '!matchMedia("(prefers-reduced-transparency: reduce), (forced-colors: active)").matches';
  if (await run(transparent)) {
    assert.equal(await run(frost), '0', 'The editor opens with bare wood behind the navigation');
    for (const layer of ['before', 'after']) {
      const style = 'getComputedStyle(' + el('.top') + ', "::' + layer + '")';
      assert.match(await run(style + '.backdropFilter'), /blur/);
      assert.match(await run(style + '.maskImage'), /linear-gradient/);
    }
  }
  assert.equal(await run(stillOpacity), '0');
  const headerPositions = () => run(`[...document.querySelectorAll('.top a, .desk-tools button')].map(item => {
    const r = item.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height];
  })`);
  const initialHeader = await headerPositions();
  assert.ok(initialHeader.every(([, , width, height]) => width > 0 && height >= 44));
  await run('scrollTo({ top: 50, behavior: "instant" })');
  await until('!!document.querySelector(".top.scrolled")');
  assert.deepEqual(await headerPositions(), initialHeader, 'Scrolling keeps every header link in place');
  await run('scrollTo({ top: 0, behavior: "instant" })');
  await until('!document.querySelector(".top.scrolled")');
  assert.deepEqual(await headerPositions(), initialHeader);
  if (fallback) {
    assert.equal(await run(frame + '.documentElement.classList.contains("has-gl")'), false);
    assert.ok(await run(el('.wood') + '.hidden'));
  }
  if (!fallback) await until('!' + el('.wood') + '.hidden');
  await click('[data-light]');
  assert.equal(await run(el('[data-light]') + '.getAttribute("aria-pressed")'), 'true');
  await click('[data-light]');
  await click('.leaf:last-child');
  assert.match(await run(el('.leaf:last-child') + '.textContent'), /planted roses/);
  assert.equal(await run(el('.leaf:last-child') + '.getAttribute("aria-pressed")'), 'true');
  await click('.leaf:last-child');
  assert.equal(await run(el('.leaf:last-child .draft') + '.textContent'), 'Do you remember that little blue house?');
  await click('[data-files]');
  assert.equal(await run(el('[data-files] span') + '.textContent'), 'Show the drawer');
  assert.equal(await run(el('.folder') + '.getAttribute("aria-hidden")'), 'false');
  await click('[data-files]');
  assert.equal(await run(el('[data-files] span') + '.textContent'), 'Show as files');
  assert.ok(await run(el('[data-files] svg') + ' !== null'));
  const mail = new URL(await run(el('[data-launch]') + '.href'));
  assert.equal(mail.protocol, 'mailto:');
  if (!mail.pathname) assert.ok(mail.searchParams.get('body').endsWith(url + '#desktop'));
  assert.equal(await run(el('[data-sound]') + '.getAttribute("aria-pressed")'), 'false');
  await until(sheet + '.value === ' + el('[data-headline]') + '.textContent');
  const cueActive = `[...document.querySelectorAll('.explore path')].some(path =>
    getComputedStyle(path).animationIterationCount === 'infinite')`;
  assert.equal(await run(cueActive), await run('matchMedia("(prefers-reduced-motion: no-preference)").matches'));
  const promptHidden = el('.inspiration') + '.hidden';
  const warned = () => run('!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))');
  assert.equal(await warned(), false, 'The headline needs no leave warning');
  assert.ok(await run(promptHidden));
  assert.equal(await run(el('.intro [data-demo] span') + '.textContent'), 'Try the free demo');
  await click('.camera');
  await until(sheet + '.value === ""');
  assert.equal(await run(promptHidden), false);
  assert.equal(await run(el('.writing .continue') + '.hidden'), true);
  await run(el('[data-back]') + '.focus()');
  assert.equal(await escape(el('[data-back]')), false, 'The preview toolbar cancels Escape');
  await until(sheet + '.value === ' + el('[data-headline]') + '.textContent');
  assert.equal(await escape('document'), true, 'The rest of the site leaves Escape alone');
  assert.ok(await run(promptHidden));
  await click('.nudge');
  await until(sheet + '.value === ""');
  assert.equal(await run(cueActive), false, 'No scroll animation while writing');
  await web.insertText('První věta.');
  await until('!document.querySelector(".writing").hidden');
  assert.equal(await run(sheet + '.value'), 'První věta.');
  assert.equal(await run(cover), false);
  assert.ok(await run(promptHidden));
  assert.equal(await run(el('.writing .continue') + '.hidden'), false);
  assert.equal(await run(el('.writing a span') + '.textContent'), 'Continue writing online');
  assert.equal(await run(el('.writing a') + '.getAttribute("aria-describedby")'), 'save-note');
  assert.equal(await warned(), true, 'Leaving with unsaved words requests confirmation');
  assert.ok(await run(`(() => {
    const sheet = ${frame}.querySelector('.sheet').getBoundingClientRect();
    const back = document.querySelector('[data-back]').getBoundingClientRect();
    const next = document.querySelector('.writing a').getBoundingClientRect();
    return back.left >= sheet.left && back.right < innerWidth / 2 && next.left > innerWidth / 2 &&
      next.right <= sheet.right && back.top === next.top && Math.min(back.height, next.height) >= 44;
  })()`), 'The controls align inside opposite edges of the sheet');
  await until('!!document.querySelector(".writing.quiet")');
  await run(frame + '.dispatchEvent(new Event("pointermove"))');
  assert.ok(await run('!document.querySelector(".writing.quiet")'));
  await run(sheet + '.dispatchEvent(new Event("input", { bubbles: true }))');
  await run(sheet + '.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }))');
  assert.ok(await run('!document.querySelector(".writing.quiet")'));
  await run(sheet + '.dispatchEvent(new Event("input", { bubbles: true }))');
  await until('!document.querySelector(".writing.quiet")');
  await click('[data-back]');
  assert.equal(await run(el('.last blockquote') + '.textContent'), 'První věta.');
  assert.ok(await run(promptHidden));
  assert.equal(await run(el('.nudge') + '.textContent'), 'Edit on this page');
  assert.equal(await warned(), true, 'Back keeps the unsaved preview protected');
  await click('[data-starter]');
  assert.equal(await run(sheet + '.value'), 'První věta.');
  await click('.explore');
  await until('location.hash === "#experience" && ' + el('#experience') + '.getBoundingClientRect().top <= 109');
  await until(frost + ' === "1"');
  assert.equal(await run(cueActive), false, 'The cue rests after scrolling');
  assert.ok(await run(`(() => {
    const header = document.querySelector('.top');
    const target = document.elementFromPoint(innerWidth / 2, header.getBoundingClientRect().bottom + 8);
    return target && !header.contains(target);
  })()`), 'The fade leaves the content below the menu clickable');
  if (await run('!matchMedia("(prefers-reduced-motion: reduce)").matches')) {
    await checkScroll({ run, until, el, sheet });
  }
  assert.ok(await run('!!document.querySelector("#experience [data-listen]") && !document.querySelector("#rhythm")'));
  const label = el('[data-listen] span') + '.textContent';
  requests.onBeforeRequest((request, respond) => respond({ cancel: request.url.includes('/site/assets/sounds/preview.mp3') }));
  await click('[data-listen]');
  await until(el('[data-audio-error]') + '.textContent.length > 0');
  assert.equal(await run(label), 'Hear it in action');
  requests.onBeforeRequest(null);
  await click('[data-listen]');
  assert.equal(await run(label), 'Stop playback');
  await click('[data-listen]');
  assert.equal(await run(label), 'Hear it in action');
  await click('[data-listen]');
  if (await run('!!document.querySelector(".product.printing")')) {
    const words = el('.product iframe') + '.contentDocument.getElementById("ta").value';
    await until(words + '.endsWith("house by")');
    await until(words + '.endsWith("the river.")');
    await until(label + ' === "Hear it in action"');
    assert.ok(await run(words + '.endsWith("the river.")'), 'The completed line stays in place after playback');
    await run('scrollTo({ top: innerHeight * .93, behavior: "instant" })');
    await wait(300);
    assert.ok(await run(words + '.endsWith("the river.")'), 'Continuing down does not rewind the recording');
  }
  assert.equal(await run(el('[data-audio-error]') + '.textContent'), '');
  assert.equal(await run(sheet + '.value'), 'První věta.', 'Playback leaves the introductory draft untouched');
  const tools = el('.screens iframe') + '.contentDocument';
  const example = tools + '.getElementById("ta").value';
  const showTools = () => run('document.querySelector(".views").scrollIntoView({ behavior: "instant" })');
  await showTools();
  await until('!!document.querySelector(".screens.ready")');
  assert.ok(await run(el('.screens iframe') + '.inert && ' + tools + '.getElementById("room").inert'));
  await until(example + '.endsWith("the river.")');
  await until(example + '.endsWith("the key.")');
  await click('[data-edit]');
  assert.ok(await run(example + '.endsWith("the river.")'));
  await click('[data-edit]');
  assert.ok(await run(example + '.endsWith("the key.")'));
  await click('[data-view=find]');
  const marked = '[...' + tools + '.querySelectorAll(".hit.now")].map(c => c.textContent).join("")';
  assert.equal(await run(marked), 'Vienna');
  await until(example + '.endsWith("Prague.")');
  assert.equal(await run(marked), 'Prague');
  assert.equal(await run(tools + '.getElementById("find").hidden'), false);
  assert.match(await run(tools + '.getElementById("replaceStatus").textContent'), /Vienna.*Prague/);
  await click('[data-edit]');
  assert.ok(await run(example + '.endsWith("Vienna.")'));
  assert.equal(await run(marked), 'Vienna');
  assert.equal(await run(tools + '.getElementById("replaceStatus").textContent'), '');
  await click('[data-view=pages]');
  assert.ok(await run(tools + '.querySelectorAll(".mini").length > 1'));
  await click('[data-edit]');
  assert.equal(await run(tools + '.documentElement.classList.contains("pages-open")'), false);
  await click('[data-view=reading]');
  assert.ok(await run(tools + '.documentElement.classList.contains("reading-mode")'));
  const lamp = 'getComputedStyle(' + tools + '.querySelector("' + (fallback ? '.light' : '.light-gl') + '"))';
  const fading = lamp + '.visibility === "visible" && ' + lamp + '.opacity > 0 && ' + lamp + '.opacity < 1';
  await until(fading);
  await until(lamp + '.visibility === "hidden"');
  await click('[data-view=undo]');
  await until(fading);
  await until(lamp + '.opacity === "1"');
  assert.equal(await run(tools + '.documentElement.classList.contains("reading-mode")'), false);
  assert.equal(await run(sheet + '.value'), 'První věta.', 'Editing examples never change the visitor’s draft');
  assert.ok(await run('document.activeElement !== ' + el('.screens iframe')), 'The illustration never steals focus');
  await run('scrollTo({ top: 0, behavior: "instant" })');
  await until('!' + el('.hero') + '.inert');
  await click('.nudge');
  await until(frame + '.activeElement === ' + sheet);
  assert.equal(await run(sheet + '.value'), 'První věta.');
  await wait(450);
  const previewGeometry = await geometry(frame);
  assert.equal(await run('getComputedStyle(' + el('.camera') + ').transform'), 'none');
  const saved = 'localStorage.getItem("typelight.demo.draft")';
  assert.equal(await run(saved), null);
  const next = once(web, 'did-finish-load');
  await click('.writing a');
  await next;
  assert.equal(await run('location.hash'), '#demo');
  assert.equal(await run(el('#ta') + '.value'), 'První věta.');
  assert.equal(await run(el('#bSound') + '.getAttribute("aria-label")'), 'Sound: off');
  await click('#bSound');
  assert.equal(await run('localStorage.getItem("typelight.text")'), null);
  await run('document.fonts.ready.then(() => true)');
  await wait(450);
  assert.deepEqual(await geometry('document'), previewGeometry, 'Editor proportions match after transfer');
  await click('#bNew');
  assert.equal(await run(el('#demoOffer') + '.open'), true);
  assert.match(await run(el('#offerTitle') + '.textContent'), /another story/);
  assert.equal(await run(el('#demoOffer a') + '.href'), url + '#desktop');
  await click('#demoOffer button');
  await click('#bOpen');
  assert.match(await run(el('#offerDetail') + '.textContent'), /paste text/);
  await click('#demoOffer button');
  await click('#bSettings');
  await click('#demoHistory');
  assert.match(await run(el('#offerDetail') + '.textContent'), /separate copy/);
  await click('#demoOffer button');
  await click('#closeSettings');
  await click('#bDrawer');
  assert.ok(await run('!!document.querySelector("#pile .demo-next")'));
  await click('#pile .demo-next');
  assert.equal(await run(el('#demoOffer') + '.open'), true);
  await click('#demoOffer button');
  assert.equal(await run(el('#ta') + '.value'), 'První věta.');
  if (publicBuild) {
    for (const suffix of ['', '#showcase', '#other']) {
      await window.loadURL(base + 'demo.html' + suffix);
      assert.ok(await run('!!document.querySelector(".demo-tag")'));
      assert.equal(await run(el('#ta') + '.value'), 'První věta.');
    }
  }
  await click('.demo-tag a');
  await until('document.querySelector(".machine.live") !== null');
  assert.equal(await run('location.hash'), '#desktop');
  assert.equal(await run(el('.intro [data-demo] span') + '.textContent'), 'Resume your draft');
  assert.equal(await run(el('[data-sound]') + '.getAttribute("aria-pressed")'), 'true');
  await click('[data-sound]');
  await run('scrollTo({ top: 0, behavior: "instant" })');
  await run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"A",bubbles:true}))');
  await until('!document.querySelector(".writing").hidden');
  await until(sheet + '.value === "A"');
  await web.insertText('gain');
  assert.equal(await run(sheet + '.value'), 'Again');
  assert.equal(await escape(sheet), false, 'The embedded editor cancels Escape');
  await until(el('.writing') + '.hidden');
  assert.equal(await run(el('.last blockquote') + '.textContent'), 'Again');
  await click('.last [data-demo]');
  assert.ok(await run(el('dialog') + '.open'));
  await click('[data-cancel]');
  assert.equal(await warned(), true, 'Cancelling an append keeps the preview protected');
  assert.equal(await run('JSON.parse(' + saved + ').text'), 'První věta.');
  await click('.intro [data-demo]');
  const loaded = once(web, 'did-finish-load');
  await click('[data-append]');
  await loaded;
  assert.equal(await run(el('#ta') + '.value'), 'První věta.\n\nAgain');
  assert.equal(await run(el('#bSound') + '.getAttribute("aria-label")'), 'Sound: off');
  web.debugger.attach('1.3');
  await web.debugger.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' },
      { name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  await window.loadURL(url);
  await until('document.querySelector(".live") !== null');
  assert.equal(await run(el('.product iframe')), null, 'Reduced motion keeps the static illustration');
  await click('[data-listen]');
  assert.equal(await run(label), 'Stop playback');
  await wait(400);
  assert.equal(await run(el('.product iframe')), null, 'The audio sample respects reduced motion');
  await click('[data-listen]');
  assert.equal(await run(label), 'Hear it in action');
  assert.equal(await run('getComputedStyle(' + el('.top') + ', "::before").display'), 'none');
  assert.equal(await run('getComputedStyle(' + el('.top') + ', "::after").backdropFilter'), 'none');
  assert.equal(await run('getComputedStyle(' + el('.top') + ', "::after").bottom'), '0px');
  assert.ok(await run(`[...document.querySelectorAll('.explore path')].every(path =>
    getComputedStyle(path).animationName === 'none')`));
  assert.match(await run(el('.explore') + '.getAttribute("aria-label")'), /scroll down/i);
  assert.equal(await run(sheet + '.value'), await run(el('[data-headline]') + '.textContent'));
  await showTools();
  await until('!!document.querySelector(".screens.ready")');
  await click('[data-view=find]');
  await wait(2600);
  assert.ok(await run(example + '.endsWith("Vienna.")'), 'Reduced motion leaves replacement to the visitor');
  await click('[data-edit]');
  assert.ok(await run(example + '.endsWith("Prague.")'));
  await run('scrollTo({ top: 350, behavior: "instant" })');
  await wait(100);
  assert.equal(await run(el('.sequence') + '.style.getPropertyValue("--reveal")'), '0');
  await run('scrollTo({ top: 0, behavior: "instant" })');
  await click('.nudge');
  await until(sheet + '.value === ""');
  assert.equal(await run(promptHidden), false);
  await click('[data-starter]');
  await until(sheet + '.value.endsWith(". ")');
  const opening = await run(sheet + '.value');
  assert.ok(!opening.includes('Typelight'));
  assert.equal(await warned(), false, 'An unedited suggestion needs no warning');
  await web.insertText('What next?');
  assert.equal(await warned(), true, 'An edit to the suggestion is protected');
  await click('[data-back]');
  assert.equal(await run(sheet + '.value'), opening + 'What next?');
  assert.equal(await run('JSON.parse(' + saved + ').text'), 'První věta.\n\nAgain');
  await click('.intro [data-demo]');
  const continued = once(web, 'did-finish-load');
  await click('[data-append]');
  await continued;
  await window.loadURL(url);
  await until('document.querySelector(".live") !== null');
  web.debugger.detach();
  await click('[data-light]');
  for (const [width, height] of [[320, 568], [320, 700], [390, 844], [540, 640], [568, 360], [768, 640], [768, 745],
    [901, 640], [1024, 745], [1250, 745]]) {
    window.setContentSize(width, height);
    await wait(200);
    assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'), 'No overflow at ' + width);
    assert.ok(await run(`[...document.querySelectorAll('.drawer .leaf')].every(leaf => {
      const slip = leaf.querySelector('.slip');
      const draft = leaf.querySelector('.draft');
      const edge = leaf.nextElementSibling?.offsetTop ?? leaf.parentElement.clientHeight;
      return draft.textContent.trim() && draft.offsetTop >= slip.offsetTop + slip.offsetHeight &&
        leaf.offsetTop + draft.offsetTop + parseFloat(getComputedStyle(draft).lineHeight) < edge;
    })`), 'Every drawer sheet shows its first line below the label at ' + width);
    assert.ok(await run(`(() => {
      const actions = document.querySelectorAll('.intro a');
      const primary = actions[0].getBoundingClientRect();
      return actions.length === 2 && primary.left > 0 && primary.right < innerWidth &&
        primary.height >= 44 && Math.abs(primary.left + primary.width / 2 - innerWidth / 2) < 1;
    })()`), 'The single primary action is centered at ' + width);
    assert.ok(await run(`(() => {
      const tools = [...document.querySelectorAll('.desk-tools button')];
      return tools.length === 2 && tools.every(tool => {
        const r = tool.getBoundingClientRect();
        return r.width >= 44 && r.height >= 44 && r.right <= innerWidth &&
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === tool;
      });
    })()`), 'Both desk controls remain reachable at ' + width);
    assert.ok(await run(`(() => {
      const link = document.querySelector('.explore').getBoundingClientRect();
      const x = link.left + link.width / 2;
      const y = link.top + link.height / 2;
      return link.bottom <= innerHeight && link.height >= 44 && link.width >= 44 &&
        (innerHeight < 560 || Math.abs(x - innerWidth / 2) < 1) &&
        !!document.elementFromPoint(x, y)?.closest('.explore');
    })()`), 'Scroll cue is visible and clickable at ' + width);
    const lastLine = await run(frame + '.querySelector(".ln:last-child").getBoundingClientRect().bottom');
    const rail = await run(frame + '.querySelector(".rail").getBoundingClientRect().top');
    assert.ok(lastLine < rail, 'Reflow keeps the last line above the rail at ' + width);
    const gap = await run(el('.intro') + '.getBoundingClientRect().top - ' + el('.nudge') + '.getBoundingClientRect().bottom');
    assert.ok(gap >= 12, 'Separate typing and demo controls at ' + width + '×' + height + ', got ' + gap);
  }
  window.setContentSize(390, 844);
  await wait(200);
  const backdropHeight = 'parseFloat(getComputedStyle(' + el('.top') + ', "::after").height)';
  const collapsed = await run(backdropHeight);
  await click('.menu');
  assert.equal(await run(el('.menu') + '.getAttribute("aria-expanded")'), 'true');
  await until(frost + ' === "1"');
  assert.ok(await run(backdropHeight) > collapsed, 'The fade follows the expanded mobile menu');
  assert.ok(await run('document.activeElement === ' + el('#links a')));
  await click('#links a');
  assert.equal(await run(el('.menu') + '.getAttribute("aria-expanded")'), 'false');
  await click('summary');
  assert.ok(await run(el('details') + '.open'));
  window.setContentSize(320, 568);
  await until('!!document.querySelector(".product.printing")');
  await run('scrollTo({ top: document.querySelector("#experience").offsetTop - 108, behavior: "instant" })');
  await click('[data-listen]');
  await until(`(() => {
    const r = document.querySelector('.product').getBoundingClientRect();
    return r.top + r.height * .55 < innerHeight - 36;
  })()`);
  await until(label + ' === "Hear it in action"');
  assert.ok(await run(el('.product iframe') + '.contentDocument.getElementById("ta").value.endsWith("the river.")'),
    'Short screens bring the carriage into view and finish the compact version');
  await showTools();
  await until('!!document.querySelector(".screens.ready")');
  await click('[data-view=pages]');
  await until(tools + '.querySelector(".mini:last-child").getBoundingClientRect().bottom <= ' +
    tools + '.documentElement.clientHeight');
  await click('[data-edit]');
  await until('Math.abs(' + el('.screens iframe') + '.getBoundingClientRect().width - ' +
    el('.screens') + '.clientWidth) < 1');
  await click('[data-view=undo]');
  assert.equal(await run(el('[data-edit] span') + '.textContent'), 'Undo');
  await click('footer a[href="#privacy"]');
  await until(el('#privacy') + '.open');
  await click('footer a[href="#licence"]');
  await until(el('#licence') + '.open');
  await run('scrollTo({ top: 0, behavior: "instant" })');
  await until('!' + el('.hero') + '.inert');
  await click('.nudge');
  await until(sheet + '.value === ""');
  assert.equal(await run(promptHidden), false);
  await run(el('.hero') + '.style.setProperty("--visible-height", "245px")');
  await wait(120);
  assert.ok(await run(`(() => {
    const back = document.querySelector('[data-back]').getBoundingClientRect();
    const prompt = document.querySelector('[data-starter]').getBoundingClientRect();
    const target = document.elementFromPoint(prompt.left + prompt.width / 2, prompt.top + prompt.height / 2);
    return back.right < prompt.left && prompt.bottom <= 245 && !!target?.closest('[data-starter]');
  })()`), 'The keyboard leaves room to request a first line or go back');
  await click('[data-starter]');
  await until(sheet + '.value.length > 0 && !' + sheet + '.value.includes("Typelight")');
  await web.insertText('Then');
  assert.ok(await run(`(() => {
    const note = document.querySelector('#save-note').getBoundingClientRect();
    const link = document.querySelector('.writing a').getBoundingClientRect();
    const back = document.querySelector('[data-back]').getBoundingClientRect();
    return note.height > 0 && note.bottom <= 245 && back.right < link.left && link.right <= innerWidth &&
      link.top > ${frame}.querySelector('.rail').getBoundingClientRect().bottom;
  })()`), 'The compact action and save note fit below the rail');
  await click('[data-back]');
  assert.match(await run(sheet + '.value'), /\. Then$/);
  assert.equal(await run(el('.intro [data-demo] span') + '.textContent'), 'Continue writing online');
  assert.ok(await run(el('.intro') + '.getBoundingClientRect().width <= innerWidth'));
  window.destroy();
  console.log('Site preview, audio, drawer, demo transfer and layout passed' + (fallback ? ' without WebGL.' : '.'));
}

app.whenReady().then(check).then(() => {
  clearTimeout(deadline);
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
app.on('quit', () => fs.rmSync(directory, { recursive: true, force: true }));
