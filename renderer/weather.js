// Squawk 3.0 - meteo: radar pioggia, venti in quota, METAR/TAF, SIGMET
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const LV = { 10000:700, 24000:400, 34000:250 };
  const saved = store.get('wx', {});
  const note = $('wxNote'), air = $('airwind');
  const pane = (n, z) => { map.createPane(n).style.zIndex = z; return n; };
  pane('rain', 350); pane('sigmet', 380); pane('wind', 395);
  let rain = null, frame = 0;
  const sig = L.layerGroup().addTo(map), wind = L.layerGroup().addTo(map);

  async function drawRain() {
    if (!$('wxRain').checked) { rain?.remove(); rain = null; return; }
    const r = await window.api.wxRadar(); if (!r || !$('wxRain').checked) return;
    frame = r.time; rain?.remove();
    rain = L.tileLayer(r.url, { pane:'rain', opacity:.65, maxNativeZoom:7, maxZoom:19, attribution:'<a href="https://www.rainviewer.com/">Weather data by RainViewer</a>' }).addTo(map);
    labels();
  }
  async function drawSig() {
    sig.clearLayers(); if (!$('wxSig').checked) return;
    const list = await window.api.wxSigmet(); sig.clearLayers(); if (!$('wxSig').checked) return;
    for (const s of list) popupRoom(L.polygon(s.pts, { pane:'sigmet', color:s.hazard === 'TS' ? '#d8362a' : '#d97a1e', weight:1.5, fillOpacity:.08, bubblingMouseEvents:false }))
      .bindPopup(`<b>SIGMET ${esc(s.hazard)}</b><br>${esc(s.raw)}`).addTo(sig);
  }
  let seq = 0;
  async function drawWind() {
    const n = ++seq; if (!$('wxWind').checked) { wind.clearLayers(); return; }
    const b = map.getBounds(), pts = [];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) pts.push([
      clamp(b.getSouth() + (b.getNorth() - b.getSouth()) * (y + .5) / 4, -85, 85), b.getWest() + (b.getEast() - b.getWest()) * (x + .5) / 6]);
    const r = await window.api.wxWind(pts, LV[$('wxLv').value]); if (n !== seq) return;
    wind.clearLayers();
    r?.forEach((w, i) => w && L.marker(pts[i], { pane:'wind', interactive:false, icon:L.divIcon({ className:'', iconSize:[60, 34],
      html:`<div class="wind"><div style="transform:rotate(${+w.dir}deg)">${icon('down', 18)}</div>${esc(U.spd(w.spd))} ${Math.round(w.temp)}°</div>` }) }).addTo(wind));
  }
  async function airWind() {
    const hex = selected, p = planes.get(hex);
    if (!p || p.s[8] || p.s[7] == null || p.s[10] == null) { air.textContent = ''; return; }
    const ft = p.s[7] * 3.281;
    const lv = [[850,4800],[700,9900],[500,18300],[400,23600],[300,30100],[250,34000],[200,38700]].reduce((a, c) => Math.abs(c[1] - ft) < Math.abs(a[1] - ft) ? c : a)[0];
    const w = ft > 2500 && (await window.api.wxWind([[p.s[6], p.s[5]]], lv))?.[0];
    if (hex !== selected) return;
    if (!w) { air.textContent = ''; return; }
    const tail = -w.spd * Math.cos((w.dir - p.s[10]) * Math.PI / 180);
    air.textContent = `${tail >= 0 ? tx('Vento in coda', 'Tailwind') : tx('Vento contrario', 'Headwind')}: ${U.spd(Math.abs(tail))} (${tx('vento', 'wind')} ${Math.round(w.dir)}°, ${U.spd(w.spd)} · ${lv} hPa, ${tx('stima da modello', 'model estimate')})`;
  }
  map.on('popupopen', async e => {
    const el = e.popup.getElement()?.querySelector('.apop'); if (!el) return;
    const code = el.querySelector('.cd').textContent.split(' · ')[0];
    if (!/^[A-Z]{4}$/.test(code)) return;
    const m = await window.api.wxMetar(code), d = document.createElement('div'); d.className = 'metar';
    const cat = ['VFR', 'MVFR', 'IFR', 'LIFR'].includes(m?.cat) ? m.cat : '';
    d.innerHTML = m ? `${cat ? `<b class="cat ${cat}">${cat}</b> ` : ''}${esc(m.metar)}${m.taf ? `<br><br>${esc(m.taf)}` : ''}` : tx('METAR non disponibile', 'No METAR available');
    el.appendChild(d);
    // il fumetto si è allungato: la mappa scorre quanto basta perché non finisca sotto comandi e scheda
    const r = e.popup.getElement().getBoundingClientRect(), pad = insets(), W = map.getSize().x;
    const dx = r.right > W - pad.r - 12 ? r.right - (W - pad.r - 12) : Math.min(0, r.left - pad.l - 12), dy = Math.min(0, r.top - 62);
    if (dx || dy) map.panBy([dx, dy]);
  });
  function labels() {
    note.textContent = [rain && `Radar ${new Date(frame * 1000).toLocaleTimeString(LOCALE(), { hour:'2-digit', minute:'2-digit' })}, RainViewer`,
      'Open-Meteo.com (CC BY 4.0), aviationweather.gov. ' + tx('Non per uso operativo.', 'Not for operational use.')].filter(Boolean).join(' · ');
    $('wxLv').hidden = !$('wxWind').checked;
    for (const o of $('wxLv').options) o.textContent = U.elevFt(+o.value);
  }
  const save = () => store.set('wx', { rain:$('wxRain').checked, sig:$('wxSig').checked, wind:$('wxWind').checked, lv:$('wxLv').value });
  $('wxRain').checked = !!saved.rain; $('wxSig').checked = !!saved.sig; $('wxWind').checked = !!saved.wind; $('wxLv').value = saved.lv || '34000';
  $('wxRain').onchange = () => { save(); drawRain().then(labels); };
  $('wxSig').onchange = () => { save(); drawSig(); };
  $('wxWind').onchange = $('wxLv').onchange = () => { save(); labels(); drawWind(); };
  document.addEventListener('squawk:lang', labels);
  let t0, last;
  map.on('moveend', () => { clearTimeout(t0); t0 = setTimeout(drawWind, 900); });
  setInterval(() => { labels(); if (selected !== last) { last = selected; air.textContent = ''; airWind(); } }, 1000);
  setInterval(airWind, 30000);
  setInterval(() => { drawRain(); drawSig(); drawWind(); }, 600000);
  labels(); drawRain(); drawSig(); drawWind();
})();
