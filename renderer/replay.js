// Squawk - replay dell'ultima ora di traffico: si registra ciò che l'app ha scaricato, solo in memoria
(() => {
  const KEEP = 3600000, GAP = 150000;   // un'ora; oltre 2,5 minuti senza dati il replay mostra il vuoto
  const frames = [];                     // { at, list:Map hex -> [lat, lon, rotta, quota, a terra, volo, sagoma] }
  let recorded = 0;
  setInterval(() => {
    if (lastOk === recorded || !planes.size) return;   // solo dati nuovi
    recorded = lastOk;
    const list = new Map();
    for (const [hex, p] of planes) { const s = p.s; list.set(hex, [p.base.lat, p.base.lon, s[10] || 0, altOf(s), !!s[8], String(s[1] || '').trim(), kindFor(p)]); }
    frames.push({ at:lastOk, list });
    while (frames.length && lastOk - frames[0].at > KEEP) frames.shift();
  }, 2000);

  const layer = L.layerGroup(), marks = new Map();
  const pos = $('rpPos');
  let on = false, playing = false, now = 0, timer = 0;

  function draw() {
    let i = frames.length - 1;
    while (i > 0 && frames[i].at > now) i--;
    const a = frames[i], b = frames[i + 1];
    const empty = !a || now - a.at > GAP;
    const k = b && b.at - a.at <= GAP ? clamp((now - a.at) / (b.at - a.at), 0, 1) : 0;
    const live = new Set();
    if (!empty) for (const [hex, s] of a.list) {
      const n = k ? b.list.get(hex) : null;
      const at = n ? [s[0] + (n[0] - s[0]) * k, s[1] + (n[1] - s[1]) * k] : [s[0], s[1]];
      let m = marks.get(hex);
      if (!m) {
        m = L.marker(at, { keyboard:false, interactive:false, icon:L.divIcon({ className:'rp', iconSize:[34,34], iconAnchor:[17,17],
          html:'<div class="pl"><svg viewBox="0 0 24 24"></svg><span class="lb"></span></div>' }) }).addTo(layer);
        marks.set(hex, m);
      } else m.setLatLng(at);
      const el = m.getElement(); live.add(hex);
      if (!el) continue;
      const svg = el.querySelector('svg'), col = altColor(s[3], s[4]), z = SHAPES[s[6]].sz;
      if (svg.dataset.kind !== s[6]) { svg.dataset.kind = s[6]; svg.innerHTML = shapeSVG(s[6]); svg.setAttribute('width', z); svg.setAttribute('height', z); }
      svg.setAttribute('fill', col); svg.style.color = col; svg.style.transform = `rotate(${s[2]}deg)`;
      el.querySelector('.lb').textContent = s[5];
    }
    for (const [hex, m] of marks) if (!live.has(hex)) { layer.removeLayer(m); marks.delete(hex); }
    $('rpTime').textContent = new Date(now).toLocaleTimeString(LOCALE()) + (empty ? ' · ' + t('rpNoData') : '');
    pos.value = Math.round((now - frames[0]?.at) / 1000) || 0;
  }
  function play(v) {
    playing = v;
    $('rpPlay').textContent = t(v ? 'rpPause' : 'rpPlay');
    clearInterval(timer);
    if (v) timer = setInterval(() => {
      const end = frames.at(-1).at;
      now = Math.min(end, now + 100 * +$('rpSpeed').value);
      draw();
      if (now >= end) play(false);
    }, 100);
  }
  function open() {
    if (frames.length < 2) { $('rpOpen').textContent = t('rpWait'); setTimeout(() => { $('rpOpen').textContent = t('rpOpen'); }, 2500); return; }
    document.querySelector('#viewFlip [data-view="2d"]').click();   // il replay è sulla mappa 2D
    on = true; document.body.classList.add('replay'); $('replay').hidden = false; layer.addTo(map);
    // parte da mezz'ora fa, o dall'inizio della registrazione se è più breve
    now = Math.max(frames[0].at, frames.at(-1).at - 1800000);
    pos.min = 0; pos.max = Math.round((frames.at(-1).at - frames[0].at) / 1000);
    draw(); play(true);
  }
  function close() {
    if (!on) return;
    on = false; play(false); document.body.classList.remove('replay'); $('replay').hidden = true;
    layer.clearLayers(); marks.clear(); layer.remove();
  }
  $('rpOpen').onclick = () => on ? close() : open();
  $('rpLive').onclick = close;
  $('rpPlay').onclick = () => { if (!playing && now >= frames.at(-1).at) now = frames[0].at; play(!playing); };
  pos.oninput = () => { play(false); pos.max = Math.round((frames.at(-1).at - frames[0].at) / 1000); now = frames[0].at + pos.value * 1000; draw(); };
  $('viewFlip').addEventListener('click', e => { if (e.target.closest('[data-view="3d"]')) close(); });
})();
