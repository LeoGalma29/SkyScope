const { app, BrowserWindow, ipcMain, net, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const cfgPath = () => path.join(app.getPath('userData'), 'settings.json');
const readCfg = () => { try { return JSON.parse(fs.readFileSync(cfgPath(), 'utf8')); } catch { return {}; } };
const writeCfg = (c) => fs.writeFileSync(cfgPath(), JSON.stringify(c));

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 800, backgroundColor: '#0b1220', title: 'SkyScope',
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  win.setMenuBarVisibility(false);
  win.loadFile('index.html');
}

async function getJson(url, headers = {}) {
  try {
    const r = await net.fetch(url, { headers });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

// ---- posizioni live (OpenSky) ----
ipcMain.handle('fetch-states', async (_e, bbox) => {
  const { lamin, lomin, lamax, lomax } = bbox;
  const url = `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`;
  try {
    const r = await net.fetch(url);
    if (!r.ok) return { error: `HTTP ${r.status}`, status: r.status, retryAfter: r.headers.get('x-rate-limit-retry-after-seconds') };
    return await r.json();
  } catch (err) {
    return { error: String(err) };
  }
});

// ---- orari schedulati/reali (AeroDataBox, richiede chiave RapidAPI) ----
async function getSchedule(hex, key) {
  const headers = { 'x-rapidapi-key': key, 'x-rapidapi-host': 'aerodatabox.p.rapidapi.com' };
  for (const off of [0, -1]) {
    const ds = new Date(Date.now() + off * 864e5).toISOString().slice(0, 10);
    try {
      const r = await net.fetch(`https://aerodatabox.p.rapidapi.com/flights/icao24/${hex}/${ds}`, { headers });
      if (r.status === 401 || r.status === 403) return { error: 'Chiave API non valida' };
      if (r.status === 429) return { error: 'Limite di richieste raggiunto' };
      if (!r.ok) continue;
      const arr = await r.json();
      if (!Array.isArray(arr) || !arr.length) continue;
      const live = ['EnRoute', 'Departed', 'Approaching', 'Delayed'];
      const f = arr.find(x => live.includes(x.status)) || arr[arr.length - 1];
      const leg = (l) => l && ({
        airport: l.airport?.name, city: l.airport?.municipalityName,
        iata: l.airport?.iata, icao: l.airport?.icao,
        scheduled: l.scheduledTime?.local,
        revised: l.revisedTime?.local,
        actual: l.runwayTime?.local || l.actualTime?.local
      });
      return { number: f.number, status: f.status, airline: f.airline?.name, dep: leg(f.departure), arr: leg(f.arrival) };
    } catch { /* prova il giorno prima */ }
  }
  return { error: 'Nessun dato orari per questo volo' };
}

// ---- foto (più fonti), aeromobile, età, rotta ----
const cache = new Map();
const absUrl = (u, base) => { try { return new URL(u, base).href; } catch { return null; } };
ipcMain.handle('flight-info', async (_e, { hex, callsign }) => {
  const hit = cache.get(hex);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;
  const cs = (callsign || '').trim();
  const key = readCfg().adbKey;
  const [ps, ac, rt, sched, ad, meta] = await Promise.all([
    getJson(`https://api.planespotters.net/pub/photos/hex/${hex}`),
    getJson(`https://api.adsbdb.com/v0/aircraft/${hex}`),
    cs ? getJson(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`) : null,
    key ? getSchedule(hex, key) : null,
    getJson(`https://www.airport-data.com/api/ac_thumb.json?m=${hex.toUpperCase()}&n=3`),
    getJson(`https://opensky-network.org/api/metadata/aircraft/icao/${hex}`)
  ]);
  const a = ac?.response?.aircraft;
  const reg = a?.registration || meta?.registration || null;

  // raccolta foto da più fonti, senza duplicati
  const photos = [];
  const add = (src, link, by, source) => {
    const u = absUrl(src);
    if (u && !photos.some(x => x.src === u)) photos.push({ src: u, link: absUrl(link, 'https://www.airport-data.com/') , by: by || null, source });
  };
  const addPS = (j) => (j?.photos || []).forEach(p => add(p.thumbnail_large?.src || p.thumbnail?.src, p.link, p.photographer, 'Planespotters.net'));
  addPS(ps);
  if (!photos.length && reg) addPS(await getJson(`https://api.planespotters.net/pub/photos/reg/${encodeURIComponent(reg)}`));
  (ad?.data || []).forEach(d => add(d.image, d.link, d.photographer, 'airport-data.com'));
  if (a?.url_photo || a?.url_photo_thumbnail) {
    add(a.url_photo || a.url_photo_thumbnail, reg ? `https://www.airport-data.com/aircraft/${encodeURIComponent(reg)}.html` : null, null, 'airport-data.com');
  }

  const ap = (x) => x && ({ iata: x.iata_code, icao: x.icao_code, name: x.name, city: x.municipality });
  const r = rt?.response?.flightroute;
  const v = {
    photos: photos.slice(0, 6),
    aircraft: a ? { type: a.type, maker: a.manufacturer, reg: a.registration, owner: a.registered_owner }
      : (meta ? { type: meta.model, maker: meta.manufacturerName, reg: meta.registration, owner: meta.operator || meta.owner } : null),
    age: meta ? { built: meta.built || null, firstFlight: meta.firstFlightDate || null } : null,
    route: r ? { airline: r.airline?.name, origin: ap(r.origin), dest: ap(r.destination) } : null,
    schedule: sched,
    hasKey: !!key
  };
  cache.set(hex, { t: Date.now(), v });
  return v;
});

ipcMain.handle('key-status', () => !!readCfg().adbKey);
ipcMain.handle('set-key', (_e, k) => {
  const c = readCfg();
  if (k && k.trim()) c.adbKey = k.trim(); else delete c.adbKey;
  writeCfg(c);
  cache.clear();
  return !!c.adbKey;
});
ipcMain.handle('open-external', (_e, url) => {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && (u.hostname.endsWith('planespotters.net') || u.hostname.endsWith('airport-data.com'))) shell.openExternal(url);
  } catch { /* ignora */ }
});

app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://tile.openstreetmap.org/*'] },
    (details, cb) => {
      details.requestHeaders['User-Agent'] = 'SkyScope/1.0 (desktop flight tracker)';
      details.requestHeaders['Referer'] = 'https://skyscope.app/';
      cb({ requestHeaders: details.requestHeaders });
    }
  );
  createWindow();
});
app.on('window-all-closed', () => app.quit());
