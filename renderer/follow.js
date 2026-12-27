// Squawk - fonte dei dati, aerei da seguire con notifiche, "chi sta sopra di me"
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const cfg = { src:'opensky', url:'', watch:[], home:null, radius:10, ...store.get('follow', {}) };
  const save = () => store.set('follow', cfg);
  const add = (title, html) => { const s = document.createElement('div'); s.className = 'drw-sec'; s.innerHTML = `<h4>${title}</h4>${html}`; document.querySelector('.drw-body').append(s); };
  add(tx('Fonte delle posizioni', 'Position source'), `<select id="fSrc"><option value="opensky">OpenSky</option><option value="adsblol">adsb.lol</option><option value="airplanes">airplanes.live</option><option value="local">${tx('Mio ricevitore', 'My receiver')}</option></select>
    <input id="fUrl" type="text" placeholder="http://192.168.1.10/tar1090/data/aircraft.json" style="margin-top:8px"><div class="note">${tx('Fonti comunitarie: uso non commerciale, raggio massimo 463 km. adsb.lol: dati ODbL.', 'Community sources: non-commercial use, 463 km maximum radius. adsb.lol: ODbL data.')}</div>`);
  add(tx('Aerei da seguire', 'Watchlist'), `<div class="fld"><input id="fTok" type="text" placeholder="${tx('Volo, matricola o sigla (RYR)', 'Flight, registration or code (RYR)')}"><button class="btn" id="fAdd">${tx('Aggiungi', 'Add')}</button></div><div id="fList"></div>
    <div class="note">${tx('Avvisi solo ad app aperta. Le sigle di compagnia valgono per la mappa e la tua zona. Le emergenze 7500, 7600, 7700 sono sempre segnalate.', 'Alerts only while the app is open. Airline codes cover the map and your area. 7500, 7600, 7700 always alert.')}</div>`);
  add(tx('Sopra di me', 'Above me'), `<button class="btn" id="fHome">${tx('Casa = centro della mappa', 'Home = map centre')}</button> <button class="btn" id="fOff">${tx('Spegni', 'Off')}</button>
    <select id="fRad" style="margin-top:8px">${[5,10,20,50].map(r => `<option value="${r}">${r} km</option>`).join('')}</select><div id="fNear" class="note"></div>`);

  const source = () => { cfg.src = $('fSrc').value; cfg.url = $('fUrl').value.trim(); $('fUrl').hidden = cfg.src !== 'local'; save(); window.api.setSource({ type:cfg.src, url:cfg.url }); };
  $('fSrc').value = cfg.src; $('fUrl').value = cfg.url; $('fSrc').onchange = $('fUrl').onchange = source; source();

  const list = () => { $('fList').innerHTML = cfg.watch.map(w => `<button class="btn sm" data-w="${esc(w)}" title="${tx('Rimuovi', 'Remove')}" style="margin:8px 6px 0 0">${esc(w)} ✕</button>`).join(''); };
  $('fList').onclick = e => { const w = e.target.dataset.w; if (w) { cfg.watch = cfg.watch.filter(x => x !== w); save(); list(); } };
  $('fAdd').onclick = () => { const w = $('fTok').value.toUpperCase().replace(/[^A-Z0-9-]/g, ''); if (w.length >= 3 && !cfg.watch.includes(w)) { cfg.watch.push(w); save(); list(); } $('fTok').value = ''; };
  $('fTok').onkeydown = e => { if (e.key === 'Enter') $('fAdd').click(); };
  list();

  const ring = L.circle([0, 0], { color:'#2ee6a6', weight:1, fillOpacity:.04, interactive:false });
  const showRing = () => cfg.home ? ring.setLatLng(cfg.home).setRadius(cfg.radius * 1000).addTo(map) : ring.remove();
  $('fRad').value = cfg.radius;
  $('fRad').onchange = () => { cfg.radius = +$('fRad').value; save(); showRing(); };
  $('fHome').onclick = () => { const c = map.getCenter().wrap(); cfg.home = [c.lat, c.lng]; save(); showRing(); overhead(); };
  $('fOff').onclick = () => { cfg.home = null; save(); showRing(); $('fNear').textContent = ''; };

  const seen = new Map(), inside = new Set(), alarms = new Set();
  const notify = (title, a, extra = '') => { new Notification(title, { body:[a.cs || a.hex, a.reg, a.type, extra].filter(Boolean).join(' · ') }).onclick = () => window.api.showWindow(); };
  const watched = a => cfg.watch.some(w => (a.cs || '').startsWith(w) || (a.reg || '').replace(/-/g, '') === w.replace(/-/g, ''));
  function check(a) {
    if (/^7[567]00$/.test(a.squawk) && !alarms.has(a.hex + a.squawk)) { alarms.add(a.hex + a.squawk); notify(tx('Emergenza ', 'Emergency ') + a.squawk, a); }
    if (!watched(a)) return;
    const was = seen.get(a.hex); seen.set(a.hex, a.gnd);
    if (was === undefined) notify(tx('Aereo seguito trovato', 'Watched aircraft found'), a);
    else if (was !== a.gnd) notify(a.gnd ? tx('Atterrato', 'Landed') : tx('Decollato', 'Took off'), a);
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
    $('fNear').innerHTML = here.map(a => `<div class="arow" data-hex="${esc(a.hex)}"><div class="wh"><b>${esc(a.cs || a.reg || a.hex)}</b><span class="cy">${esc([a.type, U.alt(a.alt)].filter(Boolean).join(' · '))}</span></div>${esc(nf(a.d, 1))} km ${a.dir}</div>`).join('') || tx('Nessun aereo sopra di te', 'No aircraft above you');
  }
  $('fNear').onclick = e => { const h = e.target.closest('[data-hex]')?.dataset.hex; if (h && planes.has(h)) select(h, true); };
  setInterval(overhead, 10000);
  setInterval(() => planes.forEach(p => check({ hex:p.s[0], cs:String(p.s[1] || '').trim(), gnd:!!p.s[8], squawk:p.s[14] })), 5000);
  let i = 0;
  setInterval(async () => {
    const full = cfg.watch.filter(w => w.length >= 4);
    if (full.length) (await window.api.lookup(full[i++ % full.length])).forEach(check);
  }, 15000);
  showRing(); overhead();
})();
