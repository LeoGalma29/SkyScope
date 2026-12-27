// Squawk - pannello laterale "Mappa e meteo": sposta i controlli esistenti, che restano collegati
(() => {
  const el = (tag, cls, html = '') => { const n = document.createElement(tag); n.className = cls; n.innerHTML = html; return n; };
  const btn = el('button', 'drw-btn', '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3 3 8l9 5 9-5zM3 13l9 5 9-5"/></svg><span></span>');
  const drw = el('section', 'drw', '<header><b></b><button class="ibtn">✕</button></header><div class="drw-body"></div>');
  drw.id = 'drawer'; drw.inert = true;
  btn.setAttribute('aria-controls', 'drawer'); btn.setAttribute('aria-expanded', 'false');
  $('mapwrap').append(btn, drw);
  const body = drw.querySelector('.drw-body'), heads = [];
  const section = (it, en, ...nodes) => { const h = el('h4', ''); heads.push([h, it, en]); const s = el('div', 'drw-sec'); s.append(h, ...nodes); body.append(s); };
  const toggles = $('tGround').closest('.grid2'), wx = $('wxRain').closest('.grid2'), wxNote = wx.nextElementSibling;
  const mapNote = document.querySelector('[data-i18n="mapNote"]');
  document.querySelector('[data-i18n="genMap"]').remove();
  section('Stile della mappa', 'Map style', $('gMap'), mapNote);
  section('Aerei e aeroporti', 'Aircraft and airports', toggles);
  section('Meteo', 'Weather', wx, wxNote);

  const labels = () => {
    const t = LANG === 'it' ? 'Mappa e meteo' : 'Map and weather';
    btn.querySelector('span').textContent = drw.querySelector('header b').textContent = t;
    heads.forEach(([h, it, en]) => h.textContent = LANG === 'it' ? it : en);
    drw.querySelector('header button').title = LANG === 'it' ? 'Chiudi (Esc)' : 'Close (Esc)';
  };
  const open = on => {
    document.body.classList.toggle('drawer', on); drw.inert = !on; btn.setAttribute('aria-expanded', on);
    if (!on) btn.focus();
  };
  btn.onclick = () => open(true);
  drw.querySelector('header button').onclick = () => open(false);
  // Esc chiude prima il pannello, poi (alla pressione successiva) la scheda del volo
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !drw.inert && $('settings').hidden && $('welcome').hidden) { e.stopPropagation(); open(false); }
  }, true);
  document.addEventListener('change', labels); document.addEventListener('click', labels);
  labels();
})();

// crediti delle fonti aggiunte dalla 3.0
(() => {
  const link = (url, name) => `${name} (${url.slice(8)})`;   // testo semplice: openExternal accetta solo alcuni siti
  const ul = document.createElement('ul');
  ul.innerHTML = [
    `${link('https://adsb.lol', 'adsb.lol')} — ODbL`, `${link('https://airplanes.live', 'airplanes.live')} — non-commercial`,
    `${link('https://www.rainviewer.com', 'RainViewer')} — radar`, `${link('https://open-meteo.com', 'Open-Meteo.com')} — CC BY 4.0`,
    'Aviation Weather Center (NOAA/NWS) — METAR, TAF, SIGMET', 'OpenFreeMap © OpenMapTiles — data from OpenStreetMap',
    'Terrain Tiles (Mapzen, AWS Open Data)', 'MapLibre GL JS — BSD-3-Clause', 'electron-updater — MIT'
  ].map(t => `<li>${t}</li>`).join('');
  document.querySelector('[data-pane="credits"]').append(ul);
})();

// limite allo zoom indietro: il mondo riempie sempre la mappa, senza copie una sopra l'altra
(() => {
  const limit = () => map.setMinZoom(Math.max(2, Math.ceil(Math.log2($('mapwrap').clientHeight / 256))));
  map.setMaxBounds([[-85, -540], [85, 540]]);
  map.options.maxBoundsViscosity = 1;
  window.addEventListener('resize', limit);
  limit();
})();
