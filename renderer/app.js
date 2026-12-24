// SkyScope - logica dell'interfaccia (mappa, aerei, scheda volo, impostazioni)
const $ = id => document.getElementById(id);
const store = {
  get:(k,d)=>{ try { const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); } catch { return d; } },
  set:(k,v)=>{ try { localStorage.setItem(k,JSON.stringify(v)); } catch {} }
};
const prefs = {
  sv:store.get('sv','bal'), iv:store.get('iv',15), hideGround:store.get('hideGround',false), labels:store.get('labels',true), trail:store.get('trail',true), labelMode:store.get('labelMode','callsign'),
  lang:store.get('lang','auto'), units:store.get('units','avi'), basemap:store.get('basemap','dark'), airports:store.get('airports',true)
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

// ---------- mappa ----------
const view = store.get('view', null);
const map = L.map('map', { zoomControl:false, worldCopyJump:true })
  .setView(view && isFinite(view.lat) && isFinite(view.lng) ? [view.lat, view.lng] : [45.63, 8.72], view && view.z >= 2 && view.z <= 18 ? view.z : 8);
L.control.zoom({ position:'bottomright' }).addTo(map);
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const BASEMAPS = {
  dark:  () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:18, attribution:OSM_ATTR }),
  light: () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:18, attribution:OSM_ATTR }),
  sat:   () => L.tileLayer('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg',
    { maxZoom:18, maxNativeZoom:15, attribution:'<a href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)' })
};
let baseLayer = null;
function setBasemap(k) {
  if (!BASEMAPS[k]) k = 'dark';
  prefs.basemap = k; store.set('basemap', k);
  if (baseLayer) map.removeLayer(baseLayer);
  baseLayer = BASEMAPS[k]().addTo(map);
  $('map').classList.remove('basemap-dark', 'basemap-light', 'basemap-sat');
  $('map').classList.add('basemap-' + k);
  document.querySelectorAll('#gMap button').forEach(b => b.classList.toggle('on', b.dataset.map === k));
}
setBasemap(prefs.basemap);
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
const queryRect = L.rectangle([[0,0],[0,0]], { color:'#2ee6a6', weight:1.5, dashArray:'6 6', fill:false, interactive:false });

function computeBox() {
  const b = map.getBounds(), c = map.getCenter();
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
const STOPS = [[0,[255,180,84]],[5000,[246,224,94]],[15000,[46,230,166]],[30000,[56,189,248]],[40000,[167,139,250]]];
function altColor(m, ground) {
  if (ground || m == null) return '#7d8aa5';
  const ft = m*3.281;
  if (ft <= 0) return `rgb(${STOPS[0][1]})`;
  for (let i=1;i<STOPS.length;i++) {
    if (ft <= STOPS[i][0] || i === STOPS.length-1) {
      const [a,ca] = STOPS[i-1], [b,cb] = STOPS[i];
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
  heli:     { sz:26, custom:'<circle cx="12" cy="11.5" r="8.5" fill="none" stroke="currentColor" stroke-width="1" opacity=".5"/><ellipse cx="12" cy="11.5" rx="2.2" ry="3.6" stroke="#04110c" stroke-width=".6"/><rect x="11.5" y="14.5" width="1" height="7.5" stroke="#04110c" stroke-width=".4"/><rect x="10" y="21" width="4" height=".9" stroke="#04110c" stroke-width=".4"/>' },
  balloon:  { sz:22, custom:'<path d="M12 3c3 0 5.4 2.6 5.4 6 0 2.7-1.6 5-3.7 5.9l-.4 2.3h-2.6l-.4-2.3C8.2 14 6.6 11.7 6.6 9 6.6 5.6 9 3 12 3zm-1.3 13.4h2.6l-.3 2-1 1.1-1-1.1z" stroke="#04110c" stroke-width=".6"/>' },
  uav:      { sz:20, custom:'<path d="M7 7l3.3 3.3h3.4L17 7l1 1-3.3 3.3v1.4L18 16l-1 1-3.6-3.3h-2.8L7 17l-1-1 3.3-3.3v-1.4L6 8z" stroke="#04110c" stroke-width=".5"/>' },
  vehicle:  { sz:14, custom:'<rect x="8" y="8" width="8" height="8" rx="1.5" stroke="#04110c" stroke-width=".6"/>' }
};
function shapeSVG(kind) {
  const sh = SHAPES[kind] || SHAPES.narrow;
  if (sh.custom) return sh.custom;
  const right = sh.h.map(([x,y]) => [12+x, y]), left = sh.h.slice().reverse().map(([x,y]) => [12-x, y]);
  const d = 'M' + [...right, ...left].map(q => q.join(' ')).join('L') + 'Z';
  const ex = (sh.e||[]).map(([x,y,w,h]) => (x === 0 ? [0] : [x,-x]).map(sx => `<rect x="${12+sx-w/2}" y="${y-h/2}" width="${w}" height="${h}" rx=".5" stroke="#04110c" stroke-width=".5"/>`).join('')).join('');
  return `<path d="${d}" stroke="#04110c" stroke-width=".6" stroke-linejoin="round"/>${ex}`;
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
  const s = p.s, cat = s[17], ty = types[s[0]];
  if (cat === 8) return 'heli';
  if (cat === 9) return 'glider';
  if (cat === 10) return 'balloon';
  if (cat === 14) return 'uav';
  if (cat === 16 || cat === 17) return 'vehicle';
  if (ty) for (const [k, rx] of KIND_RX) if (rx.test(ty)) return k;
  switch (cat) { case 2: case 11: case 12: return 'light'; case 3: return 'regional'; case 6: return 'wide'; case 7: return 'bizjet'; default: return 'narrow'; }
}
const mkIcon = () => L.divIcon({ className:'', iconSize:[34,34], iconAnchor:[17,17],
  html:'<div class="pl"><svg width="26" height="26" viewBox="0 0 24 24"></svg><span class="lb"></span></div>' });

// legenda: scala delle quote nell'unità scelta e sagome per tipo
function renderLegend() {
  $('legT').textContent = t('legendAlt', { u:U.altUnit() });
  const ft = [0, 15000, 30000, 40000], pos = ['0', '37.5%', '75%', '100%'];
  $('legL').innerHTML = ft.map((f, i) => {
    const v = prefs.units === 'metric' ? Math.round(f/3.281/100)*100 : f;
    return `<span style="left:${pos[i]}">${nf(v)}</span>`;
  }).join('');
  $('catlegend').innerHTML = Object.keys(SHAPES).map(k =>
    `<div><svg width="16" height="16" viewBox="0 0 24 24" fill="#7d8aa5" style="color:#7d8aa5">${shapeSVG(k)}</svg><span>${esc(t('k_'+k))}</span></div>`).join('');
}

function updateMarker(p) {
  const el = p.marker.getElement(); if (!el) return;
  const s = p.s, sel = s[0] === selected;
  const svg = el.querySelector('svg');
  const kind = kindFor(p);
  if (p.drawn !== kind) { svg.innerHTML = shapeSVG(kind); const z = SHAPES[kind].sz; svg.setAttribute('width', z); svg.setAttribute('height', z); p.drawn = kind; }
  const col = sel ? '#ffd24a' : altColor(s[7]!=null?s[7]:s[13], s[8]);
  svg.setAttribute('fill', col); svg.style.color = col;
  svg.style.transform = `rotate(${s[10]||0}deg)`;
  const lb = el.querySelector('.lb'), cs = (s[1]||'').trim();
  const ai = prefs.labelMode === 'logo' ? airlineOf(cs) : null;
  const lbKey = ai ? 'L' + ai.icao : 'T' + cs;
  if (p.lbKey !== lbKey) {                                   // si ridisegna solo se cambia qualcosa
    p.lbKey = lbKey;
    if (ai) SkyAirlines.render(lb, ai, 16); else { lb.classList.remove('alogo'); lb.textContent = cs; }
  }
  el.classList.toggle('sel', sel);
  if (p.onTop !== sel) { p.marker.setZIndexOffset(sel ? 10000 : 0); p.onTop = sel; }  // il selezionato resta sopra gli altri
}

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
      if (p.shown) p.marker.setLatLng([p.disp.lat, p.disp.lon]);
    }
    const sp = selected && planes.get(selected);
    if (sp && sp.disp) {
      // tratto finale dall'ultimo punto noto alla posizione animata dell'aereo
      if (prefs.trail && trailEnd) trailTip.setLatLngs([trailEnd, [sp.disp.lat, sp.disp.lon]]);
      if (following && ts - lastFollow > 500) { lastFollow = ts; map.panTo([sp.disp.lat, sp.disp.lon], { animate:true, duration:.45, noMoveStart:true }); }
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function matches(p) {
  const q = $('q').value.trim().toUpperCase();
  if (prefs.hideGround && p.s[8] && p.s[0] !== selected) return false;
  if (q && !((p.s[1]||'').toUpperCase().includes(q) || p.s[0].toUpperCase().includes(q))) return false;
  return true;
}

function sync() {
  let air = 0, gnd = 0; const all = [];
  for (const p of planes.values()) if (matches(p)) { all.push(p); p.s[8] ? gnd++ : air++; }
  const show = thin(all, SAVE[prefs.sv].cap);
  const ids = new Set(show.map(p => p.s[0]));
  for (const p of planes.values()) {
    const on = ids.has(p.s[0]);
    if (on && !p.shown) { p.marker.setLatLng([p.disp.lat, p.disp.lon]); p.marker.addTo(map); p.shown = true; }
    else if (!on && p.shown) { map.removeLayer(p.marker); p.shown = false; }
    if (p.shown) updateMarker(p);
  }
  $('cAir').textContent = nf(air); $('cGnd').textContent = nf(gnd);
  $('thin').textContent = all.length > show.length ? t('thin', { a:show.length, b:all.length }) : '';
  renderList(show);
}

function renderList(vis) {
  const cs = p => (p.s[1]||'').trim();
  vis.sort((a,b) => (!cs(a)) - (!cs(b)) || cs(a).localeCompare(cs(b)));   // senza callsign in fondo
  if (!vis.length) { $('list').innerHTML = `<div class="empty">${esc($('q').value.trim() ? t('noMatch') : (lastOk ? t('noPlanes') : t('loadingTraffic')))}</div>`; return; }
  const more = vis.length > 80 ? `<div class="more">${esc(t('more', { n:vis.length-80 }))}</div>` : '';
  $('list').innerHTML = vis.slice(0,80).map(p => {
    const s = p.s, alt = s[7]!=null ? U.alt(s[7]) : (s[8] ? t('onGround') : '—');
    const spd = s[9]!=null ? U.spd(s[9]) : '';
    return `<div class="it ${s[0]===selected?'on':''}" data-hex="${esc(s[0])}"><span class="d" style="background:${altColor(s[7],s[8])}"></span>${logoPH(s[1])}<span class="c">${esc((s[1]||'').trim() || t('nd'))}</span><span class="m">${alt}<br>${spd}</span></div>`;
  }).join('') + more;
  hydrateLogos($('list'), 14);
}
$('list').addEventListener('click', e => { const it = e.target.closest('.it'); if (it) select(it.dataset.hex, true); });

function onData(states) {
  const now = Date.now(), seen = new Set();
  for (const s of states) {
    if (s[5]==null || s[6]==null) continue;
    seen.add(s[0]);
    const age = clamp(now/1000 - (s[3] || s[4] || now/1000), 0, 60);
    const cat = s[17];
    let p = planes.get(s[0]);
    if (!p) {
      p = { marker:L.marker([s[6],s[5]], { icon:mkIcon(), keyboard:false }), shown:false, trail:[], disp:{ lat:s[6], lon:s[5] }, cat };
      p.marker.on('click', () => select(s[0], false));
      planes.set(s[0], p);
    } else { p.cat = cat; }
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

// ---------- scheda dettaglio ----------
const hm = x => x ? x.slice(11,16) : '—';
const mins = (a,b) => (a && b) ? Math.round((new Date(b.replace(' ','T')) - new Date(a.replace(' ','T')))/60000) : null;

function timeRow(label, l) {
  if (!l) return '';
  const real = l.actual || l.revised, d = mins(l.scheduled, real);
  const dd = d == null ? '' : `<span class="${d>5?'late':'ok'}">${d>0?'+':''}${d} min</span>`;
  return `<tr><th>${esc(label)}</th><td>${hm(l.scheduled)}</td><td>${hm(real)} <span class="city">${l.actual?t('actual'):(l.revised?t('estimated'):'')}</span></td><td>${dd}</td></tr>`;
}

const pIdx = new Map();
function photoHTML(i, hex) {
  const ph = i.photos || [];
  if (!ph.length) return `<div class="credit" style="margin-top:12px">${esc(t('noPhoto'))}</div>`;
  const k = (((pIdx.get(hex)||0) % ph.length) + ph.length) % ph.length, p = ph[k];
  const nav = ph.length > 1 ? `<button class="nv l" data-nav="-1">‹</button><button class="nv r" data-nav="1">›</button><span class="cnt">${k+1}/${ph.length}</span>` : '';
  return `<div class="ph"><img id="photo" src="${esc(p.src)}" alt="${esc(t('photoAlt'))}" referrerpolicy="no-referrer">${nav}</div>
    <div class="credit">${esc(t('photo'))} ${p.by ? '© '+esc(p.by)+' · ' : ''}<a href="${esc(p.link||'#')}" data-ext>${esc(p.source)}</a></div>`;
}
function ageOf(m) {
  if (!m) return null;
  const raw = m.built || m.firstFlight; if (!raw) return null;
  let ts = Date.parse(raw);
  if (isNaN(ts)) { const y = /\b(19|20)\d{2}\b/.exec(String(raw)); if (!y) return null; ts = Date.UTC(+y[0], 6, 1); }
  const yrs = (Date.now() - ts) / 31557600000;
  if (!(yrs >= 0 && yrs < 80)) return null;
  const y = (/\b(19|20)\d{2}\b/.exec(String(raw)) || [''])[0];
  return { yrs, label: t(m.built ? 'built' : 'firstFlight', { y }) };
}

// spiega da dove viene la tratta e quanto è affidabile
function routeNote(r) {
  if (!r) return '';
  if (r.fromTrack) return t(r.dbWrong ? 'routeTrackDbWrong' : 'routeTrackOnly');
  if (r.checked) return t('routeChecked', { db:r.db });
  return t('routeDb', { db:r.db || 'adsbdb' });
}
function infoHTML(i) {
  if (i === 'loading' || !i) return `<div class="credit" style="margin-top:12px">${esc(t('loadingInfo'))}</div>`;
  let h = '';
  h += photoHTML(i, selected);
  if (i.aircraft) h += `<div class="row"><i>${esc(t('aircraft'))}</i>${esc(i.aircraft.maker||'')} ${esc(i.aircraft.type||'')}</div><div class="row"><i>${esc(t('registration'))}</i><span>${esc(i.aircraft.reg||'—')}${i.aircraft.regAlt ? ' <span class="city">· '+esc(t('otherSource'))+': '+esc(i.aircraft.regAlt)+'</span>' : ''}</span></div><div class="row"><i>${esc(t('operator'))}</i>${esc(i.aircraft.owner||'—')}</div>`;
  const age = ageOf(i.age);
  if (age) h += `<div class="row"><i>${esc(t('age'))}</i><span>${esc(t('years', { n:nf(age.yrs, 1) }))} <span class="city">(${esc(age.label)})</span></span></div>`;
  const sc = i.schedule && !i.schedule.error ? i.schedule : null;
  const orig = sc?.dep || i.route?.origin, dest = sc?.arr || i.route?.dest;
  if (orig || dest) {
    const code = x => x ? esc(x.iata || x.icao || '—') : '?', city = x => x ? esc(x.city || x.name || '') : esc(t('destUnknown'));
    h += `<h3>${esc(t('route'))} ${sc?.number ? '· '+esc(sc.number) : ''}</h3><div class="route"><div><div class="ap">${code(orig)}</div><div class="city">${city(orig)}</div></div><div class="arrow">✈ →</div><div style="text-align:right"><div class="ap">${code(dest)}</div><div class="city">${city(dest)}</div></div></div>`;
    if (sc) h += `<table class="t"><tr><th></th><th>${esc(t('schedShort'))}</th><th>${esc(t('actualEst'))}</th><th></th></tr>${timeRow(t('departure'), sc.dep)}${timeRow(t('arrival'), sc.arr)}</table><div class="city">${esc(t('status'))}: ${esc(statusText(sc.status)[0])} · ${esc(t('localTimes'))}</div>`;
    if (!sc) h += `<div class="credit">${esc(routeNote(i.route))}</div>`;
  } else h += `<div class="credit">${esc(t('routeNone'))}${i.routeRejected ? ' '+esc(t('routeRejected')) : ''}</div>`;
  if (i.hasKey && i.schedule?.error) h += `<div class="credit">${esc(t('schedErr', { e:i.schedule.error }))}</div>`;
  if (!i.hasKey) h += `<div class="credit">${esc(t('needAdb'))}</div>`;
  return h;
}

function liveHTML(p) {
  if (!p) return `<div class="credit">${esc(t('lost'))}</div>`;
  const s = p.s;
  const sq = s[14], emerg = { '7500':'sq7500', '7600':'sq7600', '7700':'sq7700' }[sq];
  return `<div class="cs">${logoPH(s[1], true)}${esc((s[1]||'').trim() || t('nd'))}<span class="pill">${esc(s[8]?t('pillGround'):t('pillAir'))}</span></div>
   <div class="city">${airlineOf(s[1])?.name ? esc(airlineOf(s[1]).name) + ' · ' : ''}${esc(s[2])} · ICAO24 ${esc(s[0])}${sq?' · Squawk '+esc(sq):''}</div>
   ${emerg ? `<div class="note w">${esc(t('squawkWarn', { sq, what:t(emerg) }))}</div>` : ''}
   <div class="tiles"><div class="tile"><i>${esc(t('altitude'))}</i><b>${U.alt(s[7])}</b></div><div class="tile"><i>${esc(t('speed'))}</i><b>${U.spd(s[9])}</b></div>
   <div class="tile"><i>${esc(t('heading'))}</i><b>${s[10]!=null?Math.round(s[10])+'°':'—'}</b></div><div class="tile"><i>${esc(t('vrate'))}</i><b style="font-size:14px">${U.vr(s[11])}</b></div></div>
   <div class="acts"><button class="btn sm ${following?'on':''}" data-act="follow" title="${esc(t('followTitle'))}">${esc(following?t('followOn'):t('follow'))}</button><button class="btn sm" data-act="center" title="${esc(t('centerTitle'))}">${esc(t('center'))}</button>${prefs.trail && p.track?.path ? `<button class="btn sm" data-act="fit" title="${esc(t('fitRouteTitle'))}">${esc(t('fitRoute'))}</button>` : ''}</div>
   ${prefs.trail ? `<div class="note">${esc(trackNote(p))}</div>` : ''}`;
}
function trackNote(p) {
  if (!p.track || p.track.loading) return t('trackLoading');
  if (p.track.path) return t('trackFull', { t:new Date(p.track.path[0][0]*1000).toLocaleTimeString(LOCALE(), { hour:'2-digit', minute:'2-digit' }) });
  return t('trackPartial', { e:p.track.error || '' });
}

function refreshCard() { $('live').innerHTML = liveHTML(planes.get(selected)); hydrateLogos($('live'), 22); }
function refreshInfo() { if (selected) $('info').innerHTML = infoHTML(infos.get(selected)); }
// ---------- scia completa ----------
// Unisce il tracciato OpenSky dal decollo (se c'è) con i punti visti dall'app dopo la sua fine,
// e disegna un segmento per tratto, colorato con la stessa scala di quota degli aerei.
let trailEnd = null;
function trailPoints(p) {
  const tr = p.track?.path ? p.track.path.map(q => [q[1], q[2], q[3], q[0], q[4]]) : [];
  const after = tr.length ? tr[tr.length-1][3] : -Infinity;
  return tr.concat(p.trail.filter(q => q[3] > after));
}
function drawTrail() {
  trailGroup.clearLayers(); trailTip.setLatLngs([]); trailEnd = null;
  const p = planes.get(selected);
  if (!prefs.trail || !p) return;
  const pts = trailPoints(p);
  if (!pts.length) return;
  // segmenti consecutivi dello stesso colore uniti in un'unica linea (meno oggetti da disegnare)
  let run = [[pts[0][0], pts[0][1]]], runColor = null;
  const flush = () => { if (run.length > 1) L.polyline(run, { renderer:trailRenderer, color:runColor, weight:3, opacity:.95, interactive:false, lineCap:'round' }).addTo(trailGroup); };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i-1], b = pts[i];
    if (Math.abs(b[1] - a[1]) > 180) { flush(); run = [[b[0], b[1]]]; runColor = null; continue; }   // salto oltre l'antimeridiano
    const col = altColor(b[2], b[4]);
    if (runColor && col !== runColor) { flush(); run = [[a[0], a[1]]]; }
    runColor = col; run.push([b[0], b[1]]);
  }
  flush();
  const last = pts[pts.length-1];
  trailEnd = [last[0], last[1]];
  trailTip.setStyle({ color:altColor(p.s[7]!=null ? p.s[7] : p.s[13], p.s[8]) });
}
async function loadTrack(p) {
  const hex = p.s[0];
  if (p.track?.loading) return;
  p.track = { ...(p.track || {}), loading:true, at:Date.now() };
  const r = await window.api.flightTrack(hex);
  // un tracciato finito da più di 30 minuti è di un volo precedente: non si usa
  const fresh = r && r.path && r.end && Date.now()/1000 - r.end < 30*60;
  p.track = fresh ? { path:r.path, at:Date.now() } : { error:(r && r.error) || t('trackOld'), at:Date.now() };
  if (selected === hex) { drawTrail(); refreshCard(); }
}
function fitTrack() {
  const p = planes.get(selected); if (!p) return;
  const pts = trailPoints(p).map(q => [q[0], q[1]]);
  if (p.disp) pts.push([p.disp.lat, p.disp.lon]);
  if (pts.length > 1) { following = false; map.fitBounds(L.latLngBounds(pts), { padding:[60, 60], paddingTopLeft:[60, 60], paddingBottomRight:[400, 60], maxZoom:11 }); refreshCard(); }
}

async function loadInfo(p) {
  const hex = p.s[0];
  if (!infos.has(hex)) {
    infos.set(hex, 'loading');
    const i = await window.api.flightInfo(hex, p.s[1], p.s[6], p.s[5], p.s[8], p.s[10]);
    infos.set(hex, i);
    const it = i?.aircraft?.icaoType;
    if (it) { types[hex] = it; const q = planes.get(hex); if (q && q.shown) updateMarker(q); }
  }
  if (selected === hex) refreshInfo();
}

function select(hex, pan) {
  const p = planes.get(hex); if (!p) return;
  if (selected !== hex) { following = false; resetPast(); }
  selected = hex;
  $('card').hidden = false;
  refreshCard(); refreshInfo(); renderPast();
  drawTrail();
  if (prefs.trail && (!p.track || Date.now() - p.track.at > 5*60*1000)) loadTrack(p);
  if (pan && p.disp) map.panTo([p.disp.lat, p.disp.lon], { animate:true });
  loadInfo(p);
  sync();
}
function deselect() { if (!selected) return; selected = null; following = false; $('card').hidden = true; resetPast(); drawTrail(); sync(); }
$('close').addEventListener('click', deselect);
map.on('click', deselect);                                   // clic su un punto vuoto della mappa chiude la scheda
map.on('dragstart', () => { if (following) { following = false; refreshCard(); } });
$('card').addEventListener('error', e => { if (e.target.id === 'photo') e.target.classList.add('broken'); }, true);
$('card').addEventListener('click', e => {
  const a = e.target.closest('a[data-ext]');
  if (a) { e.preventDefault(); window.api.openExternal(a.href); return; }
  const act = e.target.closest('[data-act]')?.dataset.act, sp = planes.get(selected);
  if (act === 'follow') { following = !following; if (following && sp?.disp) map.panTo([sp.disp.lat, sp.disp.lon]); refreshCard(); return; }
  if (act === 'fit') { fitTrack(); return; }
  if (act === 'center' && sp?.disp) { map.setView([sp.disp.lat, sp.disp.lon], Math.max(map.getZoom(), 9)); return; }
  if (act === 'hist') { loadPast(); return; }
  if (act === 'histHide') { past.shown = null; past.msg = null; pastGroup.clearLayers(); renderPast(); return; }
  if (act === 'plan') { if (plan.shown && plan.state === 'done') { plan.shown = false; planGroup.clearLayers(); renderPast(); } else loadPlan(); return; }
  if (act === 'openKeys') { openSettings('keys'); return; }
  const hr = e.target.closest('[data-hist]'); if (hr) { showPast(+hr.dataset.hist); return; }
  const nv = e.target.closest('[data-nav]');
  if (nv && selected) { pIdx.set(selected, (pIdx.get(selected)||0) + (+nv.dataset.nav)); const i = infos.get(selected); if (i && i !== 'loading') refreshInfo(); }
});

// ---------- voli precedenti e rotta pianificata ----------
map.createPane('past').style.zIndex = 396;
const pastRenderer = L.canvas({ pane:'past', padding:.3 });
const pastGroup = L.layerGroup().addTo(map);
const planGroup = L.layerGroup().addTo(map);
const past = { hex:null, state:'idle', flights:[], error:null, shown:null, msg:null };
const plan = { hex:null, state:'idle', plans:[], idx:0, error:null, shown:false };
const fitPad = { paddingTopLeft:[60, 60], paddingBottomRight:[400, 60], maxZoom:11 };

function resetPast() {
  pastGroup.clearLayers(); planGroup.clearLayers();
  Object.assign(past, { hex:null, state:'idle', flights:[], error:null, shown:null, msg:null });
  Object.assign(plan, { hex:null, state:'idle', plans:[], idx:0, error:null, shown:false });
  renderPast();
}
const fmtDay = ts => new Date(ts * 1000).toLocaleString(LOCALE(), { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });

function historyHTML() {
  if (past.state === 'idle') return `<div class="note">${esc(t('histNote'))}</div>`;
  if (past.state === 'loading') return '';
  let h = past.error ? `<div class="note w">${esc(past.error)}</div>` : '';
  if (!past.flights.length) return h + (past.error ? '' : `<div class="note">${esc(t('histNone'))}</div>`);
  h += '<div class="hist">' + past.flights.map((f, i) =>
    `<div class="hrow ${past.shown === i ? 'on' : ''}" data-hist="${i}"><span class="tm">${esc(fmtDay(f.first))}</span><span class="wh"><b>${esc(f.callsign || '—')}</b>` +
    `<span class="cy">${esc((f.from || '?') + ' → ' + (f.to || '?'))}${f.hex !== past.hex ? ' · ' + esc(t('histOther')) : ''}</span></span>` +
    `${f.same ? `<span class="st ok">${esc(t('histSame'))}</span>` : ''}</div>`).join('') + '</div>';
  if (past.shown != null) h += `<div class="acts"><button class="btn sm" data-act="histHide">${esc(t('histHide'))}</button></div>`;
  if (past.msg) h += `<div class="note">${esc(past.msg)}</div>`;
  return h;
}

// raggruppa i punti consecutivi per procedura: SID, aerovie, STAR, tratti diretti
function planGroups(nodes) {
  const out = []; let cur = null;
  for (const n of nodes) {
    const key = n.via && n.via.ident ? n.via.type + ':' + n.via.ident : 'DCT';
    if (!cur || cur.key !== key) { cur = { key, via:n.via && n.via.ident ? n.via : null, ids:[] }; out.push(cur); }
    cur.ids.push(n.ident);
  }
  return out;
}
function planHTML() {
  if (!plan.shown) return '';
  if (plan.state === 'loading') return '';
  if (plan.error) {
    const needKey = !hasFpKey;
    return `<div class="note w">${esc(needKey ? t('planNeedKey') : plan.error)}</div>` + (needKey ? `<div class="acts"><button class="btn sm" data-act="openKeys">${esc(t('planKeysBtn'))}</button></div>` : '');
  }
  const pl = plan.plans[plan.idx]; if (!pl) return '';
  const sel = plan.plans.length > 1 ? `<select id="planSel">${plan.plans.map((p, i) =>
    `<option value="${i}" ${i === plan.idx ? 'selected' : ''}>${esc(t('planOpt', { id:p.id, fn:p.flightNumber ? ' · ' + p.flightNumber : '', n:p.nodes.length, likes:p.likes }))}</option>`).join('')}</select>` : '';
  const rows = planGroups(pl.nodes).map(g => {
    let label, cls = '';
    if (!g.via) { label = t('planDirect'); }
    else if (g.via.type === 'SID') { label = 'SID ' + g.via.ident; cls = 'sid'; }
    else if (g.via.type === 'STAR') { label = 'STAR ' + g.via.ident; cls = 'star'; }
    else { label = t('planAirway') + ' ' + g.via.ident; cls = 'awy'; }
    return `<div><span class="vt ${cls}">${esc(label)}</span><span class="wp">${g.ids.map(esc).join(' · ')}</span></div>`;
  }).join('');
  return `${sel}<div class="rt">${rows}</div><div class="note w">${esc(t('planWarn'))}</div><div class="note">${t('planAttrHtml')}</div>`;
}

function renderPast() {
  const box = $('past'); if (!box) return;
  if (!selected) { box.innerHTML = ''; return; }
  box.innerHTML = `<h3>${esc(t('pastTitle'))}</h3><div class="acts">
    <button class="btn sm ${past.state === 'done' ? 'on' : ''}" data-act="hist" ${past.state === 'loading' ? 'disabled' : ''}>${esc(past.state === 'loading' ? t('histLoading') : t('histBtn'))}</button>
    <button class="btn sm ${plan.shown ? 'on' : ''}" data-act="plan" ${plan.state === 'loading' ? 'disabled' : ''}>${esc(plan.state === 'loading' ? t('planLoading') : t('planBtn'))}</button></div>` +
    historyHTML() + planHTML();
}

async function loadPast() {
  const p = planes.get(selected); if (!p) return;
  const hex = p.s[0];
  past.hex = hex; past.state = 'loading'; past.error = null; past.shown = null; past.msg = null; pastGroup.clearLayers(); renderPast();
  const r = await window.api.flightHistory({ hex, callsign:(p.s[1] || '').trim(), windows:4 });
  if (selected !== hex) return;
  past.flights = (r && r.flights) || []; past.error = (r && r.error) || null; past.state = 'done'; renderPast();
}

// traccia reale di un volo passato, colorata per quota e tratteggiata per distinguerla dalla scia in corso
async function showPast(i) {
  const f = past.flights[i]; if (!f) return;
  past.shown = i; past.msg = t('trackLoading'); pastGroup.clearLayers(); renderPast();
  const r = await window.api.flightTrackAt({ hex:f.hex, first:f.first, last:f.last });
  if (past.shown !== i || past.hex !== selected) return;
  if (!r || !r.path || r.path.length < 2) { past.msg = (r && r.error) || t('histNoTrack'); renderPast(); return; }
  const pts = r.path.map(q => [q[1], q[2], q[3], q[4]]);
  let run = [[pts[0][0], pts[0][1]]], runColor = null;
  const flush = () => { if (run.length > 1) L.polyline(run, { renderer:pastRenderer, color:runColor, weight:3.5, opacity:.95, dashArray:'7 5', interactive:false }).addTo(pastGroup); };
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k-1], b = pts[k];
    if (Math.abs(b[1] - a[1]) > 180) { flush(); run = [[b[0], b[1]]]; runColor = null; continue; }
    const col = altColor(b[2], b[3]);
    if (runColor && col !== runColor) { flush(); run = [[a[0], a[1]]]; }
    runColor = col; run.push([b[0], b[1]]);
  }
  flush();
  const end = (pt, fill, label, code, ts) => L.circleMarker([pt[0], pt[1]], { radius:5, color:'#0a0f1c', weight:1.5, fillColor:fill, fillOpacity:1 })
    .bindTooltip(`${esc(label)}${code ? ' · ' + esc(code) : ''} · ${esc(fmtDay(ts))}`, { className:'aptip' }).addTo(pastGroup);
  end(pts[0], '#2ee6a6', t('histStart'), f.from, f.first);
  end(pts[pts.length-1], '#ff7b7b', t('histEnd'), f.to, f.last);
  map.fitBounds(L.latLngBounds(pts.map(q => [q[0], q[1]])), fitPad);
  past.msg = t('histTrackInfo', { n:r.path.length }); renderPast();
}

// partenza e destinazione dalla scheda: orari AeroDataBox o rotta verificata
function routeAirports() {
  const i = infos.get(selected); if (!i || i === 'loading') return null;
  const from = i.schedule?.dep?.icao || i.route?.origin?.icao, to = i.schedule?.arr?.icao || i.route?.dest?.icao;
  return from && to ? { from, to } : null;
}
function drawPlan() {
  planGroup.clearLayers();
  const pl = plan.plans[plan.idx]; if (!plan.shown || !pl) return;
  L.polyline(pl.nodes.map(n => [n.lat, n.lon]), { color:'#e879f9', weight:2.5, opacity:.9, dashArray:'2 7', lineCap:'round', interactive:false }).addTo(planGroup);
  pl.nodes.forEach((n, k) => {
    if (n.type === 'APT' && (k === 0 || k === pl.nodes.length - 1)) return;
    L.circleMarker([n.lat, n.lon], { radius:3.2, color:'#0a0f1c', weight:1, fillColor:'#e879f9', fillOpacity:1 })
      .bindTooltip(esc(n.ident) + (n.via && n.via.ident ? ' · ' + esc(n.via.ident) : ''), { className:'aptip' }).addTo(planGroup);
  });
  map.fitBounds(L.latLngBounds(pl.nodes.map(n => [n.lat, n.lon])), fitPad);
}
async function loadPlan() {
  const ap = routeAirports(), cs = (planes.get(selected)?.s[1] || '').trim();
  plan.hex = selected; plan.shown = true; plan.error = null; plan.plans = []; plan.idx = 0; planGroup.clearLayers();
  if (!ap) { plan.state = 'done'; plan.error = t('planNoAirports'); renderPast(); return; }
  plan.state = 'loading'; renderPast();
  const ai = airlineOf(cs), nums = [cs];
  if (ai && ai.iata) nums.push(ai.iata + cs.replace(/^[A-Z]{3}/, ''));       // callsign ICAO (RYR23YD) -> numero IATA (FR23YD)
  const hex = selected;
  const r = await window.api.plannedRoute({ from:ap.from, to:ap.to, nums });
  if (selected !== hex) return;
  plan.state = 'done';
  if (r && r.error) plan.error = r.error;
  else { plan.plans = (r && r.plans) || []; if (!plan.plans.length) plan.error = t('planNone'); }
  drawPlan(); renderPast();
}
$('card').addEventListener('change', e => { if (e.target.id === 'planSel') { plan.idx = +e.target.value; drawPlan(); renderPast(); } });
$('saveFp').addEventListener('click', async () => { await window.api.setFpdbKey($('fpKey').value); $('fpKey').value = ''; await refreshKeyState(); renderPast(); });
$('fpKey').addEventListener('keydown', e => { if (e.key === 'Enter') $('saveFp').click(); });

// ---------- aggiornamento dati ----------
let polling = false, nextAt = 0, lastReq = 0, blockedUntil = 0, failures = 0, lastOk = 0, lastRes = null;
function renderCredits() {
  const res = lastRes; if (!res) return;
  const who = t(res.authed ? 'whoAuth' : 'whoAnon');
  let txt = res.remaining != null && isFinite(res.remaining)
    ? t('crRemaining', { r:nf(res.remaining), who, c:credits })
    : t('crUsed', { c:credits, who });
  if (res.authError && !res.authed) txt += t('authFail', { e:res.authError });
  $('cr').textContent = txt;
}
async function poll() {
  if (polling) return;
  polling = true; lastReq = Date.now();
  const box = computeBox();
  if (box.limited) { queryRect.setBounds([[box.s, box.w],[box.n, box.e]]); if (!map.hasLayer(queryRect)) queryRect.addTo(map); }
  else if (map.hasLayer(queryRect)) map.removeLayer(queryRect);
  $('lim').textContent = box.limited ? t('limArea') : '';
  const res = await window.api.fetchStates({ lamin:box.s, lomin:box.w, lamax:box.n, lomax:box.e });
  polling = false;
  if (!res.error || res.status) credits += creditCost(box.area);   // si contano solo le richieste arrivate al server
  lastRes = res; renderCredits();
  let delay = prefs.iv*1000;
  if (res.error) {
    failures++;
    if (res.status === 429) {
      const w = (parseInt(res.retryAfter,10) || 60) * 1000;
      blockedUntil = Date.now() + w; delay = w;
      $('err').textContent = t('rate429', { s:Math.ceil(w/1000) });
    } else {
      delay = Math.min(prefs.iv*1000*Math.pow(2, failures), 120000);
      $('err').textContent = t('netErr', { e:res.error });
    }
  } else {
    failures = 0; lastOk = Date.now(); $('err').textContent = '';
    // la prossima richiesta va programmata anche se il disegno fallisce, altrimenti si interroga OpenSky a raffica
    nextAt = Date.now() + delay;
    try { onData(res.states || []); } catch (err) { console.error(err); }
  }
  nextAt = Date.now() + delay;
}

setInterval(() => {
  const now = Date.now();
  if (!document.hidden && !polling && now >= nextAt) poll();
  const total = Math.max(nextAt - lastReq, 1), left = Math.max(nextAt - now, 0);
  $('bar').style.width = (polling ? 100 : clamp(100 - left/total*100, 0, 100)) + '%';
  $('cdt').textContent = polling ? t('updating') : t('nextIn', { s:Math.ceil(left/1000) });
  $('upd').textContent = lastOk ? t('last', { t:new Date(lastOk).toLocaleTimeString(LOCALE()) }) : '—';
  const live = lastOk && now - lastOk < prefs.iv*1000*3 + 5000;
  $('dot').classList.toggle('off', !live);
  $('hudt').textContent = live ? t('live', { n:nf(planes.size) }) : t('waiting');
}, 250);

let mv;
map.on('moveend', () => {
  clearTimeout(mv);
  mv = setTimeout(() => {
    const c = map.getCenter(); store.set('view', { lat:+c.lat.toFixed(4), lng:+c.lng.toFixed(4), z:map.getZoom() });
    // seguendo un aereo la mappa si sposta da sola: non si anticipa la richiesta (risparmio crediti)
    if (!following) nextAt = Math.max(Date.now(), lastReq + 3000, blockedUntil);
  }, 600);
});
map.on('zoomend', () => document.body.classList.toggle('zl', map.getZoom() >= 7));
document.addEventListener('visibilitychange', () => { if (!document.hidden) nextAt = Math.max(Date.now(), blockedUntil); });
document.body.classList.toggle('zl', map.getZoom() >= 7);

// ---------- controlli ----------
$('q').addEventListener('input', sync);
$('q').addEventListener('keydown', e => {
  if (e.key === 'Enter') { const it = $('list').querySelector('.it'); if (it) select(it.dataset.hex, true); }
  if (e.key === 'Escape') { $('q').value = ''; sync(); $('q').blur(); }
});
const anyModalOpen = () => !$('settings').hidden || !$('welcome').hidden;
document.addEventListener('keydown', e => {
  if (anyModalOpen()) return;
  if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName))) {
    e.preventDefault(); $('q').focus(); $('q').select(); return;
  }
  if (e.key === 'Escape' && document.activeElement !== $('q')) deselect();
});
$('sv').value = prefs.sv;
$('sv').addEventListener('change', e => { prefs.sv = e.target.value; store.set('sv', prefs.sv); nextAt = Math.max(Date.now(), lastReq + 3000, blockedUntil); sync(); });
$('iv').value = String(prefs.iv);
$('iv').addEventListener('change', e => { prefs.iv = +e.target.value; store.set('iv', prefs.iv); nextAt = Math.max(lastReq + prefs.iv*1000, blockedUntil); });
for (const [id, key] of [['tGround','hideGround'],['tLabels','labels'],['tTrail','trail']]) {
  $(id).checked = prefs[key];
  $(id).addEventListener('change', e => {
    prefs[key] = e.target.checked; store.set(key, prefs[key]);
    if (key === 'labels') document.body.classList.toggle('labels', prefs.labels);
    if (key === 'trail') { drawTrail(); const sp = planes.get(selected); if (sp && prefs.trail && !sp.track) loadTrack(sp); refreshCard(); }
    sync();
  });
}
document.body.classList.toggle('labels', prefs.labels);

// ---------- chiavi API ----------
let hasFpKey = false;
async function refreshKeyState() {
  const st = await window.api.keyStatus();
  $('keystate').textContent = st.adb ? t('keySaved') : t('keyNone');
  $('osBadge').textContent = st.opensky ? t('osLinked') : t('osAnon');
  $('osBadge').classList.toggle('ok', st.opensky);
  if (st.opensky) { $('osId').value = st.osId; $('osSecret').placeholder = t('secretSavedPh'); }
  else $('osSecret').placeholder = t('osSecretPh');
  $('osState').textContent = st.opensky ? t('osSaved') : '';
  $('encState').textContent = st.encrypted ? t('encYes') : t('encNo');
  $('fpState').textContent = st.fpdb ? t('keySaved') : t('fpNone');
  hasFpKey = st.fpdb;
  hasAdbKey = st.adb;
}
let hasAdbKey = false;
$('savekey').addEventListener('click', async () => {
  await window.api.setKey($('key').value); $('key').value = ''; infos.clear();
  await refreshKeyState();
  const p = planes.get(selected); if (p) { $('info').innerHTML = infoHTML('loading'); loadInfo(p); }
});
async function saveOpenSky() {
  $('saveOs').disabled = true; $('osState').textContent = t('verifying');
  const r = await window.api.setOpenSky($('osId').value, $('osSecret').value);
  $('saveOs').disabled = false; $('osSecret').value = '';
  if (r.error) { $('osState').textContent = '✕ ' + r.error; return; }
  await refreshKeyState();
  if (r.cleared) $('osState').textContent = t('osCleared');
  nextAt = Math.max(Date.now(), lastReq + 3000, blockedUntil);   // aggiorna subito con i nuovi limiti
}
$('saveOs').addEventListener('click', saveOpenSky);
$('osSecret').addEventListener('keydown', e => { if (e.key === 'Enter') saveOpenSky(); });
$('key').addEventListener('keydown', e => { if (e.key === 'Enter') $('savekey').click(); });

// ---------- impostazioni: modale a schede ----------
function openSettings(tab) {
  $('settings').hidden = false;
  if (tab) selectTab(tab);
}
function closeSettings() { $('settings').hidden = true; }
function selectTab(tab) {
  document.querySelectorAll('.tabb').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('.pane').forEach(el => el.hidden = el.dataset.pane !== tab);
}
$('openSettings').addEventListener('click', () => openSettings());
$('closeSettings').addEventListener('click', closeSettings);
$('settings').addEventListener('click', e => { if (e.target === $('settings')) closeSettings(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('settings').hidden) closeSettings(); });
document.querySelectorAll('.tabb').forEach(b => b.addEventListener('click', () => selectTab(b.dataset.tab)));
// link esterni (anche quelli inseriti dalle traduzioni): si aprono nel browser
document.addEventListener('click', e => {
  const a = e.target.closest('[data-ext-any]');
  if (a) { e.preventDefault(); window.api.openExternal(a.dataset.extAny); }
});

// ---------- impostazioni: scheda Generale ----------
function setLang(pref) {
  prefs.lang = pref; store.set('lang', pref);
  LANG = resolveLang(pref);
  window.api.setLang(LANG);
  infos.clear();                     // i messaggi già caricati erano nella lingua precedente
  refreshAll();
}
function refreshAll() {
  applyI18n();
  renderLegend();
  sync();
  renderCredits();
  if (selected) { refreshCard(); renderPast(); const p = planes.get(selected); if (p) { if (!infos.has(selected)) loadInfo(p); else refreshInfo(); } }
  refreshKeyState();
  document.querySelectorAll('.langpick button').forEach(b => b.classList.toggle('on', b.dataset.lang === LANG));
  if (typeof refreshAirportsLang === 'function') refreshAirportsLang();
}
$('gLang').value = prefs.lang;
$('gLang').addEventListener('change', e => setLang(e.target.value));
$('gLabelMode').value = prefs.labelMode;
document.body.classList.toggle('lm-logo', prefs.labelMode === 'logo');
$('gLabelMode').addEventListener('change', e => {
  prefs.labelMode = e.target.value; store.set('labelMode', prefs.labelMode);
  document.body.classList.toggle('lm-logo', prefs.labelMode === 'logo');
  sync(); refreshCard();
});
$('gUnits').value = prefs.units;
$('gUnits').addEventListener('change', e => { prefs.units = e.target.value; store.set('units', prefs.units); refreshAll(); });
$('gMap').addEventListener('click', e => { const b = e.target.closest('[data-map]'); if (b) setBasemap(b.dataset.map); });

// ---------- primo avvio ----------
function openWelcome() { $('welcome').hidden = false; refreshAll(); }
function closeWelcome() { $('welcome').hidden = true; store.set('welcomed', 1); }
$('wStart').addEventListener('click', closeWelcome);
$('wConnect').addEventListener('click', () => { closeWelcome(); openSettings('keys'); setTimeout(() => $('osId').focus(), 50); });
$('welcome').addEventListener('click', e => { if (e.target === $('welcome')) closeWelcome(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('welcome').hidden) closeWelcome(); });
document.querySelectorAll('.langpick button').forEach(b => b.addEventListener('click', () => { setLang(b.dataset.lang); $('gLang').value = b.dataset.lang; }));
$('gWelcome').addEventListener('click', () => { closeSettings(); openWelcome(); });

// ---------- orari per aeroporto ----------
const STATUS_CLS = { Expected:'', EnRoute:'ok', CheckIn:'', Boarding:'ok', GateClosed:'late', Departed:'ok', Delayed:'late', Approaching:'ok', Arrived:'ok', Canceled:'bad', CanceledUncertain:'bad', Diverted:'bad' };
function statusText(s) {
  if (!s || s === 'Unknown') return ['—', ''];
  return s in STATUS_CLS ? [t('st' + s), STATUS_CLS[s]] : [s, ''];
}
function apRow(x, dep) {
  const real = x.actual || x.revised, d = mins(x.sched, real);
  const [st, cls] = statusText(x.status);
  const other = x.other.city || x.other.name || x.other.iata || x.other.icao || '—';
  const dd = d == null ? '' : ` <span class="${d>5?'late':'ok'}">${d>0?'+':''}${d}'</span>`;
  return `<div class="arow"><span class="tm">${esc(hm(x.sched))}</span><span class="tag ${dep?'d':'a'}">${esc(dep?t('tagDep'):t('tagArr'))}</span>
    <span class="wh"><b>${esc(x.number||'—')}</b> <span class="city">${esc(x.airline||'')}</span><span class="cy">${dep?'→':'←'} ${esc(other)}${x.model?' · '+esc(x.model):''}</span></span>
    <span style="text-align:right;font-size:12px">${real?esc(hm(real)):''}${dd}<br><span class="st ${cls}">${esc(st)}</span></span></div>`;
}
async function runAirportSearch() {
  const code = $('apCode').value.trim().toUpperCase();
  if (!code) { $('apMsg').textContent = t('apNeedCode'); return; }
  $('apMsg').textContent = t('apSearching'); $('apList').innerHTML = ''; $('apGo').disabled = true;
  const [off, dur] = $('apWin').value.split(',').map(Number);
  const res = await window.api.airportBoard({ code, offset:off, duration:dur });
  $('apGo').disabled = false;
  if (res.error) { $('apMsg').textContent = res.error; return; }
  const dir = $('apDir').value;
  const rows = [...(dir !== 'arr' ? res.departures.map(x => [x, true]) : []), ...(dir !== 'dep' ? res.arrivals.map(x => [x, false]) : [])]
    .sort((a, b) => String(a[0].sched || '').localeCompare(String(b[0].sched || '')));
  if (!rows.length) { $('apMsg').textContent = t('apNoFlights'); return; }
  $('apMsg').textContent = t('apSummary', { n:rows.length, t:new Date().toLocaleTimeString(LOCALE(), { hour:'2-digit', minute:'2-digit' }) });
  $('apList').innerHTML = rows.map(([x, d]) => apRow(x, d)).join('');
}
$('apGo').addEventListener('click', runAirportSearch);
$('apCode').addEventListener('keydown', e => { if (e.key === 'Enter') runAirportSearch(); });
// apre il tabellone di un aeroporto (usato dal clic sugli aeroporti della mappa)
function openAirportBoard(code) {
  openSettings('airport');
  $('apCode').value = code;
  runAirportSearch();
}

// ---------- riconoscimento del modello (in background, con cache) ----------
let typeBusy = false, typeSave = null;
const tried = new Set();
async function typeTick() {
  if (typeBusy || document.hidden) return;
  let target = null;
  for (const p of planes.values()) {
    const h = p.s[0];
    if (!p.shown || types[h] !== undefined || tried.has(h) || p.s[17] === 16 || p.s[17] === 17) continue;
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
      const q = planes.get(hex); if (q && q.shown) updateMarker(q);
    }
  } finally { typeBusy = false; }
}
setInterval(typeTick, 900);

// ---------- avvio ----------
applyI18n();
renderLegend();
refreshKeyState();
renderList([]);
if (!store.get('welcomed', 0)) openWelcome();
poll();
