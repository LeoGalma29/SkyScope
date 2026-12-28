// Squawk - vista 3D (MapLibre): scia del volo selezionato come nastro in quota
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const box = document.createElement('div'); box.id = 'v3d'; box.hidden = true;
  box.innerHTML = '<div id="c3d"></div><div id="m3d"></div><div id="e3d" role="alert"></div>';
  $('map').after(box);
  let m, ready = false, path = null, fitted, built = '', builtZoom = 0, relief = true;
  const css = document.createElement('style'); css.textContent = 'body.is3d #map{visibility:hidden}'; document.head.append(css);
  const color = ['interpolate', ['linear'], ['get', 'a'], ...STOPS.bright.flatMap(([ft, c]) => [ft / 3.281, `rgb(${c})`])];
  const empty = { type:'FeatureCollection', features:[] };

  const fail = msg => { $('e3d').textContent = tx('Vista 3D non disponibile: ', '3D view unavailable: ') + msg; };
  // scia e aerei disegnati a quota sul livello del mare; con "quota reale" anche i rilievi sono in scala 1:1
  const scale = () => +$('x3d').value;
  const terrain = () => ({ source:'dem', exaggeration:scale() === 1 ? 1 : 1.5 });
  const mesh = { curtain:{ v:[] }, ribbon:{ v:[] }, craft:{ v:[] } };
  const rgb = alt => { const st = STOPS.bright, ft = alt * 3.281; let i = st.findIndex(x => x[0] >= ft); if (i < 0) i = st.length - 1;
    const a = st[Math.max(0, i - 1)], b = st[i], t = Math.min(1, Math.max(0, (ft - a[0]) / (b[0] - a[0] || 1))), c = String(a[1]).split(','), d = String(b[1]).split(',');
    return [0, 1, 2].map(j => (+c[j] + (d[j] - c[j]) * t) / 255); };
  const vert = (o, p, z, c, alpha) => { const q = maplibregl.MercatorCoordinate.fromLngLat(p); o.push(q.x, q.y, z, c[0] * alpha, c[1] * alpha, c[2] * alpha, alpha); };
  const tri = (o, a, b, c, col, alpha = 1) => [a, b, c].forEach(([p, z]) => vert(o, p, z, col, alpha));
  const upload = name => { mesh[name].dirty = true; m.triggerRepaint(); };
  const programs = new Map();
  const skyLayer = { id:'sky', type:'custom', renderingMode:'3d',
    onAdd(_m, gl) { for (const o of Object.values(mesh)) { o.buf = gl.createBuffer(); o.vao = gl.createVertexArray(); o.dirty = true; } },
    render(gl, args) {
      const key = args.shaderData.variantName;
      let pr = programs.get(key);
      if (!pr) {
        const make = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
          if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) fail(gl.getShaderInfoLog(sh)); return sh; };
        pr = gl.createProgram();
        gl.attachShader(pr, make(gl.VERTEX_SHADER, `#version 300 es
${args.shaderData.vertexShaderPrelude}
${args.shaderData.define}
layout(location=0) in vec3 a_pos; layout(location=1) in vec4 a_col; out vec4 v_col;
void main() { gl_Position = projectTileFor3D(a_pos.xy, a_pos.z); v_col = a_col; }`));
        gl.attachShader(pr, make(gl.FRAGMENT_SHADER, `#version 300 es
precision mediump float; in vec4 v_col; out vec4 o; void main() { o = v_col; }`));
        gl.linkProgram(pr); programs.set(key, pr);
      }
      gl.useProgram(pr);
      const u = n => gl.getUniformLocation(pr, n), d = args.defaultProjectionData;
      const unit = maplibregl.MercatorCoordinate.fromLngLat(m.getCenter(), 1).z;   // unità Mercatore per metro
      const inMeters = mat => { const c = Float64Array.from(mat); for (let i = 8; i < 12; i++) c[i] *= unit; return new Float32Array(c); };
      gl.uniformMatrix4fv(u('u_projection_matrix'), false, key === 'mercator' ? inMeters(d.mainMatrix) : d.mainMatrix);
      gl.uniformMatrix4fv(u('u_projection_fallback_matrix'), false, inMeters(d.fallbackMatrix));
      gl.uniform4f(u('u_projection_tile_mercator_coords'), ...d.tileMercatorCoords);
      gl.uniform4f(u('u_projection_clipping_plane'), ...d.clippingPlane);
      gl.uniform1f(u('u_projection_transition'), d.projectionTransition);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      for (const name of ['ribbon', 'craft', 'curtain']) {
        const o = mesh[name];
        gl.bindVertexArray(o.vao);
        if (o.dirty) {
          o.dirty = false; gl.bindBuffer(gl.ARRAY_BUFFER, o.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(o.v), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
          gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
        }
        gl.depthMask(name !== 'curtain');
        gl.drawArrays(gl.TRIANGLES, 0, o.v.length / 7);
      }
      gl.bindVertexArray(null); gl.depthMask(true);
    } };
  const PLANE = [[0,13],[1.6,11],[1.8,4],[13,-2],[13,-4.5],[1.8,-1.5],[1.4,-8],[5.5,-11],[5.5,-12.5],[0,-11.2],[-5.5,-12.5],[-5.5,-11],[-1.4,-8],[-1.8,-1.5],[-13,-4.5],[-13,-2],[-1.8,4],[-1.6,11]];
  const PLANE_TRIS = (() => {   // "taglio delle orecchie": il contorno è orario e concavo
    const idx = PLANE.map((_, i) => i), out = [];
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let guard = 0; idx.length > 2 && guard < 500; guard++) {
      const n = idx.length, i = guard % n, t = [idx[(i + n - 1) % n], idx[i], idx[(i + 1) % n]], [a, b, c] = t.map(k => PLANE[k]);
      if (cross(a, b, c) >= 0) continue;
      if (idx.some(k => !t.includes(k) && cross(a, b, PLANE[k]) <= 0 && cross(b, c, PLANE[k]) <= 0 && cross(c, a, PLANE[k]) <= 0)) continue;
      out.push(t); idx.splice(i, 1);
    }
    return out;
  })();
  // cielo stellato: un riquadro ripetuto dietro la mappa, che scorre quando si ruota
  function stars() {
    const c = document.createElement('canvas'); c.width = c.height = 1024;
    const g = c.getContext('2d'); g.fillStyle = '#050913'; g.fillRect(0, 0, 1024, 1024);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${rnd() < .15 ? '190,210,255' : '255,255,255'},${.25 + rnd() * .75})`;
      g.beginPath(); g.arc(rnd() * 1024, rnd() * 1024, rnd() < .04 ? 1.5 : .3 + rnd() * .7, 0, 7); g.fill();
    }
    $('c3d').style.backgroundImage = `url(${c.toDataURL()})`;
  }
  function init() {
    stars();
    if (!window.maplibregl) return fail(tx('MapLibre non è installato. Chiudi l’app, lancia "npm install" e riavviala.', 'MapLibre is not installed. Close the app, run "npm install" and restart.'));
    m = new maplibregl.Map({ container:'c3d', style:'https://tiles.openfreemap.org/styles/liberty', center:[map.getCenter().lng, map.getCenter().lat], zoom:Math.max(1.5, map.getZoom() - 1), pixelRatio:Math.min(devicePixelRatio, 1.25), fadeDuration:0, refreshExpiredTiles:false, pitch:65, maxPitch:80, minZoom:1.5 });
    m.on('error', e => fail(e.error?.message || String(e.error)));
    m.on('move', () => { const c = m.getCenter(); $('c3d').style.backgroundPosition = `${-(m.getBearing() + c.lng) * 3}px ${(m.getPitch() + c.lat) * 3}px`; });
    m.addControl(new maplibregl.NavigationControl({ visualizePitch:true }), 'bottom-right');
    m.on('style.load', () => {
      m.setProjection({ type:'globe' });   // Terra sferica; da vicino torna piana da sola
      // satellite sotto i nomi; restano visibili solo etichette e confini
      const layers = m.getStyle().layers;
      // sfondo color mare e un satellite a bassa risoluzione (poche tessere) sotto quello dettagliato
      for (const l of layers) {
        if (l.type === 'background') m.setPaintProperty(l.id, 'background-color', '#14233f');
        if (l.type === 'raster') m.setLayoutProperty(l.id, 'visibility', 'none');
      }
      m.addSource('satlow', { type:'raster', tileSize:256, maxzoom:3, tiles:['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg'] });
      m.addLayer({ id:'satlow', type:'raster', source:'satlow' }, layers.find(l => l.type === 'symbol')?.id);
      m.addSource('sat', { type:'raster', tileSize:256, maxzoom:14, tiles:['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg'],
        attribution:'Sentinel-2 cloudless by EOX (Copernicus Sentinel data 2024)' });
      m.addLayer({ id:'sat', type:'raster', source:'sat' }, layers.find(l => l.type === 'symbol')?.id);
      for (const l of layers) {
        if (l.type === 'symbol' && /shield|highway|road|poi/.test(l.id)) { m.setLayoutProperty(l.id, 'visibility', 'none'); continue; }
        if (l.type === 'fill' || l.type === 'fill-extrusion' || (l.type === 'line' && !l.id.includes('boundary'))) m.setLayoutProperty(l.id, 'visibility', 'none');
        else if (l.type === 'symbol' && l.layout?.['text-field']) { m.setPaintProperty(l.id, 'text-color', '#fff'); m.setPaintProperty(l.id, 'text-halo-color', '#000'); }
      }
      m.addSource('dem', { type:'raster-dem', encoding:'terrarium', tileSize:256, maxzoom:11,
        tiles:['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution:'Terrain Tiles (Mapzen, AWS Open Data)' });
      m.setTerrain(terrain());
      m.addLayer(skyLayer);
      m.addSource('planes', { type:'geojson', data:empty });   // quasi invisibile: serve solo per il clic
      m.addLayer({ id:'planes', type:'fill-extrusion', source:'planes', paint:{ 'fill-extrusion-opacity':.01, 'fill-extrusion-color':['case', ['get', 'sel'], '#ffe45c', color], 'fill-extrusion-base':['get', 'b'], 'fill-extrusion-height':['get', 'h'] } });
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
    m.on('zoomend', () => {
      if (!ready) return;
      const on = m.getZoom() >= 6;   // da lontano i rilievi non si vedono e costano molto
      if (on !== relief) { relief = on; m.setTerrain(on ? terrain() : null); built = ''; }
      if (Math.abs(m.getZoom() - builtZoom) > .6) { draw(); drawPlanes(); }
    });
  }
  // quota del terreno (già accentuata) sotto un punto: le altezze restano riferite al livello del mare
  const ground = (lon, lat) => relief ? m.queryTerrainElevation([lon, lat]) || 0 : 0;   // MapLibre 5: quota assoluta
  function draw() {
    if (!ready || box.hidden) return;
    const p = planes.get(selected);
    $('m3d').textContent = p && path?.length > 1 ? '' : tx('Seleziona un volo con una scia disponibile.', 'Select a flight with an available trail.');
    if (!p || !(path?.length > 1)) { built = ''; for (const n of ['curtain', 'ribbon']) { mesh[n].v = []; upload(n); } return; }
    // se traccia, scala e zoom non sono cambiati, la geometria resta quella di prima
    const key = [selected, path.length, path.at(-1)[0], $('x3d').value, Math.round(m.getZoom() * 2), Math.round((p.s[7] || 0) / 100)].join();
    if (key === built) return;
    built = key; builtZoom = m.getZoom();
    const pts = path.filter(q => q[1] != null && q[2] != null).map(q => [q[2], q[1], q[4] ? 0 : q[3] || 0]);
    pts.push([p.disp.lon, p.disp.lat, p.s[8] ? 0 : p.s[7] || 0]);
    const k = +$('x3d').value, cos = Math.cos(p.disp.lat * Math.PI / 180);
    const px = 40075016 * cos / (512 * 2 ** m.getZoom());   // metri per pixel
    const poly = (ring, a, b, h) => ({ type:'Feature', properties:{ a, b, h }, geometry:{ type:'Polygon', coordinates:[[...ring, ring[0]]] } });
    const curtain = [], ribbon = [], hs = scale();
    for (let pass = 0; pass < 3; pass++) {           // ammorbidisce gli scatti di quota dei dati ADS-B
      const z = pts.map(q => q[2]);
      for (let i = 1; i < pts.length - 1; i++) pts[i][2] = (z[i - 1] + 2 * z[i] + z[i + 1]) / 4;
    }
    const dist = (p, q) => Math.hypot((q[0] - p[0]) * 111320 * cos, (q[1] - p[1]) * 111320);
    const len = pts.slice(1).map((q, i) => dist(pts[i], q));
    const step = Math.max(px * 5, len.reduce((t, l) => t + (l > 200000 ? 0 : l), 0) / 1200);
    // pendenza in ogni punto, per una curva continua tra un punto e il successivo
    const slope = pts.map((q, i) => {
      const a = pts[i - 1] && len[i - 1] <= 200000 ? i - 1 : i, b = pts[i + 1] && len[i] <= 200000 ? i + 1 : i;
      const d = (a < i ? len[i - 1] : 0) + (b > i ? len[i] : 0) || 1;
      return [0, 1, 2].map(c => (pts[b][c] - pts[a][c]) / d);
    });
    for (let i = 1; i < pts.length; i++) {
      const l = len[i - 1];
      if (!l || l > 200000) continue;                 // buchi di copertura: niente tratto inventato
      const n = Math.min(100, Math.ceil(l / step));
      const at = u => [0, 1, 2].map(c => (2*u**3 - 3*u*u + 1) * pts[i - 1][c] + (u**3 - 2*u*u + u) * l * slope[i - 1][c]
        + (3*u*u - 2*u**3) * pts[i][c] + (u**3 - u*u) * l * slope[i][c]);
      let A = at(0);
      for (let j = 0; j < n; j++) {
        const B = at((j + 1) / n), dx = (B[0] - A[0]) * 111320 * cos, dy = (B[1] - A[1]) * 111320, d = Math.hypot(dx, dy) || 1;
        const z1 = Math.max(0, A[2]) * hs, z2 = Math.max(0, B[2]) * hs, col = rgb((A[2] + B[2]) / 2), w = px * 1.5;
        const ox = -dy / d * w / (111320 * cos), oy = dx / d * w / 111320;
        const L1 = [A[0] + ox, A[1] + oy], R1 = [A[0] - ox, A[1] - oy], L2 = [B[0] + ox, B[1] + oy], R2 = [B[0] - ox, B[1] - oy];
        // nastro piatto più lama verticale: si vede da ogni angolo
        tri(ribbon, [L1, z1], [R1, z1], [R2, z2], col); tri(ribbon, [L1, z1], [R2, z2], [L2, z2], col);
        tri(ribbon, [A, z1], [B, z2], [B, z2 + px * 3], col); tri(ribbon, [A, z1], [B, z2 + px * 3], [A, z1 + px * 3], col);
        tri(curtain, [A, 0], [B, 0], [B, z2], col, .4); tri(curtain, [A, 0], [B, z2], [A, z1], col, .4);
        A = B;
      }
    }
    mesh.curtain.v = curtain; mesh.ribbon.v = ribbon; upload('curtain'); upload('ribbon');
    if (fitted !== selected) {
      fitted = selected;
      const b = pts.reduce((b, q) => b.extend([q[0], q[1]]), new maplibregl.LngLatBounds());
      const i = insets();
      m.fitBounds(b, { padding:{ top:90, bottom:90, left:i.l + 60, right:i.r + 60 }, pitch:65, bearing:(p.s[10] || 0) - 60, maxZoom:11 });
    }
  }
  const SHAPE = [[0,13],[2,9],[2,3],[13,-3],[13,-5],[2,-2],[2,-8],[5,-11],[5,-12],[0,-11],[-5,-12],[-5,-11],[-2,-8],[-2,-2],[-13,-5],[-13,-3],[-2,3],[-2,9]];
  function drawPlanes() {
    if (!ready || box.hidden) return;
    const k = +$('x3d').value, zoom = m.getZoom(), features = [], craft = [], hs = scale();
    const view = zoom >= 5 ? m.getBounds() : null;
    for (const p of planes.values()) {
      if (!p.disp || !matches(p) || !inSegment(p) || (view && p.s[0] !== selected && !view.contains([p.disp.lon, p.disp.lat]))) continue;
      const { lat, lon } = p.disp, cos = Math.cos(lat * Math.PI / 180), t = (p.s[10] || 0) * Math.PI / 180;
      const px = 40075016 * cos / (512 * 2 ** zoom), alt = p.s[8] ? 0 : p.s[7] || 0;
      const ring = SHAPE.map(([r, f]) => [lon + (f * Math.sin(t) + r * Math.cos(t)) * px / (111320 * cos), lat + (f * Math.cos(t) - r * Math.sin(t)) * px / 111320]);
      // sagoma a tinta unita; da lontano rimpicciolisce per non coprire la mappa
      const size = px * Math.max(.45, Math.min(1, (zoom - 1) / 6)) * (p.s[0] === selected ? 1.35 : 1);
      const col = p.s[0] === selected ? [1, .89, .36] : rgb(alt);
      const pts = PLANE.map(([r, f]) => [[lon + (f * Math.sin(t) + r * Math.cos(t)) * size / (111320 * cos), lat + (f * Math.cos(t) - r * Math.sin(t)) * size / 111320], alt * hs]);
      for (const [i, j, k] of PLANE_TRIS) tri(craft, pts[i], pts[j], pts[k], col);
      features.push({ type:'Feature', properties:{ hex:p.s[0], sel:p.s[0] === selected, a:alt, b:Math.max(0, alt * hs - ground(lon, lat)), h:Math.max(0, alt * hs - ground(lon, lat)) + px * 3 }, geometry:{ type:'Polygon', coordinates:[[...ring, ring[0]]] } });
    }
    m.getSource('planes').setData({ type:'FeatureCollection', features });
    mesh.craft.v = craft; upload('craft');
  }
  // inseguimento 3D: il centro va spostato oltre l'aereo, perché è disegnato in quota
  setInterval(() => {
    const p = planes.get(selected);
    if (!ready || box.hidden || !following || !p?.disp || m.isRotating()) return;
    const { lat, lon } = p.disp, cos = Math.cos(lat * Math.PI / 180), pitch = m.getPitch() * Math.PI / 180, b = m.getBearing() * Math.PI / 180;
    const h = (p.s[8] ? 0 : p.s[7] || 0) * scale();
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
  $('viewFlip').onclick = e => {
    const v = e.target.closest('[data-view]')?.dataset.view; if (!v || (v === '3d') !== box.hidden) return;
    box.hidden = v !== '3d'; $('x3d').hidden = box.hidden; document.body.classList.toggle('is3d', !box.hidden);
    $('viewFlip').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    if (box.hidden) return;
    if (!m) { try { init(); } catch (e) { m = null; fail(e.message); } }
    else { m.resize(); m.jumpTo({ center:[map.getCenter().lng, map.getCenter().lat], zoom:Math.max(1.5, map.getZoom() - 1) }); }
    if (!m) return;
    fitted = null; refresh();
  };
  $('x3d').onchange = () => { if (ready && relief) m.setTerrain(terrain()); built = ''; draw(); drawPlanes(); };
  setInterval(drawPlanes, 2000);
  let last;
  setInterval(() => { if (selected !== last) { last = selected; path = null; draw(); refresh(); } }, 1000);
  setInterval(refresh, 5000);
})();
