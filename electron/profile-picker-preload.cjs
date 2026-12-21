const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('duskPicker', {
  invoke(method, payload) {
    if (typeof method !== 'string') throw new Error('Invalid action');
    return ipcRenderer.invoke('dusk:picker-invoke', method, payload ?? {});
  },
  onEvent(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('dusk:picker-event', listener);
    return () => ipcRenderer.removeListener('dusk:picker-event', listener);
  },
});
