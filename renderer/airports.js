// SkyScope - aeroporti sulla mappa (dati OurAirports, pubblico dominio, inclusi nell'app)
// Disegno su canvas e solo per l'area visibile: con ~73.000 aeroporti nessun elemento HTML per punto.
(() => {
  // zoom minimo per tipo: 0 grande, 1 medio, 2 piccolo, 3 eliporto, 4 idroscalo, 5 palloni
  const MINZ = [4, 7, 9, 11, 9, 11];
  const STYLE = [
    { r:5,   fill:'#e8eefb', stroke:'#0a0f1c', w:1.6 },
    { r:3.8, fill:'#c3cee3', stroke:'#0a0f1c', w:1.3 },
    { r:2.6, fill:'#8093b5', stroke:'#0a0f1c', w:1 },
    { r:2.4, fill:'#b99cf0', stroke:'#0a0f1c', w:1 },
    { r:2.6, fill:'#6fc3e8', stroke:'#0a0f1c', w:1 },
    { r:2.4, fill:'#f0b36f', stroke:'#0a0f1c', w:1 }
  ];
  const MAX_SHOWN = 3000, MAX_LABELS = 140;
  const pane = map.createPane('airports'); pane.style.zIndex = 390;   // sotto aerei e scia
  const renderer = L.canvas({ pane:'airports', padding:.2 });
  const layer = L.layerGroup();
  let data = null, loading = null, grid = null;
  const markers = new Map();   // indice -> circleMarker
  let countryNames = null;

  const A = i => data[i];      // [lat, lon, tipo, ident, icao, iata, nome, città, paese, linea, quota]
  const code = a => a[4] || a[5] || a[3];

  async function load() {
    if (data) return true;
    if (!loading) loading = window.api.airports().then(r => {
      if (!r || r.error || !Array.isArray(r.airports)) { console.warn(t('airportsErr', { e:r?.error || '?' })); return false; }
      data = r.airports;
      grid = new Map();                    // celle di 1° -> indici, per trovare in fretta quelli visibili
      data.forEach((a, i) => { const k = Math.floor(a[0]) + ',' + Math.floor(a[1]); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
      return true;
    });
    return loading;
  }

  function popupHTML(a) {
    const codes = [a[4], a[5]].filter(Boolean).join(' · ') || a[3];
    if (!countryNames || countryNames.lang !== LANG) {
      try { countryNames = new Intl.DisplayNames([LOCALE()], { type:'region' }); countryNames.lang = LANG; } catch { countryNames = null; }
    }
    let country = a[8];
    try { if (countryNames && /^[A-Z]{2}$/.test(a[8])) country = countryNames.of(a[8]) || a[8]; } catch {}
    const place = [a[7], country].filter(Boolean).join(', ');
    const boardCode = a[4] || a[5];
    return `<div class="apop"><div class="cd">${esc(codes)}</div><div class="nm">${esc(a[6])}</div>
      <div class="ty">${esc(t('at' + a[2]))}${a[9] ? ' · ' + esc(t('apScheduled')) : ''}</div>
      ${place ? `<div>${esc(place)}</div>` : ''}
      <div class="ty">${esc(t('apElev'))}: ${esc(U.elevFt(a[10]))}</div>
      ${boardCode ? `<button class="btn sm" data-board="${esc(boardCode)}">${esc(t('apBoard'))}</button>` : ''}</div>`;
  }

  function makeMarker(i) {
    const a = A(i), s = STYLE[a[2]];
    const m = L.circleMarker([a[0], a[1]], { renderer, radius:s.r, color:s.stroke, weight:s.w, fillColor:s.fill, fillOpacity:1, bubblingMouseEvents:false });
    m.bindTooltip(() => `${esc(code(a))} · ${esc(a[6])}`, { className:'aptip', direction:'top', offset:[0, -4] });
    m.bindPopup(() => popupHTML(a), { maxWidth:280 });
    return m;
  }

  // ridisegna solo gli aeroporti visibili adatti allo zoom attuale
  function refresh() {
    if (!prefs.airports || !data) return;
    const z = map.getZoom(), b = map.getBounds().pad(0.15);
    const s = Math.floor(Math.max(-90, b.getSouth())), n = Math.floor(Math.min(89.999, b.getNorth()));
    let w = Math.floor(b.getWest()), e = Math.floor(b.getEast());
    if (e - w >= 360) { w = -180; e = 179; }
    const want = [];
    for (let la = s; la <= n; la++) {
      for (let lo = w; lo <= e; lo++) {
        const cell = grid.get(la + ',' + (((lo + 180) % 360 + 360) % 360 - 180));
        if (!cell) continue;
        for (const i of cell) { const a = data[i]; if (z >= MINZ[a[2]] && b.contains([a[0], a[1]])) want.push(i); }
      }
    }
    want.sort((x, y) => data[x][2] - data[y][2] || data[y][9] - data[x][9]);   // i più importanti prima
    const keep = new Set(want.slice(0, MAX_SHOWN));
    for (const [i, m] of markers) if (!keep.has(i)) {
      if (m._lb) { map.removeLayer(m._lb); m._lb = null; }   // l'etichetta esce insieme al suo marker
      layer.removeLayer(m); markers.delete(i);
    }
    let labels = 0;
    for (const i of keep) {
      let m = markers.get(i);
      if (!m) { m = makeMarker(i); markers.set(i, m); layer.addLayer(m); }
      // etichetta fissa col codice per grandi e medi quando si è abbastanza vicini
      const a = data[i], wantLabel = a[2] <= 1 && z >= (a[2] === 0 ? 7 : 9) && labels < MAX_LABELS;
      if (wantLabel) labels++;
      if (wantLabel && !m._lb) { m._lb = L.tooltip({ permanent:true, direction:'right', className:'aplb', offset:[4, 0], interactive:false }).setLatLng([a[0], a[1]]).setContent(esc(code(a))).addTo(map); }
      else if (!wantLabel && m._lb) { map.removeLayer(m._lb); m._lb = null; }
    }
  }
  function clearLabels() { for (const m of markers.values()) if (m._lb) { map.removeLayer(m._lb); m._lb = null; } }

  async function enable(on) {
    prefs.airports = on; store.set('airports', on);
    $('tAirports').checked = on; $('gAirports').checked = on;
    if (!on) { clearLabels(); map.removeLayer(layer); return; }
    if (!(await load())) return;
    if (!map.hasLayer(layer)) layer.addTo(map);
    refresh();
  }

  let rt;
  map.on('moveend zoomend', () => { clearTimeout(rt); rt = setTimeout(refresh, 120); });
  map.on('popupopen', e => {
    const btn = e.popup.getElement()?.querySelector('[data-board]');
    if (btn) btn.addEventListener('click', () => { map.closePopup(); openAirportBoard(btn.dataset.board); });
  });
  $('tAirports').addEventListener('change', e => enable(e.target.checked));
  $('gAirports').addEventListener('change', e => enable(e.target.checked));
  // cambio di lingua o unità: i popup e i tooltip si rigenerano da soli all'apertura; si chiude quello aperto
  window.refreshAirportsLang = () => map.closePopup();

  $('tAirports').checked = prefs.airports; $('gAirports').checked = prefs.airports;
  // caricamento dopo il primo disegno, per non rallentare l'avvio
  if (prefs.airports) setTimeout(() => enable(true), 400);
})();
