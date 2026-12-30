// Squawk - mappa, aerei e aggiornamento dei dati.
// Elenco: strips.js · scheda del volo: card.js · pannelli e impostazioni: shell.js · avvio: start.js
const $ = id => document.getElementById(id);
const store = {
  get:(k,d)=>{ try { const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); } catch { return d; } },
  set:(k,v)=>{ try { localStorage.setItem(k,JSON.stringify(v)); } catch {} }
};
const prefs = {
  sv:store.get('sv','bal'), iv:store.get('iv',15), labels:store.get('labels',true), trail:store.get('trail',true), labelMode:store.get('labelMode','callsign'),
  lang:store.get('lang','auto'), units:store.get('units','avi'), basemap:store.get('basemap','auto'), airports:store.get('airports',true),
  theme:store.get('theme','auto'), seg:store.get('seg', store.get('hideGround',false) ? 'air' : 'all'), sort:store.get('sort',{ k:'alt', d:-1 }),
  bay:store.get('bay',true), tab:store.get('tab','flights')
};
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));

// ---------- compagnie aeree (badge o logo al posto del numero di volo) ----------
const airlineOf = cs => window.SkyAirlines ? SkyAirlines.fromCallsign(cs) : null;
// segnaposto riempito da hydrateLogos: solo in modalità "logo" e solo se il callsign è di una compagnia
const logoPH = (cs, big) => (prefs.labelMode === 'logo' && airlineOf(cs)) ? `<span class="al${big ? ' big' : ''}" data-cs="${esc(String(cs).trim())}"></span>` : '';
function hydrateLogos(root, h) {
  if (!window.SkyAirlines) return;
  root.querySelectorAll('.al[data-cs]').forEach(el => SkyAirlines.render(el, airlineOf(el.dataset.cs), h));
}
LANG = resolveLang(prefs.lang);
window.api.setLang(LANG);

// ---------- unità di misura ----------
const nf = (n, d=0) => Number(n).toLocaleString(LOCALE(), { maximumFractionDigits:d });
const U = {
  altUnit: () => prefs.units === 'metric' ? 'm' : 'ft',
  alt: m => m == null ? '—' : prefs.units === 'metric' ? nf(Math.round(m)) + ' m' : nf(Math.round(m*3.281)) + ' ft',
  elevFt: ft => ft == null ? '—' : prefs.units === 'metric' ? nf(Math.round(ft/3.281)) + ' m' : nf(ft) + ' ft',
  spd: ms => ms == null ? '—' : prefs.units === 'metric' ? nf(Math.round(ms*3.6)) + ' km/h' : nf(Math.round(ms*1.944)) + ' kt',
  vr: ms => {
    if (ms == null) return '—';
    const arrow = ms > .5 ? '▲ ' : ms < -.5 ? '▼ ' : '';
    return arrow + (prefs.units === 'metric' ? nf(Math.abs(ms), 1) + ' m/s' : nf(Math.abs(Math.round(ms*196.85))) + ' ft/min');
  }
};
U.dist = km => prefs.units === 'metric' ? nf(Math.round(km)) + ' km' : nf(Math.round(km / 1.852)) + ' NM';
const altOf = s => s[7] != null ? s[7] : s[13];                    // barometrica, altrimenti GPS
const calm = matchMedia('(prefers-reduced-motion: reduce)');        // meno movimento, se richiesto dal sistema

// ---------- mappa ----------
const view = store.get('view', null);
const map = L.map('map', { zoomControl:false, worldCopyJump:true })
  .setView(view && isFinite(view.lat) && isFinite(view.lng) ? [view.lat, view.lng] : [45.63, 8.72], view && view.z >= 2 && view.z <= 18 ? view.z : 8);
L.control.zoom({ position:'bottomright' }).addTo(map);
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const osm = () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:18, attribution:OSM_ATTR });
const BASEMAPS = {
  dark: osm, light: osm,
  sat: () => L.tileLayer('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg',
    { maxZoom:18, maxNativeZoom:15, attribution:'<a href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)' })
};
let baseLayer = null, tone = 'dark';
const isDark = () => document.documentElement.dataset.theme === 'dark';
function setBasemap(k) {
  if (k !== 'auto' && !BASEMAPS[k]) k = 'auto';
  prefs.basemap = k; store.set('basemap', k);
  const real = k === 'auto' ? (isDark() ? 'dark' : 'light') : k, was = tone;
  if (baseLayer) map.removeLayer(baseLayer);
  baseLayer = BASEMAPS[real]().addTo(map);
  $('map').classList.remove('basemap-dark', 'basemap-light', 'basemap-sat');
  $('map').classList.add('basemap-' + real);
  document.querySelectorAll('#gMap button').forEach(b => b.classList.toggle('on', b.dataset.map === k));
  // il fondo decide i colori disegnati sopra: brillanti su scuro e satellite, pieni su chiaro
  tone = real === 'light' ? 'light' : 'dark';
  document.body.classList.toggle('tone-light', tone === 'light');
  document.body.classList.toggle('tone-dark', tone === 'dark');
  if (was !== tone) document.dispatchEvent(new Event('squawk:tone'));
}

// spazio coperto dai pannelli: l'aereo scelto va al centro della parte di mappa che si vede
function insets() {
  const over = id => { const el = $(id); return el.hidden || el.classList.contains('shut') ? 0 : el.offsetWidth + 24; };
  return { l:over('bay'), r:over('card') };
}
function centerFor(ll, z = map.getZoom()) {
  const i = insets();
  return map.unproject(map.project(ll, z).add([(i.r - i.l) / 2, 0]), z);
}
// i fumetti si aprono nella parte di mappa libera dai pannelli (da chiamare prima di bindPopup)
const popupRoom = layer => layer.on('click', () => { const i = insets(); Object.assign(layer.getPopup().options, { autoPanPaddingTopLeft:[i.l + 12, 62], autoPanPaddingBottomRight:[i.r + 12, 24] }); });
const panVisible = (ll, opts) => map.panTo(centerFor(ll), opts);
const fitVisible = bounds => { const i = insets(); map.fitBounds(bounds, { paddingTopLeft:[i.l + 50, 60], paddingBottomRight:[i.r + 50, 60], maxZoom:11 }); };

// scia del volo selezionato: segmenti colorati per quota, su canvas, sopra gli aeroporti e sotto gli aerei
map.createPane('trail').style.zIndex = 395;
const trailRenderer = L.canvas({ pane:'trail', padding:.3 });
const trailGroup = L.layerGroup().addTo(map);
const trailTip = L.polyline([], { renderer:trailRenderer, weight:3, opacity:.95, interactive:false }).addTo(map);

// ---------- risparmio crediti e riduzione marker ----------
// I crediti OpenSky dipendono dall'AREA richiesta, non dal numero di aerei: limitiamo l'area
// interrogata e, a video, mostriamo al massimo 'cap' marker distribuiti in modo uniforme.
const SAVE = { max:{ area:24, cap:120 }, bal:{ area:96, cap:250 }, off:{ area:Infinity, cap:600 } };
const creditCost = a => a < 25 ? 1 : a <= 100 ? 2 : a <= 400 ? 3 : 4;
let credits = 0;
const queryRect = L.rectangle([[0,0],[0,0]], { className:'qrect', weight:1.5, dashArray:'2 7', fill:false, interactive:false });

function computeBox() {
  const b = map.getBounds(), size = map.getSize(), bay = $('bay').classList.contains('shut') ? 0 : $('bay').offsetWidth + 24;
  const c = map.containerPointToLatLng([(bay + size.x) / 2, size.y / 2]);      // centro della mappa visibile
  let s = clamp(b.getSouth(),-90,90), n = clamp(b.getNorth(),-90,90), w = clamp(b.getWest(),-180,180), e = clamp(b.getEast(),-180,180);
  const lim = SAVE[prefs.sv].area; let limited = false;
  if ((n-s)*(e-w) > lim) {
    const f = Math.sqrt(lim / ((n-s)*(e-w))), hh = (n-s)*f/2, hw = (e-w)*f/2;
    s = clamp(c.lat-hh,-90,90); n = clamp(c.lat+hh,-90,90); w = clamp(c.lng-hw,-180,180); e = clamp(c.lng+hw,-180,180); limited = true;
  }
  return { s, n, w, e, limited, area:(n-s)*(e-w) };
}

function thin(list, cap) {
  if (list.length <= cap) return list;
  const b = map.getBounds(), cells = Math.ceil(Math.sqrt(cap*1.5));
  const w = Math.max((b.getEast()-b.getWest())/cells, 1e-6), h = Math.max((b.getNorth()-b.getSouth())/cells, 1e-6);
  const order = list.slice().sort((x,y) => (y.s[0]===selected)-(x.s[0]===selected) || (y.s[7]||0)-(x.s[7]||0));
  const taken = new Map();
  for (const p of order) { const k = Math.floor(p.s[5]/w)+','+Math.floor(p.s[6]/h); if (!taken.has(k)) taken.set(k, p); }
  return [...taken.values()].slice(0, cap);
}

// ---------- colori per quota ----------
// Stessa scala, due intensità: 'bright' sulle mappe scure, 'deep' su carta e mappa chiara.
const STOPS = {
  bright:[[0,[255,154,84]],[5000,[250,214,92]],[15000,[92,222,146]],[30000,[92,184,255]],[40000,[186,160,255]]],
  deep:  [[0,[214,88,22]],[5000,[204,148,8]],[15000,[34,140,82]],[30000,[22,112,196]],[40000,[108,74,190]]]
};
const GROUND = { bright:'#a9b6af', deep:'#7b8981' };
function altColor(m, ground, set = tone === 'light' ? 'deep' : 'bright') {
  if (ground || m == null) return GROUND[set];
  const ft = m*3.281, S = STOPS[set];
  if (ft <= 0) return `rgb(${S[0][1]})`;
  for (let i=1;i<S.length;i++) {
    if (ft <= S[i][0] || i === S.length-1) {
      const [a,ca] = S[i-1], [b,cb] = S[i];
      const tt = clamp((ft-a)/(b-a),0,1);
      return `rgb(${ca.map((c,k)=>Math.round(c+(cb[k]-c)*tt)).join(',')})`;
    }
  }
}

// ---------- aerei ----------
const planes = new Map();   // hex -> {s, base, disp, marker, shown, trail}
let selected = null;
const infos = new Map();

// ---------- icone per modello (disegni originali) ----------
// Ogni sagoma è definita da metà contorno (x dal centro, y) specchiata a destra e sinistra.
// Il modello viene dal tipo ICAO (adsbdb); se non è noto si usa la categoria ADS-B dell'aereo.
const SHAPES = {
  narrow:   { sz:26, h:[[0,1.2],[0.9,2.3],[1.2,4.5],[1.25,9.2],[10.4,13.9],[10.4,15.3],[1.25,13.6],[1.1,18.2],[4.6,20.3],[4.6,21.5],[0.9,20.9],[0.6,22.4]], e:[[4.2,10.4,1.5,2.8]] },
  wide:     { sz:30, h:[[0,0.8],[1.1,2.0],[1.6,4.5],[1.65,8.5],[11.2,13.4],[11.2,15.0],[1.65,13.8],[1.5,18.6],[5.0,20.6],[5.0,22.0],[1.1,21.4],[0.7,23]], e:[[4.8,9.8,1.9,3.4]] },
  quad:     { sz:32, h:[[0,0.8],[1.1,2.0],[1.6,4.5],[1.65,8.5],[11.2,13.4],[11.2,15.0],[1.65,13.8],[1.5,18.6],[5.0,20.6],[5.0,22.0],[1.1,21.4],[0.7,23]], e:[[4.0,9.0,1.6,3.0],[7.6,11.2,1.6,3.0]] },
  regional: { sz:23, h:[[0,1.5],[0.8,2.6],[1.0,5],[1.05,10.5],[7.6,14.2],[7.6,15.4],[1.05,14.4],[1.0,18.4],[3.2,20.0],[3.2,21.0],[0.9,20.6],[0.5,22.3]], e:[[1.9,17.0,1.2,3.2]] },
  turboprop:{ sz:24, h:[[0,2],[0.9,3],[1.1,5.5],[1.1,9.5],[9.8,10.0],[9.8,12.0],[1.1,12.4],[1.0,18.6],[4.2,19.6],[4.2,21.0],[0.8,21.0],[0.5,22.4]], e:[[3.6,8.6,1.3,4],[3.6,6.3,3.2,.5]] },
  bizjet:   { sz:22, h:[[0,1.2],[0.8,2.4],[1.0,5],[1.05,10.0],[7.2,14.4],[7.2,15.6],[1.05,14.2],[1.0,18.4],[3.0,19.6],[3.0,20.6],[0.8,20.4],[0.4,22]], e:[[1.9,16.5,1.2,3]] },
  light:    { sz:20, h:[[0,3],[0.8,3.8],[0.9,6],[0.9,8],[8.0,8.4],[8.0,10.6],[0.8,10.8],[0.7,17],[3.6,18.4],[3.6,19.8],[0.6,19.6],[0.3,21]], e:[[0,2.6,3.6,.5]] },
  glider:   { sz:24, h:[[0,3],[0.7,4],[0.8,9],[11.5,9.6],[11.5,10.8],[0.8,11.4],[0.6,18],[3.2,19],[3.2,20],[0.5,20.3],[0.3,21.5]], e:[] },
  heli:     { sz:26, custom:'<circle cx="12" cy="11.5" r="8.5" fill="none" stroke="currentColor" stroke-width="1" opacity=".5"/><ellipse cx="12" cy="11.5" rx="2.2" ry="3.6" class="o"/><rect x="11.5" y="14.5" width="1" height="7.5" class="o"/><rect x="10" y="21" width="4" height=".9" class="o"/>' },
  balloon:  { sz:22, custom:'<path d="M12 3c3 0 5.4 2.6 5.4 6 0 2.7-1.6 5-3.7 5.9l-.4 2.3h-2.6l-.4-2.3C8.2 14 6.6 11.7 6.6 9 6.6 5.6 9 3 12 3zm-1.3 13.4h2.6l-.3 2-1 1.1-1-1.1z" class="o"/>' },
  uav:      { sz:20, custom:'<path d="M7 7l3.3 3.3h3.4L17 7l1 1-3.3 3.3v1.4L18 16l-1 1-3.6-3.3h-2.8L7 17l-1-1 3.3-3.3v-1.4L6 8z" class="o"/>' },
  vehicle:  { sz:14, custom:'<rect x="8" y="8" width="8" height="8" rx="1.5" class="o"/>' }
};
function shapeSVG(kind) {
  const sh = SHAPES[kind] || SHAPES.narrow;
  if (sh.custom) return sh.custom;
  const right = sh.h.map(([x,y]) => [12+x, y]), left = sh.h.slice().reverse().map(([x,y]) => [12-x, y]);
  const d = 'M' + [...right, ...left].map(q => q.join(' ')).join('L') + 'Z';
  const ex = (sh.e||[]).map(([x,y,w,h]) => (x === 0 ? [0] : [x,-x]).map(sx => `<rect x="${12+sx-w/2}" y="${y-h/2}" width="${w}" height="${h}" rx=".5" class="o"/>`).join('')).join('');
  return `<path d="${d}" class="o" stroke-linejoin="round"/>${ex}`;
}
// tipo ICAO -> sagoma (l'ordine conta)
const KIND_RX = [
  ['quad',      /^(A34[0-9]|A38[0-9]|B74[0-9A-Z]|BLCF|A124|A225|IL96)$/],
  ['wide',      /^(A30[0-9B]|A310|A33[0-9]|A35[0-9]|A3ST|B76[0-9]|B77[0-9A-Z]|B78[0-9]|MD11|DC10|L101|IL86)$/],
  ['bizjet',    /^(GLF[0-9]|GL[0-9T]{2}|GLEX|G[0-9]{3}|C25[A-Z0-9]|C5[0-9]{2}|C56X|C68A|C700|C750|CL[0-9]{2}|CL60|E50P|E55P|E545|E550|FA[0-9][A-Z0-9]|F2TH|F900|LJ[0-9]{2}|H25[A-Z]|HDJT|PRM1|ASTR|WW24|BE40|SF50|EA50)$/],
  ['turboprop', /^(AT[0-9]{2}|ATP|DH8[A-D]|DHC[0-9]|SF34|SB20|JS[0-9]{2}|F50|F27|D328|B190|BE9[0-9]|BE20|BE30|PC12|PC6|TBM[0-9]|C208|C130|C30J|C295|CN35|AN[0-9]{2}|L410|E120|SW[0-9]|SH36|DH[0-9]|P180|MA60|Y12|C160)$/],
  ['regional',  /^(CRJ[0-9A-Z]|E1[0-9]{2}|E7[0-9A-Z]{2}|E2[0-9]{2}|E75[LS]|F100|F70|F28|RJ[0-9A-Z]{2}|B46[0-9]|SU95|ARJ[0-9]|MRJ)$/],
  ['narrow',    /^(A3[12][0-9A-Z]|A2[0-9]{2}|A20N|A21N|A19N|BCS[0-9]|B73[0-9A-Z]|B75[0-9]|B71[0-9]|B72[0-9]|B37[0-9A-Z]|B38M|B39M|B3XM|MD[0-9]{2}|C919|T204|TU[0-9]{2}|YK4[0-9]|DC9)$/],
  ['heli',      /^(A109|A119|A139|A169|A189|EC[0-9]{2}|AS[0-9]{2}|R22|R44|R66|B06|B407|B412|B429|B505|S61|S76|S92|MI[0-9]+|KA[0-9]{2}|UH[0-9][A-Z]?|NH90|AW[0-9]{2}|BK17|H60|H47|EXPL)$/],
  ['light',     /^(C1[0-9]{2}|C2[0-9]{2}|PA[0-9]{2}|SR2[0-9]|DA[0-9]{2}|BE3[0-9]|BE5[0-9]|BE6[0-9]|P28[A-Z]|M20[A-Z]|RV[0-9]|TB[0-9]{2}|AA5|G115|SIRA|CH[0-9]|AT[0-9][A-Z]|S22T|PC21|DR40)$/]
];
const types = store.get('types', {});   // hex -> tipo ICAO ('' = sconosciuto)
function kindFor(p) {
  const s = p.s, cat = s[17], ty = p.type || types[s[0]];
  if (cat === 8) return 'heli';
  if (cat === 9) return 'glider';
  if (cat === 10) return 'balloon';
  if (cat === 14) return 'uav';
  if (cat === 16 || cat === 17) return 'vehicle';
  if (ty) for (const [k, rx] of KIND_RX) if (rx.test(ty)) return k;
  switch (cat) { case 2: case 11: case 12: return 'light'; case 3: return 'regional'; case 6: return 'wide'; case 7: return 'bizjet'; default: return 'narrow'; }
}
const mkIcon = () => L.divIcon({ className:'', iconSize:[34,34], iconAnchor:[17,17],
  html:'<div class="pl"><i class="ring"></i><svg width="26" height="26" viewBox="0 0 24 24"></svg><span class="lb"></span></div>' });

function updateMarker(p) {
  const el = p.marker.getElement(); if (!el) return;
  const s = p.s, sel = s[0] === selected;
  const svg = el.querySelector('svg');
  const kind = kindFor(p);
  if (p.drawn !== kind) { svg.innerHTML = shapeSVG(kind); const z = SHAPES[kind].sz; svg.setAttribute('width', z); svg.setAttribute('height', z); p.drawn = kind; }
  const col = altColor(altOf(s), s[8]);
  svg.setAttribute('fill', col); svg.style.color = col;
  // si gira sempre dal lato più corto: da 359° a 1° sono 2 gradi, non un giro intero
  const want = s[10] || 0;
  p.rot = p.rot == null ? want : p.rot + ((want - p.rot) % 360 + 540) % 360 - 180;
  svg.style.transform = `rotate(${p.rot}deg)`;
  const lb = el.querySelector('.lb'), cs = (s[1]||'').trim();
  const ai = prefs.labelMode === 'logo' && !sel ? airlineOf(cs) : null;
  const text = (prefs.labelMode === 'reg' && p.reg) || cs;
  const lbKey = sel ? 'S' + cs + s[8] + U.alt(altOf(s)) : ai ? 'L' + ai.icao : 'T' + text;
  if (p.lbKey !== lbKey) {                                   // si ridisegna solo se cambia qualcosa
    p.lbKey = lbKey;
    lb.classList.remove('alogo');
    if (sel) lb.innerHTML = `<b>${esc(cs || s[0])}</b><span>${esc(s[8] ? t('onGround') : U.alt(altOf(s)))}</span>`;   // l'aereo aperto porta con sé la sua strip
    else if (ai) SkyAirlines.render(lb, ai, 16); else lb.textContent = text;
  }
  lb.style.setProperty('--cap', altColor(altOf(s), s[8], 'deep'));
  el.classList.toggle('sel', sel);
  if (p.onTop !== sel) { p.marker.setZIndexOffset(sel ? 10000 : 0); p.onTop = sel; }  // il selezionato resta sopra gli altri
}
function hoverMarker(hex, on) { planes.get(hex)?.marker.getElement()?.classList.toggle('hov', on); }

function extrapolate(p, now) {
  const b = p.base, s = p.s;
  const v = s[9];
  if (s[8] || v == null || s[10] == null) return { lat:b.lat, lon:b.lon };
  const dt = Math.min((now - b.t)/1000, 90);
  const d = v*dt, a = s[10]*Math.PI/180;
  return { lat: b.lat + d*Math.cos(a)/111320, lon: b.lon + d*Math.sin(a)/(111320*Math.cos(b.lat*Math.PI/180)) };
}

// animazione fluida: i marker si muovono tra un aggiornamento e l'altro (~30 fps, smorzamento legato al tempo)
let lastFrame = 0, following = false, lastFollow = 0;
function frame(ts) {
  const dt = ts - lastFrame;
  if (dt > 33 && !document.hidden) {
    lastFrame = ts;
    const now = Date.now(), k = 1 - Math.exp(-Math.min(dt, 500) / 350);
    for (const p of planes.values()) {
      const tg = extrapolate(p, now);
      // salto grande (nuovo dato molto diverso): si riposiziona subito invece di "scivolare" attraverso la mappa
      if (!p.disp || Math.abs(tg.lat-p.disp.lat) + Math.abs(tg.lon-p.disp.lon) > 0.5) p.disp = { ...tg };
      else { p.disp.lat += (tg.lat-p.disp.lat)*k; p.disp.lon += (tg.lon-p.disp.lon)*k; }
      if (p.shown && !document.body.classList.contains('is3d')) p.marker.setLatLng([p.disp.lat, p.disp.lon]);
    }
    const sp = selected && planes.get(selected);
    if (sp && sp.disp) {
      // tratto finale dall'ultimo punto noto alla posizione animata dell'aereo
      if (prefs.trail && trailEnd) trailTip.setLatLngs([trailEnd, [sp.disp.lat, sp.disp.lon]]);
      if (following && ts - lastFollow > 500) { lastFollow = ts; panVisible([sp.disp.lat, sp.disp.lon], { animate:true, duration:.45, noMoveStart:true }); }
    }
  }
  requestAnimationFrame(frame);
}

// ricerca (i moduli tools.js e lock.js aggiungono filtri salvati e volo seguito)
function matches(p) {
  const q = $('q').value.trim().toUpperCase();
  return !q || (p.s[1]||'').toUpperCase().includes(q) || p.s[0].toUpperCase().includes(q);
}
// fasce da 5.000 piedi della scala in basso; -1 = a terra o quota ignota
const BAND_FT = 5000, BANDS = 9;
let band = null;
const bandOf = s => s[8] || altOf(s) == null ? -1 : clamp(Math.floor(altOf(s)*3.281/BAND_FT), 0, BANDS-1);
// in volo / a terra e fascia di quota: l'aereo aperto resta sempre visibile
function inSegment(p) {
  if (p.s[0] === selected) return true;
  if (prefs.seg !== 'all' && (prefs.seg === 'gnd') !== !!p.s[8]) return false;
  return band == null || bandOf(p.s) === band;
}

function sync() {
  let air = 0, gnd = 0; const pool = [];
  for (const p of planes.values()) if (matches(p)) { pool.push(p); p.s[8] ? gnd++ : air++; }
  drawBands(pool);
  const all = pool.filter(inSegment), show = thin(all, SAVE[prefs.sv].cap);
  const ids = new Set(show.map(p => p.s[0]));
  for (const p of planes.values()) {
    const on = ids.has(p.s[0]);
    if (on && !p.shown) { p.marker.setLatLng([p.disp.lat, p.disp.lon]); p.marker.addTo(map); p.shown = true; p.drawn = p.lbKey = p.onTop = null; }   // rientrando, l'elemento è nuovo e va ridisegnato
    else if (!on && p.shown) { map.removeLayer(p.marker); p.shown = false; }
    if (p.shown) updateMarker(p);
  }
  $('nAll').textContent = nf(air + gnd); $('cAir').textContent = nf(air); $('cGnd').textContent = nf(gnd);
  renderList(show, all.length);
}

function onData(states) {
  const now = Date.now(), seen = new Set();
  for (const s of states) {
    if (s[5]==null || s[6]==null) continue;
    seen.add(s[0]);
    const age = clamp(now/1000 - (s[3] || s[4] || now/1000), 0, 60);
    let p = planes.get(s[0]);
    if (!p) {
      p = { marker:L.marker([s[6],s[5]], { icon:mkIcon(), keyboard:false }), shown:false, trail:[], disp:{ lat:s[6], lon:s[5] } };
      p.marker.on('click', () => select(s[0], false));
      p.marker.on('mouseover', () => hoverStrip(s[0], true)).on('mouseout', () => hoverStrip(s[0], false));
      planes.set(s[0], p);
    } else if (p.s !== s) {
      // la quota di prima resta scritta sulla strip, barrata, se la differenza supera i 100 piedi
      const a0 = altOf(p.s), a1 = altOf(s);
      p.was = !s[8] && !p.s[8] && a0 != null && a1 != null && Math.abs(a1 - a0) >= 30.5 ? a0 : null;
    }
    p.cat = s[17];
    p.s = s;
    p.base = { lat:s[6], lon:s[5], t:now - age*1000 };
    // scia vista dall'app: [lat, lon, quota m, tempo s, a terra]
    const last = p.trail[p.trail.length-1];
    if (!last || last[0]!==s[6] || last[1]!==s[5]) { p.trail.push([s[6], s[5], s[7]!=null ? s[7] : s[13], s[3] || s[4] || now/1000, s[8] ? 1 : 0]); if (p.trail.length > 400) p.trail.shift(); }
  }
  for (const [hex,p] of planes) if (!seen.has(hex)) { if (p.shown) map.removeLayer(p.marker); planes.delete(hex); }
  sync();
  if (selected) {
    refreshCard(); drawTrail();
    const p = planes.get(selected);
    if (p && prefs.trail && (!p.track || Date.now() - p.track.at > 5*60*1000)) loadTrack(p);   // il tracciato si aggiorna ogni 5 minuti
  }
}

// cambia il fondo della mappa: aerei, scia e tracce si ridisegnano con i colori adatti
document.addEventListener('squawk:tone', () => { sync(); drawTrail(); });

// ---------- aggiornamento dati ----------
let polling = false, nextAt = 0, lastReq = 0, blockedUntil = 0, failures = 0, lastOk = 0, lastRes = null;
async function poll() {
  if (polling) return;
  polling = true; lastReq = Date.now();
  const box = computeBox();
  if (box.limited) { queryRect.setBounds([[box.s, box.w],[box.n, box.e]]); if (!map.hasLayer(queryRect)) queryRect.addTo(map); }
  else if (map.hasLayer(queryRect)) map.removeLayer(queryRect);
  const res = await window.api.fetchStates({ lamin:box.s, lomin:box.w, lamax:box.n, lomax:box.e });
  polling = false;
  if (!res.error || res.status) credits += creditCost(box.area);   // si contano solo le richieste arrivate al server
  lastRes = res; lastRes.limited = box.limited;
  let delay = prefs.iv*1000, problem = null;
  if (res.error) {
    failures++;
    if (res.status === 429) {
      const w = (parseInt(res.retryAfter,10) || 60) * 1000;
      blockedUntil = Date.now() + w; delay = w;
      problem = ['rate429', { s:Math.ceil(w/1000) }];
    } else {
      delay = Math.min(prefs.iv*1000*Math.pow(2, failures), 120000);
      problem = ['netErr', { e:res.error }];
    }
  } else {
    failures = 0; lastOk = Date.now();
    // la prossima richiesta va programmata anche se il disegno fallisce, altrimenti si interroga OpenSky a raffica
    nextAt = Date.now() + delay;
    try { onData(res.states || []); } catch (err) { console.error(err); }
  }
  lastRes.problem = problem;
  nextAt = Date.now() + delay;
  renderFeed();
}
const refreshSoon = () => { nextAt = Math.max(Date.now(), lastReq + 3000, blockedUntil); };

let mv;
map.on('moveend', () => {
  clearTimeout(mv);
  mv = setTimeout(() => {
    const c = map.getCenter(); store.set('view', { lat:+c.lat.toFixed(4), lng:+c.lng.toFixed(4), z:map.getZoom() });
    // seguendo un aereo la mappa si sposta da sola: non si anticipa la richiesta (risparmio crediti)
    if (!following) refreshSoon();
  }, 600);
});
map.on('zoomend', () => document.body.classList.toggle('zl', map.getZoom() >= 7));
document.addEventListener('visibilitychange', () => { if (!document.hidden) nextAt = Math.max(Date.now(), blockedUntil); });
document.body.classList.toggle('zl', map.getZoom() >= 7);

// limite allo zoom indietro: il mondo riempie sempre la mappa, senza copie una sopra l'altra
{
  const limit = () => map.setMinZoom(Math.max(2, Math.ceil(Math.log2($('mapwrap').clientHeight / 256))));
  map.setMaxBounds([[-85, -540], [85, 540]]);
  map.options.maxBoundsViscosity = 1;
  window.addEventListener('resize', limit);
  limit();
}

// ---------- registrazioni (database locale, tutti gli aerei insieme) ----------
const regSeen = new WeakSet();
let regBusy = false;
async function regTick() {
  if (regBusy) return;   // anche a finestra nascosta: gli avvisi per registrazione ne hanno bisogno
  const todo = [...planes.values()].filter(p => !regSeen.has(p));
  if (!todo.length) return;
  regBusy = true;
  try {
    const found = await window.api.regLookup(todo.map(p => p.s[0]));
    if (!found) return;   // database non ancora disponibile
    for (const p of todo) {
      regSeen.add(p);
      const [reg, type, op] = found[p.s[0]] || [];
      if (op) p.op = op;
      if (reg) p.reg = reg;
      if (type) p.type ||= type;
      if (p.shown && (reg || type)) { updateMarker(p); refreshStrip(p); }
    }
    if (selected) refreshCard();
  } finally { regBusy = false; }
}

// ---------- riconoscimento del modello (in background, con cache) ----------
let typeBusy = false, typeSave = null;
const tried = new Set();
async function typeTick() {
  if (typeBusy || document.hidden) return;
  let target = null;
  for (const p of planes.values()) {
    const h = p.s[0];
    if (!p.shown || p.type || types[h] !== undefined || tried.has(h) || p.s[17] === 16 || p.s[17] === 17) continue;
    if (h === selected) { target = p; break; }
    if (!target) target = p;
  }
  if (!target) return;
  const hex = target.s[0];
  typeBusy = true; tried.add(hex);
  try {
    const res = await window.api.typeLookup(hex);
    if (res && !res.error) {
      types[hex] = res.type || '';
      const keys = Object.keys(types);
      if (keys.length > 6000) keys.slice(0, 1000).forEach(k => delete types[k]);
      clearTimeout(typeSave); typeSave = setTimeout(() => store.set('types', types), 5000);
      const q = planes.get(hex); if (q && q.shown) { updateMarker(q); refreshStrip(q); }
    }
  } finally { typeBusy = false; }
}
