// The text's name, pencilled at the top of every sheet as on a typed manuscript: the name in
// the left corner, and in the right the page's number or, on the first page, how long the text
// is. On the desktop there is no title over the paper: the name is on the paper itself, in its
// ink and its light (desktop/web/electron.css, .sheet .rh).
(() => {
  const exact = new Intl.NumberFormat('en-US');

  // What is pencilled on sheet k (counted from 0): { name, folio }. An empty text has no count
  // yet; an untitled one is still named as the button names it.
  function headFor(k, name, words) {
    if (!Number.isSafeInteger(k) || k < 0) return null;
    const title = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
    const count = Number.isSafeInteger(words) && words > 0 ? words : 0;
    const folio = k ? String(k + 1) : count ? exact.format(count) + (count === 1 ? ' word' : ' words') : '';
    return { name: title, folio };
  }

  function note(sheet, className) {
    let el = sheet.querySelector(':scope > .' + className);
    if (!el) {
      el = sheet.ownerDocument.createElement('span');
      el.className = className;
      el.setAttribute('aria-hidden', 'true');
      sheet.append(el);
    }
    return el;
  }

  // Keeps every sheet on the table pencilled: sheets come and go as the paper moves, the name
  // changes when the text is renamed or another is put in, and the count as it is written.
  function pencil(pages, nameEl, countEl, view = window) {
    if (!pages || !nameEl || !countEl || !view.MutationObserver) return () => {};
    let frame = 0;
    const paint = () => {
      frame = 0;
      const untitled = nameEl.classList.contains('untitled');
      for (const sheet of pages.querySelectorAll(':scope > .sheet')) {
        const head = headFor(Number(sheet.dataset.page), nameEl.textContent, Number(countEl.dataset.words));
        if (!head) continue;
        const name = note(sheet, 'rh'), folio = note(sheet, 'pn');
        if (name.textContent !== head.name) name.textContent = head.name;
        if (name.classList.contains('untitled') !== untitled) name.classList.toggle('untitled', untitled);
        if (folio.textContent !== head.folio) folio.textContent = head.folio;
      }
    };
    const soon = () => { if (!frame) frame = view.requestAnimationFrame(paint); };
    const watchers = [
      [pages, { childList: true }],
      [nameEl, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] }],
      [countEl, { attributes: true, attributeFilter: ['data-words'] }],
    ].map(([target, options]) => {
      const observer = new view.MutationObserver(soon);
      observer.observe(target, options);
      return observer;
    });
    soon();
    return () => {
      for (const observer of watchers) observer.disconnect();
      if (frame) view.cancelAnimationFrame(frame);
    };
  }

  const api = { headFor, pencil };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.TypelightRunningHead = api;
})();
