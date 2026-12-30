// Squawk - fonte dei dati, aerei da seguire con notifiche, "chi sta sopra di me"
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const cfg = { src:'opensky', url:'', watch:[], types:[], home:null, radius:10, ...store.get('follow', {}) };
  const save = () => store.set('follow', cfg);
  const source = () => { cfg.src = $('fSrc').value; cfg.url = $('fUrl').value.trim(); $('fUrl').hidden = cfg.src !== 'local'; save(); window.api.setSource({ type:cfg.src, url:cfg.url }); };
  $('fSrc').value = cfg.src; $('fUrl').value = cfg.url; $('fSrc').onchange = $('fUrl').onchange = source; source();

  const list = () => { $('fList').innerHTML = cfg.watch.map(w => `<button class="chip" data-w="${esc(w)}" title="${tx('Rimuovi', 'Remove')}">${esc(w)}${icon('close', 12)}</button>`).join(''); };
  $('fList').onclick = e => { const w = e.target.closest('[data-w]')?.dataset.w; if (w) { cfg.watch = cfg.watch.filter(x => x !== w); save(); list(); } };
  const watch = raw => { const w = raw.toUpperCase().replace(/[^A-Z0-9-]/g, ''); if (w.length >= 3 && !cfg.watch.includes(w)) { cfg.watch.push(w); save(); list(); } };
  $('fAdd').onclick = () => { watch($('fTok').value); $('fTok').value = ''; };
  document.addEventListener('squawk:watch', e => watch(e.detail));       // dal pulsante nella scheda del volo
  document.addEventListener('squawk:lang', list);
  $('fTok').onkeydown = e => { if (e.key === 'Enter') $('fAdd').click(); };
  list();

  // ---- avvisi per tipo: ogni aereo di quel modello che entra nell'area ----
  // nomi commerciali comuni -> inizio del codice ICAO
  const ALIAS = { A380:'A388', A330:'A33', A340:'A34', A350:'A35', B737:'B73', B747:'B74', B757:'B75', B767:'B76', B777:'B77', B787:'B78' };
  const types_ = () => { $('tyList').innerHTML = cfg.types.map(w => `<button class="chip" data-w="${esc(w)}" title="${tx('Rimuovi', 'Remove')}">${esc(w)}${icon('close', 12)}</button>`).join(''); };
  $('tyList').onclick = e => { const w = e.target.closest('[data-w]')?.dataset.w; if (w) { cfg.types = cfg.types.filter(x => x !== w); save(); types_(); } };
  $('tyAdd').onclick = () => {
    const w = $('tyTok').value.toUpperCase().replace(/[^A-Z0-9]/g, '');   // C-17 -> C17
    if (w.length >= 2 && !cfg.types.includes(w)) { cfg.types.push(w); save(); types_(); }
    $('tyTok').value = '';
  };
  $('tyTok').onkeydown = e => { if (e.key === 'Enter') $('tyAdd').click(); };
  document.addEventListener('squawk:lang', types_);
  types_();
  window.squawkAlerts = () => cfg.types.length > 0 || cfg.watch.length > 0;
  const typeSeen = new Map();   // hex -> ultima volta nell'area
  function checkTypes() {
    const now = Date.now(), fresh = [];
    for (const p of planes.values()) {
      const type = p.type || types[p.s[0]];
      if (!type || !cfg.types.some(w => type.startsWith(ALIAS[w] || w))) continue;
      if (!(now - typeSeen.get(p.s[0]) < 1800000)) fresh.push({ hex:p.s[0], cs:String(p.s[1] || '').trim(), reg:p.reg, type });
      typeSeen.set(p.s[0], now);
    }
    // tanti insieme (appena aperta l'app): una notifica sola
    if (fresh.length > 3) new Notification(tx(`${fresh.length} aerei dei tipi seguiti`, `${fresh.length} aircraft of watched types`), { body:fresh.slice(0, 6).map(a => `${a.type} ${a.reg || a.cs || a.hex}`).join(', ') }).onclick = () => window.api.showWindow();
    else fresh.forEach(a => notify(`${a.type} ${tx('nell’area', 'in the area')}`, a));
  }
  setInterval(checkTypes, 5000);

  const ring = L.circle([0, 0], { className:'home', weight:1.5, fillOpacity:.06, interactive:false });
  const showRing = () => cfg.home ? ring.setLatLng(cfg.home).setRadius(cfg.radius * 1000).addTo(map) : ring.remove();
  $('fRad').value = cfg.radius;
  $('fRad').onchange = () => { cfg.radius = +$('fRad').value; save(); showRing(); };
  $('fHome').onclick = () => { const c = map.getCenter().wrap(); cfg.home = [c.lat, c.lng]; save(); showRing(); overhead(); };
  $('fOff').onclick = () => { cfg.home = null; save(); showRing(); $('fNear').textContent = ''; };

  const seen = new Map(), inside = new Set(), alarms = new Set();
  const notify = (title, a, extra = '') => { new Notification(title, { body:[a.cs || a.hex, a.reg, a.type, extra].filter(Boolean).join(' · ') }).onclick = () => window.api.showWindow(); };
  const bare = v => String(v || '').toUpperCase().replace(/-/g, '');   // I-BIKA e IBIKA sono la stessa registrazione
  const watched = a => cfg.watch.some(w => (a.cs || '').startsWith(w) || bare(a.reg) === bare(w));
  function check(a) {
    if (/^7[567]00$/.test(a.squawk) && !alarms.has(a.hex + a.squawk)) { alarms.add(a.hex + a.squawk); notify(tx('Emergenza ', 'Emergency ') + a.squawk, a); }
    if (!watched(a)) return;
    const now = Date.now(), was = seen.get(a.hex);
    // nuovo, oppure tornato dopo mezz'ora di silenzio
    if (!was || now - was.at > 1800000) { seen.set(a.hex, { gnd:a.gnd, at:now, flip:now }); notify(tx('Aereo seguito trovato', 'Watched aircraft found'), a); return; }
    was.at = now;
    // due fonti possono discordare per qualche secondo: un solo avviso al minuto per decollo e atterraggio
    if (was.gnd !== a.gnd && now - was.flip > 60000) { was.gnd = a.gnd; was.flip = now; notify(a.gnd ? tx('Atterrato', 'Landed') : tx('Decollato', 'Took off'), a); }
  }
  async function overhead() {
    if (!cfg.home) return;
    const [lat, lon] = cfg.home, res = await window.api.nearby({ lat, lon, radius:cfg.radius });
    if (!cfg.home) return;
    if (!res) { $('fNear').textContent = tx('Dati non disponibili', 'Data unavailable'); return; }
    const here = res.filter(a => !a.gnd).map(a => {
      const dy = (a.lat - lat) * 111.2, dx = (a.lon - lon) * 111.2 * Math.cos(lat * Math.PI / 180);
      return { ...a, d:Math.hypot(dx, dy), dir:['N','NE','E','SE','S',tx('SO','SW'),tx('O','W'),tx('NO','NW')][Math.round((Math.atan2(dx, dy) * 180 / Math.PI + 360) / 45) % 8] };
    }).filter(a => a.d <= cfg.radius).sort((a, b) => a.d - b.d);
    res.forEach(check);
    for (const a of here) if (!inside.has(a.hex)) notify(tx('Sopra di te', 'Above you'), a, `${nf(a.d, 1)} km ${a.dir}, ${U.alt(a.alt)}`);
    inside.clear(); here.forEach(a => inside.add(a.hex));
    $('fNear').innerHTML = here.map(a => `<button class="slip" data-hex="${esc(a.hex)}" style="--cap:${altColor(a.alt, false, 'deep')}"><span class="s-w"><b>${esc(a.cs || a.reg || a.hex)}</b><small>${esc([a.type, U.alt(a.alt)].filter(Boolean).join(' · '))}</small></span><span class="s-s">${esc(nf(a.d, 1))} km ${a.dir}</span></button>`).join('') || `<p class="note">${tx('Nessun aereo sopra di te', 'No aircraft above you')}</p>`;
  }
  $('fNear').onclick = e => { const h = e.target.closest('[data-hex]')?.dataset.hex; if (h && planes.has(h)) select(h, true); };
  setInterval(overhead, 10000);
  setInterval(() => planes.forEach(p => check({ hex:p.s[0], cs:String(p.s[1] || '').trim(), reg:p.reg, type:p.type || types[p.s[0]], gnd:!!p.s[8], squawk:p.s[14] })), 5000);
  let i = 0;
  setInterval(async () => {
    const full = cfg.watch.filter(w => w.length >= 4);
    if (full.length) (await window.api.lookup(full[i++ % full.length])).forEach(check);
  }, 15000);
  showRing(); overhead();
})();
