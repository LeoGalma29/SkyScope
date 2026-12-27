// Squawk - vista 3D (MapLibre): scia del volo selezionato come nastro in quota
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const css = document.createElement('style');
  css.textContent = `#map{z-index:0}#v3d{position:absolute;inset:0;z-index:500;background:#08111f}#c3d{position:absolute;inset:0}#e3d{position:absolute;left:14px;right:14px;top:140px;z-index:3;color:#ff9f6b;font-size:13px;white-space:pre-line}#v3d[hidden]{display:none}
    .b3d{position:absolute;top:14px;right:200px;z-index:1001}#x3d{position:absolute;left:14px;top:66px;z-index:2;width:auto}#m3d{position:absolute;left:14px;top:110px;z-index:2;color:#fff;font-size:12px;text-shadow:0 0 4px #000}`;
  document.head.append(css);
  const btn = document.createElement('button'); btn.className = 'drw-btn b3d'; btn.textContent = '3D';
  const box = document.createElement('div'); box.id = 'v3d'; box.hidden = true;
  box.innerHTML = `<div id="c3d"></div><div id="e3d"></div><select id="x3d"><option value="1">${tx('Quota reale', 'True altitude')}</option><option value="3" selected>${tx('Quota ×3', 'Altitude ×3')}</option><option value="6">${tx('Quota ×6', 'Altitude ×6')}</option></select><div id="m3d"></div>`;
  $('mapwrap').append(box, btn);
  let m, ready = false, path = null, fitted;
  const color = ['interpolate', ['linear'], ['get', 'a'], 0, '#ffb454', 1500, '#f6e05e', 4500, '#2ee6a6', 9000, '#38bdf8', 12000, '#a78bfa'];
  const empty = { type:'FeatureCollection', features:[] };

  const fail = msg => { $('e3d').textContent = tx('Vista 3D non disponibile: ', '3D view unavailable: ') + msg; };
  function init() {
    if (!window.maplibregl) return fail(tx('MapLibre non è installato. Chiudi l’app, lancia "npm install" e riavviala.', 'MapLibre is not installed. Close the app, run "npm install" and restart.'));
    m = new maplibregl.Map({ container:'c3d', style:'https://tiles.openfreemap.org/styles/liberty', center:[map.getCenter().lng, map.getCenter().lat], zoom:Math.max(1.5, map.getZoom() - 1), pitch:65, maxPitch:80, minZoom:1.5 });
    m.on('error', e => fail(e.error?.message || String(e.error)));
    m.addControl(new maplibregl.NavigationControl({ visualizePitch:true }), 'bottom-right');
    m.on('load', () => {
      m.setProjection({ type:'globe' });   // Terra sferica; da vicino torna piana da sola
      // satellite sotto i nomi; restano visibili solo etichette e confini
      const layers = m.getStyle().layers;
      m.addSource('sat', { type:'raster', tileSize:256, maxzoom:14, tiles:['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg'],
        attribution:'Sentinel-2 cloudless by EOX (Copernicus Sentinel data 2024)' });
      m.addLayer({ id:'sat', type:'raster', source:'sat' }, layers.find(l => l.type === 'symbol')?.id);
      for (const l of layers) {
        if (l.type === 'symbol' && /shield|highway|road|poi/.test(l.id)) { m.setLayoutProperty(l.id, 'visibility', 'none'); continue; }
        if (l.type === 'fill' || l.type === 'fill-extrusion' || (l.type === 'line' && !l.id.includes('boundary'))) m.setLayoutProperty(l.id, 'visibility', 'none');
        else if (l.type === 'symbol' && l.layout?.['text-field']) { m.setPaintProperty(l.id, 'text-color', '#fff'); m.setPaintProperty(l.id, 'text-halo-color', '#000'); }
      }
      for (const [id, opacity] of [['curtain', .45], ['ribbon', 1]]) {
        m.addSource(id, { type:'geojson', data:empty, tolerance:0 });
        m.addLayer({ id, type:'fill-extrusion', source:id, paint:{ 'fill-extrusion-color':color, 'fill-extrusion-base':['get', 'b'], 'fill-extrusion-height':['get', 'h'], 'fill-extrusion-opacity':opacity, 'fill-extrusion-vertical-gradient':false } });
      }
      m.addSource('dem', { type:'raster-dem', encoding:'terrarium', tileSize:256, maxzoom:13,
        tiles:['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution:'Terrain Tiles (Mapzen, AWS Open Data)' });
      m.setTerrain({ source:'dem', exaggeration:1.5 });
      m.addSource('planes', { type:'geojson', data:empty });
      m.addLayer({ id:'planes', type:'fill-extrusion', source:'planes', paint:{ 'fill-extrusion-color':['case', ['get', 'sel'], '#ffd24a', color], 'fill-extrusion-base':['get', 'b'], 'fill-extrusion-height':['get', 'h'] } });
      // trascinando si smette di inseguire; ruotare e zoomare resta possibile
      m.on('dragstart', () => { if (following) { following = false; refreshCard(); } });
      m.on('click', 'planes', e => { select(e.features[0].properties.hex, true); });
      m.on('mouseenter', 'planes', () => m.getCanvas().style.cursor = 'pointer');
      m.on('mouseleave', 'planes', () => m.getCanvas().style.cursor = '');
      ready = true; draw(); drawPlanes();
      // la mappa 2D (sotto) segue la telecamera: è la sua area a decidere quali aerei scaricare
      let wait;
      m.on('moveend', () => { clearTimeout(wait); wait = setTimeout(() => {
        if (box.hidden || following) return;
        const c = m.getCenter().wrap();
        map.setView([c.lat, c.lng], Math.max(map.getMinZoom(), Math.floor(m.getZoom())), { animate:false });
      }, 700); });
    });
    m.on('zoomend', () => { draw(); drawPlanes(); });
  }
  // quota del terreno (già accentuata) sotto un punto: le altezze restano riferite al livello del mare
  const ground = (lon, lat) => { return m.queryTerrainElevation([lon, lat]) || 0; };   // MapLibre 5: quota assoluta
  function draw() {
    if (!ready || box.hidden) return;
    const p = planes.get(selected);
    $('m3d').textContent = p && path?.length > 1 ? '' : tx('Seleziona un volo con una scia disponibile.', 'Select a flight with an available trail.');
    if (!p || !(path?.length > 1)) { for (const id of ['curtain', 'ribbon']) m.getSource(id).setData(empty); return; }
    const pts = path.filter(q => q[1] != null && q[2] != null).map(q => [q[2], q[1], q[4] ? 0 : q[3] || 0]);
    pts.push([p.disp.lon, p.disp.lat, p.s[8] ? 0 : p.s[7] || 0]);
    const k = +$('x3d').value, cos = Math.cos(p.disp.lat * Math.PI / 180);
    const px = 40075016 * cos / (512 * 2 ** m.getZoom());   // metri per pixel
    const poly = (ring, a, b, h) => ({ type:'Feature', properties:{ a, b, h }, geometry:{ type:'Polygon', coordinates:[[...ring, ring[0]]] } });
    const curtain = [], ribbon = [];
    for (let pass = 0; pass < 3; pass++) {           // ammorbidisce gli scatti di quota dei dati ADS-B
      const z = pts.map(q => q[2]);
      for (let i = 1; i < pts.length - 1; i++) pts[i][2] = (z[i - 1] + 2 * z[i] + z[i + 1]) / 4;
    }
    const dist = (p, q) => Math.hypot((q[0] - p[0]) * 111320 * cos, (q[1] - p[1]) * 111320);
    const len = pts.slice(1).map((q, i) => dist(pts[i], q));
    const step = Math.max(px * 2, len.reduce((t, l) => t + (l > 200000 ? 0 : l), 0) / 4000);
    // pendenza in ogni punto, per una curva continua tra un punto e il successivo
    const slope = pts.map((q, i) => {
      const a = pts[i - 1] && len[i - 1] <= 200000 ? i - 1 : i, b = pts[i + 1] && len[i] <= 200000 ? i + 1 : i;
      const d = (a < i ? len[i - 1] : 0) + (b > i ? len[i] : 0) || 1;
      return [0, 1, 2].map(c => (pts[b][c] - pts[a][c]) / d);
    });
    for (let i = 1; i < pts.length; i++) {
      const l = len[i - 1];
      if (!l || l > 200000) continue;                 // buchi di copertura: niente tratto inventato
      const n = Math.min(300, Math.ceil(l / step));
      const at = u => [0, 1, 2].map(c => (2*u**3 - 3*u*u + 1) * pts[i - 1][c] + (u**3 - 2*u*u + u) * l * slope[i - 1][c]
        + (3*u*u - 2*u**3) * pts[i][c] + (u**3 - u*u) * l * slope[i][c]);
      let A = at(0);
      for (let j = 0; j < n; j++) {
        const B = at((j + 1) / n), dx = (B[0] - A[0]) * 111320 * cos, dy = (B[1] - A[1]) * 111320, d = Math.hypot(dx, dy) || 1;
        const alt = Math.max(0, (A[2] + B[2]) / 2), rise = Math.abs(B[2] - A[2]) * k;
        const h = Math.max(0, alt * k - ground((A[0] + B[0]) / 2, (A[1] + B[1]) / 2));
        const quad = w => { const ox = -dy / d * w / (111320 * cos), oy = dx / d * w / 111320;
          return [[A[0] + ox, A[1] + oy], [B[0] + ox, B[1] + oy], [B[0] - ox, B[1] - oy], [A[0] - ox, A[1] - oy]]; };
        curtain.push(poly(quad(px * .5), alt, 0, h));
        ribbon.push(poly(quad(px * 1.5), alt, h, h + Math.max(px * 3, rise * 1.3)));
        A = B;
      }
    }
    m.getSource('curtain').setData({ type:'FeatureCollection', features:curtain });
    m.getSource('ribbon').setData({ type:'FeatureCollection', features:ribbon });
    if (fitted !== selected) {
      fitted = selected;
      const b = pts.reduce((b, q) => b.extend([q[0], q[1]]), new maplibregl.LngLatBounds());
      m.fitBounds(b, { padding:90, pitch:65, bearing:(p.s[10] || 0) - 60, maxZoom:11 });
    }
  }
  const SHAPE = [[0,13],[2,9],[2,3],[13,-3],[13,-5],[2,-2],[2,-8],[5,-11],[5,-12],[0,-11],[-5,-12],[-5,-11],[-2,-8],[-2,-2],[-13,-5],[-13,-3],[-2,3],[-2,9]];
  function drawPlanes() {
    if (!ready || box.hidden) return;
    const k = +$('x3d').value, zoom = m.getZoom(), features = [];
    for (const p of planes.values()) {
      if (!p.disp || !matches(p)) continue;
      const { lat, lon } = p.disp, cos = Math.cos(lat * Math.PI / 180), t = (p.s[10] || 0) * Math.PI / 180;
      const px = 40075016 * cos / (512 * 2 ** zoom), alt = p.s[8] ? 0 : p.s[7] || 0;
      const ring = SHAPE.map(([r, f]) => [lon + (f * Math.sin(t) + r * Math.cos(t)) * px / (111320 * cos), lat + (f * Math.cos(t) - r * Math.sin(t)) * px / 111320]);
      features.push({ type:'Feature', properties:{ hex:p.s[0], sel:p.s[0] === selected, a:alt, b:Math.max(0, alt * k - ground(lon, lat)), h:Math.max(0, alt * k - ground(lon, lat)) + px * 3 }, geometry:{ type:'Polygon', coordinates:[[...ring, ring[0]]] } });
    }
    m.getSource('planes').setData({ type:'FeatureCollection', features });
  }
  // inseguimento 3D: il centro va spostato oltre l'aereo, perché è disegnato in quota
  setInterval(() => {
    const p = planes.get(selected);
    if (!ready || box.hidden || !following || !p?.disp || m.isRotating()) return;
    const { lat, lon } = p.disp, cos = Math.cos(lat * Math.PI / 180), pitch = m.getPitch() * Math.PI / 180, b = m.getBearing() * Math.PI / 180;
    const h = (p.s[8] ? 0 : p.s[7] || 0) * +$('x3d').value;
    const minPx = 2 * h / (1.5 * box.clientHeight * Math.cos(pitch));   // la camera deve stare sopra l'aereo
    const zoom = Math.min(m.getZoom(), Math.log2(40075016 * cos / (512 * Math.max(minPx, 1))));
    const d = h * Math.tan(pitch);
    m.easeTo({ center:[lon + d * Math.sin(b) / (111320 * cos), lat + d * Math.cos(b) / 111320], zoom, duration:1000, easing:x => x });
  }, 1000);
  async function refresh() {
    if (box.hidden) return;
    const hex = selected, track = hex ? planes.get(hex)?.track?.path || (await window.api.flightTrack(hex))?.path : null;
    if (hex !== selected) return;
    path = track; draw();
  }
  btn.onclick = () => {
    box.hidden = !box.hidden; btn.textContent = box.hidden ? '3D' : '2D';
    if (box.hidden) return;
    if (!m) { try { init(); } catch (e) { m = null; fail(e.message); } }
    else { m.resize(); m.jumpTo({ center:[map.getCenter().lng, map.getCenter().lat], zoom:Math.max(1.5, map.getZoom() - 1) }); }
    if (!m) return;
    fitted = null; refresh();
  };
  $('x3d').onchange = () => { draw(); drawPlanes(); };
  setInterval(drawPlanes, 2000);
  let last;
  setInterval(() => { if (selected !== last) { last = selected; path = null; draw(); refresh(); } }, 1000);
  setInterval(refresh, 5000);
})();
