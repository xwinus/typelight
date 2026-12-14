// The public demo (index.html#demo): sample texts to try the drawer and the pages on, and one
// text of the visitor's own, "Your draft", kept in this browser wherever it lies (in the machine,
// in the drawer, or on the floor). The samples start afresh on every visit, so a reload can
// never take the visitor's own words with it, and the visitor's draft never mixes with the
// samples or with the full web app's texts (it is kept under keys of its own).
//
// The editor reads and writes its usual keys; here they are held in memory for the visit, and
// after every change the draft is found among them and written down. Until every key of one
// save is in (the text and the id that says whose text it is come one after the other), the
// draft is not looked for: that happens once the save is done.
(() => {
  const DRAFT_ID = 'draft';
  const DRAFT_TITLE = 'Your draft';
  const DRAFT_KEY = 'typelight.demo.draft';
  const PREF_KEY = 'typelight.demo.prefs';
  const VISIT_KEY = 'typelight.demo.visits';
  const isSample = id => typeof id === 'string' && id.startsWith('sample-');

  const parse = value => { try { return JSON.parse(value); } catch { return null; } };

  // Count visits locally, ignoring rapid reloads. Stop counting after the third visit.
  function returningWriter(storage, now = Date.now()) {
    try {
      const last = parse(storage.getItem(VISIT_KEY));
      const valid = Number.isInteger(last?.count) && last.count >= 1 && last.count <= 3 &&
        Number.isFinite(last.at) && last.at >= 0 && last.at <= now;
      if (valid && last.count === 3) return true;
      if (valid && now - last.at < 30 * 60 * 1000) return false;
      const count = valid ? last.count + 1 : 1;
      storage.setItem(VISIT_KEY, JSON.stringify({ count, at: now }));
      return count === 3;
    } catch { return false; }
  }

  function offerFor(reason) {
    switch (reason) {
      case 'new': return {
        title: 'Ready for another story?',
        detail: 'The demo keeps one personal draft. On desktop, start a new one whenever you like. Each story, chapter or journal entry gets its own file in your drawer.',
        back: 'Continue this draft',
      };
      case 'open': return {
        title: 'Pick up where you left off.',
        detail: 'On desktop, open a .txt file and save changes directly to it. In the demo, you can paste text into your draft and download a copy.',
        back: 'Back to the demo',
      };
      case 'history': return {
        title: 'Want an earlier version?',
        detail: 'The demo keeps the current draft. On desktop, restore a saved version as a separate copy and keep your latest changes too.',
        back: 'Back to settings',
      };
      default: return null;
    }
  }

  function installOffer(doc) {
    const panel = doc.createElement('dialog');
    panel.id = 'demoOffer';
    panel.className = 'reading-help demo-offer';
    panel.setAttribute('aria-labelledby', 'offerTitle');
    panel.setAttribute('aria-describedby', 'offerDetail');
    panel.innerHTML = `
      <div class="offer-name">Typelight Desktop</div>
      <h1 id="offerTitle"></h1>
      <p id="offerDetail"></p>
      <div class="offer-actions">
        <a class="ui-primary" href="site/#desktop" target="_blank" rel="noopener"
          aria-label="Explore the desktop beta in a new tab">Explore desktop <span aria-hidden="true">↗</span></a>
        <button type="button" autofocus></button>
      </div>`;
    const back = panel.querySelector('button');
    back.addEventListener('click', () => panel.close());
    panel.querySelector('a').addEventListener('click', () => panel.close());
    doc.body.append(panel);
    return reason => {
      const offer = offerFor(reason);
      if (!offer || panel.open) return;
      panel.querySelector('h1').textContent = offer.title;
      panel.querySelector('p').textContent = offer.detail;
      back.textContent = offer.back;
      panel.showModal();
    };
  }

  // The landing page shares only the demo's mute setting, never the main editor's.
  function readSound(storage) {
    try {
      const prefs = parse(storage.getItem(PREF_KEY));
      if (typeof prefs?.sound === 'boolean') return prefs.sound;
      return storage.getItem('typelight-site-sound') === 'on';
    } catch { return false; }
  }

  function writeSound(storage, sound) {
    if (typeof sound !== 'boolean') return false;
    try {
      const prefs = parse(storage.getItem(PREF_KEY));
      const valid = prefs && typeof prefs === 'object' && !Array.isArray(prefs);
      storage.setItem(PREF_KEY, JSON.stringify({ ...(valid ? prefs : {}), sound }));
      return true;
    } catch { return false; }
  }

  // Keep the link stable during a notice so a reader can still activate it
  // when the message expires. A notice must never postpone a pending save.
  function installTag(brand, wait = setTimeout, clear = clearTimeout) {
    const document = brand.ownerDocument;
    const tag = document.createElement('span');
    tag.className = 'demo-tag';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    const link = document.createElement('a');
    link.href = 'site/#desktop';
    tag.append(status, link);
    brand.after(tag);
    let timer;
    function reset() {
      tag.classList.remove('feedback');
      status.textContent = 'Demo · One draft in this browser';
      link.textContent = 'Desktop app';
    }
    reset();
    return (message, duration, limit) => {
      clear(timer);
      tag.classList.add('feedback');
      status.textContent = message;
      link.textContent = limit ? 'Desktop beta' : 'Desktop app';
      timer = wait(reset, duration);
    };
  }

  // What was kept of the draft, or a fresh one: { id, text, title, at, position }.
  function readDraft(storage, now = Date.now()) {
    let saved = null;
    try { saved = parse(storage.getItem(DRAFT_KEY)); } catch { /* storage switched off */ }
    const ok = saved && typeof saved.text === 'string';
    return {
      id: DRAFT_ID,
      text: ok ? saved.text : '',
      title: ok && typeof saved.title === 'string' ? saved.title : DRAFT_TITLE,
      at: ok && Number.isFinite(saved.at) ? saved.at : now,
      ...(ok && saved.position && typeof saved.position === 'object' && { position: saved.position }),
    };
  }

  // Where the draft is among the editor's keys now: in the machine, the drawer, or on the floor.
  // Null when it is gone for good (the floor was swept).
  function findDraft(values, keys) {
    const machine = parse(values[keys.document]);
    if (machine && machine.id === DRAFT_ID) {
      const { id, ...position } = machine;
      return { id, text: values[keys.text] || '', title: values[keys.title] || '',
        at: Number(values[keys.at]) || Date.now(), position };
    }
    const drawer = parse(values[keys.pile]) || {};
    for (const list of [drawer.pile, drawer.bin]) {
      const sheet = Array.isArray(list) && list.find(x => x && x.id === DRAFT_ID);
      if (sheet) return { id: DRAFT_ID, text: sheet.text, title: sheet.title || '', at: sheet.at, position: sheet.position };
    }
    return null;
  }

  // The editor's keys as they are at the start of a visit: the draft in the machine, the
  // samples in the drawer, nothing on the floor.
  function seed(keys, draft, samples, now = Date.now()) {
    const { position, ...doc } = draft;
    const pile = samples.map((sample, i) => ({
      id: 'sample-' + i, text: sample.text, at: now - (i * 6 + 2) * 864e5,
      ...(sample.title && { title: sample.title }),
    }));
    return {
      [keys.text]: doc.text, [keys.title]: doc.title, [keys.at]: String(doc.at),
      [keys.document]: JSON.stringify({ id: DRAFT_ID, ...(position || {}) }),
      [keys.pile]: JSON.stringify({ v: 1, pile, bin: [] }),
    };
  }

  // A store for the editor: get and set as it already uses them. set answers whether the last
  // writing down of the draft went through; changed(ok) is told when that answer changes.
  // samples() is asked for the sample texts only once a text is first read or written.
  function createStore({ keys, samples, storage, changed = () => {}, defer = queueMicrotask }) {
    let values = null, ok = true, pending = false, last = '';
    const ready = () => {
      if (!values) {
        const draft = readDraft(storage);
        values = seed(keys, draft, samples());
        last = JSON.stringify({ v: 1, ...draft });
      }
      return values;
    };

    function write() {
      pending = false;
      const found = findDraft(values, keys) || { id: DRAFT_ID, text: '', title: '', at: Date.now() };
      const record = JSON.stringify({ v: 1, ...found });
      if (record === last && ok) return;
      let wrote = true;
      try { storage.setItem(DRAFT_KEY, record); } catch { wrote = false; }
      if (wrote) last = record;
      if (wrote !== ok) { ok = wrote; changed(ok); }
    }

    return {
      get(key) {
        if (key === keys.prefs) { try { return storage.getItem(PREF_KEY); } catch { return null; } }
        return Object.hasOwn(ready(), key) ? values[key] : null;
      },
      set(key, value) {
        if (key === keys.prefs) { try { storage.setItem(PREF_KEY, value); return true; } catch { return false; } }
        ready()[key] = String(value);
        if (!pending) { pending = true; defer(write); }
        return ok;
      },
      // Another tab wrote the draft: take its words up wherever the draft lies here.
      refresh() {
        ready();
        const fresh = readDraft(storage);
        const machine = parse(values[keys.document]);
        if (machine && machine.id === DRAFT_ID) {
          values[keys.text] = fresh.text;
          values[keys.title] = fresh.title;
          values[keys.at] = String(fresh.at);
          values[keys.document] = JSON.stringify({ id: DRAFT_ID, ...(fresh.position || {}) });
        } else {
          const drawer = parse(values[keys.pile]) || { v: 1, pile: [], bin: [] };
          for (const list of [drawer.pile, drawer.bin]) {
            const i = Array.isArray(list) ? list.findIndex(x => x && x.id === DRAFT_ID) : -1;
            if (i >= 0) list[i] = { ...list[i], text: fresh.text, title: fresh.title, at: fresh.at, position: fresh.position };
          }
          values[keys.pile] = JSON.stringify(drawer);
        }
        last = JSON.stringify({ v: 1, ...fresh });
      },
      get saved() { return ok; },
      get sound() { return readSound(storage); },
    };
  }

  const api = { DRAFT_ID, DRAFT_KEY, PREF_KEY, isSample, readDraft, findDraft, seed, createStore,
    readSound, writeSound, installTag, returningWriter, offerFor, installOffer };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.TypelightDemo = api;
})();
