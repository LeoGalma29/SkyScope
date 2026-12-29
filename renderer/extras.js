// Squawk - piste in scala, radar animato, mini finestra
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;

  // ---- piste (da zoom 12) ----
  map.createPane('rwy').style.zIndex = 385;
  const canvas = L.canvas({ pane:'rwy' }), rwy = L.layerGroup().addTo(map);
  function runways() {
    rwy.clearLayers();
    if (map.getZoom() < 12) return;
    const view = map.getBounds().pad(.2);
    for (const r of window.squawkRunways) if (view.contains(r[0]) || view.contains(r[1]))
      L.polygon(r, { renderer:canvas, pane:'rwy', color:'#fff', weight:1, fillColor:'#dfe6f5', fillOpacity:.55, interactive:false }).addTo(rwy);
  }
  map.on('moveend', runways); runways();

  // ---- radar animato ----
  const play = document.createElement('button'); play.className = 'btn sm';
  $('wxRain').closest('label').after(play);
  map.createPane('rainAnim').style.zIndex = 351;
  let timer = null, frames = [], layers = [], at = 0;
  const label = () => { play.textContent = timer ? tx('Ferma animazione', 'Stop animation') : tx('Anima la pioggia (ultima ora)', 'Animate rain (last hour)'); };
  function stop() {
    clearTimeout(timer); timer = null; layers.forEach(l => l?.remove()); layers = [];
    const still = map.getPane('rain'); if (still) still.style.display = '';
    label();
  }
  function step() {
    const f = frames[at];
    // le immagini si caricano una alla volta, per restare nei limiti di RainViewer
    layers[at] ||= L.tileLayer(f.url, { pane:'rainAnim', opacity:0, maxNativeZoom:7, maxZoom:19, keepBuffer:0 }).addTo(map);
    layers.forEach((l, i) => i !== at && l?.setOpacity(0));
    layers[at].setOpacity(.65);
    play.textContent = `${new Date(f.time * 1000).toLocaleTimeString(LOCALE(), { hour:'2-digit', minute:'2-digit' })} ■`;
    const last = at === frames.length - 1;
    at = (at + 1) % frames.length;
    timer = setTimeout(step, last ? 2000 : 800);
  }
  play.onclick = async () => {
    if (timer) return stop();
    const r = await window.api.wxRadar(); if (!r?.frames?.length || timer) return;
    if (!$('wxRain').checked) $('wxRain').click();
    frames = r.frames; at = 0;
    const still = map.getPane('rain'); if (still) still.style.display = 'none';
    step();
  };
  map.on('movestart', () => { if (timer) stop(); });
  $('wxRain').addEventListener('change', () => { if (!$('wxRain').checked) stop(); });

  // ---- mini finestra ----
  const row = document.createElement('label'); row.className = 'tg';
  row.innerHTML = '<span></span><input type="checkbox" role="switch" id="gMini">';
  $('tAirports').closest('label').after(row);
  const names = () => { row.querySelector('span').textContent = tx('Mini finestra del volo', 'Flight mini window'); label(); };
  $('gMini').onchange = async () => { await window.api.mini($('gMini').checked); info = null; key = ''; update(); };
  let info = null, key = '', asked = 0;
  async function update() {
    if (!$('gMini').checked) return;
    const hex = selected, p = planes.get(hex);
    let text = tx('Seleziona un volo', 'Select a flight');
    if (p) {
      const s = p.s, cs = String(s[1] || '').trim();
      if (key !== hex + cs) { key = hex + cs; info = null; asked = 0; }
      if (Date.now() - asked > 60000) {
        asked = Date.now(); const k = key;
        window.api.flightInfo(hex, cs, s[6], s[5], !!s[8], s[10]).then(i => { if (k === key) info = i; }).catch(() => {});
      }
      const dest = info?.schedule?.arr || info?.route?.dest;
      let arrive = dest ? dest.iata || dest.icao : '?';
      if (dest?.lat != null && p.disp) {
        const d = map.distance([p.disp.lat, p.disp.lon], [dest.lat, dest.lon]);
        arrive += ` · ${Math.round(d / 1000)} km`;
        if (!s[8] && s[9] > 50) arrive += ` · ~${Math.round(d / s[9] / 60)} min`;
      }
      text = `${cs || hex}\n${tx('Quota', 'Altitude')}: ${s[8] ? tx('a terra', 'on ground') : U.alt(s[7])}\n${tx('Velocità', 'Speed')}: ${U.spd(s[9])}\n${tx('Arrivo', 'Arrival')}: ${arrive}`;
    }
    if (!(await window.api.miniData(text))) $('gMini').checked = false;
  }
  setInterval(update, 2000);
  $('gLang').addEventListener('change', names);
  names();
})();
