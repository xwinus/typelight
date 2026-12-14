(() => {
  // Compare again on confirmation, in case another tab changed the draft.
  function transfer(storage, demo, text, approved, now = Date.now()) {
    if (!text) return { status: 'open' };
    try {
      const current = storage.getItem(demo.DRAFT_KEY);
      const old = current === null ? null : JSON.parse(current);
      if (current !== null && (old?.v !== 1 || typeof old.text !== 'string')) return { status: 'blocked' };
      if (old?.text === text) return { status: 'open' };
      if (old?.text && approved !== current) return { status: 'confirm', current };
      const words = old?.text ? old.text + '\n\n' + text : text;
      const record = JSON.stringify({
        v: 1, id: demo.DRAFT_ID, title: old?.title || demo.DRAFT_TITLE, text: words, at: now,
        position: { anchor: words.length, caret: words.length, view: words.length },
      });
      storage.setItem(demo.DRAFT_KEY, record);
      return { status: 'open' };
    } catch { return { status: 'blocked' }; }
  }

  function firstKey(event) {
    return !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing &&
      typeof event.key === 'string' && [...event.key].length === 1 && /[\p{L}\p{N}]/u.test(event.key);
  }

  function excerpt(value) {
    if (typeof value !== 'string') return '';
    const text = value.trim().replace(/\s+/gu, ' ');
    const chars = [...text];
    return chars.length > 100 ? chars.slice(0, 100).join('') + '…' : text;
  }

  const openings = [
    'The letter arrived twenty years too late.',
    'At dawn the sea was gone.',
    'She knew the handwriting on the envelope was her own.',
    'The last train stopped at a station I had drawn as a child.',
    'On Sunday, my father taught me how to disappear.',
    'The piano upstairs was playing our song again.',
    'Someone had drawn a door on the inside of the moon.',
  ];

  function firstLine(existing, previous, random = Math.random) {
    if (existing !== '') return null;
    const choices = openings.filter(line => line !== previous);
    return choices[Math.floor(random() * choices.length)] ?? choices[0];
  }

  function demoAction(value, storage, demo) {
    if (value) return 'Continue writing online';
    return demo.readDraft(storage).text ? 'Resume your draft' : 'Try the free demo';
  }

  // Closing copy is optional. A missing label must not disable the live editor.
  function renderEnding(doc, value, action) {
    const sample = excerpt(value);
    const quote = doc.querySelector('.last blockquote');
    const label = doc.querySelector('.last .label');
    const heading = doc.querySelector('.last h2');
    const note = doc.querySelector('.intro .fine');
    if (quote) {
      quote.hidden = !sample;
      quote.textContent = sample;
    }
    if (label) label.textContent = sample ? 'Your first lines' : 'Typelight Desktop';
    if (heading) heading.innerHTML = sample ? 'Give this story <em>a place to grow.</em>' : 'Give your writing <em>a place to call home.</em>';
    if (note) note.textContent = value ? 'Saves in this browser' :
      action === 'Resume your draft' ? 'Saved in this browser' : 'One draft · No sign-up';
    doc.querySelectorAll('[data-demo]:not(.writing a) span').forEach(span => { span.textContent = action; });
  }

  function previewGuard(view, readText, hasCopy) {
    let active = false;
    function warn(event) {
      const text = readText();
      if (!text || hasCopy(text)) return;
      event.preventDefault();
      event.returnValue = true;
    }
    return enabled => {
      if (enabled === active) return;
      active = enabled;
      if (enabled) view.addEventListener('beforeunload', warn);
      else view.removeEventListener('beforeunload', warn);
    };
  }

  // Optional local signals. Never include the contents of the sheet or the address bar.
  function milestones(emit) {
    const pending = new Set(['visit', 'first-input', 'starter', 'open-demo', 'resume-demo', 'desktop', 'email-link', 'request-notice']);
    return name => {
      if (pending.delete(name)) emit(name);
    };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { transfer, firstKey, excerpt, firstLine, demoAction, renderEnding, milestones, previewGuard };
    return;
  }

  const get = selector => document.querySelector(selector);
  const mark = milestones(name => window.dispatchEvent(new CustomEvent('typelight:milestone', { detail: name })));
  mark('visit');
  function desktopVisit() {
    if (location.hash === '#desktop') mark('desktop');
  }
  desktopVisit();
  window.addEventListener('hashchange', desktopVisit);
  get('[data-launch]').addEventListener('click', event => {
    mark(event.currentTarget.href.startsWith('mailto:?') ? 'email-link' : 'request-notice');
  });
  const headline = get('[data-headline]').textContent;
  const top = get('.top'), menu = get('.menu');
  const setMenu = open => {
    menu.setAttribute('aria-expanded', String(open));
    menu.textContent = open ? 'Close' : 'Menu';
    if (open) get('#links a').focus();
  };
  menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('click', e => { if (!menu.contains(e.target)) setMenu(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      menu.focus();
    }
  });
  const scrolled = () => top.classList.toggle('scrolled', scrollY > 26);
  window.addEventListener('scroll', scrolled, { passive: true });
  scrolled();

  const stage = get('[data-stage]'), machine = get('.machine'), nudge = get('.nudge');
  const dialog = get('dialog'), append = get('[data-append]');
  const sound = get('[data-sound]'), starter = get('[data-starter]');
  const storage = {
    getItem: key => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
  };
  const demo = window.TypelightDemo;
  const send = (typelight, fields) => stage.contentWindow.postMessage({ typelight, ...fields }, location.origin);
  let on = demo.readSound(storage), live = false, previousLine;
  function showSound() {
    sound.setAttribute('aria-pressed', String(on));
    sound.querySelector('span').textContent = on ? 'Sound on' : 'Sound off';
    send('sound', { on });
  }
  sound.addEventListener('click', () => {
    on = !on;
    demo.writeSound(storage, on);
    showSound();
  });
  showSound();
  function syncSound() {
    on = demo.readSound(storage);
    showSound();
  }
  window.addEventListener('pageshow', () => { syncSound(); updateEnding(); updatePrompt(); });
  window.addEventListener('storage', event => {
    if (event.key === demo.PREF_KEY || event.key === null) syncSound();
    if (event.key === demo.DRAFT_KEY || event.key === null) updateEnding();
  });

  function previewText() {
    const doc = stage.contentDocument;
    if (!live || !doc?.documentElement || doc.documentElement.classList.contains('cover')) return '';
    return doc.getElementById('ta')?.value ?? '';
  }
  function updateEnding() {
    const value = previewText();
    if (nudge) nudge.textContent = value ? 'Edit on this page' : 'Start typing…';
    renderEnding(document, value, demoAction(value, storage, demo));
  }

  const writing = get('.writing');
  const inspiration = get('.inspiration');
  const protect = previewGuard(window, previewText, text =>
    (previousLine && text === previousLine + ' ') || text === demo.readDraft(storage).text);
  function updatePrompt() {
    const empty = !previewText();
    protect(!empty);
    inspiration.hidden = writing.hidden || !empty;
    writing.querySelector('.continue').hidden = empty;
    if (empty) showControls();
  }
  let idle;
  function showControls() {
    clearTimeout(idle);
    idle = 0;
    writing.classList.remove('quiet');
  }
  function activity() {
    if (writing.hidden || !previewText()) return;
    clearTimeout(idle);
    writing.classList.add('quiet');
    idle = setTimeout(showControls, 1350);
  }
  function revealOnNavigation(event) {
    if (event.key === 'Tab' || event.key.startsWith('Arrow') || event.metaKey || event.ctrlKey ||
        ['Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) showControls();
  }
  function revealOnPointer() {
    if (idle) showControls();
  }
  machine.addEventListener('pointermove', revealOnPointer);
  writing.addEventListener('focusin', showControls);
  const hero = get('.hero');
  function fitKeyboard() {
    if (!document.body.classList.contains('composing')) return;
    const viewport = window.visualViewport;
    const height = viewport && viewport.scale === 1 ? viewport.height : innerHeight;
    hero.style.setProperty('--visible-height', Math.round(height) + 'px');
  }
  window.visualViewport?.addEventListener('resize', fitKeyboard);
  window.addEventListener('resize', fitKeyboard);
  function compose() {
    if (!live || document.body.classList.contains('composing')) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    hero.inert = false;
    document.body.classList.add('composing');
    fitKeyboard();
    writing.hidden = false;
    updatePrompt();
    stage.inert = false;
    stage.tabIndex = 0;
    window.dispatchEvent(new Event('writingchange'));
  }
  function explore(refocus = true) {
    if (!document.body.classList.contains('composing')) return;
    showControls();
    document.body.classList.remove('composing');
    hero.style.removeProperty('--visible-height');
    writing.hidden = true;
    inspiration.hidden = true;
    stage.inert = true;
    stage.tabIndex = -1;
    if (!previewText()) send('restore');
    updateEnding();
    if (refocus) get('.intro [data-demo]').focus({ preventScroll: true });
    window.dispatchEvent(new Event('writingchange'));
  }
  function begin() {
    if (!live) return;
    compose();
    send('focus');
    stage.contentDocument.getElementById('ta').focus({ preventScroll: true });
  }
  get('[data-back]').addEventListener('click', () => explore());
  get('.camera').addEventListener('click', begin);
  nudge?.addEventListener('click', begin);
  starter.addEventListener('click', () => {
    if (!live || inspiration.hidden) return;
    const ta = stage.contentDocument.getElementById('ta');
    const text = firstLine(ta.value, previousLine);
    if (!text) return;
    previousLine = text;
    mark('starter');
    inspiration.hidden = true;
    ta.focus({ preventScroll: true });
    send('starter', { text });
  });
  window.addEventListener('scroll', () => {
    if (scrollY > innerHeight * .25 && !dialog.open) explore(false);
  }, { passive: true });
  window.addEventListener('keydown', event => {
    if (dialog.open || !document.body.classList.contains('composing')) return;
    window.TypelightShowcase.handleEscape(event, explore);
  }, true);
  document.addEventListener('focusin', event => {
    if (!machine.contains(event.target) && !dialog.contains(event.target)) explore(false);
  });
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== stage.contentWindow) return;
    switch (event.data?.typelight) {
      case 'ready':
        showSound();
        send('type', { text: headline });
        break;
      case 'shown':
        if (live) break;
        live = true;
        machine.classList.add('live');
        if (nudge) nudge.hidden = false;
        stage.contentDocument.addEventListener('pointermove', revealOnPointer);
        stage.contentDocument.addEventListener('keydown', revealOnNavigation);
        stage.contentDocument.getElementById('ta').addEventListener('previewchange', updatePrompt);
        stage.contentDocument.getElementById('ta').addEventListener('input', e => {
          if (e.isTrusted) mark('first-input');
          activity();
        });
        break;
      case 'typed': updatePrompt(); activity(); break;
      case 'leave': explore(); break;
    }
  });
  stage.addEventListener('load', () => send('hello'));
  send('hello');
  document.addEventListener('keydown', event => {
    if (!live || dialog.open || document.activeElement !== document.body || !firstKey(event)) return;
    if (scrollY > innerHeight * .2) return;
    event.preventDefault();
    compose();
    if (event.isTrusted) mark('first-input');
    stage.focus({ preventScroll: true });
    send('key', { key: event.key });
  });
  let approved, destination;
  function proceed(confirm = false) {
    const text = previewText();
    const result = transfer(storage, demo, text, confirm ? approved : undefined);
    if (result.status === 'open') {
      if (dialog.open) dialog.close();
      protect(false);
      mark('open-demo');
      location.assign(destination);
      return;
    }
    const blocked = result.status === 'blocked';
    approved = result.current;
    get('#draft-title').textContent = blocked ? 'Your words are still here.' :
      confirm ? 'Your draft has changed.' : 'You already have a draft.';
    get('[data-message]').textContent = blocked ?
      'We couldn’t save in this browser. Copy your words below before leaving this page.' :
      'Add these words to the end of your saved demo draft? Your existing text will stay intact.';
    get('textarea').value = text;
    append.hidden = blocked;
    if (!dialog.open) dialog.showModal();
  }
  document.querySelectorAll('[data-demo]').forEach(link => link.addEventListener('click', event => {
    if (!previewText()) {
      mark(demo.readDraft(storage).text ? 'resume-demo' : 'open-demo');
      return;
    }
    event.preventDefault();
    destination = link.href;
    proceed();
  }));
  append.addEventListener('click', () => proceed(true));
  get('[data-cancel]').addEventListener('click', () => dialog.close());
  updateEnding();
})();
