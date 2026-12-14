(() => {
  const samples = [
    ['The night train', 'The night train to Vienna was late again. Ada took out her grandmother’s notebook and, for the first time in years, began to write.'],
    ['Low tide', 'The sea left its signature\nin a line of broken shells.\nBy noon the wind had signed\nits own name underneath.'],
    ['Morning pages', 'Woke before the alarm. Coffee, the window, the grey roofs. I gave myself ten minutes to write whatever came to mind. An hour went by.'],
    ['Dear June', 'Do you remember that little blue house? I passed it on my way home. Someone has planted roses by the door.'],
  ];
  function drawerText(text, open) {
    if (typeof text !== 'string') return '';
    return open ? text : text.split(/\r?\n|(?<=[.!?])\s/u, 1)[0];
  }

  function sheetCount(top, height, viewport, still) {
    if (still || ![top, height, viewport].every(Number.isFinite) || height <= 0 || viewport <= 0) return 4;
    const visible = (viewport - top) / Math.min(height, viewport);
    return visible < .34 ? 1 : visible < .49 ? 2 : visible < .64 ? 3 : 4;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { samples, drawerText, sheetCount };
    return;
  }

  const get = selector => document.querySelector(selector);
  const files = get('[data-files]'), cabinet = get('.cabinet');
  const leaves = [...cabinet.querySelectorAll('.leaf')];
  const firstTitle = leaves[0].querySelector('.slip');
  let count = 0;
  function reveal(next) {
    if (next <= count) return;
    count = next;
    firstTitle.textContent = count === 1 ? 'Your draft' : samples[0][0];
    leaves.forEach((leaf, i) => leaf.classList.toggle('waiting', i >= count));
  }
  // Fill the drawer once. Revisiting or interacting must never hide a sheet.
  window.typelightFillDrawer = still => {
    if (count === leaves.length) return;
    const rect = cabinet.getBoundingClientRect();
    reveal(sheetCount(rect.top, rect.height, innerHeight, still));
  };
  cabinet.addEventListener('focusin', () => reveal(leaves.length));
  cabinet.addEventListener('pointerdown', () => reveal(leaves.length));
  function select(index) {
    if (index >= 0) reveal(leaves.length);
    leaves.forEach((leaf, i) => {
      const open = i === index;
      leaf.setAttribute('aria-pressed', String(open));
      leaf.querySelector('.draft').textContent = drawerText(samples[i][1], open);
    });
  }
  leaves.forEach((leaf, i) => {
    leaf.setAttribute('aria-label', samples[i][0]);
    leaf.addEventListener('click', () => select(leaf.getAttribute('aria-pressed') === 'true' ? -1 : i));
    leaf.addEventListener('keydown', event => { if (event.key === 'Escape') select(-1); });
    leaf.addEventListener('blur', () => select(-1));
  });
  select(-1);
  files.addEventListener('click', () => {
    reveal(leaves.length);
    const open = cabinet.classList.toggle('show-files');
    files.setAttribute('aria-pressed', String(open));
    files.querySelector('span').textContent = open ? 'Show the drawer' : 'Show as files';
    select(-1);
    get('.drawer').inert = open;
    get('.drawer').setAttribute('aria-hidden', String(open));
    get('.folder').setAttribute('aria-hidden', String(!open));
  });
})();
