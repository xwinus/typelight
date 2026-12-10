(() => {
  if (!window.typelightHost) return;
  const drag = document.createElement('div');
  drag.className = 'window-drag';
  drag.setAttribute('aria-hidden', 'true');
  document.body.append(drag);
  document.documentElement.dataset.platform = window.typelightHost.platform;
  const stamp = document.createElement('div');
  stamp.className = 'desk-mark';
  stamp.setAttribute('aria-hidden', 'true');
  document.getElementById('desk').append(stamp);
  const actions = document.createElement('div');
  actions.className = 'drawer-actions';
  const heading = document.createElement('span');
  heading.textContent = 'Your texts';
  // The drawer is the texts folder: its header opens it. The portable backup stays in the
  // File menu, out of sight here.
  const folder = document.createElement('button');
  folder.type = 'button';
  folder.id = 'bFolder';
  folder.textContent = { darwin: 'Show in Finder', win32: 'Show in Explorer' }[window.typelightHost.platform] || 'Open folder';
  folder.setAttribute('aria-label', folder.textContent + ': the folder that holds your texts');
  folder.addEventListener?.('click', () => window.typelightDesktop.revealFolder());
  const backup = document.getElementById('bBackup');
  const kept = document.createElement('span');
  kept.hidden = true;
  kept.append(backup);
  actions.append(heading, folder, kept);
  document.getElementById('drawer').prepend(actions);
  // The toolbar keeps what is reached for while writing, in three groups: the texts (drawer,
  // pages, a new one), finding, and the room (even light, sound). Opening and exporting files
  // and the lamp's brightness live in the menus and Settings; their buttons stay, out of sight,
  // so the menus, shortcuts, and menu letters still work them.
  const nav = document.getElementById('hud').querySelector('nav');
  for (const id of ['bDrawer', 'bPages', 'bNew', 'bFind', 'bRead', 'bSound']) nav.append(document.getElementById(id));
  const offToolbar = document.createElement('span');
  offToolbar.className = 'off-toolbar';
  offToolbar.hidden = true;
  offToolbar.append(...['bOpen', 'bSave', 'bLamp'].map(id => document.getElementById(id)));
  document.body.append(offToolbar);
  const status = document.createElement('span');
  status.className = 'desktop-status';
  status.setAttribute('role', 'img');
  status.setAttribute('aria-live', 'off');
  // Nothing is written over the paper. The text's name and its length are pencilled at the top
  // of its sheets (running-head.js); its name button stays out of sight with the menus' buttons
  // (Rename Current Text… works it). Whether it is safe is a dot on the drawer's tool, since every
  // text is a file in the drawer's folder; and a word said for a moment (the count's message)
  // shows above the toolbar.
  const count = document.getElementById('count');
  offToolbar.append(document.getElementById('docName'));
  document.getElementById('hud').append(status);
  document.body.append(count);
  window.TypelightRunningHead?.pencil(document.getElementById('pages'), document.getElementById('docName'), count);
  window.TypelightLampLight?.follow(document.getElementById('head'), document.getElementById('hud'));
  const alert = document.createElement('div');
  alert.id = 'saveAlert'; alert.className = 'sr-only'; alert.setAttribute('role', 'alert');
  const recovery = document.createElement('div');
  recovery.id = 'saveRecovery'; recovery.className = 'sr-only'; recovery.setAttribute('role', 'status');
  document.body.append(alert, recovery);
  const announce = window.TypelightAccessibility.saveAnnouncements();
  window.addEventListener('typelight:state', ({ detail }) => {
    const exact = count.dataset.exactCount || count.textContent;
    if (count.title !== exact) count.title = exact;
    const summary = detail.librarySummary || 'Your texts';
    if (heading.textContent !== summary) heading.textContent = summary;
    const text = detail.error ? 'Not saved — export a copy' : detail.saving ? 'Saving…' : 'Saved on this device';
    const error = String(Boolean(detail.error));
    const title = detail.error || 'Every text is a file in your texts folder, saved as you write.';
    if (status.textContent !== text) status.textContent = text;
    if (status.getAttribute('aria-label') !== text) status.setAttribute('aria-label', text);
    if (status.dataset.error !== error) status.dataset.error = error;
    const saving = String(Boolean(detail.saving));
    if (status.dataset.saving !== saving) status.dataset.saving = saving;
    if (status.title !== title) status.title = title;
    const message = announce(detail.error, detail.saving);
    if (message.alert) { alert.textContent = message.alert; recovery.textContent = ''; }
    else if (!detail.error) alert.textContent = '';
    if (message.status) recovery.textContent = message.status;
    document.title = (detail.title || 'Untitled') + ' — Typelight';
  });
})();
