const { app, Menu } = require('electron');

const REVEAL = { darwin: 'Show Current Text in Finder', win32: 'Show Current Text in Explorer' }[process.platform] ||
  'Show Current Text in Folder';

function installMenu(command) {
  const item = (label, action, accelerator) => ({ label, accelerator, click: () => command(action) });
  const separator = { type: 'separator' };
  const mac = process.platform === 'darwin';
  // Settings where each platform keeps them: the application menu on a Mac, Edit elsewhere.
  const settings = item('Settings…', 'settings', 'CmdOrCtrl+,');
  const template = [
    ...(mac ? [{ label: app.name, submenu: [
      { role: 'about' }, separator, settings, separator, { role: 'services' }, separator,
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, separator, { role: 'quit' },
    ] }] : []),
    { label: 'File', submenu: [
      item('New Text', 'bNew', 'CmdOrCtrl+N'), item('Open…', 'bOpen', 'CmdOrCtrl+O'),
      item('Rename Current Text…', 'renameCurrent', 'CmdOrCtrl+Shift+N'), separator,
      item('Save', 'saveNow', 'CmdOrCtrl+S'), item('Save a Copy…', 'bSave', 'CmdOrCtrl+Shift+S'),
      separator, item(REVEAL, 'revealText'), item('Show Texts Folder', 'revealFolder'),
      item('Move Current Text into Texts Folder', 'adopt'), item('Choose Texts Folder…', 'chooseFolder'),
      separator, item('Version History…', 'history'),
      item('Show Automatic Backups', 'backups'), item('Recover from Snapshot…', 'restore'),
      item('Back Up Library…', 'bBackup'),
      separator, item('Print…', 'print', 'CmdOrCtrl+P'), separator,
      { role: mac ? 'close' : 'quit' },
    ] },
    { label: 'Edit', submenu: [
      item('Undo', 'undo', 'CmdOrCtrl+Z'), item('Redo', 'redo', 'CmdOrCtrl+Shift+Z'), separator,
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      item('Copy Entire Text', 'copyText', 'CmdOrCtrl+Shift+C'), separator,
      item('Find…', 'bFind', 'CmdOrCtrl+F'),
      item('Find and Replace…', 'replace', 'CmdOrCtrl+Shift+F'),
      ...(mac ? [] : [separator, settings]),
    ] },
    { label: 'View', submenu: [
      item('Drawer', 'bDrawer', 'CmdOrCtrl+Shift+D'), item('Page Overview', 'bPages', 'CmdOrCtrl+Shift+P'),
      item('Return to Writing', 'focus', 'CmdOrCtrl+1'), separator,
      item('Adjust Lamplight', 'bLamp', 'CmdOrCtrl+Shift+L'),
      item('Toggle Typewriter Sound', 'bSound', 'CmdOrCtrl+Shift+M'), separator,
      { id: 'readingMode', type: 'checkbox', label: 'Even Reading Light',
        accelerator: 'CmdOrCtrl+Shift+R', click: () => command('readingMode') },
      item('Zoom In', 'zoomIn', 'CmdOrCtrl+Plus'), item('Zoom Out', 'zoomOut', 'CmdOrCtrl+-'),
      item('Actual Size', 'zoomReset', 'CmdOrCtrl+0'), separator,
      { role: 'togglefullscreen' },
    ] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [item('Typelight Help', 'help', 'F1')] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { installMenu };
