const { contextBridge, ipcRenderer, webUtils } = require('electron');

let seed = ipcRenderer.sendSync('typelight:seed');
let places = ipcRenderer.sendSync('typelight:places');
contextBridge.exposeInMainWorld('typelightHost', {
  takeSeed() { const values = seed; seed = null; return values; },
  takePlaces() { const value = places; places = null; return value; },
  saveChanges: true,
  platform: process.platform,
  postMessage: message => ipcRenderer.invoke('typelight:request', message),
  // Where a dropped file lies, so that it is opened in place rather than copied.
  pathForFile(file) { try { return webUtils.getPathForFile(file) || ''; } catch { return ''; } },
  // The texts folder has changed on disk, or the window has come back into use.
  onChanged(callback) { ipcRenderer.on('typelight:changed', () => callback()); },
});
