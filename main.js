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
  const url = `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}&extended=1`;
  try {
    const r = await net.fetch(url);
    if (!r.ok) return { error: `HTTP ${r.status}`, status: r.status, retryAfter: r.headers.get('x-rate-limit-retry-after-seconds') };
    return await r.json();
  } catch (err) {
    return { error: String(err) };
  }
});

// ---- orari schedulati/reali (AeroDataBox, richiede chiave RapidAPI) ----
function legOf(l) {
  return l && ({
    airport: l.airport?.name, city: l.airport?.municipalityName,
    iata: l.airport?.iata, icao: l.airport?.icao,
    scheduled: l.scheduledTime?.local,
    revised: l.revisedTime?.local,
    actual: l.runwayTime?.local || l.actualTime?.local
  });
}
function flightShape(f) {
  return { number: f.number, status: f.status, airline: f.airline?.name, dep: legOf(f.departure), arr: legOf(f.arrival) };
}

// ---- orari schedulati/reali per singolo volo (AeroDataBox, richiede chiave RapidAPI) ----
// ---- scelta della tratta corretta ----
// Lo stesso aereo fa più voli al giorno: si sceglie quello in corso adesso, non il primo della lista.
const toMs = (t) => t ? Date.parse(String(t).replace(' ', 'T')) : NaN;
const rad = (d) => d * Math.PI / 180;
function km(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
// un aereo in volo deve trovarsi ragionevolmente "tra" partenza e arrivo
function onTheWay(pos, from, to) {
  if (!pos || pos.ground || !from || !to) return true;
  const d = km(from, to);
  if (!(d > 20)) return true;
  return km(pos, from) + km(pos, to) <= d * 1.35 + 80;
}
const locOf = (x) => (x && typeof x.lat === 'number' && typeof x.lon === 'number') ? { lat: x.lat, lon: x.lon } : null;
function pickLeg(list, now, pos) {
  const t = (l) => toMs(l?.runwayTime?.local || l?.actualTime?.local || l?.revisedTime?.local || l?.scheduledTime?.local);
  let best = null, bestScore = Infinity;
  for (const f of list) {
    if (f.status === 'Canceled' || f.status === 'CanceledUncertain') continue;
    const dep = t(f.departure), arr = t(f.arrival);
    if (isNaN(dep) || isNaN(arr)) continue;
    if (now < dep - 45 * 60e3 || now > arr + 90 * 60e3) continue;      // fuori dalla finestra del volo
    if (!onTheWay(pos, locOf(f.departure?.airport?.location), locOf(f.arrival?.airport?.location))) continue;
    const score = Math.abs(now - (dep + arr) / 2);                      // il più vicino a metà volo
    if (score < bestScore) { best = f; bestScore = score; }
  }
  return best;
}

async function getSchedule(hex, key, pos) {
  const headers = { 'x-rapidapi-key': key, 'x-rapidapi-host': 'aerodatabox.p.rapidapi.com' };
  const now = Date.now();
  let sawData = false;
  for (const off of [0, -1, 1]) {
    const ds = new Date(now + off * 864e5).toISOString().slice(0, 10);
    try {
      const r = await net.fetch(`https://aerodatabox.p.rapidapi.com/flights/icao24/${hex}/${ds}`, { headers });
      if (r.status === 401 || r.status === 403) return { error: 'Chiave API non valida' };
      if (r.status === 429) return { error: 'Limite di richieste raggiunto' };
      if (!r.ok) continue;
      const arr = await r.json();
      if (!Array.isArray(arr) || !arr.length) continue;
      sawData = true;
      const f = pickLeg(arr, now, pos);
      if (f) return flightShape(f);
    } catch { /* prova il giorno successivo */ }
  }
  return { error: sawData ? 'Nessun volo in corso corrispondente a questo aereo' : 'Nessun dato orari per questo volo' };
}

// ---- orari schedulati/reali per aeroporto (FIDS AeroDataBox) ----
async function getAirportSchedule(code, direction, key) {
  const headers = { 'x-rapidapi-key': key, 'x-rapidapi-host': 'aerodatabox.p.rapidapi.com' };
  const codeType = code.trim().length === 3 ? 'iata' : 'icao';
  const from = new Date(); from.setUTCMinutes(0, 0, 0);
  const to = new Date(from.getTime() + 12 * 3600 * 1000);
  const fmt = d => d.toISOString().slice(0, 16);
  const dir = direction === 'arr' ? 'Arrival' : direction === 'dep' ? 'Departure' : 'Both';
  const url = `https://aerodatabox.p.rapidapi.com/flights/airports/${codeType}/${encodeURIComponent(code.trim().toUpperCase())}/${fmt(from)}/${fmt(to)}`
    + `?direction=${dir}&withLeg=true&withCancelled=true&withCodeshared=true&withCargo=false&withPrivate=false&withLocation=false`;
  try {
    const r = await net.fetch(url, { headers });
    if (r.status === 401 || r.status === 403) return { error: 'Chiave API non valida' };
    if (r.status === 429) return { error: 'Limite di richieste raggiunto' };
    if (r.status === 404) return { error: 'Aeroporto non trovato o non coperto da AeroDataBox' };
    if (!r.ok) return { error: `HTTP ${r.status}` };
    const j = await r.json();
    const deps = (j.departures || []).map(f => ({ ...flightShape(f), kind: 'dep' }));
    const arrs = (j.arrivals || []).map(f => ({ ...flightShape(f), kind: 'arr' }));
    return { flights: [...deps, ...arrs], windowFrom: fmt(from), windowTo: fmt(to) };
  } catch (err) {
    return { error: String(err) };
  }
}

// ---- foto (più fonti), aeromobile, età, rotta ----
const cache = new Map();
const absUrl = (u, base) => { try { return new URL(u, base).href; } catch { return null; } };
ipcMain.handle('flight-info', async (_e, { hex, callsign, lat, lon, ground }) => {
  const pos = (typeof lat === 'number' && typeof lon === 'number') ? { lat, lon, ground: !!ground } : null;
  const hit = cache.get(hex);
  if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.v;
  const cs = (callsign || '').trim();
  const key = readCfg().adbKey;
  const [ps, ac, rt, sched, ad, meta] = await Promise.all([
    getJson(`https://api.planespotters.net/pub/photos/hex/${hex}`),
    getJson(`https://api.adsbdb.com/v0/aircraft/${hex}`),
    cs ? getJson(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`) : null,
    key ? getSchedule(hex, key, pos) : null,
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
  // la rotta del database (per callsign) è statica e spesso errata: si scarta se non coerente con la posizione
  const ll = (x) => (x && typeof x.latitude === 'number' && typeof x.longitude === 'number') ? { lat: x.latitude, lon: x.longitude } : null;
  let route = null, routeRejected = false;
  if (r) {
    if (onTheWay(pos, ll(r.origin), ll(r.destination))) route = { airline: r.airline?.name, origin: ap(r.origin), dest: ap(r.destination) };
    else routeRejected = true;
  }
  const regs = [a?.registration, meta?.registration].filter(Boolean);
  const regAlt = regs.length === 2 && regs[0].toUpperCase() !== regs[1].toUpperCase() ? regs[1] : null;
  const v = {
    photos: photos.slice(0, 6),
    aircraft: a ? { type: a.type, icaoType: a.icao_type, maker: a.manufacturer, reg: a.registration, regAlt, owner: a.registered_owner }
      : (meta ? { type: meta.model, maker: meta.manufacturerName, reg: meta.registration, owner: meta.operator || meta.owner } : null),
    age: meta ? { built: meta.built || null, firstFlight: meta.firstFlightDate || null } : null,
    route, routeRejected,
    schedule: sched,
    hasKey: !!key
  };
  cache.set(hex, { t: Date.now(), v });
  return v;
});

ipcMain.handle('airport-schedule', async (_e, { code, direction }) => {
  const key = readCfg().adbKey;
  if (!key) return { error: 'Serve una chiave AeroDataBox (scheda Chiavi API nelle Impostazioni)' };
  if (!code || !code.trim()) return { error: 'Inserisci un codice aeroporto' };
  return getAirportSchedule(code, direction, key);
});

// ---- tipo di aeromobile (ICAO) per scegliere l'icona ----
ipcMain.handle('type-lookup', async (_e, hex) => {
  if (!/^[0-9a-fA-F]{6}$/.test(String(hex))) return { error: 'hex' };
  try {
    const r = await net.fetch(`https://api.adsbdb.com/v0/aircraft/${hex}`);
    if (r.status === 404) return { type: null };
    if (!r.ok) return { error: r.status };
    const j = await r.json();
    return { type: j?.response?.aircraft?.icao_type || null };
  } catch (e) { return { error: String(e) }; }
});

// ---- voli schedulati di un aeroporto (AeroDataBox) ----
ipcMain.handle('airport-board', async (_e, { code, offset, duration }) => {
  const key = readCfg().adbKey;
  if (!key) return { error: 'Chiave AeroDataBox mancante' };
  const c = String(code || '').toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(c)) return { error: 'Codice aeroporto non valido' };
  const type = c.length === 3 ? 'iata' : 'icao';
  const off = Math.max(-720, Math.min(720, parseInt(offset, 10) || 0));
  const dur = Math.max(10, Math.min(720, parseInt(duration, 10) || 360));
  const url = `https://aerodatabox.p.rapidapi.com/flights/airports/${type}/${c}?offsetMinutes=${off}&durationMinutes=${dur}` +
    `&withLeg=true&direction=Both&withCancelled=true&withCodeshared=false&withCargo=false&withPrivate=false&withLocation=false`;
  try {
    const r = await net.fetch(url, { headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': 'aerodatabox.p.rapidapi.com' } });
    if (r.status === 401 || r.status === 403) return { error: 'Chiave API non valida o piano non abilitato' };
    if (r.status === 429) return { error: 'Limite di richieste raggiunto' };
    if (r.status === 404) return { error: 'Aeroporto non trovato' };
    if (!r.ok) return { error: `Errore HTTP ${r.status}` };
    const j = await r.json();
    const t = (x) => x?.local || null;
    const norm = (f) => {
      const m = f.movement || {};
      return {
        number: f.number, status: f.status, airline: f.airline?.name, model: f.aircraft?.model, reg: f.aircraft?.reg,
        other: { iata: m.airport?.iata, icao: m.airport?.icao, name: m.airport?.name, city: m.airport?.municipalityName },
        sched: t(m.scheduledTime) || m.scheduledTimeLocal || null,
        revised: t(m.revisedTime) || m.revisedTimeLocal || null,
        actual: t(m.runwayTime) || m.runwayTimeLocal || m.actualTimeLocal || null,
        terminal: m.terminal, gate: m.gate
      };
    };
    const sort = (a, b) => String(a.sched || '').localeCompare(String(b.sched || ''));
    return { departures: (j.departures || []).map(norm).sort(sort), arrivals: (j.arrivals || []).map(norm).sort(sort) };
  } catch (e) { return { error: String(e) }; }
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
    const ok = ['planespotters.net','airport-data.com','rapidapi.com','opensky-network.org','openstreetmap.org','adsbdb.com','aerodatabox.com','leafletjs.com','electronjs.org'];
    if (u.protocol === 'https:' && ok.some(h => u.hostname === h || u.hostname.endsWith('.' + h))) shell.openExternal(url);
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
