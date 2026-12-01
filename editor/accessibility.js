(() => {
  const ZOOM_STEPS = [.75, 1, 1.25, 1.5, 1.75, 2];
  function preferences(value) {
    const p = value && typeof value === 'object' ? value : {};
    return { reading: p.reading === true, zoom: ZOOM_STEPS.includes(p.zoom) ? p.zoom : 1 };
  }
  function nextZoom(current, action) {
    if (!['zoomIn', 'zoomOut', 'zoomReset'].includes(action)) throw new Error('Unknown zoom action.');
    if (action === 'zoomReset') return 1;
    const index = ZOOM_STEPS.indexOf(preferences({ zoom: current }).zoom);
    return ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, index + (action === 'zoomIn' ? 1 : -1)))];
  }
  function documentName(sheet) {
    const clean = text => typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
    const name = clean(sheet?.title) || clean(sheet?.text) || 'Untitled text';
    return name.length > 64 ? name.slice(0, 61).trimEnd() + '…' : name;
  }
  function saveAnnouncements() {
    let lastError = '', recovering = false;
    return (error, saving) => {
      error = typeof error === 'string' ? error : '';
      let alert = '', status = '';
      if (error && error !== lastError) alert = 'Your text could not be saved. Export a copy. ' + error;
      if (error) recovering = true;
      else if (recovering && !saving) { status = 'Your writing is saved again.'; recovering = false; }
      lastError = error;
      return { alert, status };
    };
  }

  // What the corner buttons say on hover. Settings has a shortcut only where a menu carries it.
  function cornerTips({ desktop = false, mac = false } = {}) {
    const mod = mac ? '⌘' : 'Ctrl+';
    return {
      help: 'Keyboard shortcuts and how your texts are kept (F1)',
      settings: desktop ? `Reading light, size, and sound (${mod},)` : 'Reading light, text size, and sound',
    };
  }

  const SLIDERS = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor"' +
    ' stroke-width="1.4" stroke-linecap="round"><path d="M2 4h3.6M9.4 4H14M2 8h7.6M13.4 8H14M2 12h1.6M7.4 12H14"/>' +
    '<circle cx="7.5" cy="4" r="1.9"/><circle cx="11.5" cy="8" r="1.9"/><circle cx="5.5" cy="12" r="1.9"/></svg>';

  // What had focus when a dialog opened, and whether to ring it again: focus goes back there on
  // closing, ringed only if the dialog was opened from the keyboard while it showed its ring
  // (a click leaves no ring, however the dialog is closed).
  let lastInput = 'pointer';
  function focusOrigin() {
    const element = document.activeElement;
    return [element, lastInput === 'keyboard' && Boolean(element?.matches?.(':focus-visible'))];
  }
  // Focus goes back without its ring (browsers ring it after Escape, or after any programmatic
  // focus once a key was pressed) until a key is pressed there, or focus moves on.
  function restoreFocus(element, ringed) {
    element.focus({ preventScroll: true });
    if (ringed || document.activeElement !== element) return;
    element.dataset.quietFocus = '';
    const clear = () => {
      delete element.dataset.quietFocus;
      element.removeEventListener('blur', clear);
      window.removeEventListener('keydown', clear, true);
    };
    element.addEventListener('blur', clear);
    window.addEventListener('keydown', clear, true);
  }

  const CROSS = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false" fill="none" stroke="currentColor"' +
    ' stroke-width="1.5" stroke-linecap="round"><path d="M3 3l6 6M9 3l-6 6"/></svg>';

  function install({ state, save, measure, desktop, demo = false, focusWriting, changed = () => {}, opened = () => {} }) {
    const root = document.documentElement;
    window.addEventListener('pointerdown', () => { lastInput = 'pointer'; }, true);
    window.addEventListener('keydown', () => { lastInput = 'keyboard'; }, true);
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || '');
    const tips = cornerTips({ desktop: Boolean(desktop), mac });
    const panels = [];
    // A corner button and the modal it opens; focus goes back where it came from.
    function panel({ id, buttonId, buttonClass, face, label, tip, title, closeId, html, className = '' }) {
      const button = document.createElement('button');
      button.id = buttonId; button.className = buttonClass; button.type = 'button';
      button.innerHTML = face;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-controls', id);
      button.dataset.help = tip;
      const dialog = document.createElement('dialog');
      dialog.id = id; dialog.className = ('reading-help ' + className).trim();
      dialog.setAttribute('aria-labelledby', id + 'Title');
      // Close where the platform's windows have it: at the left on a Mac, at the right elsewhere.
      const close = `<button type="button" class="dialog-close" id="${closeId}" aria-label="Close ${title.toLowerCase()}" autofocus>${CROSS}</button>`;
      const heading = `<h1 id="${id}Title">${title}</h1>`;
      dialog.innerHTML = `
        <div class="reading-help-heading${mac ? ' close-first' : ''}">${mac ? close + heading : heading + close}</div>${html}`;
      let returnFocus = null, ringBack = false;
      const item = {
        button, dialog,
        open() {
          for (const other of panels) if (other !== item && other.dialog.open) other.dialog.close();
          if (!dialog.open) { [returnFocus, ringBack] = focusOrigin(); dialog.showModal(); }
          return true;
        },
      };
      button.addEventListener('click', item.open);
      dialog.querySelector('#' + closeId).addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => {
        if (returnFocus?.isConnected && !returnFocus.closest('[inert]') && !returnFocus.disabled) {
          restoreFocus(returnFocus, ringBack);
        }
        else focusWriting();
      });
      panels.push(item);
      return item;
    }

    const settings = panel({
      id: 'settingsDialog', buttonId: 'bSettings', buttonClass: 'reading-help-button settings-button',
      face: SLIDERS, label: 'Settings', tip: tips.settings, title: 'Settings', closeId: 'closeSettings',
      className: 'settings-dialog',
      html: window.TypelightSettings.content({ desktop: Boolean(desktop), demo, platform: window.typelightHost?.platform || '' }) });

    const help = panel({
      id: 'readingHelp', buttonId: 'bHelp', buttonClass: 'reading-help-button', className: 'help-dialog',
      face: '?', label: 'Help', tip: tips.help, title: 'Help', closeId: 'closeHelp',
      html: window.TypelightHelp.content({ desktop: Boolean(desktop), demo, mac }) });

    document.body.append(settings.button, help.button, settings.dialog, help.dialog);
    let zooming = Promise.resolve();
    const get = id => settings.dialog.querySelector('#' + id);
    function sync() {
      root.classList.toggle('reading-mode', state.reading);
      get('readingMode').checked = state.reading;
      get('zoomValue').textContent = Math.round(state.zoom * 100) + '%';
      get('zoomOut').disabled = state.zoom <= ZOOM_STEPS[0];
      get('zoomIn').disabled = state.zoom >= ZOOM_STEPS.at(-1);
      get('zoomReset').disabled = state.zoom === 1;
      if (!desktop) root.style.setProperty('--text-scale', state.zoom);
      else root.style.setProperty('--ui-zoom', state.zoom);   // window chrome keeps its native size
      changed();
    }
    async function zoom(action, initial = false) {
      const value = initial ? state.zoom : nextZoom(state.zoom, action);
      try {
        if (desktop) await desktop.zoom(value);
        state.zoom = value;
        sync(); measure();
        if (!initial) save();
        get('readingFeedback').textContent = '';
      } catch {
        get('readingFeedback').textContent = 'Could not change the size. Your text is unchanged.';
      }
    }
    function command(action) {
      if (action === 'help') return help.open();
      if (action === 'settings') { opened(); return settings.open(); }
      if (action === 'readingMode') {
        state.reading = !state.reading; sync(); save(); return true;
      }
      if (['zoomIn', 'zoomOut', 'zoomReset'].includes(action)) {
        zooming = zooming.then(() => zoom(action)); return zooming;
      }
      return false;
    }
    settings.button.addEventListener('click', opened);
    get('readingMode').addEventListener('change', () => command('readingMode'));
    for (const action of ['zoomIn', 'zoomOut', 'zoomReset']) get(action).addEventListener('click', () => command(action));
    window.addEventListener('keydown', event => {
      if (event.key === 'F1') { event.preventDefault(); event.stopImmediatePropagation(); command('help'); return; }
      const modKey = mac ? event.metaKey : event.ctrlKey;
      const action = modKey && !event.altKey && ({ '+': 'zoomIn', '=': 'zoomIn', '-': 'zoomOut', '0': 'zoomReset' })[event.key];
      if (action) { event.preventDefault(); event.stopImmediatePropagation(); command(action); }
    }, true);
    sync();
    return { command, refresh: sync, initialize: () => zoom(null, true) };
  }

  const api = { preferences, nextZoom, documentName, saveAnnouncements, cornerTips, focusOrigin, restoreFocus, install };
  if (typeof module !== 'undefined') module.exports = api;
  else window.TypelightAccessibility = api;
})();
