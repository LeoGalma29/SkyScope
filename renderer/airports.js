// Squawk - aeroporti sulla mappa (dati OurAirports, pubblico dominio, inclusi nell'app)
// Disegno su canvas e solo per l'area visibile: con ~73.000 aeroporti nessun elemento HTML per punto.
(() => {
  // zoom minimo per tipo: 0 grande, 1 medio, 2 piccolo, 3 eliporto, 4 idroscalo, 5 palloni
  const MINZ = [4, 7, 9, 11, 9, 11];
  // riempimento per tipo su mappa scura e su mappa chiara; il contorno è l'opposto, così si staccano dal fondo
  const FILL = { dark:['#f3f6f2', '#cdd6d0', '#93a39a', '#c9b6f2', '#8fd0ee', '#f2bd86'], light:['#16201c', '#3d4a44', '#6d7e75', '#6c4abe', '#1670a8', '#b85a10'] };
  const LINE = { dark:'#0a100e', light:'#ffffff' };
  const STYLE = [{ r:10, w:2 }, { r:7.5, w:1.6 }, { r:4, w:1.2 }, { r:5.5, w:1.2 }, { r:4, w:1.2 }, { r:3.5, w:1.2 }];
  // da lontano i simboli sono più piccoli, per non coprire gli aerei
  const radius = (type, z) => STYLE[type].r * (type > 1 ? 1 : z < 6 ? .5 : z < 8 ? .7 : z < 10 ? .85 : 1);
  // simbolo da carta aeronautica: disco con due piste per gli aeroporti grandi, una per i medi, H per gli eliporti
  const Airport = L.CircleMarker.extend({
    _updatePath() {
      const r = this._renderer; r._updateCircle(this);
      const R = this._radius, type = this.options.type;
      if (!r._drawing || this._empty() || R < 4.5) return;
      const c = r._ctx, k = R * .58, d = R * .24;
      c.save();
      c.translate(this._point.x, this._point.y);
      c.globalAlpha = 1; c.strokeStyle = this.options.color; c.lineWidth = Math.max(1.2, R * .2);
      c.beginPath();
      if (type === 3) { const h = R * .42, w = R * .32; c.moveTo(-w, -h); c.lineTo(-w, h); c.moveTo(w, -h); c.lineTo(w, h); c.moveTo(-w, 0); c.lineTo(w, 0); }
      else {
        // piste con l'orientamento reale; se parallele si affiancano, senza dati resta il solo disco
        const list = (this.options.headings || []).slice(0, type === 0 ? 2 : 1);
        const diff = list.length === 2 ? Math.abs(list[0] - list[1]) : 90, parallel = Math.min(diff, 180 - diff) < 8;
        list.forEach((h, i) => {
          const a = (h - 90) * Math.PI / 180, o = parallel ? (i ? d : -d) : 0;
          const x = -Math.sin(a) * o, y = Math.cos(a) * o, dx = Math.cos(a) * k, dy = Math.sin(a) * k;
          c.moveTo(x - dx, y - dy); c.lineTo(x + dx, y + dy);
        });
      }
      c.stroke();
      c.restore();
    }
  });
  const MAX_SHOWN = 3000, MAX_LABELS = 140;
  const pane = map.createPane('airports'); pane.style.zIndex = 390;   // sotto aerei e scia
  const renderer = L.canvas({ pane:'airports', padding:.2 });
  const layer = L.layerGroup();
  let data = null, loading = null, grid = null;
  const markers = new Map();   // indice -> circleMarker
  let countryNames = null;

  const A = i => data[i];      // [lat, lon, tipo, ident, icao, iata, nome, città, paese, linea, quota]
  const code = a => a[4] || a[5] || a[3];
  const shortCode = a => a[5] || code(a);          // sulla mappa il codice più noto, es. MXP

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
      ${boardCode ? `<button class="btn" data-board="${esc(boardCode)}">${esc(t('apBoard'))}</button>` : ''}</div>`;
  }

  function makeMarker(i) {
    const a = A(i), s = STYLE[a[2]];
    const m = new Airport([a[0], a[1]], { renderer, type:a[2], headings:window.SQUAWK_RUNWAYS?.[a[3]], radius:radius(a[2], map.getZoom()), color:LINE[tone], weight:s.w, fillColor:FILL[tone][a[2]], fillOpacity:1, bubblingMouseEvents:false });
    m.bindTooltip(() => `${esc(code(a))} · ${esc(a[6])}`, { className:'aptip', direction:'top', offset:[0, -4] });
    popupRoom(m);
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
      else if (m.getRadius() !== radius(data[i][2], z)) m.setRadius(radius(data[i][2], z));
      // etichetta fissa col codice per grandi e medi quando si è abbastanza vicini
      const a = data[i], wantLabel = a[2] <= 1 && z >= (a[2] === 0 ? 7 : 9) && labels < MAX_LABELS;
      if (wantLabel) labels++;
      if (wantLabel && !m._lb) { m._lb = L.tooltip({ permanent:true, direction:'right', className:'aplb' + (a[2] === 0 ? ' big' : ''), offset:[radius(a[2], z), 0], interactive:false }).setLatLng([a[0], a[1]]).setContent(esc(shortCode(a))).addTo(map); }
      else if (!wantLabel && m._lb) { map.removeLayer(m._lb); m._lb = null; }
    }
  }
  function clearLabels() { for (const m of markers.values()) if (m._lb) { map.removeLayer(m._lb); m._lb = null; } }

  async function enable(on) {
    prefs.airports = on; store.set('airports', on);
    $('tAirports').checked = on;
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
  // cambio di lingua o unità: i popup e i tooltip si rigenerano da soli all'apertura; si chiude quello aperto
  document.addEventListener('squawk:lang', () => map.closePopup());
  document.addEventListener('squawk:tone', () => { clearLabels(); layer.clearLayers(); markers.clear(); refresh(); });

  $('tAirports').checked = prefs.airports;
  // caricamento dopo il primo disegno, per non rallentare l'avvio
  if (prefs.airports) setTimeout(() => enable(true), 400);
})();
