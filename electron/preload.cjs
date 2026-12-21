const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dusk', {
  invoke(method, payload) {
    if (typeof method !== 'string') throw new Error('Invalid action');
    return ipcRenderer.invoke('dusk:invoke', method, payload ?? {});
  },
  onEvent(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('dusk:event', listener);
    return () => ipcRenderer.removeListener('dusk:event', listener);
  },
  platform: process.platform,
  versions: {
    chrome: process.versions.chrome,
    electron: process.versions.electron,
  },
});
