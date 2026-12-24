const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  fetchStates: (bbox) => ipcRenderer.invoke('fetch-states', bbox),
  flightInfo: (hex, callsign, lat, lon, ground, heading) => ipcRenderer.invoke('flight-info', { hex, callsign, lat, lon, ground, heading }),
  keyStatus: () => ipcRenderer.invoke('key-status'),
  setKey: (k) => ipcRenderer.invoke('set-key', k),
  setOpenSky: (id, secret) => ipcRenderer.invoke('set-opensky', { id, secret }),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  typeLookup: (hex) => ipcRenderer.invoke('type-lookup', hex),
  airportBoard: (args) => ipcRenderer.invoke('airport-board', args),
  airports: () => ipcRenderer.invoke('airports'),
  setLang: (l) => ipcRenderer.invoke('set-lang', l),
  flightTrack: (hex) => ipcRenderer.invoke('flight-track', hex),
  flightHistory: (a) => ipcRenderer.invoke('flight-history', a),
  flightTrackAt: (a) => ipcRenderer.invoke('flight-track-at', a),
  plannedRoute: (a) => ipcRenderer.invoke('planned-route', a),
  setFpdbKey: (k) => ipcRenderer.invoke('set-fpdb-key', k)
});
