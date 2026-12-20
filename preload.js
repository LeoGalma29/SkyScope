const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  fetchStates: (bbox) => ipcRenderer.invoke('fetch-states', bbox),
  flightInfo: (hex, callsign) => ipcRenderer.invoke('flight-info', { hex, callsign }),
  keyStatus: () => ipcRenderer.invoke('key-status'),
  setKey: (k) => ipcRenderer.invoke('set-key', k),
  openExternal: (url) => ipcRenderer.invoke('open-external', url)
});
