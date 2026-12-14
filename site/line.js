(() => {
  // Break the story before typing it so a half-written word never jumps rows.
  const wide = [
    'The night train to Vienna was late again, and Ada had nothing',
    'to read. So she took out the little notebook her grandmother',
    'had left her, the one with the cracked green cover, and began',
    'to write down everything she could remember about the house by',
    'the river.',
  ];
  const narrow = [
    'The night train to Vienna was late again,',
    'and Ada had nothing to read. So she took',
    'out the little notebook her grandmother',
    'had left her. She wrote about the house by',
    'the river.',
  ];

  function planFor(compact) {
    const story = (compact ? narrow : wide).join('\n');
    const margin = story.lastIndexOf('\n');
    const start = margin - (compact ? 24 : 38);
    // Both scrolling and audio use the same path, with a pause at the margin.
    const lift = margin + 2;
    const landing = lift + (compact ? 9 : 13);
    const end = landing + story.length - margin - 1;
    return { story, start, margin, lift, landing, end };
  }

  function lineAt(progress, compact) {
    const { story, start, margin, lift, landing, end } = planFor(compact);
    const t = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
    const step = start + t * (end - start);
    if (step < margin) return { text: story.slice(0, Math.floor(step)), returning: 0 };
    if (step < landing) {
      const f = Math.max(0, (step - lift) / (landing - lift));
      return { text: story.slice(0, margin), returning: f * f * (3 - 2 * f) };
    }
    return { text: story.slice(0, margin + 1 + Math.floor(step - landing)), returning: 0 };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { lineAt, planFor };
    return;
  }

  window.typelightOpening = planFor(false).story.replaceAll('\n', ' ');
  window.typelightLine = (product, wake) => {
    const frame = document.createElement('iframe');
    frame.name = 'typelight-line';
    frame.title = 'The night train';
    frame.tabIndex = -1;
    frame.inert = true;
    frame.setAttribute('aria-hidden', 'true');
    let ready = false, previous, progress, lastWidth, heldAt;
    const playback = window.typelightPlayback?.(product, planFor, value => {
      progress = value;
      heldAt = scrollY;
      wake();
    });
    frame.addEventListener('load', () => {
      ready = typeof frame.contentDocument?.defaultView?.previewLine === 'function';
      previous = null;
      wake();
    });

    return (still, ease, sentence = '') => {
      if (still) {
        if (frame.isConnected) frame.remove();
        product.classList.remove('printing');
        ready = false;
        progress = undefined;
        heldAt = undefined;
        return false;
      }
      if (!frame.isConnected) {
        frame.src = document.querySelector('[data-stage]').src;
        product.append(frame);
      }
      if (!ready) return false;

      // Follow the illustration's layout position, independent of the parallax tilt.
      const y = product.parentElement.getBoundingClientRect().top + product.offsetTop + product.offsetHeight / 2;
      const target = Math.min(1, Math.max(0, .6 + (.5 - y / innerHeight) / .46));
      // Scrolling on to the drawer should never rewind a completed performance.
      if (!playback?.active && heldAt !== undefined && scrollY !== heldAt) {
        if (progress < 1 || scrollY < heldAt || target === 1) heldAt = undefined;
      }
      const following = heldAt === undefined;
      if (following && previous?.sentence === sentence && target === progress && lastWidth === innerWidth) return false;
      if (!previous || lastWidth !== innerWidth) {
        lastWidth = innerWidth;
        frame.style.transform = 'scale(' + product.clientWidth / frame.offsetWidth + ')';
      }
      progress ??= target;
      if (following) {
        progress += (target - progress) * (1 - (1 - ease) ** 2);
        if (Math.abs(target - progress) < .0005) progress = target;
      }
      // The camera may overtake the eased carriage on a fast scroll.
      const next = lineAt(sentence ? 1 : progress, innerWidth <= 540);
      next.text += sentence;
      if (previous?.text !== next.text || previous.returning !== next.returning) {
        frame.contentWindow.previewLine(next.text, next.returning);
        if (!previous) {
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (ready) {
              product.classList.add('printing');
              wake();
            }
          }));
        }
        previous = { ...next, sentence };
      }
      return following && progress !== target;
    };
  };
})();
