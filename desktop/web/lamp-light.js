// The desk lamp's light catches the toolbar's top edge just where the lamp stands on its rail.
// The toolbar's CSS draws the gleam at --lamp-x (a percentage across the toolbar); this keeps
// that number following the lamp.
(() => {
  // Where across the toolbar the lamp is, in percent. Past either end the gleam slides off the
  // edge and fades, but no further than that: it never jumps from one side to the other.
  function lampSpot(lampX, left, width) {
    if (![lampX, left, width].every(Number.isFinite) || width <= 0) return null;
    const spot = (lampX - left) / width * 100;
    return Math.round(Math.min(125, Math.max(-25, spot)) * 10) / 10;
  }

  // The lamp's centre where it is going (the head's transform), not where it is in its glide:
  // the toolbar's own transition carries the light along at the lamp's pace.
  function lampCentre(head) {
    const parent = head.parentElement;
    const match = /translate3d\(\s*(-?[\d.]+)px/.exec(head.style.transform || '');
    if (!parent || !match) return null;
    const caret = head.querySelector('.caret');
    return parent.getBoundingClientRect().left + Number(match[1]) + (caret ? caret.offsetWidth / 2 : 0);
  }

  function follow(head, hud, view = window) {
    if (!head || !hud || !view.MutationObserver) return () => {};
    let frame = 0, last = '', lastSpot = null;
    const place = () => {
      frame = 0;
      const box = hud.getBoundingClientRect();
      const spot = lampSpot(lampCentre(head), box.left, box.width);
      if (spot === null || spot === lastSpot) return;
      lastSpot = spot;
      hud.style.setProperty('--lamp-x', spot + '%');
    };
    const soon = () => { if (!frame) frame = view.requestAnimationFrame(place); };
    // (the head's style also carries the lamp's flicker: only a new position counts)
    const moves = new view.MutationObserver(() => {
      if (head.style.transform !== last) { last = head.style.transform; soon(); }
    });
    moves.observe(head, { attributes: true, attributeFilter: ['style'] });
    const sizes = view.ResizeObserver ? new view.ResizeObserver(soon) : null;
    sizes?.observe(hud);
    view.addEventListener('resize', soon);
    soon();
    return () => {
      moves.disconnect(); sizes?.disconnect(); view.removeEventListener('resize', soon);
      if (frame) view.cancelAnimationFrame(frame);
    };
  }

  const api = { lampSpot, lampCentre, follow };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.TypelightLampLight = api;
})();
