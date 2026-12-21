const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('duskOverlay', {
  invoke(method, payload) {
    if (typeof method !== 'string') throw new Error('Invalid action');
    return ipcRenderer.invoke('dusk:overlay-invoke', method, payload ?? {});
  },
  onEvent(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('dusk:overlay-event', listener);
    return () => ipcRenderer.removeListener('dusk:overlay-event', listener);
  },
  onAction(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('dusk:overlay-action', listener);
    return () => ipcRenderer.removeListener('dusk:overlay-action', listener);
  },
  platform: process.platform,
});
