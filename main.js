const { app, BrowserWindow, ipcMain, nativeTheme, net, session, shell, safeStorage, screen } = require('electron');
// stessa cartella dati di prima del cambio nome: chiavi, diario e impostazioni restano
{
  const p = require('path'), base = app.getPath('appData');
  const old = ['skyscope', 'SkyScope'].map(n => p.join(base, n));
  app.setPath('userData', old.find(d => require('fs').existsSync(d)) || old[0]);
}
const path = require('path');
const fs = require('fs');
const regDb = require('./regdb');

const cfgPath = () => path.join(app.getPath('userData'), 'settings.json');
const readCfg = () => { try { return JSON.parse(fs.readFileSync(cfgPath(), 'utf8')); } catch { return {}; } };
const writeCfg = (c) => { try { fs.writeFileSync(cfgPath(), JSON.stringify(c)); } catch { /* disco non scrivibile: si ignora */ } };

// ---- chiavi e segreti: cifrati con le credenziali di Windows (DPAPI) quando possibile ----
const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } };
function getSecret(name) {
  const v = readCfg()[name];
  if (typeof v !== 'string' || !v) return null;
  if (v.startsWith('enc:')) {
    try { return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')); } catch { return null; }
  }
  return v; // valore in chiaro di una versione precedente: verrà cifrato al prossimo salvataggio
}
function setSecret(c, name, value) {
  const v = (value || '').trim();
  if (!v) { delete c[name]; return; }
  c[name] = canEncrypt() ? 'enc:' + safeStorage.encryptString(v).toString('base64') : v;
}
// cifra le chiavi salvate in chiaro dalle versioni precedenti
function migrateSecrets() {
  if (!canEncrypt()) return;
  const c = readCfg(); let changed = false;
  for (const k of ['adbKey', 'osId', 'osSecret']) {
    if (typeof c[k] === 'string' && c[k] && !c[k].startsWith('enc:')) { setSecret(c, k, c[k]); changed = true; }
  }
  if (changed) writeCfg(c);
}

// ---- messaggi del processo principale, in italiano e inglese ----
let lang = 'it';
const MSG = {
  it: {
    osBadCreds: 'Client ID o secret OpenSky non validi', osHttp: 'Accesso OpenSky non riuscito (HTTP {0})',
    osNoToken: 'Risposta OpenSky senza token', osUnreachable: 'Server di accesso OpenSky non raggiungibile',
    badArea: 'Area non valida', badKey: 'Chiave API non valida', rateLimited: 'Limite di richieste raggiunto',
    noLeg: 'Nessun volo in corso corrispondente a questo aereo', noSchedule: 'Nessun dato orari per questo volo',
    badHex: 'Codice ICAO24 non valido', noAdbKey: 'Chiave AeroDataBox mancante: aggiungila nella scheda Chiavi API',
    badAirport: 'Codice aeroporto non valido', badKeyPlan: 'Chiave API non valida o piano non abilitato',
    airportNotFound: 'Aeroporto non trovato o non coperto da AeroDataBox', httpError: 'Errore HTTP {0}', needSecret: 'Inserisci anche il client secret',
    noAirports: 'Dati degli aeroporti non disponibili', noTrack: 'Tracciato non disponibile per questo volo',
    histAuth: 'Per i voli precedenti serve un account OpenSky collegato (Impostazioni → Chiavi API)', planNoKey: 'Manca la chiave di Flight Plan Database', planBadKey: 'Chiave di Flight Plan Database non valida'
  },
  en: {
    osBadCreds: 'Invalid OpenSky client ID or secret', osHttp: 'OpenSky sign-in failed (HTTP {0})',
    osNoToken: 'OpenSky replied without a token', osUnreachable: 'OpenSky sign-in server unreachable',
    badArea: 'Invalid area', badKey: 'Invalid API key', rateLimited: 'Request limit reached',
    noLeg: 'No current flight matches this aircraft', noSchedule: 'No schedule data for this flight',
    badHex: 'Invalid ICAO24 code', noAdbKey: 'AeroDataBox key missing: add it in the API keys tab',
    badAirport: 'Invalid airport code', badKeyPlan: 'Invalid API key or plan not enabled',
    airportNotFound: 'Airport not found or not covered by AeroDataBox', httpError: 'HTTP error {0}', needSecret: 'Enter the client secret too',
    noAirports: 'Airport data not available', noTrack: 'No track available for this flight',
    histAuth: 'Past flights need a linked OpenSky account (Settings → API keys)', planNoKey: 'Flight Plan Database key is missing', planBadKey: 'Invalid Flight Plan Database key'
  }
};
const M = (k, ...a) => (MSG[lang][k] || MSG.it[k] || k).replace(/\{(\d)\}/g, (_, i) => a[i]);

const ALLOWED_HOSTS = ['planespotters.net', 'airport-data.com', 'rapidapi.com', 'opensky-network.org', 'openstreetmap.org', 'adsbdb.com', 'hexdb.io', 'aerodatabox.com', 'leafletjs.com', 'electronjs.org', 'ourairports.com', 's2maps.eu', 'eox.at', 'github.com', 'openflights.org', 'flightplandatabase.com', 'jetphotos.com'];
function openSafe(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && ALLOWED_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h))) shell.openExternal(u.href);
  } catch { /* ignora */ }
}

// la finestra riapre con posizione e dimensione dell'ultima volta, se ancora visibili su uno schermo
function savedBounds() {
  const b = readCfg().win;
  if (!b || !(b.width > 400) || !(b.height > 300)) return { width: 1280, height: 800 };
  const visible = screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x + 100 > a.x && b.x < a.x + a.width - 100 && b.y >= a.y - 10 && b.y < a.y + a.height - 100;
  });
  return visible ? b : { width: b.width, height: b.height };
}

// ---- tema: 'system' segue Windows; la scelta vale anche per la cornice della finestra ----
const themeOf = v => ['light', 'dark'].includes(v) ? v : 'system';
ipcMain.handle('set-theme', (_e, v) => {
  const c = readCfg(), th = themeOf(v);
  nativeTheme.themeSource = th;
  if (c.theme !== th) { c.theme = th; writeCfg(c); }
});

function createWindow() {
  const b = savedBounds();
  nativeTheme.themeSource = themeOf(readCfg().theme);
  const win = new BrowserWindow({
    ...b, minWidth: 900, minHeight: 560, backgroundColor: nativeTheme.shouldUseDarkColors ? '#101714' : '#dfe6e1', title: 'Squawk', show: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  if (readCfg().winMax) win.maximize();
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());
  // nessuna navigazione o finestra nuova dentro l'app: i link esterni consentiti vanno al browser
  win.webContents.setWindowOpenHandler(({ url }) => { openSafe(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); openSafe(url); } });
  win.on('close', () => {
    const c = readCfg();
    c.winMax = win.isMaximized();
    if (!win.isMaximized() && !win.isMinimized()) c.win = win.getBounds();
    writeCfg(c);
  });
  win.loadFile('index.html');
}

async function getJson(url, headers = {}) {
  try {
    const r = await net.fetch(url, { headers });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

// ---- account OpenSky (OAuth2 client credentials) ----
// Senza account: 400 crediti al giorno. Con un client API gratuito: 4.000 al giorno.
const OS_TOKEN_URL = 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
let osToken = null; // { value, exp }
let osTokenError = null;
async function requestToken(id, secret) {
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString();
  try {
    const r = await net.fetch(OS_TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (r.status === 400 || r.status === 401) return { error: M('osBadCreds') };
    if (!r.ok) return { error: M('osHttp', r.status) };
    const j = await r.json();
    if (!j.access_token) return { error: M('osNoToken') };
    return { value: j.access_token, exp: Date.now() + Math.max(60, (j.expires_in || 1800) - 60) * 1000 };
  } catch (err) { return { error: M('osUnreachable') }; }
}
async function openSkyAuth() {
  const id = getSecret('osId'), secret = getSecret('osSecret');
  if (!id || !secret) { osToken = null; return null; }
  if (osToken && Date.now() < osToken.exp) return osToken.value;
  const t = await requestToken(id, secret);
  if (t.error) { osToken = null; osTokenError = t.error; return null; }
  osToken = t; osTokenError = null;
  return t.value;
}

// ---- posizioni live (OpenSky) ----
const num = (v, a, b) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)).toFixed(3) : null; };
ipcMain.handle('fetch-states', async (_e, bbox) => {
  if (source.type !== 'opensky') return altStates(bbox);
  const lamin = num(bbox?.lamin, -90, 90), lamax = num(bbox?.lamax, -90, 90), lomin = num(bbox?.lomin, -180, 180), lomax = num(bbox?.lomax, -180, 180);
  if ([lamin, lamax, lomin, lomax].includes(null)) return { error: M('badArea') };
  const url = `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}&extended=1`;
  const go = async (token) => net.fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  try {
    let token = await openSkyAuth();
    let r = await go(token);
    if (r.status === 401 && token) { osToken = null; token = await openSkyAuth(); r = await go(token); } // token scaduto in anticipo
    const remaining = r.headers.get('x-rate-limit-remaining');
    const meta = { authed: !!token, authError: osTokenError, remaining: remaining != null ? Number(remaining) : null };
    if (!r.ok) return { ...meta, error: `HTTP ${r.status}`, status: r.status, retryAfter: r.headers.get('x-rate-limit-retry-after-seconds') };
    const j = await r.json();
    return { ...meta, time: j.time, states: j.states || [] };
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
      if (r.status === 401 || r.status === 403) return { error: M('badKey') };
      if (r.status === 429) return { error: M('rateLimited') };
      if (!r.ok) continue;
      const arr = await r.json();
      if (!Array.isArray(arr) || !arr.length) continue;
      sawData = true;
      const f = pickLeg(arr, now, pos);
      if (f) return flightShape(f);
    } catch { /* prova il giorno successivo */ }
  }
  return { error: sawData ? M('noLeg') : M('noSchedule') };
}

// ---- verifica della tratta ----
// I database di rotte per callsign (adsbdb, hexdb.io) sono statici e sbagliano spesso: un callsign
// può aver cambiato tratta o fare più tratte al giorno. Si confrontano con ciò che l'aereo fa davvero:
// l'aeroporto da cui è decollato (inizio del tracciato OpenSky) e la direzione in cui vola.
async function getText(url) {
  try { const r = await net.fetch(url); return r.ok ? (await r.text()).trim() : null; } catch { return null; }
}
let apIndex = null;
async function airportIndex() {
  if (apIndex) return apIndex;
  const d = await loadAirports();
  if (!d?.airports) return null;
  const byIata = new Map(), byIcao = new Map(), main = [];
  for (const a of d.airports) {
    const [, , type, ident, icao, iata] = a;
    if (iata && (!byIata.has(iata) || type < byIata.get(iata)[2])) byIata.set(iata, a);
    if (icao) byIcao.set(icao, a);
    if (ident) byIcao.set(ident, byIcao.get(ident) || a);
    if (type <= 2) main.push(a);              // grandi, medi e piccoli (non eliporti/idroscali)
  }
  return (apIndex = { byIata, byIcao, main });
}
const apRec = (a) => a && { iata: a[5] || null, icao: a[4] || a[3], name: a[6], city: a[7], lat: a[0], lon: a[1] };
const apDb = (x) => x && typeof x.latitude === 'number' && { iata: x.iata_code || null, icao: x.icao_code || null, name: x.name, city: x.municipality, lat: x.latitude, lon: x.longitude };
function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const sameAp = (a, b) => !!(a && b && ((a.icao && a.icao === b.icao) || km(a, b) < 15));

// aeroporto di decollo: il tracciato deve iniziare a terra o a bassa quota vicino a una pista
async function takeoffAirport(trk) {
  const path = trk?.path;
  if (!path?.length || !(trk.end && Date.now() / 1000 - trk.end < 30 * 60)) return null;
  // i primi punti (rullaggio) possono avere quote sballate: si cerca il primo punto a terra o basso
  // tra i primi 6, purché quelli prima siano ancora vicini (stesso aeroporto)
  let p0 = null;
  for (const p of path.slice(0, 6)) {
    if (km({ lat: p[1], lon: p[2] }, { lat: path[0][1], lon: path[0][2] }) > 8) break;
    if (p[4] || (p[3] != null && p[3] < 1500)) { p0 = p; break; }
  }
  if (!p0) return null;
  const idx = await airportIndex(); if (!idx) return null;
  const at = { lat: p0[1], lon: p0[2] };
  let best = null, bestScore = Infinity;
  for (const a of idx.main) {
    if (Math.abs(a[0] - at.lat) > 0.2 || Math.abs(a[1] - at.lon) > 0.3) continue;
    const d = km(at, { lat: a[0], lon: a[1] });
    if (d > 12) continue;
    const score = d - (a[2] === 0 ? 4 : a[2] === 1 ? 2 : 0) - (a[9] ? 1 : 0);   // a parità, aeroporti di linea
    if (score < bestScore) { best = a; bestScore = score; }
  }
  return apRec(best);
}

// aeroporto di arrivo: aereo a terra, o basso, in discesa e allineato verso un aeroporto
async function arrivalAirport(pos, trk) {
  const path = trk?.path, last = path?.at(-1);
  if (!pos || !last || Date.now() / 1000 - last[0] > 10 * 60) return null;
  if (!path.some(p => !p[4] && p[3] > 1000)) return null;              // deve aver volato
  const before = path.findLast(p => p[0] <= last[0] - 90);
  const descending = before && last[3] != null && before[3] != null && before[3] - last[3] > 150;
  if (!pos.ground && !descending) return null;
  const idx = await airportIndex(); if (!idx) return null;
  let best = null, bestScore = Infinity;
  for (const a of idx.main) {
    if (a[2] > 1 || Math.abs(a[0] - pos.lat) > 0.3 || Math.abs(a[1] - pos.lon) > 0.45) continue;
    const ap = { lat: a[0], lon: a[1] }, d = km(pos, ap);
    if (pos.ground) { if (d > 6) continue; }
    else if (d > 30 || (last[3] || 0) - (a[10] || 0) * 0.3048 > 900
      || (d > 5 && (pos.heading == null || angDiff(pos.heading, bearing(pos, ap)) > 25))) continue;
    const score = d - (a[2] === 0 ? 3 : 0) - (a[9] ? 1 : 0);
    if (score < bestScore) { best = a; bestScore = score; }
  }
  return apRec(best);
}

async function resolveRoute(pos, dbRoute, hexdbText, trk, sched) {
  const cands = [];
  // l'orario di AeroDataBox riguarda il volo di oggi: vale più dei database fissi
  if (sched?.dep?.icao && sched?.arr?.icao) {
    const ix = await airportIndex();
    const o = apRec(ix?.byIcao.get(sched.dep.icao)), d = apRec(ix?.byIcao.get(sched.arr.icao));
    if (o && d) cands.push({ origin: o, dest: d, db: 'AeroDataBox', airline: sched.airline, live: true });
  }
  if (dbRoute) { const o = apDb(dbRoute.origin), d = apDb(dbRoute.destination); if (o && d) cands.push({ origin: o, dest: d, db: 'adsbdb', airline: dbRoute.airline?.name }); }
  if (hexdbText && /^[A-Z0-9]{3,4}(-[A-Z0-9]{3,4})+$/.test(hexdbText)) {
    const idx = await airportIndex();
    const legs = hexdbText.split('-').map(c => apRec(idx && (c.length === 3 ? idx.byIata.get(c) : idx.byIcao.get(c))));
    for (let i = 0; i + 1 < legs.length; i++) if (legs[i] && legs[i + 1]) cands.push({ origin: legs[i], dest: legs[i + 1], db: 'hexdb.io' });
  }
  const takeoff = await takeoffAirport(trk);
  const first = trk?.path?.[0] ? { lat: trk.path[0][1], lon: trk.path[0][2] } : null;
  const air = pos && !pos.ground;
  const arrival = await arrivalAirport(pos, trk);
  const unverified = new Set();
  let best = null, bestScore = Infinity;
  for (const c of cands) {
    if (sameAp(c.origin, c.dest)) continue;
    if (arrival && !sameAp(c.dest, arrival)) continue;          // sta atterrando altrove
    let score = 0;
    if (takeoff) {
      if (!sameAp(c.origin, takeoff)) continue;                 // non è partito da lì: tratta di un altro volo
    } else if (!c.live && !arrival && !onTheWay(pos, c.origin, c.dest)) continue;
    if (air && !arrival) {
      const toDest = km(pos, c.dest);
      if (pos.heading != null && toDest > 60) {
        const diff = angDiff(pos.heading, bearing(pos, c.dest));
        // appena decollato può ancora girare: il controllo si fa stretto solo lontano dalla partenza
        const limit = takeoff && km(pos, c.origin) < 150 ? 120 : takeoff || c.live ? 75 : 55;
        if (diff > limit) continue;
        score += diff;
      }
      // dal primo punto noto l'aereo si deve essere avvicinato alla destinazione
      if (first && km(first, pos) > 50 && km(first, c.dest) < toDest) continue;
    }
    if (c.live) { best = c; break; }
    if (!takeoff) unverified.add(c.dest.icao);
    if (score < bestScore) { best = c; bestScore = score; }
  }
  if (unverified.size > 1) best = null;                        // i database non concordano: meglio non indovinare
  if (best) return { route: { airline: best.airline, origin: best.origin, dest: best.dest, db: best.db, checked: !!takeoff }, routeRejected: false };
  if (arrival && !(takeoff && sameAp(takeoff, arrival))) return { route: { origin: takeoff, dest: arrival, arrived: true }, routeRejected: false };
  if (takeoff) return { route: { origin: takeoff, dest: null, fromTrack: true, dbWrong: cands.length > 0 }, routeRejected: false };
  return { route: null, routeRejected: cands.length > 0 };
}

// ---- foto (più fonti), aeromobile, età, rotta ----
const cache = new Map();
const CACHE_MAX = 300;
const absUrl = (u, base) => { try { const x = new URL(u, base); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
ipcMain.handle('flight-info', async (_e, { hex, callsign, lat, lon, ground, heading }) => {
  hex = String(hex || '').toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) return { error: M('badHex'), photos: [] };
  const pos = (typeof lat === 'number' && typeof lon === 'number') ? { lat, lon, ground: !!ground, heading: Number.isFinite(heading) ? heading : null } : null;
  const cacheKey = `${hex}|${String(callsign || '').trim()}|${!!ground}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.v;
  const cs = String(callsign || '').trim().replace(/[^A-Za-z0-9]/g, '');
  const key = getSecret('adbKey');
  const [ps, ac, rt, sched, ad, meta, hx, trk] = await Promise.all([
    getJson(`https://api.planespotters.net/pub/photos/hex/${hex}`),
    getJson(`https://api.adsbdb.com/v0/aircraft/${hex}`),
    cs ? getJson(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`) : null,
    key ? getSchedule(hex, key, pos) : null,
    getJson(`https://www.airport-data.com/api/ac_thumb.json?m=${hex.toUpperCase()}&n=3`),
    getJson(`https://opensky-network.org/api/metadata/aircraft/icao/${hex}`),
    cs ? getText(`https://hexdb.io/callsign-route-iata?callsign=${encodeURIComponent(cs)}`) : null,
    getTrack(hex).catch(() => null)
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
  // airport-data: dalla miniatura si passa al file originale, se esiste
  const full = async (u) => {
    const big = String(u || '').replace('/thumbnails/', '/');
    if (big === u) return u;
    try { const r = await net.fetch(big, { method: 'HEAD', signal: AbortSignal.timeout(4000) }); return r.ok ? big : u; }
    catch { return u; }
  };
  for (const d of ad?.data || []) add(await full(d.image), d.link, d.photographer, 'airport-data.com');
  addPS(ps);
  if (!photos.length && reg) addPS(await getJson(`https://api.planespotters.net/pub/photos/reg/${encodeURIComponent(reg)}`));
  if (a?.url_photo || a?.url_photo_thumbnail) {
    add(await full(a.url_photo || a.url_photo_thumbnail), reg ? `https://www.airport-data.com/aircraft/${encodeURIComponent(reg)}.html` : null, null, 'airport-data.com');
  }

  const { route, routeRejected } = await resolveRoute(pos, rt?.response?.flightroute, hx, trk, sched);
  const regs = [a?.registration, meta?.registration].filter(Boolean);
  const regAlt = regs.length === 2 && regs[0].toUpperCase() !== regs[1].toUpperCase() ? regs[1] : null;
  const v = {
    // le immagini originali per prime, le miniature dopo
    photos: photos.sort((x, y) => /thumb|planespotters|plnspttrs/.test(x.src) - /thumb|planespotters|plnspttrs/.test(y.src)).slice(0, 6),
    aircraft: a ? { type: a.type, icaoType: a.icao_type, maker: a.manufacturer, reg: a.registration, regAlt, owner: a.registered_owner }
      : (meta ? { type: meta.model, maker: meta.manufacturerName, reg: meta.registration, owner: meta.operator || meta.owner } : null),
    age: meta ? { built: meta.built || null, firstFlight: meta.firstFlightDate || null } : null,
    route, routeRejected,
    schedule: sched,
    hasKey: !!key
  };
  cache.delete(cacheKey);
  cache.set(cacheKey, { t: Date.now(), v });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); // scarta la voce più vecchia
  return v;
});

// ---- rotta leggera per callsign: compagnia e aeroporti, senza foto né tracciato ----
// Serve all'elenco "sopra questo punto" della vista 3D, dove basta la tratta base.
const quickRoutes = new Map();
ipcMain.handle('route-lookup', async (_e, callsign) => {
  const cs = String(callsign || '').trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!cs || cs.length < 3 || cs.length > 10) return null;
  const hit = quickRoutes.get(cs);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;
  const j = await getJson(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`);
  const fr = j?.response?.flightroute;
  const ap = x => x ? { iata: x.iata_code || null, icao: x.icao_code || null, name: x.name || null, city: x.municipality || null } : null;
  const v = fr ? { airline: fr.airline?.name || null, origin: ap(fr.origin), dest: ap(fr.destination) } : null;
  quickRoutes.set(cs, { t: Date.now(), v });
  if (quickRoutes.size > 400) quickRoutes.delete(quickRoutes.keys().next().value);
  return v;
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
  const key = getSecret('adbKey');
  if (!key) return { error: M('noAdbKey') };
  const c = String(code || '').toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(c)) return { error: M('badAirport') };
  const type = c.length === 3 ? 'iata' : 'icao';
  const off = Math.max(-720, Math.min(720, parseInt(offset, 10) || 0));
  const dur = Math.max(10, Math.min(720, parseInt(duration, 10) || 360));
  const url = `https://aerodatabox.p.rapidapi.com/flights/airports/${type}/${c}?offsetMinutes=${off}&durationMinutes=${dur}` +
    `&withLeg=true&direction=Both&withCancelled=true&withCodeshared=false&withCargo=false&withPrivate=false&withLocation=false`;
  try {
    const r = await net.fetch(url, { headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': 'aerodatabox.p.rapidapi.com' } });
    if (r.status === 401 || r.status === 403) return { error: M('badKeyPlan') };
    if (r.status === 429) return { error: M('rateLimited') };
    if (r.status === 404) return { error: M('airportNotFound') };
    if (!r.ok) return { error: M('httpError', r.status) };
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

ipcMain.handle('key-status', () => ({
  adb: !!getSecret('adbKey'),
  opensky: !!(getSecret('osId') && getSecret('osSecret')),
  osId: getSecret('osId') || '',
  fpdb: !!getSecret('fpdbKey'),
  encrypted: canEncrypt()
}));
ipcMain.handle('set-key', (_e, k) => {
  const c = readCfg();
  setSecret(c, 'adbKey', k);
  writeCfg(c);
  cache.clear();
  return !!c.adbKey;
});
// salva le credenziali OpenSky solo dopo averle provate; con id vuoto le cancella
ipcMain.handle('set-opensky', async (_e, { id, secret } = {}) => {
  id = String(id || '').trim(); secret = String(secret || '').trim();
  const c = readCfg();
  osToken = null; osTokenError = null;
  if (!id) { delete c.osId; delete c.osSecret; writeCfg(c); return { ok: true, cleared: true }; }
  if (!secret) secret = getSecret('osSecret') || '';
  if (!secret) return { error: M('needSecret') };
  const t = await requestToken(id, secret);
  if (t.error) return { error: t.error };
  setSecret(c, 'osId', id); setSecret(c, 'osSecret', secret); writeCfg(c);
  osToken = t;
  return { ok: true };
});
ipcMain.handle('open-external', (_e, url) => openSafe(url));
ipcMain.handle('set-lang', (_e, l) => { if (MSG[l]) { lang = l; cache.clear(); } return lang; });

// ---- tracciato completo del volo (OpenSky /tracks, sperimentale) ----
// Restituisce i punti del volo in corso dal decollo: [tempo s, lat, lon, quota baro m, a terra 0/1].
// Ha una quota di richieste separata da quella delle posizioni: si chiede solo per l'aereo selezionato e si tiene in cache.
const trackCache = new Map();
ipcMain.handle('flight-track', async (_e, hex) => {
  hex = String(hex || '').toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) return { error: M('badHex') };
  return getTrack(hex);
});
// la stessa richiesta serve alla scia e alla verifica della tratta: una sola chiamata alla volta per aereo
function getTrack(hex, time = 0) {
  const k = hex + ':' + time, ttl = time ? 60 * 60 * 1000 : 2 * 60 * 1000;   // un volo passato non cambia più
  const hit = trackCache.get(k);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = fetchTrack(hex, time);
  trackCache.delete(k); trackCache.set(k, { t: Date.now(), p });
  if (trackCache.size > 100) trackCache.delete(trackCache.keys().next().value);
  return p;
}
async function fetchTrack(hex, time = 0) {
  const url = `https://opensky-network.org/api/tracks/all?icao24=${hex}&time=${time}`;
  const go = (token) => net.fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  let v;
  try {
    let token = await openSkyAuth();
    let r = await go(token);
    if (r.status === 401 && token) { osToken = null; token = await openSkyAuth(); r = await go(token); }
    if (r.status === 404) v = { error: M('noTrack') };
    else if (r.status === 429) v = { error: M('rateLimited') };
    else if (!r.ok) v = { error: M('httpError', r.status) };
    else {
      const j = await r.json();
      const path = (Array.isArray(j.path) ? j.path : [])
        .filter(p => Array.isArray(p) && Number.isFinite(p[1]) && Number.isFinite(p[2]))
        .map(p => [p[0], p[1], p[2], Number.isFinite(p[3]) ? p[3] : null, p[5] ? 1 : 0]);
      v = path.length > 1 ? { start: j.startTime, end: j.endTime, path } : { error: M('noTrack') };
    }
  } catch { v = { error: M('noTrack') }; }
  return v;
}

// ---- voli precedenti: dello stesso aereo e con lo stesso callsign (anche altri aerei), da OpenSky ----
// OpenSky registra i voli con circa un giorno di ritardo e le richieste hanno una finestra massima di 2 giorni.
async function osGet(url) {
  const go = (token) => net.fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  let token = await openSkyAuth();
  let r = await go(token);
  if (r.status === 401 && token) { osToken = null; token = await openSkyAuth(); r = await go(token); }
  return r;
}
const histCache = new Map();
ipcMain.handle('flight-history', async (_e, { hex, callsign, windows } = {}) => {
  hex = String(hex || '').toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) return { error: M('badHex') };
  const cs = String(callsign || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const n = Math.max(1, Math.min(6, parseInt(windows, 10) || 4));
  const ck = `${hex}|${cs}|${n}`, hit = histCache.get(ck);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;
  const now = Math.floor(Date.now() / 1000), DAY = 86400;
  const wins = Array.from({ length: n }, (_, i) => [now - (i + 1) * 2 * DAY, now - i * 2 * DAY]);
  const clean = (f) => ({ hex: f.icao24, callsign: String(f.callsign || '').trim().toUpperCase(), first: f.firstSeen, last: f.lastSeen, from: f.estDepartureAirport || null, to: f.estArrivalAirport || null });
  async function list(url) {
    try {
      const r = await osGet(url);
      if (r.status === 404) return { rows: [] };                       // nessun volo nella finestra
      if (r.status === 401 || r.status === 403) return { error: M('histAuth') };
      if (r.status === 429) return { error: M('rateLimited') };
      if (!r.ok) return { error: M('httpError', r.status) };
      const j = await r.json();
      return { rows: Array.isArray(j) ? j.map(clean).filter(f => f.hex && f.first && f.last) : [] };
    } catch { return { error: M('osUnreachable') }; }
  }
  let error = null;
  const rows = [];
  for (const [b, e] of wins) {                                          // una finestra alla volta: ogni richiesta consuma crediti
    const r = await list(`https://opensky-network.org/api/flights/aircraft?icao24=${hex}&begin=${b}&end=${e}`);
    if (r.error) { error = r.error; break; }
    rows.push(...r.rows);
  }
  // stesso callsign operato da altri aerei: si cerca tra le partenze dell'aeroporto di origine abituale
  let origin = null;
  if (!error && cs) {
    const count = {};
    for (const f of rows) if (f.callsign === cs && f.from) count[f.from] = (count[f.from] || 0) + 1;
    origin = Object.keys(count).sort((a, b) => count[b] - count[a])[0] || null;
    if (origin) for (const [b, e] of wins) {
      const r = await list(`https://opensky-network.org/api/flights/departure?airport=${origin}&begin=${b}&end=${e}`);
      if (r.error) { error = r.error; break; }
      rows.push(...r.rows.filter(f => f.callsign === cs));
    }
  }
  const seen = new Set(), flights = [];
  for (const f of rows.sort((a, b) => b.first - a.first)) {
    const k = f.hex + '|' + f.first;
    if (seen.has(k)) continue;
    seen.add(k); flights.push({ ...f, same: !!cs && f.callsign === cs });
  }
  const v = flights.length || !error ? { flights: flights.slice(0, 40), origin, error } : { error };
  if (!error) { histCache.delete(ck); histCache.set(ck, { t: Date.now(), v }); if (histCache.size > 50) histCache.delete(histCache.keys().next().value); }
  return v;
});
// traccia reale di un volo passato: si chiede a OpenSky un istante a metà del volo
ipcMain.handle('flight-track-at', async (_e, { hex, first, last } = {}) => {
  hex = String(hex || '').toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) return { error: M('badHex') };
  const f = Number(first), l = Number(last);
  if (!(f > 0 && l >= f)) return { error: M('noTrack') };
  return getTrack(hex, Math.floor((f + l) / 2));
});

// ---- rotta pianificata con waypoint, SID e STAR (Flight Plan Database, piani della community per il simulatore) ----
const planCache = new Map();
ipcMain.handle('set-fpdb-key', (_e, k) => {
  const c = readCfg();
  setSecret(c, 'fpdbKey', k);
  writeCfg(c); planCache.clear();
  return !!c.fpdbKey;
});
ipcMain.handle('planned-route', async (_e, { from, to, nums } = {}) => {
  const key = getSecret('fpdbKey');
  if (!key) return { error: M('planNoKey') };
  const f = String(from || '').toUpperCase(), d = String(to || '').toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(f) || !/^[A-Z0-9]{3,4}$/.test(d)) return { plans: [] };
  const want = (Array.isArray(nums) ? nums : []).map(x => String(x).toUpperCase().replace(/[^A-Z0-9]/g, '')).filter(Boolean);
  const ck = f + d + '|' + want.join(','), hit = planCache.get(ck);
  if (hit && Date.now() - hit.t < 60 * 60 * 1000) return hit.v;
  try {
    const r = await net.fetch(`https://api.flightplandatabase.com/search/plans?fromICAO=${f}&toICAO=${d}&limit=10&includeRoute=true`,
      { headers: { Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64') } });
    if (r.status === 401 || r.status === 403) return { error: M('planBadKey') };
    if (r.status === 429) return { error: M('rateLimited') };
    if (!r.ok) return { error: M('httpError', r.status) };
    const j = await r.json();
    const plans = (Array.isArray(j) ? j : []).map(p => ({
      id: p.id, flightNumber: String(p.flightNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
      likes: p.likes || 0, distance: p.distance || null, maxAltitude: p.maxAltitude || null,
      nodes: (p.route?.nodes || []).filter(n => Number.isFinite(n.lat) && Number.isFinite(n.lon))
        .map(n => ({ ident: String(n.ident || ''), type: n.type || '', lat: n.lat, lon: n.lon, alt: Number.isFinite(n.alt) ? n.alt : null, via: n.via ? { ident: String(n.via.ident || ''), type: n.via.type || '' } : null }))
    })).filter(p => p.nodes.length > 1);
    const same = (p) => p.flightNumber && want.includes(p.flightNumber);
    plans.sort((a, b) => (same(b) - same(a)) || (b.likes - a.likes));       // prima lo stesso numero di volo, poi i più apprezzati
    const v = { plans: plans.slice(0, 5).map(p => ({ ...p, same: !!same(p) })) };
    planCache.set(ck, { t: Date.now(), v });
    if (planCache.size > 50) planCache.delete(planCache.keys().next().value);
    return v;
  } catch { return { error: M('osUnreachable') }; }
});

// ---- aeroporti (OurAirports, pubblico dominio), letti dal file incluso nell'app solo quando servono ----
let airportsData = null;
async function loadAirports() {
  if (!airportsData) {
    try { airportsData = JSON.parse(await fs.promises.readFile(path.join(__dirname, 'data', 'airports.json'), 'utf8')); }
    catch { return null; }
  }
  return airportsData;
}
ipcMain.handle('airports', async () => (await loadAirports()) || { error: M('noAirports') });

app.setAppUserModelId('it.skyscope.app'); // notifiche di Windows
app.whenReady().then(() => {
  migrateSecrets();
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://tile.openstreetmap.org/*'] },
    (details, cb) => {
      details.requestHeaders['User-Agent'] = 'Squawk/1.0 (desktop flight tracker)';
      details.requestHeaders['Referer'] = 'https://squawk.app/';
      cb({ requestHeaders: details.requestHeaders });
    }
  );
  createWindow();
});
app.on('window-all-closed', () => app.quit());

// ---- meteo (3.0) ----
const wxCache = new Map();
async function wxGet(url, minutes) {
  const c = wxCache.get(url);
  if (c && Date.now() - c.at < minutes * 60000) return c.v;
  const v = await getJson(url, { 'User-Agent': 'Squawk/3.0' });
  if (wxCache.size > 300) wxCache.clear();
  wxCache.set(url, { at: Date.now() - (v ? 0 : (minutes - 1) * 60000), v });
  return v;
}
ipcMain.handle('wx-radar', async () => {
  const j = await wxGet('https://api.rainviewer.com/public/weather-maps.json', 5);
  const f = j?.radar?.past?.at(-1);
  const tile = x => ({ time: x.time, url: `${j.host}${x.path}/256/{z}/{x}/{y}/2/1_1.png` });
  return f ? { ...tile(f), frames: j.radar.past.slice(-7).map(tile) } : null;
});
ipcMain.handle('wx-wind', async (_e, { pts, level }) => {
  if (![850, 700, 500, 400, 300, 250, 200].includes(level) || !Array.isArray(pts) || !pts.length || pts.length > 24) return null;
  const list = i => pts.map(p => (i ? ((p[1] + 540) % 360) - 180 : p[0]).toFixed(1)).join(',');
  const vars = ['wind_speed', 'wind_direction', 'temperature'].map(v => `${v}_${level}hPa`);
  const j = await wxGet(`https://api.open-meteo.com/v1/forecast?latitude=${list(0)}&longitude=${list(1)}&current=${vars}&wind_speed_unit=ms`, 30);
  return j && [].concat(j).map(x => x.current ? { spd: x.current[vars[0]], dir: x.current[vars[1]], temp: x.current[vars[2]] } : null);
});
ipcMain.handle('wx-metar', async (_e, code) => {
  if (!/^[A-Z]{4}$/.test(code)) return null;
  const m = (await wxGet(`https://aviationweather.gov/api/data/metar?ids=${code}&format=json&taf=true`, 10))?.[0];
  return m ? { cat: m.fltCat, metar: m.rawOb, taf: m.rawTaf } : null;
});
ipcMain.handle('wx-sigmet', async () => {
  const all = await Promise.all(['isigmet', 'airsigmet'].map(n => wxGet(`https://aviationweather.gov/api/data/${n}?format=json`, 10)));
  return all.flatMap(a => a || []).map(s => ({ hazard: s.hazard || '', raw: s.rawSigmet || s.rawAirSigmet || '',
    pts: (s.coords || []).filter(c => Number.isFinite(+c.lat) && Number.isFinite(+c.lon)).map(c => [+c.lat, +c.lon]) })).filter(s => s.pts.length > 2);
});

// ---- fonti alternative (formato readsb / ADS-B Exchange v2) ----
const HOSTS = { adsblol: 'https://api.adsb.lol/v2', airplanes: 'https://api.airplanes.live/v2' };
let source = { type: 'opensky', url: '' };
ipcMain.handle('set-source', (_e, s) => {
  const ok = s && (s.type in HOSTS || (s.type === 'local' && /^https?:\/\/[^\s?#]+\/aircraft\.json$/i.test(s.url)));
  source = ok ? { type: s.type, url: String(s.url || '') } : { type: 'opensky', url: '' };
  return source.type;
});
let queue = Promise.resolve();   // al massimo una richiesta al secondo ai servizi comunitari
function community(path) {
  const host = HOSTS[source.type] || HOSTS.adsblol;
  const res = queue.then(() => getJson(host + path, { 'User-Agent': 'Squawk/3.0' }));
  queue = res.then(() => new Promise(r => setTimeout(r, 1100)));
  return res;
}
const plain = a => ({ hex: a.hex, cs: String(a.flight || '').trim(), reg: a.r || '', type: a.t || '', lat: a.lat, lon: a.lon,
  gnd: a.alt_baro === 'ground', alt: typeof a.alt_baro === 'number' ? a.alt_baro * 0.3048 : null, track: a.track ?? null, squawk: a.squawk || '' });
async function around(lat, lon, radiusKm) {
  const j = source.type === 'local' ? await getJson(source.url)
    : await community(`/point/${lat.toFixed(3)}/${lon.toFixed(3)}/${Math.min(250, Math.ceil(radiusKm / 1.852))}`);
  const list = j?.ac || j?.aircraft;
  return list ? list.filter(a => Number.isFinite(a.lat) && Number.isFinite(a.lon)) : null;
}
async function altStates(b) {
  const lat = (b.lamin + b.lamax) / 2, lon = (b.lomin + b.lomax) / 2;
  const list = await around(lat, lon, km({ lat, lon }, { lat: b.lamax, lon: b.lomax }));
  if (!list) return { error: 'ADS-B: ' + source.type };
  const now = Math.floor(Date.now() / 1000), ms = v => typeof v === 'number' ? v : null;
  const cat = { A1: 2, A2: 3, A3: 4, A4: 5, A5: 6, A6: 7, A7: 8, B1: 9, B2: 10, B4: 12, B6: 14 };
  return { authed: true, authError: null, remaining: null, time: now, states: list
    .filter(a => a.lat >= b.lamin && a.lat <= b.lamax && a.lon >= b.lomin && a.lon <= b.lomax)
    .map(a => { const p = plain(a), seen = now - Math.round(a.seen_pos || 0);
      return [p.hex, p.cs, '', seen, seen, p.lon, p.lat, p.alt, p.gnd, ms(a.gs) == null ? null : a.gs * 0.514444, p.track,
        ms(a.baro_rate) == null ? null : a.baro_rate * 0.00508, null, ms(a.alt_geom) == null ? null : a.alt_geom * 0.3048, p.squawk || null, false, 0, cat[a.category] || 0]; }) };
}
ipcMain.handle('nearby', async (_e, { lat, lon, radius } = {}) =>
  Number.isFinite(lat) && Number.isFinite(lon) ? (await around(lat, lon, radius))?.map(plain) ?? null : null);
ipcMain.handle('lookup', async (_e, token) => {
  if (!/^[A-Z0-9-]{4,8}$/.test(token)) return [];
  const kind = /^[A-Z]{3}\d/.test(token) ? 'callsign' : 'reg';
  return (await community(`/${kind}/${token}`))?.ac?.map(plain) || [];
});

// ---- foto della mappa ----
ipcMain.handle('screenshot', async (e, rect) => {
  const { dialog } = require('electron');
  const win = BrowserWindow.fromWebContents(e.sender);
  const img = await win.webContents.capturePage(rect);
  const r = await dialog.showSaveDialog(win, { defaultPath: 'squawk.png', filters: [{ name: 'PNG', extensions: ['png'] }] });
  if (!r.canceled) await fs.promises.writeFile(r.filePath, img.toPNG());
});

// ---- un solo aereo per codice hex (volo seguito fuori dall'area) ----
ipcMain.handle('one-aircraft', async (_e, hex) => {
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  const j = source.type === 'local' ? await getJson(source.url) : await community(`/hex/${hex}`);
  const a = (j?.ac || j?.aircraft)?.find(x => x.hex === hex && Number.isFinite(x.lat));
  return a ? { ...plain(a), speed: typeof a.gs === 'number' ? a.gs * 0.514444 : null, age: a.seen_pos || 0 } : null;
});

// ---- ricerca mondiale ----
ipcMain.handle('search', async (_e, terms) => {
  const found = new Map();
  for (const q of (Array.isArray(terms) ? terms : []).slice(0, 3)) {
    if (!/^[A-Z0-9-]{3,8}$/.test(q)) continue;
    const kinds = [...(/^[0-9A-F]{6}$/.test(q) ? ['hex'] : []), 'callsign', 'reg'];
    for (const kind of kinds) {
      const j = await community(`/${kind}/${q}`);
      for (const a of j?.ac || [])
        if (Number.isFinite(a.lat) && Number.isFinite(a.lon) && /^[0-9a-f]{6}$/i.test(a.hex))
          found.set(a.hex, { ...plain(a), speed: typeof a.gs === 'number' ? a.gs * 0.514444 : null, age: a.seen_pos || 0 });
      if (found.size) return [...found.values()].slice(0, 20);
    }
  }
  return [];
});

// ---- area di notifica ----
let tray = null, keepInTray = false, quitting = false;
const showWindow = () => { const w = BrowserWindow.getAllWindows().find(x => x !== mini); if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); } };
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', showWindow);
app.on('activate', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('browser-window-created', (_e, w) => w.on('close', e => {
  if (keepInTray && tray && !quitting) { e.preventDefault(); w.hide(); }
}));
ipcMain.handle('show-window', showWindow);
ipcMain.handle('set-tray', async (e, { on, lang } = {}) => {
  const { Tray, Menu } = require('electron');
  keepInTray = !!on;
  e.sender.setBackgroundThrottling(!keepInTray);   // gli avvisi devono restare puntuali a finestra nascosta
  if (!keepInTray) { tray?.destroy(); tray = null; return; }
  if (!tray) {
    const icon = await app.getFileIcon(process.execPath, { size: 'small' });
    if (tray || !keepInTray) return;
    tray = new Tray(icon); tray.setToolTip('Squawk'); tray.on('click', showWindow);
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: lang === 'it' ? 'Apri Squawk' : 'Open Squawk', click: showWindow },
    { label: lang === 'it' ? 'Esci' : 'Quit', click: () => app.quit() }]));
});

// ---- aggiornamenti automatici ----
// l'avviso lo disegna l'interfaccia (renderer/update.js); qui si tiene solo lo stato
let update = null;   // { from, to } quando la nuova versione è scaricata
ipcMain.handle('update-status', () => update);
ipcMain.handle('update-install', () => {
  if (!update) return;
  quitting = true;   // l'area di notifica non deve trattenere la finestra
  require('electron-updater').autoUpdater.quitAndInstall();
});
app.whenReady().then(() => {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR || process.platform === 'darwin') return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.on('error', err => console.warn('Aggiornamento:', err.message));
  autoUpdater.on('update-downloaded', info => {
    const notes = Array.isArray(info.releaseNotes) ? info.releaseNotes.map(n => n.note || '').join('\n') : info.releaseNotes || '';
    update = { from: app.getVersion(), to: info.version, notes };
    for (const w of BrowserWindow.getAllWindows()) if (w !== mini) w.webContents.send('update-ready', update);
  });
  autoUpdater.checkForUpdates().catch(() => {});
});
// ---- registrazioni dal database locale ----
let regLookup = null;
ipcMain.handle('reg-lookup', (_e, hexes) => {
  if (!Array.isArray(hexes)) return {};
  regLookup ||= regDb(app.getPath('userData'), url => net.fetch(url));
  return regLookup(hexes.slice(0, 20000));
});

// ---- mini finestra sempre in primo piano ----
let mini = null;
ipcMain.handle('mini', (e, on) => {
  const main = BrowserWindow.fromWebContents(e.sender);
  if (!on) { mini?.close(); return; }
  if (mini) return;
  mini = new BrowserWindow({ width: 250, height: 150, alwaysOnTop: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, title: 'Squawk', backgroundColor: '#0f1b30' });
  mini.removeAllListeners('close');              // non deve finire nell'area di notifica
  mini.setMenu(null);
  mini.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<meta charset="utf-8"><body style="margin:0;padding:12px 14px;background:#0f1b30;color:#e8eefb;font:13px/1.6 Segoe UI,sans-serif;white-space:pre-line;user-select:none"></body>'));
  e.sender.setBackgroundThrottling(false);       // continua ad aggiornare anche a finestra ridotta a icona
  const closeMini = () => mini?.destroy();
  main.once('closed', closeMini);
  mini.on('closed', () => { mini = null; main.removeListener('closed', closeMini); if (!main.isDestroyed()) e.sender.setBackgroundThrottling(!keepInTray); });
});
ipcMain.handle('mini-data', (_e, text) => {
  if (!mini) return false;
  mini.webContents.executeJavaScript(`document.body.textContent = ${JSON.stringify(String(text))}`).catch(() => {});
  return true;
});
