(() => {
  'use strict';

  const LAMP_LEVELS = ['Low', 'Medium', 'Full'];
  const esc = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  // Where the texts folder is, said briefly: the home folder as ~, the last parts kept whole.
  function folderLabel(folder, home = '') {
    if (typeof folder !== 'string' || !folder.trim()) return '';
    const sep = folder.includes('\\') && !folder.includes('/') ? '\\' : '/';
    let shown = folder.replace(/[\\/]+$/, '') || folder;
    if (home && (shown === home || shown.startsWith(home + sep))) shown = '~' + shown.slice(home.length);
    const parts = shown.split(sep);
    return parts.length > 4 ? ['…', ...parts.slice(-3)].join(sep) : shown;
  }

  const row = (label, control, { id = '', note = '', noteId = '' } = {}) => `
    <div class="settings-row">
      <div class="settings-label"><span${id ? ` id="${id}"` : ''}>${label}</span>${
        note ? `<small${noteId ? ` id="${noteId}"` : ''}>${note}</small>` : ''}</div>
      <div class="settings-control">${control}</div>
    </div>`;
  const toggle = (id, label, describedBy = '') =>
    `<input type="checkbox" role="switch" class="settings-switch" id="${id}" aria-label="${label}"${
      describedBy ? ` aria-describedby="${describedBy}"` : ''}>`;
  const card = (id, title, body) => `
    <section class="settings-card" aria-labelledby="${id}"><h2 id="${id}">${title}</h2>${body}</section>`;

  // The body of the settings dialog. The ids are those the editor's modules bind to
  // (editor/accessibility.js, editor/writing-options.js, and install below).
  function content({ desktop = false, demo = false, platform = '' } = {}) {
    const size = desktop ? 'Interface size' : 'Text size';
    const reveal = { darwin: 'Show in Finder', win32: 'Show in Explorer' }[platform] || 'Open folder';
    const light = card('readingOptionsTitle', 'Light & reading',
      row('Desk lamp', `<div class="settings-segmented" role="radiogroup" aria-labelledby="lampLabel">${
        LAMP_LEVELS.map((name, level) => `<label><input type="radio" name="settingsLamp" value="${level}">${name}</label>`).join('')
      }</div>`, { id: 'lampLabel', note: 'How brightly the lamp lights the sheet.' }) +
      row('Even reading light', toggle('readingMode', 'Even reading light', 'readingModeNote'),
        { note: 'The whole sheet lit evenly, with crisp ink and a clear selection.', noteId: 'readingModeNote' }) +
      row(size, `<div class="settings-stepper" role="group" aria-labelledby="zoomLabel">
          <button type="button" id="zoomOut" aria-label="Decrease size">−</button>
          <output id="zoomValue" aria-live="polite">100%</output>
          <button type="button" id="zoomIn" aria-label="Increase size">+</button>
        </div><button type="button" id="zoomReset" class="settings-link">Reset</button>`,
      { id: 'zoomLabel', note: desktop ? 'Everything in the window, the toolbar included.' : 'The text on the sheet.' }) +
      '<p id="readingFeedback" class="settings-feedback" role="status"></p>');
    const sound = card('soundOptionsTitle', 'Sound',
      row('Typewriter sounds', toggle('writingSoundEnabled', 'Typewriter sounds'),
        { note: 'Keys, carriage, bell, paper, and drawer.' }) +
      row('<label for="writingVolume">Volume</label>', `<input id="writingVolume" type="range" min="0" max="100" step="1"
          aria-describedby="writingVolumeHelp"><output id="writingVolumeValue" for="writingVolume">100%</output>`,
      { note: 'Muting keeps your chosen volume.', noteId: 'writingVolumeHelp' }));
    const texts = card('settingsTextsTitle', 'Your texts', demo
      ? row('Demo', '', { note: 'One personal draft is saved in this browser. Sample texts start afresh on every visit.' }) +
        row('Version history', '<button type="button" id="demoHistory" aria-haspopup="dialog">About desktop…</button>',
          { note: 'Restore earlier versions in Typelight Desktop.' })
      : desktop
        ? row('Texts folder', `<button type="button" id="settingsRevealFolder">${reveal}</button>
            <button type="button" id="settingsChooseFolder">Change…</button>`,
          { note: '<span id="settingsFolderPath" class="settings-path">Your texts folder</span>' }) +
          '<p class="settings-aside">Changing the folder leaves the texts in the old one where they are; the drawer then shows the new folder.</p>'
        : row('Saved in this browser', '<button type="button" id="settingsBackup">Back up all texts</button>',
          { note: 'Texts stay on this device only. A backup downloads them all as one file.' }));
    return light + sound + texts;
  }

  // The controls this module owns: the lamp, and where the texts are kept.
  function install({ state, setLamp, host = null, backup = () => {} }) {
    const dialog = document.getElementById('settingsDialog');
    const lamps = [...dialog.querySelectorAll('input[name="settingsLamp"]')];
    for (const input of lamps) input.addEventListener('change', () => { if (input.checked) setLamp(Number(input.value)); });
    dialog.querySelector('#settingsBackup')?.addEventListener('click', backup);
    dialog.querySelector('#settingsRevealFolder')?.addEventListener('click', () => host?.revealFolder());
    const choose = dialog.querySelector('#settingsChooseFolder');
    choose?.addEventListener('click', async () => {
      choose.disabled = true;
      try { await host?.chooseFolder(); } finally { choose.disabled = false; }
    });
    const path = dialog.querySelector('#settingsFolderPath');
    async function refresh() {
      for (const input of lamps) input.checked = Number(input.value) === state.lamp;
      if (path && host?.textsFolder) {
        try {
          const { folder = '', home = '' } = await host.textsFolder() || {};
          path.textContent = folderLabel(folder, home) || 'Your texts folder';
          path.title = folder;
        } catch { path.textContent = 'Your texts folder'; }
      }
    }
    refresh();
    return { refresh };
  }

  const api = { LAMP_LEVELS, folderLabel, content, install };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.TypelightSettings = api;
})();
