(() => {
  'use strict';

  const TITLE_LIMIT = 120;
  function volumePreference(value) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
  }
  function gainFor(volume, sound = true) {
    return sound ? .9 * volumePreference(volume) : 0;
  }
  function titleValue(value) {
    if (typeof value !== 'string') throw new Error('Enter a text name.');
    const title = value.trim().replace(/\s+/g, ' ');
    if (title.length > TITLE_LIMIT) throw new Error(`Use ${TITLE_LIMIT} characters or fewer.`);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(title)) {
      throw new Error('The name contains unsupported control characters.');
    }
    return title;
  }

  // The current text's name as it is shown on its button: the name itself, never empty.
  function displayName(title) {
    const name = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim() : '';
    return name ? { text: name, label: `Rename ${name}`, untitled: false }
      : { text: 'Untitled text', label: 'Rename Untitled text', untitled: true };
  }

  function install({ state, savePreferences, applyVolume, rename, focusWriting, preview = () => {}, desktop = false }) {
    const settings = document.getElementById('settingsDialog');
    // The name of the text in the machine; clicking it renames the text. On the desktop it is
    // the window's title, at the top; in a browser it sits beside the word count.
    const nameButton = document.createElement('button');
    nameButton.type = 'button'; nameButton.id = 'docName'; nameButton.className = 'doc-name';
    nameButton.dataset.help = 'Rename this text (F2)';
    if (desktop) document.body.append(nameButton);
    else document.getElementById('count').before(nameButton);

    const dialog = document.createElement('dialog');
    dialog.id = 'renameTextDialog';
    dialog.className = 'reading-help rename-text-dialog';
    dialog.setAttribute('aria-labelledby', 'renameTextTitle');
    dialog.innerHTML = `
      <form>
        <h1 id="renameTextTitle">Name this text</h1>
        <label for="currentTitleInput">Name</label>
        <input id="currentTitleInput" type="text" maxlength="${TITLE_LIMIT}" autocomplete="off"
          spellcheck="false" aria-describedby="renameTextHint renameTextError" autofocus>
        <p id="renameTextHint">Leave the name empty to make this text untitled.</p>
        <p id="renameTextError" role="alert"></p>
        <div class="rename-text-actions">
          <button type="button" id="cancelCurrentTitle">Cancel</button>
          <button type="submit" class="ui-primary" id="saveCurrentTitle">Save name</button>
        </div>
      </form>`;
    document.body.appendChild(dialog);
    const volume = settings.querySelector('#writingVolume');
    const output = settings.querySelector('#writingVolumeValue');
    const enabled = settings.querySelector('#writingSoundEnabled');
    const input = dialog.querySelector('#currentTitleInput');
    const error = dialog.querySelector('#renameTextError');
    let returnFocus = null, ringBack = false, writingSelection = null;

    function paintName() {
      const shown = displayName(state.title);
      if (nameButton.textContent !== shown.text) nameButton.textContent = shown.text;
      if (nameButton.getAttribute('aria-label') !== shown.label) nameButton.setAttribute('aria-label', shown.label);
      nameButton.classList.toggle('untitled', shown.untitled);
    }
    function refresh() {
      volume.value = Math.round(volumePreference(state.volume) * 100);
      output.textContent = volume.value + '%';
      enabled.checked = state.sound;
      settings.classList.toggle('sound-off', !state.sound);
      paintName();
    }
    function openRename() {
      if (dialog.open) return true;
      [returnFocus, ringBack] = globalThis.TypelightAccessibility?.focusOrigin?.() ?? [document.activeElement, false];
      const writing = document.getElementById('ta');
      writingSelection = writing ? { value: writing.value, start: writing.selectionStart,
        end: writing.selectionEnd, direction: writing.selectionDirection } : null;
      input.value = state.title || '';
      input.removeAttribute('aria-invalid');
      error.textContent = '';
      dialog.showModal();
      input.focus({ preventScroll: true });
      input.select();
      return true;
    }
    volume.addEventListener('input', () => {
      state.volume = volumePreference(Number(volume.value) / 100);
      applyVolume(); refresh(); savePreferences();
    });
    volume.addEventListener('change', () => { if (state.sound) preview(); });    // a key, at the volume let go at
    enabled.addEventListener('change', () => {
      state.sound = enabled.checked;
      applyVolume(); refresh(); savePreferences();
      if (state.sound) preview();
    });
    nameButton.addEventListener('click', openRename);
    dialog.querySelector('#cancelCurrentTitle').addEventListener('click', () => dialog.close());
    dialog.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      try {
        const title = titleValue(input.value);
        rename(title);
        refresh();
        dialog.close();
      } catch (failure) {
        error.textContent = failure?.message || 'The name could not be saved. Try again.';
        input.setAttribute('aria-invalid', 'true');
        input.focus({ preventScroll: true });
      }
    });
    dialog.addEventListener('close', () => {
      if (returnFocus?.isConnected && !returnFocus.closest('[inert]') && !returnFocus.disabled) {
        const restore = globalThis.TypelightAccessibility?.restoreFocus;
        if (restore) restore(returnFocus, ringBack); else returnFocus.focus({ preventScroll: true });
      } else focusWriting();
      const writing = document.getElementById('ta');
      if (writingSelection && writing?.value === writingSelection.value) {
        writing.setSelectionRange(writingSelection.start, writingSelection.end, writingSelection.direction);
        writing.dispatchEvent(new Event('select'));
      }
    });
    window.addEventListener('keydown', event => {
      if (event.key === 'F2' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey &&
          document.activeElement === document.getElementById('ta')) {
        event.preventDefault(); event.stopImmediatePropagation(); openRename();
      }
    }, true);
    refresh();
    return { refresh, paintName, command: action => action === 'renameCurrent' && openRename() };
  }

  const api = { TITLE_LIMIT, volumePreference, gainFor, titleValue, displayName, install };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.TypelightWritingOptions = api;
})();
