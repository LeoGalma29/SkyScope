const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  fetchStates: (bbox) => ipcRenderer.invoke('fetch-states', bbox),
  flightInfo: (hex, callsign, lat, lon, ground) => ipcRenderer.invoke('flight-info', { hex, callsign, lat, lon, ground }),
  keyStatus: () => ipcRenderer.invoke('key-status'),
  setKey: (k) => ipcRenderer.invoke('set-key', k),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  typeLookup: (hex) => ipcRenderer.invoke('type-lookup', hex),
  airportBoard: (args) => ipcRenderer.invoke('airport-board', args),
  airportSchedule: (code, direction) => ipcRenderer.invoke('airport-schedule', { code, direction })
});
