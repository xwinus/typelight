// The product page embeds a temporary editor. Only its same-origin parent can drive it.
(() => {
  const is = hash => String(hash || '').toLowerCase() === '#showcase';

  function memoryStore() {
    const values = new Map();
    return {
      get: key => values.has(key) ? values.get(key) : null,
      set: (key, value) => { values.set(key, String(value)); return true; },
    };
  }

  function cadence(chars, random = Math.random) {
    return chars.map((ch, i) => {
      const before = chars[i - 1];
      let ms = 44 + random() * 45;
      if (before === ' ') ms += 36;
      if (/[.,;:!?]/.test(before)) ms += 140;
      if (before === '\n') ms += 230;
      if (ch === '\n') ms += 130;
      return Math.round(ms);
    });
  }

  function typeOut(text, press, { lead = 0, delays, wait = setTimeout, clear = clearTimeout, done = () => {} } = {}) {
    const chars = [...text], gaps = delays || cadence(chars);
    let at = 0, timer = 0, over = false;
    const end = () => { over = true; clear(timer); done(); };
    const step = () => {
      if (over) return;
      press(chars[at++]);
      if (at >= chars.length) end();
      else timer = wait(step, gaps[at]);
    };
    if (chars.length) timer = wait(step, lead + gaps[0]);
    else end();
    return {
      finish() {
        if (over) return;
        const rest = chars.slice(at).join('');
        at = chars.length;
        clear(timer);
        if (rest) press(rest);
        end();
      },
      get running() { return !over; },
    };
  }

  function command(event, { origin, parent }) {
    if (!event || event.origin !== origin || event.source !== parent) return null;
    const data = event.data;
    if (!data || typeof data !== 'object') return null;
    switch (data.typelight) {
      case 'type': return typeof data.text === 'string' && data.text.length <= 400 ? { kind: 'type', text: data.text } : null;
      case 'starter': return typeof data.text === 'string' && data.text.trim() && data.text.length <= 120
        ? { kind: 'starter', text: data.text } : null;
      case 'key': return typeof data.key === 'string' && [...data.key].length === 1 ? { kind: 'key', text: data.key } : null;
      case 'sound': return typeof data.on === 'boolean' ? { kind: 'sound', on: data.on } : null;
      case 'focus': return { kind: 'focus' };
      case 'restore': return { kind: 'restore' };
      case 'hello': return { kind: 'hello' };
      default: return null;
    }
  }

  function handleEscape(event, leave) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) leave();
    return true;
  }

  function install({ view = window, type, reset, setSound, focus, reduce = false }) {
    const parent = view.parent, origin = view.location.origin;
    if (!parent || parent === view) return null;
    const tell = typelight => parent.postMessage({ typelight }, origin);
    let auto = null, typed = false, headline = null;
    const finish = () => auto?.finish();
    const begin = () => {
      if (typed) return;
      typed = true;
      finish();
      view.document?.documentElement.classList.remove('cover');
      reset();
      tell('typed');
    };
    view.addEventListener('message', event => {
      const asked = command(event, { origin, parent });
      if (!asked) return;
      if (asked.kind === 'type' && !typed && headline === null) {
        headline = asked.text;
        view.document?.documentElement.classList.add('cover');
        const split = asked.text.indexOf('\n') + 1;
        if (reduce || !split) type(asked.text);
        else {
          type(asked.text.slice(0, split));
          auto = typeOut(asked.text.slice(split), type, { lead: 260 });
        }
        // Give the editor one paint with the opening text and its lamp in place.
        view.requestAnimationFrame(() => view.requestAnimationFrame(() => tell('shown')));
      } else if (asked.kind === 'restore') {
        if (!typed || headline === null || auto?.running || view.document?.getElementById('ta')?.value !== '') return;
        typed = false;
        view.document.documentElement.classList.add('cover');
        reset();
        type(headline);
      } else if (asked.kind === 'starter') {
        if (headline === null || (typed && (auto?.running || view.document?.getElementById('ta')?.value !== ''))) return;
        begin();
        focus();
        const opening = asked.text + ' ';
        if (reduce) type(opening);
        else auto = typeOut(opening, type, { delays: cadence([...opening]).map(ms => ms * .62) });
      } else if (asked.kind === 'key') {
        if (typed) finish();
        begin();
        type(asked.text);
        focus();
      } else if (asked.kind === 'sound') setSound(asked.on);
      else if (asked.kind === 'focus' && headline !== null) { finish(); begin(); focus(); }
      else if (asked.kind === 'hello') tell('ready');
    });
    view.addEventListener('pointerdown', finish, true);
    for (const event of ['focus', 'blur']) {
      view.addEventListener(event, e => {
        if (event === 'blur' && typed && e.target.id === 'ta') finish();
        if (e.target.id === 'ta') tell(event === 'focus' ? 'focused' : 'blurred');
      }, true);
    }
    for (const kind of ['beforeinput', 'compositionstart']) {
      view.addEventListener(kind, event => {
        if (event.isTrusted && event.target.id === 'ta') typed ? finish() : begin();
      }, true);
    }
    view.addEventListener('keydown', event => {
      if (handleEscape(event, () => tell('leave'))) return;
      if (typed) finish();
      if (event.key === 'F6') event.stopPropagation();
      // A preview has no file, search or save UI. Keep browser navigation available.
      if ((event.metaKey || event.ctrlKey) && !['a', 'c', 'v', 'x', 'z', 'y'].includes(event.key.toLowerCase())) {
        event.stopPropagation();
      }
      if (!typed && (event.metaKey || event.ctrlKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);
    tell('ready');
    return { get typing() { return Boolean(auto?.running); } };
  }

  // The scroll illustration only adds or removes a suffix of the same draft.
  // Keep the motion independent of the editable hero, undo history and audio.
  function linePreview({ state, ta, layout, place, renderLines }) {
    return (text, returning) => {
      if (typeof text !== 'string' || !text.length || text.length > 400 ||
          !Number.isFinite(returning) || returning < 0 || returning > 1) return;
      const old = state.text;
      if (text !== old) {
        let start = 0;
        while (start < old.length && old[start] === text[start]) start++;
        ta.value = state.text = text;
        state.anchor = state.caret = text.length;
        layout(start, old.length - start, text.length - start);
      }
      place(0, 0, undefined, returning);
      if (text !== old) renderLines();
    };
  }

  // Only the inert tools illustration receives this bridge. All changes go through
  // the editor's normal layout, history, search and page rendering.
  function toolPreview({ state, ta, setText, onInput, find, spread, edits, accessibility, goTo, get, repaint }) {
    function reading(on) {
      if (state.reading !== on) accessibility.command('readingMode');
    }
    return {
      reset(text, caret = text.length) {
        find.close(false);
        spread.set(false);
        reading(false);
        edits.clear();
        state.title = 'The night train';
        setText(text, { caret });
      },
      append(text) {
        ta.setRangeText(text, ta.value.length, ta.value.length, 'end');
        onInput();
      },
      undo: () => edits.undo(),
      redo: () => edits.redo(),
      find(word, replacement) {
        get('findIn').value = word;
        get('replaceIn').value = replacement;
        get('replaceStatus').textContent = '';
        find.start(true);
        goTo(state.text.indexOf(word));
      },
      replace() {
        const before = state.text;
        const word = get('findIn').value, replacement = get('replaceIn').value;
        get('replaceOne').click();
        const end = state.caret, start = end - replacement.length;
        if (state.text === before || state.text.slice(start, end) !== replacement) return false;
        // The real search no longer matches. Keep the new word marked in the
        // illustration while the two fields still show the original edit.
        state.found = { hits: [{ s: start, e: end }], cur: 0 };
        repaint();
        get('replaceStatus').textContent = 'Replaced “' + word + '” with “' + replacement + '”.';
        return true;
      },
      pages(on) { spread.set(on); },
      reading,
    };
  }

  const api = { is, memoryStore, cadence, typeOut, command, handleEscape, install, linePreview, toolPreview };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.TypelightShowcase = api;
})();
