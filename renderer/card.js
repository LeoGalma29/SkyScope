// Squawk - scheda del volo: una strip grande (chi è, dove va, quota e velocità), poi foto, comandi
// e tre schede: Volo, Aereo, Storico. Qui stanno anche scia, voli precedenti e rotta pianificata.
let cardTab = 'flight';
const rad = d => d * Math.PI / 180;
function kmBetween(a, b) {
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
}

// ---------- strip grande: si costruisce una volta per aereo, poi cambiano solo i valori ----------
function buildLive(hex) {
  $('live').innerHTML = `<span class="cap"></span>
    <button class="ibtn" id="close" title="${esc(t('close'))}">${icon('close')}</button>
    <div class="l-id"><b id="lCs"></b><div id="lWho"></div></div>
    <div id="lSos"></div>
    <div id="lRoute"></div>
    <div class="l-cells">
      <div class="cel big"><i>${esc(t('altitude'))}</i><b id="lAlt"></b><small id="lWas"></small></div>
      <div class="cel"><i>${esc(t('speed'))}</i><b id="lSpd"></b></div>
      <div class="cel"><i>${esc(t('heading'))}</i><b><span id="lHdg"></span><svg id="lNeedle" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 1.5 14.5 17 10 13.8 5.5 17z"/></svg></b></div>
      <div class="cel"><i>${esc(t('vrate'))}</i><b id="lVr"></b></div>
      <div class="cel"><i>Squawk</i><b id="lSq"></b></div>
    </div>`;
  $('live').dataset.hex = hex; $('live').dataset.lang = LANG + prefs.units;
  live = {};
}
let live = {};
// le cifre scorrono dal valore precedente a quello nuovo
function rollTo(el, from, to, fmt) {
  if (el.roll) cancelAnimationFrame(el.roll);
  if (from == null || to == null || from === to || calm.matches) { el.innerHTML = fmt(to); return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / 700), v = from + (to - from) * (1 - Math.pow(1 - k, 3));
    el.innerHTML = fmt(v);
    el.roll = k < 1 ? requestAnimationFrame(step) : 0;
  };
  el.roll = requestAnimationFrame(step);
}
const withUnit = txt => { const [, n, u] = /^(.*?)\s([^\s]+)$/.exec(txt) || [null, txt, '']; return `${esc(n)}${u ? `<u>${esc(u)}</u>` : ''}`; };

function refreshCard() {
  const p = planes.get(selected), box = $('live');
  if (!p) { if (selected) { box.classList.add('lost'); $('lWho') && ($('lWho').textContent = t('lost')); } return; }
  if (box.dataset.hex !== selected || box.dataset.lang !== LANG + prefs.units) buildLive(selected);
  box.classList.remove('lost');
  const s = p.s, cs = (s[1] || '').trim(), alt = altOf(s), sq = s[14];
  box.style.setProperty('--cap', altColor(alt, s[8], 'deep'));
  if (live.cs !== cs + prefs.labelMode) { live.cs = cs + prefs.labelMode; $('lCs').innerHTML = `<span>${esc(cs || s[0].toUpperCase())}</span>${logoPH(cs, true)}`; hydrateLogos($('lCs'), 20); }
  const inf = infos.get(selected);
  $('lWho').textContent = [airlineOf(cs)?.name || inf?.aircraft?.owner, s[2], s[8] ? t('pillGround') : t('pillAir')].filter(Boolean).join(' · ');

  if (s[8]) $('lAlt').innerHTML = `<em>${esc(t('pillGround'))}</em>`;
  else rollTo($('lAlt'), live.alt, alt, v => withUnit(U.alt(v)));
  rollTo($('lSpd'), live.spd, s[9], v => withUnit(U.spd(v)));
  live.alt = s[8] ? null : alt; live.spd = s[9];
  const under = s[8] || alt == null ? '' : p.was != null ? `<s>${altNum(p.was)}</s>` : `${flightLevel(alt)}`;
  if (live.under !== under) { live.under = under; $('lWas').innerHTML = under; }
  $('lHdg').textContent = s[10] != null ? degrees(s[10]) : '—';
  if (s[10] != null) { live.rot = live.rot == null ? s[10] : live.rot + ((s[10] - live.rot) % 360 + 540) % 360 - 180; $('lNeedle').style.transform = `rotate(${live.rot}deg)`; }
  $('lNeedle').style.visibility = s[10] != null ? '' : 'hidden';
  const tr = trendOf(s);
  $('lVr').innerHTML = s[11] == null || s[8] ? '—' : `${tr ? icon(tr, 13) : ''}${withUnit(U.vr(s[11]).replace(/^[^\d]+/, ''))}`;
  $('lSq').textContent = sq || '—';
  $('lSos').innerHTML = sq in EMERGENCY ? `${icon('warn', 16)}<span>${esc(t('squawkWarn', { sq, what:t(EMERGENCY[sq]) }))}</span>` : '';

  $('acts').innerHTML = `<button class="btn ${following ? 'on' : 'primary'}" data-act="follow" aria-pressed="${following}" title="${esc(t('followTitle'))}">${icon('follow')}${esc(following ? t('followOn') : t('follow'))}</button>
    <button class="btn" data-act="center" title="${esc(t('centerTitle'))}">${icon('center')}${esc(t('center'))}</button>
    ${prefs.trail && p.track?.path ? `<button class="btn" data-act="fit" title="${esc(t('fitRouteTitle'))}">${icon('route')}${esc(t('fitRoute'))}</button>` : ''}`;
  $('trackNote').textContent = prefs.trail ? trackNote(p) : '';
  refreshRoute();
}
function trackNote(p) {
  if (!p.track || p.track.loading) return t('trackLoading');
  if (p.track.path) return t('trackFull', { t:new Date(p.track.path[0][0]*1000).toLocaleTimeString(LOCALE(), { hour:'2-digit', minute:'2-digit' }) });
  return t('trackPartial', { e:p.track.error || '' });
}

// ---------- tratta: codici grandi, aereo nel punto del percorso, quanto manca ----------
function refreshRoute() {
  const box = $('lRoute'), i = infos.get(selected), p = planes.get(selected); if (!box) return;
  if (!i || i === 'loading') { if (live.route !== 'wait') { live.route = 'wait'; box.innerHTML = `<div class="r-wait">${esc(t('routeLoading'))}</div>`; } return; }
  const sc = i.schedule && !i.schedule.error ? i.schedule : null;
  const orig = sc?.dep || i.route?.origin, dest = sc?.arr || i.route?.dest;
  if (!orig && !dest) { if (live.route !== 'none') { live.route = 'none'; box.innerHTML = `<div class="r-wait">${esc(t('routeNone'))}</div>`; } return; }
  const code = x => x ? x.iata || x.icao || '—' : '?', city = x => x ? (x.city || x.name || '').replace(/\s*\(.*/, '') : t('destUnknown');
  const key = code(orig) + code(dest) + LANG;
  if (live.route !== key) {
    live.route = key;
    box.innerHTML = `<div class="r-ap"><b>${esc(code(orig))}</b><span>${esc(city(orig))}</span></div>
      <div class="r-line"><i></i><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">${shapeSVG(kindFor(p || { s:[] }))}</svg></div>
      <div class="r-ap to"><b>${esc(code(dest))}</b><span>${esc(city(dest))}</span></div><div class="r-left"></div>`;
  }
  const A = i.route?.origin, B = i.route?.dest, at = p?.disp, ok = at && A?.lat != null && B?.lat != null;
  const done = ok ? kmBetween(A, at) : 0, left = ok ? kmBetween(at, B) : 0, k = ok ? done / Math.max(done + left, 1) : .5;
  box.classList.toggle('guess', !ok);
  box.style.setProperty('--at', clamp(k, 0, 1).toFixed(4));
  const v = p?.s[9], fly = ok && !p.s[8] && v > 60;
  const min = Math.round(left * 1000 / v / 60);
  box.querySelector('.r-left').textContent = fly && left > 5 ? t('leftTo', { d:U.dist(left), t:min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min` }) : '';
}

// ---------- foto ----------
const pIdx = new Map();
function refreshPic() {
  const i = infos.get(selected), p = planes.get(selected), box = $('pic');
  // JetPhotos non offre le foto ad altre app: si apre la sua pagina nel browser
  const reg = (i && i !== 'loading' && i.aircraft?.reg) || p?.reg;
  const jp = reg ? `<a href="https://www.jetphotos.com/registration/${encodeURIComponent(reg)}" data-ext>${esc(t('onJetPhotos'))}</a>` : '';
  const blank = msg => { box.className = 'blank'; box.innerHTML = `<svg viewBox="0 0 24 24" width="92" height="92" fill="currentColor">${shapeSVG(p ? kindFor(p) : 'narrow')}</svg><span>${esc(msg)}</span>${jp ? `<span>${jp}</span>` : ''}`; };
  if (!i || i === 'loading') { blank(t('loadingInfo')); box.classList.add('wait'); return; }
  const ph = i.photos || [];
  if (!ph.length) { blank(t('noPhoto')); return; }
  const k = (((pIdx.get(selected) || 0) % ph.length) + ph.length) % ph.length, f = ph[k];
  box.className = '';
  box.innerHTML = `<img id="photo" src="${esc(f.src)}" alt="${esc(t('photoAlt'))}" referrerpolicy="no-referrer">
    ${ph.length > 1 ? `<div class="p-nav"><button data-nav="-1" title="${esc(t('photoPrev'))}">${icon('left', 16)}</button><span>${k + 1}/${ph.length}</span><button data-nav="1" title="${esc(t('photoNext'))}">${icon('right', 16)}</button></div>` : ''}
    <div class="credit">${f.by ? '© ' + esc(f.by) + ' · ' : ''}<a href="${esc(f.link || '#')}" data-ext>${esc(f.source)}</a>${jp ? ' · ' + jp : ''}</div>`;
}

// ---------- scheda Volo: orari e affidabilità della tratta ----------
const hm = x => x ? x.slice(11,16) : '—';
const mins = (a,b) => (a && b) ? Math.round((new Date(b.replace(' ','T')) - new Date(a.replace(' ','T')))/60000) : null;
const lateTag = d => d == null ? '' : `<span class="${d > 5 ? 'late' : 'ok'}">${d > 0 ? '+' : ''}${d} min</span>`;
function timeRow(label, l) {
  if (!l) return '';
  const real = l.actual || l.revised;
  return `<tr><th>${esc(label)}</th><td>${hm(l.scheduled)}</td><td>${hm(real)} <small>${l.actual ? t('actual') : l.revised ? t('estimated') : ''}</small></td><td>${lateTag(mins(l.scheduled, real))}</td></tr>`;
}
// spiega da dove viene la tratta e quanto è affidabile
function routeNote(r) {
  if (!r) return '';
  if (r.arrived) return LANG === 'it' ? 'Arrivo ricavato dal tracciato reale del volo.' : 'Arrival taken from the actual flight path.';
  if (r.fromTrack) return t(r.dbWrong ? 'routeTrackDbWrong' : 'routeTrackOnly');
  if (r.checked) return t('routeChecked', { db:r.db });
  return t('routeDb', { db:r.db || 'adsbdb' });
}
function flightHTML(i) {
  if (!i || i === 'loading') return '';
  const sc = i.schedule && !i.schedule.error ? i.schedule : null, notes = [];
  let h = '';
  if (sc) h = `<h3>${esc(t('times'))}${sc.number ? ' ' + esc(sc.number) : ''}</h3><table class="t"><tr><td></td><th>${esc(t('schedShort'))}</th><th>${esc(t('actualEst'))}</th><th></th></tr>${timeRow(t('departure'), sc.dep)}${timeRow(t('arrival'), sc.arr)}</table>
    <p class="note">${esc(t('status'))}: ${esc(statusText(sc.status)[0])} · ${esc(t('localTimes'))}</p>`;
  else if (i.route) notes.push(routeNote(i.route));
  if (i.routeRejected) notes.push(t('routeRejected'));
  if (i.hasKey && i.schedule?.error) notes.push(t('schedErr', { e:i.schedule.error }));
  h += notes.map(n => `<p class="note">${esc(n)}</p>`).join('');
  if (!i.hasKey) h += `<p class="note">${esc(t('needAdb'))} <button class="link" data-act="openKeys">${esc(t('planKeysBtn'))}</button></p>`;
  return h;
}

// ---------- scheda Aereo ----------
function ageOf(m) {
  if (!m) return null;
  const raw = m.built || m.firstFlight; if (!raw) return null;
  let ts = Date.parse(raw);
  if (isNaN(ts)) { const y = /\b(19|20)\d{2}\b/.exec(String(raw)); if (!y) return null; ts = Date.UTC(+y[0], 6, 1); }
  const yrs = (Date.now() - ts) / 31557600000;
  if (!(yrs >= 0 && yrs < 80)) return null;
  const y = (/\b(19|20)\d{2}\b/.exec(String(raw)) || [''])[0];
  return { yrs, label: t(m.built ? 'built' : 'firstFlight', { y }) };
}
function craftHTML(i) {
  if (!i || i === 'loading') return `<p class="note">${esc(t('loadingInfo'))}</p>`;
  const p = planes.get(selected), a = i.aircraft, age = ageOf(i.age), rows = [];
  if (a) {
    rows.push([t('aircraft'), [a.maker, a.type].filter(Boolean).join(' ') || '—'], [t('registration'), a.reg || p?.reg || '—', a.regAlt ? `${t('otherSource')}: ${a.regAlt}` : ''], [t('operator'), a.owner || '—']);
  }
  else if (p?.reg) rows.push([t('registration'), p.reg]);
  if (age) rows.push([t('age'), t('years', { n:nf(age.yrs, 1) }), age.label]);
  if (p) rows.push([t('kindRow'), t('k_' + kindFor(p))], ...(p.s[2] ? [[t('country'), p.s[2]]] : []));
  rows.push(['ICAO24', selected.toUpperCase()]);
  return `<dl class="rows">${rows.map(([k, v, s]) => `<dt>${esc(k)}</dt><dd>${esc(v)}${s ? `<small>${esc(s)}</small>` : ''}</dd>`).join('')}</dl>
    <div class="acts"><button class="btn" data-act="diary">${esc(t('diaryAddThis'))}</button><button class="btn" data-act="watch">${esc(t('watchThis'))}</button></div><p class="note" id="craftMsg" role="status"></p>`;
}

function refreshInfo() {
  if (!selected) return;
  const i = infos.get(selected);
  refreshPic(); refreshCard();
  $('info').innerHTML = flightHTML(i);
  $('craft').innerHTML = craftHTML(i);
}
function setCardTab(k) {
  cardTab = k;
  $('cardTabs').querySelectorAll('button').forEach(b => { const on = b.dataset.ct === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('#card .ct').forEach(el => { el.hidden = el.dataset.pane !== k; });
}
$('cardTabs').addEventListener('click', e => { const b = e.target.closest('[data-ct]'); if (b) setCardTab(b.dataset.ct); });
setCardTab('flight');

// ---------- scia completa ----------
// Unisce il tracciato OpenSky dal decollo (se c'è) con i punti visti dall'app dopo la sua fine,
// e disegna un segmento per tratto, colorato con la stessa scala di quota degli aerei.
let trailEnd = null;
function trailPoints(p) {
  const tr = p.track?.path ? p.track.path.map(q => [q[1], q[2], q[3], q[0], q[4]]) : [];
  const after = tr.length ? tr[tr.length-1][3] : -Infinity;
  return tr.concat(p.trail.filter(q => q[3] > after));
}
// pts = [lat, lon, quota, tempo, a terra]: segmenti consecutivi dello stesso colore uniti in un'unica linea
function drawPath(pts, group, style) {
  let run = [[pts[0][0], pts[0][1]]], runColor = null;
  const flush = () => { if (run.length > 1) L.polyline(run, { color:runColor, opacity:.95, interactive:false, lineCap:'round', ...style }).addTo(group); };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i-1], b = pts[i];
    if (Math.abs(b[1] - a[1]) > 180) { flush(); run = [[b[0], b[1]]]; runColor = null; continue; }   // salto oltre l'antimeridiano
    const col = altColor(b[2], b[4]);
    if (runColor && col !== runColor) { flush(); run = [[a[0], a[1]]]; }
    runColor = col; run.push([b[0], b[1]]);
  }
  flush();
}
function drawTrail() {
  trailGroup.clearLayers(); trailTip.setLatLngs([]); trailEnd = null;
  const p = planes.get(selected);
  if (!prefs.trail || !p) return;
  const pts = trailPoints(p);
  if (!pts.length) return;
  drawPath(pts, trailGroup, { renderer:trailRenderer, weight:3.5 });
  const last = pts[pts.length-1];
  trailEnd = [last[0], last[1]];
  trailTip.setStyle({ color:altColor(altOf(p.s), p.s[8]) });
}
async function loadTrack(p) {
  const hex = p.s[0];
  if (p.track?.loading) return;
  p.track = { ...(p.track || {}), loading:true, at:Date.now() };
  const r = await window.api.flightTrack(hex);
  // un tracciato finito da più di 30 minuti è di un volo precedente: non si usa
  const fresh = r && r.path && r.end && Date.now()/1000 - r.end < 30*60;
  p.track = fresh ? { path:r.path, at:Date.now() } : { error:(r && r.error) || t('trackOld'), at:Date.now() };
  if (selected === hex) { drawTrail(); refreshCard(); }
}
function fitTrack() {
  const p = planes.get(selected); if (!p) return;
  const pts = trailPoints(p).map(q => [q[0], q[1]]);
  if (p.disp) pts.push([p.disp.lat, p.disp.lon]);
  if (pts.length > 1) { following = false; fitVisible(L.latLngBounds(pts)); refreshCard(); }
}

async function loadInfo(p) {
  const hex = p.s[0];
  if (!infos.has(hex)) {
    infos.set(hex, 'loading');
    const i = await window.api.flightInfo(hex, p.s[1], p.s[6], p.s[5], p.s[8], p.s[10]);
    infos.set(hex, i);
    const it = i?.aircraft?.icaoType;
    if (it) types[hex] = it;
    const q = planes.get(hex); if (q && q.shown) { updateMarker(q); refreshStrip(q); }     // ora la strip mostra anche la tratta
  }
  if (selected === hex) refreshInfo();
}

// ---------- apertura e chiusura ----------
let closing = 0;
function select(hex, pan) {
  const p = planes.get(hex); if (!p) return;
  if (selected !== hex) { following = false; resetPast(); live = {}; $('card').querySelector('.card-scroll').scrollTop = 0; }
  selected = hex; clearTimeout(closing);
  const card = $('card'), was = card.hidden;
  card.hidden = false;
  if (was) { void card.offsetWidth; makeRoom(true); }          // parte da fuori schermo, poi scivola dentro
  card.classList.remove('shut'); document.body.classList.add('has-card');
  refreshCard(); refreshInfo(); renderPast();
  drawTrail();
  if (prefs.trail && (!p.track || Date.now() - p.track.at > 5*60*1000)) loadTrack(p);
  if (pan && p.disp) panVisible([p.disp.lat, p.disp.lon], { animate:true });
  loadInfo(p);
  sync();
  strips.get(hex)?.scrollIntoView({ block:'nearest', behavior:calm.matches ? 'auto' : 'smooth' });
}
function deselect() {
  if (!selected) return;
  selected = null; following = false;
  $('card').classList.add('shut'); document.body.classList.remove('has-card');
  closing = setTimeout(() => { $('card').hidden = true; }, calm.matches ? 0 : 260);
  makeRoom(false);
  resetPast(); drawTrail(); sync();
}
map.on('click', deselect);                                   // clic su un punto vuoto della mappa chiude la scheda
map.on('dragstart', () => { if (following) { following = false; refreshCard(); } });
$('card').addEventListener('error', e => { if (e.target.id === 'photo') { $('pic').classList.add('broken'); } }, true);
$('card').addEventListener('click', e => {
  if (e.target.closest('#close')) { deselect(); return; }
  const a = e.target.closest('a[data-ext]');
  if (a) { e.preventDefault(); window.api.openExternal(a.href); return; }
  const act = e.target.closest('[data-act]')?.dataset.act, sp = planes.get(selected);
  if (act === 'follow') { following = !following; if (following && sp?.disp) panVisible([sp.disp.lat, sp.disp.lon]); refreshCard(); return; }
  if (act === 'fit') { fitTrack(); return; }
  if (act === 'center' && sp?.disp) { const z = Math.max(map.getZoom(), 9); map.setView(centerFor([sp.disp.lat, sp.disp.lon], z), z); return; }
  if (act === 'hist') { loadPast(); return; }
  if (act === 'histHide') { past.shown = null; past.msg = null; pastGroup.clearLayers(); renderPast(); return; }
  if (act === 'plan') { if (plan.shown && plan.state === 'done') { plan.shown = false; planGroup.clearLayers(); renderPast(); } else loadPlan(); return; }
  if (act === 'openKeys') { openSettings('keys'); return; }
  if (act === 'diary') { $('dAdd').click(); $('craftMsg').textContent = t('diaryDone'); return; }
  if (act === 'watch') { const w = (infos.get(selected)?.aircraft?.reg || sp?.reg || sp?.s[1] || '').trim(); if (w) { document.dispatchEvent(new CustomEvent('squawk:watch', { detail:w })); $('craftMsg').textContent = t('watchDone', { w }); } return; }
  const hr = e.target.closest('[data-hist]'); if (hr) { showPast(+hr.dataset.hist); return; }
  const nv = e.target.closest('[data-nav]');
  if (nv && selected) { pIdx.set(selected, (pIdx.get(selected)||0) + (+nv.dataset.nav)); refreshPic(); }
});
document.addEventListener('squawk:tone', () => { if (past.shown != null) showPast(past.shown); });

// ---------- voli precedenti e rotta pianificata ----------
map.createPane('past').style.zIndex = 396;
const pastRenderer = L.canvas({ pane:'past', padding:.3 });
const pastGroup = L.layerGroup().addTo(map);
const planGroup = L.layerGroup().addTo(map);
const past = { hex:null, state:'idle', flights:[], error:null, shown:null, msg:null };
const plan = { hex:null, state:'idle', plans:[], idx:0, error:null, shown:false };

function resetPast() {
  pastGroup.clearLayers(); planGroup.clearLayers();
  Object.assign(past, { hex:null, state:'idle', flights:[], error:null, shown:null, msg:null });
  Object.assign(plan, { hex:null, state:'idle', plans:[], idx:0, error:null, shown:false });
  renderPast();
}
const fmtDay = ts => new Date(ts * 1000).toLocaleString(LOCALE(), { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });

function historyHTML() {
  if (past.state === 'idle') return `<p class="note">${esc(t('histNote'))}</p>`;
  if (past.state === 'loading') return '';
  let h = past.error ? `<p class="note warn">${esc(past.error)}</p>` : '';
  if (!past.flights.length) return h + (past.error ? '' : `<p class="note">${esc(t('histNone'))}</p>`);
  h += '<div class="slips">' + past.flights.map((f, i) =>
    `<button class="slip ${past.shown === i ? 'on' : ''}" data-hist="${i}"><span class="s-t">${esc(fmtDay(f.first))}</span><span class="s-w"><b>${esc(f.callsign || '—')}</b>` +
    `<small>${esc((f.from || '?') + ' – ' + (f.to || '?'))}${f.hex !== past.hex ? ' · ' + esc(t('histOther')) : ''}</small></span>` +
    `${f.same ? `<span class="s-s">${esc(t('histSame'))}</span>` : ''}</button>`).join('') + '</div>';
  if (past.shown != null) h += `<div class="acts"><button class="btn" data-act="histHide">${esc(t('histHide'))}</button></div>`;
  if (past.msg) h += `<p class="note">${esc(past.msg)}</p>`;
  return h;
}

// raggruppa i punti consecutivi per procedura: SID, aerovie, STAR, tratti diretti
function planGroups(nodes) {
  const out = []; let cur = null;
  for (const n of nodes) {
    const key = n.via && n.via.ident ? n.via.type + ':' + n.via.ident : 'DCT';
    if (!cur || cur.key !== key) { cur = { key, via:n.via && n.via.ident ? n.via : null, ids:[] }; out.push(cur); }
    cur.ids.push(n.ident);
  }
  return out;
}
function planHTML() {
  if (!plan.shown) return `<p class="note">${esc(t('planNote'))}</p>`;
  if (plan.state === 'loading') return '';
  if (plan.error) {
    const needKey = !hasFpKey;
    return `<p class="note warn">${esc(needKey ? t('planNeedKey') : plan.error)}</p>` + (needKey ? `<div class="acts"><button class="btn" data-act="openKeys">${esc(t('planKeysBtn'))}</button></div>` : '');
  }
  const pl = plan.plans[plan.idx]; if (!pl) return '';
  const sel = plan.plans.length > 1 ? `<select id="planSel">${plan.plans.map((p, i) =>
    `<option value="${i}" ${i === plan.idx ? 'selected' : ''}>${esc(t('planOpt', { id:p.id, fn:p.flightNumber ? ' · ' + p.flightNumber : '', n:p.nodes.length, likes:p.likes }))}</option>`).join('')}</select>` : '';
  const rows = planGroups(pl.nodes).map(g => {
    const label = !g.via ? t('planDirect') : g.via.type === 'SID' || g.via.type === 'STAR' ? `${g.via.type} ${g.via.ident}` : `${t('planAirway')} ${g.via.ident}`;
    return `<dt>${esc(label)}</dt><dd>${g.ids.map(esc).join(' ')}</dd>`;
  }).join('');
  return `${sel}<dl class="rows way">${rows}</dl><p class="note warn">${esc(t('planWarn'))}</p><p class="note">${t('planAttrHtml')}</p>`;
}

function renderPast() {
  const box = $('past');
  if (!selected) { box.innerHTML = ''; return; }
  box.innerHTML = `<h3>${esc(t('histBtn'))}</h3>${historyHTML()}
    ${past.state === 'done' ? '' : `<div class="acts"><button class="btn" data-act="hist" ${past.state === 'loading' ? 'disabled' : ''}>${esc(past.state === 'loading' ? t('histLoading') : t('histFind'))}</button></div>`}
    <h3>${esc(t('planBtn'))}</h3>${planHTML()}
    <div class="acts"><button class="btn" data-act="plan" ${plan.state === 'loading' ? 'disabled' : ''}>${esc(plan.state === 'loading' ? t('planLoading') : plan.shown ? t('planHide') : t('planFind'))}</button></div>`;
}

async function loadPast() {
  const hex = selected, p = planes.get(hex); if (!hex) return;      // vale anche se il segnale si è perso
  past.hex = hex; past.state = 'loading'; past.error = null; past.shown = null; past.msg = null; pastGroup.clearLayers(); renderPast();
  const r = await window.api.flightHistory({ hex, callsign:(p?.s[1] || '').trim(), windows:4 });
  if (selected !== hex) return;
  past.flights = (r && r.flights) || []; past.error = (r && r.error) || null; past.state = 'done'; renderPast();
}

// traccia reale di un volo passato, colorata per quota e tratteggiata per distinguerla dalla scia in corso
async function showPast(i) {
  const f = past.flights[i]; if (!f) return;
  past.shown = i; past.msg = t('trackLoading'); pastGroup.clearLayers(); renderPast();
  const r = await window.api.flightTrackAt({ hex:f.hex, first:f.first, last:f.last });
  if (past.shown !== i || past.hex !== selected) return;
  if (!r || !r.path || r.path.length < 2) { past.msg = (r && r.error) || t('histNoTrack'); renderPast(); return; }
  const pts = r.path.map(q => [q[1], q[2], q[3], q[0], q[4]]);
  pastGroup.clearLayers();
  drawPath(pts, pastGroup, { renderer:pastRenderer, weight:3.5, dashArray:'7 6' });
  const end = (pt, fill, label, code, ts) => L.circleMarker([pt[0], pt[1]], { radius:5, color:'#16201c', weight:1.5, fillColor:fill, fillOpacity:1 })
    .bindTooltip(`${esc(label)}${code ? ' · ' + esc(code) : ''} · ${esc(fmtDay(ts))}`, { className:'aptip' }).addTo(pastGroup);
  end(pts[0], '#fcfdfb', t('histStart'), f.from, f.first);
  end(pts[pts.length-1], '#ffe45c', t('histEnd'), f.to, f.last);
  fitVisible(L.latLngBounds(pts.map(q => [q[0], q[1]])));
  past.msg = t('histTrackInfo', { n:r.path.length }); renderPast();
}

// partenza e destinazione dalla scheda: orari AeroDataBox o rotta verificata
function routeAirports() {
  const i = infos.get(selected); if (!i || i === 'loading') return null;
  const from = i.schedule?.dep?.icao || i.route?.origin?.icao, to = i.schedule?.arr?.icao || i.route?.dest?.icao;
  return from && to ? { from, to } : null;
}
function drawPlan() {
  planGroup.clearLayers();
  const pl = plan.plans[plan.idx]; if (!plan.shown || !pl) return;
  const col = tone === 'light' ? '#2438b4' : '#c9d2ff';                    // penna blu, schiarita sulle mappe scure
  L.polyline(pl.nodes.map(n => [n.lat, n.lon]), { color:col, weight:2.5, opacity:.95, dashArray:'2 7', lineCap:'round', interactive:false }).addTo(planGroup);
  pl.nodes.forEach((n, k) => {
    if (n.type === 'APT' && (k === 0 || k === pl.nodes.length - 1)) return;
    L.circleMarker([n.lat, n.lon], { radius:3.2, color:'#16201c', weight:1, fillColor:col, fillOpacity:1 })
      .bindTooltip(esc(n.ident) + (n.via && n.via.ident ? ' · ' + esc(n.via.ident) : ''), { className:'aptip' }).addTo(planGroup);
  });
  fitVisible(L.latLngBounds(pl.nodes.map(n => [n.lat, n.lon])));
}
async function loadPlan() {
  const ap = routeAirports(), cs = (planes.get(selected)?.s[1] || '').trim();
  plan.hex = selected; plan.shown = true; plan.error = null; plan.plans = []; plan.idx = 0; planGroup.clearLayers();
  if (!ap) { plan.state = 'done'; plan.error = t('planNoAirports'); renderPast(); return; }
  plan.state = 'loading'; renderPast();
  const ai = airlineOf(cs), nums = [cs];
  if (ai && ai.iata) nums.push(ai.iata + cs.replace(/^[A-Z]{3}/, ''));       // callsign ICAO (RYR23YD) -> numero IATA (FR23YD)
  const hex = selected;
  const r = await window.api.plannedRoute({ from:ap.from, to:ap.to, nums });
  if (selected !== hex) return;
  plan.state = 'done';
  if (r && r.error) plan.error = r.error;
  else { plan.plans = (r && r.plans) || []; if (!plan.plans.length) plan.error = t('planNone'); }
  drawPlan(); renderPast();
}
$('card').addEventListener('change', e => { if (e.target.id === 'planSel') { plan.idx = +e.target.value; drawPlan(); renderPast(); } });
