// Squawk - vista 3D (MapLibre): scia del volo selezionato come nastro in quota
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const box = document.createElement('div'); box.id = 'v3d'; box.hidden = true;
  box.innerHTML = '<div id="c3d"></div><div id="m3d"></div><div id="e3d" role="alert"></div><aside id="above3d" hidden></aside>';
  $('map').after(box);
  let m, ready = false, path = null, fitted, built = '', builtZoom = 0, relief = true;
  const css = document.createElement('style'); css.textContent = 'body.is3d #map{visibility:hidden}'; document.head.append(css);
  const color = ['interpolate', ['linear'], ['get', 'a'], ...STOPS.bright.flatMap(([ft, c]) => [ft / 3.281, `rgb(${c})`])];
  const empty = { type:'FeatureCollection', features:[] };
  // "sopra questo punto": aerei in volo entro un raggio dal punto scelto sulla mappa 3D
  const ABOVE_KM = 20;
  let pickMode = false, picked = null, abKey = '';
  const routes = new Map();   // callsign -> rotta (null = non trovata) oppure 'loading'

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
  const programs = new Map(), iconPrograms = new Map();
  // le icone degli aerei sono le stesse della mappa 2D: un'immagine unica con tutte le sagome, bianche, colorate poi per quota
  const KINDS = Object.keys(SHAPES), COLS = 4, ROWS = Math.ceil(KINDS.length / COLS), CELL = 128;
  const atlas = document.createElement('canvas'); atlas.width = COLS * CELL; atlas.height = ROWS * CELL;
  let atlasReady = false, atlasTex = null;
  Promise.all(KINDS.map((kind, i) => new Promise(done => {
    const img = new Image();
    img.onload = () => { atlas.getContext('2d').drawImage(img, (i % COLS) * CELL, Math.floor(i / COLS) * CELL, CELL, CELL); done(); };
    img.onerror = done;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${CELL}" height="${CELL}" viewBox="0 0 24 24" fill="#fff" color="#fff"><style>.o{stroke:#0a100e;stroke-width:1;stroke-linejoin:round;paint-order:stroke}</style>${shapeSVG(kind)}</svg>`);
  }))).then(() => { atlasReady = true; if (m) m.triggerRepaint(); });
  const skyLayer = { id:'sky', type:'custom', renderingMode:'3d',
    onAdd(_m, gl) { for (const o of Object.values(mesh)) { o.buf = gl.createBuffer(); o.vao = gl.createVertexArray(); o.dirty = true; } atlasTex = null; },
    render(gl, args) {
      const key = args.shaderData.variantName;
      // due programmi: colore pieno (scia) e immagine colorata (aerei)
      const program = textured => {
        const cache = textured ? iconPrograms : programs;
        let pr = cache.get(key);
        if (!pr) {
          const make = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
            if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) fail(gl.getShaderInfoLog(sh)); return sh; };
          pr = gl.createProgram();
          gl.attachShader(pr, make(gl.VERTEX_SHADER, `#version 300 es\n${args.shaderData.vertexShaderPrelude}\n${args.shaderData.define}\nlayout(location=0) in vec3 a_pos; layout(location=1) in vec4 a_col; layout(location=2) in vec2 a_uv; out vec4 v_col; out vec2 v_uv;
void main() { gl_Position = projectTileFor3D(a_pos.xy, a_pos.z); v_col = a_col; v_uv = a_uv; }`));
          gl.attachShader(pr, make(gl.FRAGMENT_SHADER, textured
            ? `#version 300 es\nprecision mediump float; uniform sampler2D u_icons; in vec4 v_col; in vec2 v_uv; out vec4 o; void main() { o = texture(u_icons, v_uv, -.5) * v_col; if (o.a < .05) discard; }`
            : `#version 300 es\nprecision mediump float; in vec4 v_col; out vec4 o; void main() { o = v_col; }`));
          gl.linkProgram(pr); cache.set(key, pr);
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
        if (textured) gl.uniform1i(u('u_icons'), 0);
      };
      if (atlasReady && !atlasTex) {
        atlasTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        const aniso = gl.getExtension('EXT_texture_filter_anisotropic');   // nitide anche viste di taglio
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      for (const name of ['ribbon', 'craft', 'curtain']) {
        const o = mesh[name], textured = name === 'craft', size = textured ? 9 : 7;
        if (textured && !atlasTex) continue;
        program(textured);
        if (textured) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex); }
        gl.bindVertexArray(o.vao);
        if (o.dirty) {
          o.dirty = false; gl.bindBuffer(gl.ARRAY_BUFFER, o.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(o.v), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, size * 4, 0);
          gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, size * 4, 12);
          if (textured) { gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, size * 4, 28); }
        }
        gl.depthMask(name !== 'curtain');
        gl.drawArrays(gl.TRIANGLES, 0, o.v.length / size);
      }
      gl.bindVertexArray(null); gl.depthMask(true);
    } };
  function init() {
    if (!window.maplibregl) return fail(tx('MapLibre non è installato. Chiudi l’app, lancia "npm install" e riavviala.', 'MapLibre is not installed. Close the app, run "npm install" and restart.'));
    m = new maplibregl.Map({ container:'c3d', style:'https://tiles.openfreemap.org/styles/liberty', center:[map.getCenter().lng, map.getCenter().lat], zoom:Math.max(1.5, map.getZoom() - 1), pixelRatio:Math.min(devicePixelRatio, 1.25), fadeDuration:0, refreshExpiredTiles:false, pitch:65, maxPitch:80, minZoom:1.5 });
    m.on('error', e => fail(e.error?.message || String(e.error)));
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
      m.addSource('rwy', { type:'geojson', data:{ type:'FeatureCollection', features:window.squawkRunways.map(r => ({ type:'Feature', properties:{}, geometry:{ type:'Polygon', coordinates:[[...r, r[0]].map(([a, b]) => [b, a])] } })) } });
      m.addLayer({ id:'rwy', type:'fill', source:'rwy', minzoom:9, paint:{ 'fill-color':'#dfe6f5', 'fill-opacity':.6, 'fill-outline-color':'#ffffff' } }, layers.find(l => l.type === 'symbol')?.id);
      m.addSource('dem', { type:'raster-dem', encoding:'terrarium', tileSize:256, maxzoom:11,
        tiles:['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution:'Terrain Tiles (Mapzen, AWS Open Data)' });
      m.setTerrain(terrain());
      // segnaposto del punto scelto: colonnina gialla dal suolo fino alla quota più alta trovata
      m.addSource('pickpt', { type:'geojson', data:empty });
      m.addSource('pickcol', { type:'geojson', data:empty });
      m.addLayer({ id:'pickcol', type:'fill-extrusion', source:'pickcol', paint:{ 'fill-extrusion-color':'#ffe45c', 'fill-extrusion-opacity':.28, 'fill-extrusion-base':0, 'fill-extrusion-height':['get', 'h'] } });
      m.addLayer(skyLayer);
      m.addSource('planes', { type:'geojson', data:empty });   // quasi invisibile: serve solo per il clic
      m.addLayer({ id:'planes', type:'fill-extrusion', source:'planes', paint:{ 'fill-extrusion-opacity':.01, 'fill-extrusion-color':['case', ['get', 'sel'], '#ffe45c', color], 'fill-extrusion-base':['get', 'b'], 'fill-extrusion-height':['get', 'h'] } });
      m.addLayer({ id:'pickpt', type:'circle', source:'pickpt', paint:{ 'circle-radius':6, 'circle-color':'#ffe45c', 'circle-stroke-color':'#16201c', 'circle-stroke-width':1.5, 'circle-pitch-alignment':'map' } });
      // trascinando si smette di inseguire; ruotare e zoomare resta possibile
      m.on('dragstart', () => { if (following) { following = false; refreshCard(); } });
      m.on('click', 'planes', e => { if (pickMode) setPickMode(false); select(e.features[0].properties.hex, true); });
      m.on('click', e => {
        if (!pickMode) return;
        if (m.getLayer('planes') && m.queryRenderedFeatures(e.point, { layers:['planes'] }).length) return;   // il clic era su un aereo
        pickAt(e.lngLat.lat, e.lngLat.lng);
      });
      m.on('mouseenter', 'planes', () => m.getCanvas().style.cursor = 'pointer');
      m.on('mouseleave', 'planes', () => m.getCanvas().style.cursor = pickMode ? 'crosshair' : '');
      ready = true; draw(); drawPlanes(); if (picked) renderAbove();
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
      if (picked) drawPick();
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
  function drawPlanes() {
    if (!ready || box.hidden) return;
    const k = +$('x3d').value, zoom = m.getZoom(), features = [], craft = [], hs = scale();
    const view = zoom >= 5 ? m.getBounds() : null;
    for (const p of planes.values()) {
      if (!p.disp || !matches(p) || !inSegment(p) || (view && p.s[0] !== selected && !view.contains([p.disp.lon, p.disp.lat]))) continue;
      const { lat, lon } = p.disp, cos = Math.cos(lat * Math.PI / 180), t = (p.s[10] || 0) * Math.PI / 180;
      const px = 40075016 * cos / (512 * 2 ** zoom), alt = p.s[8] ? 0 : p.s[7] || 0;
      const kind = kindFor(p), i = KINDS.indexOf(kind), half = SHAPES[kind].sz * .7;   // proporzioni della 2D, un po' più grandi perché la prospettiva le schiaccia
      const at = (r, f) => [lon + (f * Math.sin(t) + r * Math.cos(t)) * px / (111320 * cos), lat + (f * Math.cos(t) - r * Math.sin(t)) * px / 111320];
      const col = p.s[0] === selected ? [1, .89, .36] : rgb(alt);
      // un riquadro orizzontale in quota, girato secondo la rotta: angoli (destra, avanti, u, v)
      const [nw, ne, se, sw] = [[-1, 1, 0, 0], [1, 1, 1, 0], [1, -1, 1, 1], [-1, -1, 0, 1]]
        .map(([r, f, u, v]) => ({ p:at(r * half, f * half), uv:[(i % COLS + u) / COLS, (Math.floor(i / COLS) + v) / ROWS] }));
      for (const c of [nw, ne, se, nw, se, sw]) { vert(craft, c.p, alt * hs, col, 1); craft.push(...c.uv); }
      const hit = half * .8, ring = [at(-hit, hit), at(hit, hit), at(hit, -hit), at(-hit, -hit)];   // area cliccabile
      features.push({ type:'Feature', properties:{ hex:p.s[0], sel:p.s[0] === selected, a:alt, b:Math.max(0, alt * hs - ground(lon, lat)), h:Math.max(0, alt * hs - ground(lon, lat)) + px * 3 }, geometry:{ type:'Polygon', coordinates:[[...ring, ring[0]]] } });
    }
    m.getSource('planes').setData({ type:'FeatureCollection', features });
    mesh.craft.v = craft; upload('craft');
  }
  // ---------- aerei sopra un punto scelto sulla mappa 3D ----------
  const distKm = (a, b) => {
    const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
  };
  function aboveList() {
    if (!picked) return [];
    const out = [];
    for (const p of planes.values()) {
      if (p.s[8] || !p.disp) continue;
      const d = distKm(picked, p.disp);
      if (d <= ABOVE_KM) out.push({ p, d });
    }
    return out.sort((a, b) => a.d - b.d);
  }
  function drawPick() {
    if (!ready || !m) return;
    const pt = m.getSource('pickpt'), col = m.getSource('pickcol');
    if (!pt || !col) return;
    if (!picked) { pt.setData(empty); col.setData(empty); return; }
    const { lat, lon } = picked, cos = Math.cos(lat * Math.PI / 180);
    const px = 40075016 * cos / (512 * 2 ** m.getZoom());
    const hw = Math.max(px * 1.4, 12), dLat = hw / 111320, dLon = hw / (111320 * Math.max(cos, .01));
    const top = Math.max(3000, ...aboveList().map(a => altOf(a.p.s) || 0)) * scale();
    const g = ground(lon, lat);
    pt.setData({ type:'Feature', properties:{}, geometry:{ type:'Point', coordinates:[lon, lat] } });
    col.setData({ type:'Feature', properties:{ h: Math.max(200, top - g) }, geometry:{ type:'Polygon', coordinates:[[[lon - dLon, lat - dLat], [lon + dLon, lat - dLat], [lon + dLon, lat + dLat], [lon - dLon, lat + dLat], [lon - dLon, lat - dLat]]] } });
  }
  function routeOf(p, cs) {
    const inf = infos.get(p.s[0]);
    if (inf && inf !== 'loading') {
      const sc = inf.schedule && !inf.schedule.error ? inf.schedule : null;
      const origin = sc?.dep || inf.route?.origin, dest = sc?.arr || inf.route?.dest;
      if (origin || dest) return { origin, dest };
    }
    const r = routes.get(cs);
    return r && r !== 'loading' ? r : null;
  }
  function needRoute(cs) {
    if (!cs || routes.has(cs)) return;
    routes.set(cs, 'loading');
    window.api.routeLookup(cs).then(r => { routes.set(cs, r || null); if (picked) renderAbove(); }).catch(() => routes.set(cs, null));
  }
  function ensureAbove() {
    const el = $('above3d');
    if (el.dataset.ready) return el;
    el.dataset.ready = '1';
    el.innerHTML = `<header><div class="ab-head"><h3 id="abTitle"></h3><span id="abCoord" class="ab-coord"></span></div>
      <button class="ibtn" data-ab="close" aria-label="${esc(t('close'))}" title="${esc(t('close'))}">${icon('close')}</button></header>
      <div class="ab-body"><p class="note" id="abNote"></p><div class="stack" id="abList"></div></div>`;
    el.addEventListener('click', e => {
      if (e.target.closest('[data-ab="close"]')) { closeAbove(); return; }
      const b = e.target.closest('[data-hex]');
      if (b) { select(b.dataset.hex, true); setTimeout(placeAbove, 360); }
    });
    return el;
  }
  function placeAbove() {
    const el = $('above3d'); if (!el || el.hidden) return;
    const i = insets();
    el.style.setProperty('--ab-shift', ((i.l - i.r) / 2) + 'px');
    el.style.width = Math.min(392, Math.max(220, innerWidth - i.l - i.r - 24)) + 'px';
  }
  function renderAbove() {
    if (!m) return;
    const el = ensureAbove();
    if (!pickMode && !picked) { el.hidden = true; return; }
    el.hidden = false; placeAbove();
    $('abTitle').textContent = pickMode ? t('pick3d') : t('aboveTitle');
    $('abCoord').textContent = picked && !pickMode ? `${picked.lat.toFixed(3)}, ${picked.lon.toFixed(3)} · ${t('aboveNote', { r: ABOVE_KM })}` : '';
    const note = $('abNote'), listEl = $('abList');
    if (pickMode) { note.textContent = t('aboveHint'); if (abKey !== 'hint') { abKey = 'hint'; listEl.innerHTML = ''; } drawPick(); return; }
    const list = aboveList();
    note.textContent = list.length ? '' : t('aboveNone', { r: ABOVE_KM });
    const code = x => x ? (x.iata || x.icao || '?') : '?';
    const html = list.map(({ p, d }) => {
      const s = p.s, hex = s[0], cs = String(s[1] || '').trim(), alt = altOf(s);
      const inf = infos.get(hex), info = inf && inf !== 'loading' ? inf : null;
      const ai = airlineOf(cs), rr = routes.get(cs);
      const airline = ai?.name || (rr && rr !== 'loading' ? rr.airline : '') || info?.aircraft?.owner || p.op || '';
      const type = p.type || types[hex] || info?.aircraft?.icaoType || '';
      const reg = p.reg || info?.aircraft?.reg || '';
      const route = routeOf(p, cs);
      if (!route && cs) needRoute(cs);
      const routeTxt = route ? `${code(route.origin)} → ${code(route.dest)}` : (cs && routes.get(cs) === 'loading' ? '…' : '? → ?');
      const acTxt = [type, reg].filter(Boolean).join(' · ');
      const cap = altColor(alt, false, 'deep');
      return `<button class="slip" data-hex="${esc(hex)}" style="--cap:${cap}">
        <span class="s-w"><b>${esc(cs || hex.toUpperCase())}${airline ? ` <span class="ab-air">· ${esc(airline)}</span>` : ''}</b>
        <small>${esc(acTxt || t('k_' + kindFor(p)))} · ${esc(routeTxt)}</small></span>
        <span class="s-s"><b>${esc(alt == null ? '—' : U.alt(alt))}</b>${esc(nf(d, 1))} km</span>
      </button>`;
    }).join('');
    if (html !== abKey) { abKey = html; listEl.innerHTML = html; }
    drawPick();
  }
  function setPickMode(on) {
    pickMode = !!on;
    $('pick3d').setAttribute('aria-pressed', pickMode ? 'true' : 'false');
    if (m) m.getCanvas().style.cursor = pickMode ? 'crosshair' : '';
    const el = $('above3d');
    if (el) el.hidden = !(pickMode || picked);
    if (pickMode || picked) renderAbove();
  }
  function pickAt(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    picked = { lat, lon }; abKey = '';
    setPickMode(false);
  }
  function closeAbove() {
    picked = null; abKey = '';
    const el = $('above3d'); if (el) el.hidden = true;
    setPickMode(false);
    drawPick();
  }
  $('pick3d').onclick = () => {
    if (box.hidden) return;
    if (pickMode) { closeAbove(); return; }
    picked = null; abKey = ''; drawPick();
    setPickMode(true);
  };
  window.addEventListener('resize', placeAbove);
  document.addEventListener('squawk:lang', () => { if (picked || pickMode) { abKey = ''; renderAbove(); } });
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
    box.hidden = v !== '3d'; $('x3d').hidden = box.hidden; $('pick3d').hidden = box.hidden; document.body.classList.toggle('is3d', !box.hidden);
    $('viewFlip').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    if (box.hidden) { if (pickMode) setPickMode(false); return; }
    if (!m) { try { init(); } catch (e) { m = null; fail(e.message); } }
    else { m.resize(); m.jumpTo({ center:[map.getCenter().lng, map.getCenter().lat], zoom:Math.max(1.5, map.getZoom() - 1) }); }
    if (!m) return;
    fitted = null; refresh();
    if (picked || pickMode) renderAbove();
  };
  $('x3d').onchange = () => { if (ready && relief) m.setTerrain(terrain()); built = ''; draw(); drawPlanes(); drawPick(); };
  setInterval(drawPlanes, 2000);
  setInterval(() => { if (!box.hidden && (picked || pickMode)) renderAbove(); }, 2000);
  let last;
  setInterval(() => { if (selected !== last) { last = selected; path = null; draw(); refresh(); } }, 1000);
  setInterval(refresh, 5000);
})();
