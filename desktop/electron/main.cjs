const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { app, BrowserWindow, protocol, ipcMain, dialog, clipboard, session, Menu, shell } = require('electron');
const { openLibrary } = require('./library-recovery.cjs');
const { TextFolder } = require('./text-folder.cjs');
const { assetResponse } = require('./assets.cjs');
const { trustedFrame, validateMessage } = require('./policy.cjs');
const files = require('./files.cjs');
const history = require('./history.cjs');
const { installMenu } = require('./menu.cjs');

app.setName('Typelight');
protocol.registerSchemesAsPrivileged([{ scheme: 'typelight', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
} }]);

function checkLegacyApp() {
  if (process.platform !== 'darwin') return;
  let pids = '';
  try { pids = execFileSync('/usr/bin/pgrep', ['-x', 'Typelight'], { encoding: 'utf8' }); }
  catch (error) { if (error.status === 1) return; throw error; }
  if (pids.trim().split(/\s+/).some(pid => Number(pid) !== process.pid)) {
    throw new Error('Quit the earlier Typelight app before opening this version. Your texts have not been changed.');
  }
}

// Where the window's own buttons sit. desktop/web/electron.css mirrors them for the help button.
const TRAFFIC_LIGHTS = { x: 18, y: 16 };

async function start({ dataDirectory = process.env.TYPELIGHT_DATA_DIR, show = true } = {}) {
  const directory = path.resolve(dataDirectory || path.join(app.getPath('appData'), 'Typelight'));
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  app.setPath('userData', directory);
  if (!app.requestSingleInstanceLock()) { app.quit(); return null; }
  let window = null, ready = false, closing = false, quitting = false, mayClose = false;
  let library;
  const fail = error => dialog.showErrorBox('Your writing needs attention', error.message || String(error));
  app.on('second-instance', () => { if (window) { window.show(); window.focus(); } });
  await app.whenReady();
  if (!dataDirectory) checkLegacyApp();
  library = await openLibrary(directory, { dialog, shell });
  if (!library) { app.quit(); return null; }
  // The texts folder: chosen before, or Documents/Typelight (beside isolated test data).
  const folder = path.resolve(process.env.TYPELIGHT_TEXTS_DIR || TextFolder.savedFolder(directory) ||
    (dataDirectory ? path.join(directory, 'Texts') : path.join(app.getPath('documents'), 'Typelight')));
  const texts = new TextFolder({ library, directory, folder, trash: file => shell.trashItem(file) });
  let startupNotices = [];
  try { startupNotices = (await texts.sync()).notices; }
  catch (error) { fail(new Error('Your texts folder could not be read or written. Typelight will keep trying as you write.\n\n' + error.message)); }
  const notify = () => { if (window && ready && !window.isDestroyed()) window.webContents.send('typelight:changed'); };
  texts.watch(notify);
  const root = path.resolve(__dirname, '../..');
  protocol.handle('typelight', request => assetResponse(request, root));
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', event => event.preventDefault());

  ipcMain.on('typelight:seed', event => {
    event.returnValue = trustedFrame(event, window, true) ? library.values : {};
  });
  ipcMain.on('typelight:places', event => {
    event.returnValue = trustedFrame(event, window, true) ? texts.places() : {};
  });
  ipcMain.handle('typelight:request', async (event, message) => {
    if (!trustedFrame(event, window)) throw new Error('Untrusted desktop request.');
    validateMessage(message);
    switch (message.type) {
      case 'ready': {
        ready = true;
        const notices = startupNotices;
        startupNotices = [];
        return { notices };
      }
      case 'state': {
        const reading = Menu.getApplicationMenu()?.getMenuItemById('readingMode');
        if (reading) reading.checked = message.state?.reading === true;
        return true;
      }
      case 'save': return texts.sync(message.values);
      case 'save-changes': return texts.sync(message.changes);
      case 'sync': return texts.sync();
      case 'where': {
        const file = texts.fileOf(texts.machineId());
        return { file: file && path.basename(file), folder: texts.folder, home: app.getPath('home') };
      }
      case 'reveal-folder': return revealFolder();
      // From Settings; as from the File menu, the window reloads on the new folder.
      case 'choose-folder': await chooseFolder(); return true;
      case 'open': return openFiles(await files.openFiles(window));
      case 'open-paths': return openFiles(files.readPaths(message.paths));
      case 'export': return files.exportFile(window, message);
      case 'history-list': return history.listSnapshots(library);
      case 'history-contents': return history.snapshotContents(library, message.id);
      case 'history-document': return history.snapshotDocument(library, message.id, message.index, message.revision);
      case 'zoom': window.webContents.setZoomFactor(message.factor); return window.webContents.getZoomFactor();
    }
  });

  // Files chosen to open are edited where they lie: each takes the id of its text.
  function openFiles(opened) {
    return opened.map(file => {
      if (file.type === 'application/json' || !file.path) return file;
      try { return { ...file, id: texts.register(file.path, Buffer.from(file.data, 'base64')).id }; }
      catch { return file; }
    });
  }

  async function revealFolder() {
    const error = await shell.openPath(texts.folder);
    if (error) throw new Error(error);
    return true;
  }

  // Saves everything first, so that what is shown or moved is what was written.
  const flushed = () => window.webContents.executeJavaScript('window.typelightDesktop.saveNow(false)', true);

  async function chooseFolder() {
    const result = await dialog.showOpenDialog(window, { title: 'Choose the folder for your texts',
      defaultPath: texts.folder, buttonLabel: 'Use This Folder',
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'] });
    if (result.canceled || !result.filePaths.length) return;
    await flushed();
    await texts.useFolder(result.filePaths[0]);
    ready = false;
    window.webContents.reload();
  }

  async function command(action) {
    if (!ready || closing || !window) return;
    try {
      if (action === 'revealFolder') return await revealFolder();
      if (action === 'revealText') {
        await flushed();
        const file = texts.fileOf(texts.machineId());
        if (file && fs.existsSync(file)) shell.showItemInFolder(file); else await revealFolder();
        return;
      }
      if (action === 'chooseFolder') return await chooseFolder();
      if (action === 'adopt') {
        await flushed();
        const name = await texts.adopt(texts.machineId());
        await window.webContents.executeJavaScript(`window.typelightDesktop.notice(${JSON.stringify(
          name ? `Moved into your texts folder as “${name}”.` : 'This text is in your texts folder already.')})`, true);
        notify();
        return;
      }
      if (action === 'saveNow') return await window.webContents.executeJavaScript('window.typelightDesktop.saveNow()', true);
      if (action === 'backups') return await files.showBackups(library);
      if (action === 'restore') return await files.recoverSnapshot(window, library);
      if (action === 'print') return await files.printDocument(window);
      if (action === 'history') return await window.webContents.executeJavaScript('window.typelightHistory.open()', true);
      const value = await window.webContents.executeJavaScript(`window.typelightDesktop.command(${JSON.stringify(action)})`, true);
      if (action === 'copyText' && typeof value === 'string') clipboard.writeText(value);
    } catch (error) { fail(error); }
  }

  function createWindow() {
    ready = false; closing = false; mayClose = false;
    window = new BrowserWindow({ title: 'Typelight', width: 1180, height: 820, minWidth: 900, minHeight: 580,
      show: false, backgroundColor: '#14110f', titleBarStyle: 'hidden',
      ...(process.platform === 'darwin' ? { trafficLightPosition: TRAFFIC_LIGHTS } : {
        titleBarOverlay: { color: '#14110f', symbolColor: '#e8d9c3', height: 36 }, autoHideMenuBar: true,
      }),
      icon: path.join(root, 'icons/icon-512.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
        sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false,
        autoplayPolicy: 'no-user-gesture-required' },
    });
    // macOS can put the window buttons back in their default place (after tiling or a change
    // of size, for one); the help button in the page is placed opposite where they are set.
    if (process.platform === 'darwin') {
      const own = window;
      const keep = () => { if (!own.isDestroyed() && !own.isFullScreen()) own.setWindowButtonPosition(TRAFFIC_LIGHTS); };
      for (const event of ['resize', 'leave-full-screen', 'focus', 'show']) own.on(event, keep);
    }
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('zoom-changed', (_event, direction) => command(direction === 'in' ? 'zoomIn' : 'zoomOut'));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    window.webContents.on('render-process-gone', () => {
      ready = false;
      fail(new Error('The writing surface stopped. Reopen Typelight to recover the last saved state. Automatic backups remain in your library folder.'));
    });
    window.once('ready-to-show', () => { if (show) window.show(); });
    window.on('focus', () => { texts.markStale(); notify(); });
    window.on('close', event => {
      if (mayClose || !ready) return;
      event.preventDefault();
      if (closing) return;
      closing = true;
      let deadline;
      const timeout = new Promise((_, reject) => {
        deadline = setTimeout(() => reject(new Error('Saving took too long. Keep the window open and export a copy.')), 15000);
      });
      Promise.race([window.webContents.executeJavaScript('window.typelightDesktop.flush()'), timeout])
        .then(() => {
          try { library.checkpoint(); }
          catch (error) {
            throw new Error('The automatic backup could not be completed. Typelight has stayed open. ' +
              'Export a library backup to keep a separate copy, then resolve the problem below before closing again.\n\n' + error.message);
          }
          mayClose = true;
          window.close();
        })
        .catch(error => {
          closing = false; quitting = false;
          window.webContents.executeJavaScript('window.typelightDesktop.unlock()').catch(() => {});
          fail(error);
        }).finally(() => clearTimeout(deadline));
    });
    window.on('closed', () => { window = null; ready = false; });
    window.loadURL('typelight://app/index.html').catch(fail);
    return window;
  }

  app.on('before-quit', event => {
    quitting = true;
    if (window && !mayClose && ready) { event.preventDefault(); window.close(); }
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin' || quitting) app.quit(); });
  app.on('activate', () => { if (!window) createWindow(); else window.show(); });
  installMenu(command);
  createWindow();
  app.on('will-quit', () => texts.close());
  return { getWindow: () => window, library, texts, command };
}

module.exports = { start };
if (require.main === module) start().catch(error => {
  dialog.showErrorBox('Typelight could not open your library', error.message);
  app.exit(1);
});
