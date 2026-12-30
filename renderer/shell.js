// Squawk - tutto ciò che sta intorno alla mappa: tema, rastrelliera e sue schede, barra di stato,
// impostazioni, chiavi, orari degli aeroporti, benvenuto.

// ---------- tema: segue Windows oppure la scelta dell'utente (anche la cornice della finestra) ----------
const darkQ = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  document.documentElement.dataset.theme = prefs.theme === 'auto' ? (darkQ.matches ? 'dark' : 'light') : prefs.theme;
  setBasemap(prefs.basemap);
}
darkQ.addEventListener('change', applyTheme);
window.api.setTheme(prefs.theme);
applyTheme();

// ---------- rastrelliera: aperta o ridotta alla sola ricerca ----------
let autoShut = false;                                        // chiusa da sola per fare posto alla scheda
function openBay(on, remember = true) {
  const bay = $('bay');
  bay.classList.toggle('shut', !on); $('bayFold').inert = !on;
  setIcon($('bayToggle'), on ? 'fold' : 'unfold');
  $('bayToggle').setAttribute('aria-expanded', on); $('bayToggle').title = t(on ? 'bayClose' : 'bayOpen');
  if (remember) { prefs.bay = on; store.set('bay', on); autoShut = false; }
}
// finestra stretta: rastrelliera e scheda insieme coprirebbero la mappa
function makeRoom(cardOpen) {
  if (cardOpen && innerWidth < 1100 && !$('bay').classList.contains('shut')) { openBay(false, false); autoShut = true; }
  else if (!cardOpen && autoShut) { openBay(true, false); autoShut = false; }
}
function showTab(k, open = true) {
  if (!document.querySelector(`#bay [data-bay="${k}"]`)) k = 'flights';
  prefs.tab = k; store.set('tab', k);
  $('bayTabs').querySelectorAll('button').forEach(b => { const on = b.dataset.tab === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('#bay [data-bay]').forEach(el => { el.hidden = el.dataset.bay !== k; });
  if (open) openBay(true);
}
$('bayTabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
$('bayToggle').addEventListener('click', () => openBay($('bay').classList.contains('shut')));
// frecce tra le schede, come in ogni elenco di schede
for (const id of ['bayTabs', 'cardTabs', 'setTabs']) $(id).addEventListener('keydown', e => {
  const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
  const all = [...$(id).children], to = all[(all.indexOf(document.activeElement) + d + all.length) % all.length];
  e.preventDefault(); to.focus(); to.click();
});
showTab(prefs.tab, false);
$('bay').classList.add('still'); openBay(prefs.bay, false); requestAnimationFrame(() => $('bay').classList.remove('still'));

// ---------- barra di stato e aggiornamento ----------
function renderFeed() {
  const res = lastRes; if (!res) return;
  $('err').textContent = res.problem ? t(...res.problem) : '';
  $('lim').textContent = res.limited ? t('limArea') : '';
  $('warnShort').innerHTML = res.problem ? `${icon('warn', 14)}<b>${esc(t(...res.problem))}</b>` : res.limited ? esc(t('limShort')) : '';
  $('warnShort').classList.toggle('bad', !!res.problem);
  const who = t(res.authed ? 'whoAuth' : 'whoAnon'), known = res.remaining != null && isFinite(res.remaining);
  let txt = known ? t('crRemaining', { r:nf(res.remaining), who, c:credits }) : t('crUsed', { c:credits, who });
  if (res.authError && !res.authed) txt += t('authFail', { e:res.authError });
  const os = $('fSrc').value === 'opensky';                  // le altre fonti non usano crediti
  $('cr').textContent = os ? txt : '';
  $('crShort').textContent = os && known ? t('crShort', { r:nf(res.remaining) }) : '';
}
function tick() {
  const now = Date.now();
  // a finestra nascosta si scarica solo se ci sono avvisi attivi, al massimo una volta al minuto per risparmiare crediti
  if (!polling && now >= nextAt && (!document.hidden || (window.squawkAlerts?.() && now - lastReq >= 60000))) poll();
  const total = Math.max(nextAt - lastReq, 1), left = Math.max(nextAt - now, 0);
  $('bar').style.transform = `scaleX(${polling ? 1 : clamp(1 - left/total, 0, 1)})`;
  $('cdt').textContent = polling ? t('updating') : t('nextIn', { s:Math.ceil(left/1000) });
  $('upd').textContent = lastOk ? new Date(lastOk).toLocaleTimeString(LOCALE()) : '';
  const live = lastOk && now - lastOk < prefs.iv*1000*3 + 5000;
  $('dot').classList.toggle('off', !live);
  $('hudt').textContent = live ? t('live', { n:nf(planes.size) }) : t('waiting');
}
function openFeed(on) { $('feedPop').hidden = !on; $('feed').setAttribute('aria-expanded', on); }
$('feed').addEventListener('click', () => openFeed($('feedPop').hidden));
$('feedKeys').addEventListener('click', () => { openFeed(false); openSettings('keys'); });
document.addEventListener('pointerdown', e => { if (!$('feedPop').hidden && !e.target.closest('#feedPop, #feed')) openFeed(false); });
$('sv').value = prefs.sv;
$('sv').addEventListener('change', e => { prefs.sv = e.target.value; store.set('sv', prefs.sv); refreshSoon(); sync(); });
$('iv').value = String(prefs.iv);
$('iv').addEventListener('change', e => { prefs.iv = +e.target.value; store.set('iv', prefs.iv); nextAt = Math.max(lastReq + prefs.iv*1000, blockedUntil); });

// ---------- ricerca e tastiera ----------
$('q').addEventListener('input', () => { if ($('q').value) showTab('flights', $('bay').classList.contains('shut') || prefs.tab !== 'flights'); sync(); });
$('q').addEventListener('keydown', e => {
  if (e.key === 'Enter') { const it = $('list').querySelector('.strip'); if (it) select(it.dataset.hex, true); else $('world').querySelector('#wGo')?.click(); }
  if (e.key === 'ArrowDown') { const it = $('list').querySelector('.strip'); if (it) { e.preventDefault(); it.focus(); } }
  if (e.key === 'Escape') { $('q').value = ''; $('q').dispatchEvent(new Event('input')); $('q').blur(); }
});
const anyModalOpen = () => $('settings').open || $('welcome').open;
document.addEventListener('keydown', e => {
  if (anyModalOpen()) return;
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName);
  if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && !typing)) { e.preventDefault(); $('q').focus(); $('q').select(); return; }
  if (e.key === 'Escape' && document.activeElement !== $('q')) { if (!$('feedPop').hidden) openFeed(false); else deselect(); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'b') { e.preventDefault(); $('bayToggle').click(); }
});

// ---------- interruttori della mappa ----------
for (const [id, key] of [['tLabels','labels'],['tTrail','trail']]) {
  $(id).checked = prefs[key];
  $(id).addEventListener('change', e => {
    prefs[key] = e.target.checked; store.set(key, prefs[key]);
    if (key === 'labels') document.body.classList.toggle('labels', prefs.labels);
    if (key === 'trail') { drawTrail(); const sp = planes.get(selected); if (sp && prefs.trail && !sp.track) loadTrack(sp); if (selected) refreshCard(); }
    sync();
  });
}
document.body.classList.toggle('labels', prefs.labels);
$('gMap').addEventListener('click', e => { const b = e.target.closest('[data-map]'); if (b) setBasemap(b.dataset.map); });

// ---------- chiavi API ----------
let hasFpKey = false, hasAdbKey = false;
async function refreshKeyState() {
  const st = await window.api.keyStatus();
  $('keystate').textContent = st.adb ? t('keySaved') : t('keyNone');
  $('osBadge').textContent = st.opensky ? t('osLinked') : t('osAnon');
  $('osBadge').classList.toggle('ok', st.opensky);
  if (st.opensky) { $('osId').value = st.osId; $('osSecret').placeholder = t('secretSavedPh'); }
  else $('osSecret').placeholder = t('osSecretPh');
  $('osState').textContent = st.opensky ? t('osSaved') : '';
  $('encState').textContent = st.encrypted ? t('encYes') : t('encNo');
  $('fpState').textContent = st.fpdb ? t('keySaved') : t('fpNone');
  hasFpKey = st.fpdb;
  hasAdbKey = st.adb;
}
$('savekey').addEventListener('click', async () => {
  await window.api.setKey($('key').value); $('key').value = ''; infos.clear();
  await refreshKeyState();
  const p = planes.get(selected); if (p) loadInfo(p);
});
async function saveOpenSky() {
  $('saveOs').disabled = true; $('osState').textContent = t('verifying');
  const r = await window.api.setOpenSky($('osId').value, $('osSecret').value);
  $('saveOs').disabled = false; $('osSecret').value = '';
  if (r.error) { $('osState').textContent = r.error; return; }
  await refreshKeyState();
  if (r.cleared) $('osState').textContent = t('osCleared');
  refreshSoon();   // aggiorna subito con i nuovi limiti
}
$('saveOs').addEventListener('click', saveOpenSky);
$('osSecret').addEventListener('keydown', e => { if (e.key === 'Enter') saveOpenSky(); });
$('key').addEventListener('keydown', e => { if (e.key === 'Enter') $('savekey').click(); });
$('saveFp').addEventListener('click', async () => { await window.api.setFpdbKey($('fpKey').value); $('fpKey').value = ''; await refreshKeyState(); renderPast(); });
$('fpKey').addEventListener('keydown', e => { if (e.key === 'Enter') $('saveFp').click(); });

// ---------- impostazioni ----------
function openSettings(tab) { selectTab(tab || 'general'); if (!$('settings').open) $('settings').showModal(); }
function selectTab(tab) {
  $('setTabs').querySelectorAll('button').forEach(b => { const on = b.dataset.st === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('#settings [data-pane]').forEach(el => { el.hidden = el.dataset.pane !== tab; });
  $('settings').querySelector('.dlg').scrollTop = 0;
}
$('openSettings').addEventListener('click', () => openSettings());
$('closeSettings').addEventListener('click', () => $('settings').close());
$('setTabs').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (b) selectTab(b.dataset.st); });
for (const id of ['settings', 'welcome']) $(id).addEventListener('pointerdown', e => { if (e.target === $(id)) $(id).close(); });   // clic fuori dal riquadro
// link esterni (anche quelli inseriti dalle traduzioni): si aprono nel browser
document.addEventListener('click', e => {
  const a = e.target.closest('[data-ext-any]');
  if (a) { e.preventDefault(); window.api.openExternal(a.dataset.extAny); }
});

function setLang(pref) {
  prefs.lang = pref; store.set('lang', pref);
  LANG = resolveLang(pref);
  window.api.setLang(LANG);
  infos.clear();                     // i messaggi già caricati erano nella lingua precedente
  refreshAll();
}
function refreshAll() {
  applyI18n();
  $('bayToggle').title = t(prefs.bay ? 'bayClose' : 'bayOpen');
  renderLegend(); renderFeed(); drawDemo();
  sync();
  if (selected) { live = {}; $('live').dataset.lang = ''; refreshCard(); renderPast(); const p = planes.get(selected); if (p) { if (!infos.has(selected)) loadInfo(p); refreshInfo(); } }
  refreshKeyState();
  document.querySelectorAll('.langpick button').forEach(b => b.classList.toggle('on', b.dataset.lang === LANG));
  document.dispatchEvent(new Event('squawk:lang'));
}
$('gTheme').value = prefs.theme;
$('gTheme').addEventListener('change', e => { prefs.theme = e.target.value; store.set('theme', prefs.theme); window.api.setTheme(prefs.theme); applyTheme(); });
$('gLang').value = prefs.lang;
$('gLang').addEventListener('change', e => setLang(e.target.value));
$('gLabelMode').value = prefs.labelMode;
document.body.classList.toggle('lm-logo', prefs.labelMode === 'logo');
$('gLabelMode').addEventListener('change', e => {
  prefs.labelMode = e.target.value; store.set('labelMode', prefs.labelMode);
  document.body.classList.toggle('lm-logo', prefs.labelMode === 'logo');
  sync(); if (selected) refreshCard();
});
$('gUnits').value = prefs.units;
$('gUnits').addEventListener('change', e => { prefs.units = e.target.value; store.set('units', prefs.units); refreshAll(); });

// ---------- primo avvio: come si legge una strip, con un esempio ----------
function drawDemo() {
  const el = makeStrip('4cadf2'), now = Date.now() / 1000;
  fillStrip(el, { was:3352.8, type:'B738', s:['4cadf2', 'RYR275D', 'Ireland', now, now, 8.7, 45.6, 3048, false, 128, 349, -5.6, null, null, null, false, 0, 4] });
  el.disabled = true; $('demo').replaceChildren(el);
}
function openWelcome() { refreshAll(); if (!$('welcome').open) $('welcome').showModal(); }
$('welcome').addEventListener('close', () => store.set('welcomed', 1));
$('wStart').addEventListener('click', () => $('welcome').close());
$('wConnect').addEventListener('click', () => { $('welcome').close(); openSettings('keys'); $('osId').focus(); });
document.querySelectorAll('.langpick button').forEach(b => b.addEventListener('click', () => { setLang(b.dataset.lang); $('gLang').value = b.dataset.lang; }));
$('gWelcome').addEventListener('click', () => { $('settings').close(); openWelcome(); });

// ---------- orari per aeroporto ----------
const STATUS_CLS = { Expected:'', EnRoute:'ok', CheckIn:'', Boarding:'ok', GateClosed:'late', Departed:'ok', Delayed:'late', Approaching:'ok', Arrived:'ok', Canceled:'bad', CanceledUncertain:'bad', Diverted:'bad' };
function statusText(s) {
  if (!s || s === 'Unknown') return ['—', ''];
  return s in STATUS_CLS ? [t('st' + s), STATUS_CLS[s]] : [s, ''];
}
function apRow(x, dep) {
  const real = x.actual || x.revised;
  const [st, cls] = statusText(x.status);
  const other = x.other.city || x.other.name || x.other.iata || x.other.icao || '—';
  return `<div class="slip"><span class="s-t"><b>${esc(hm(x.sched))}</b><small>${real ? esc(hm(real)) : ''}</small></span>
    <span class="s-d" title="${esc(dep ? t('tagDep') : t('tagArr'))}">${icon(dep ? 'up' : 'down', 14)}</span>
    <span class="s-w"><b>${esc(other)}</b><small>${esc([x.number, x.airline, x.model].filter(Boolean).join(' · '))}</small></span>
    <span class="s-s ${cls}">${esc(st)}${lateTag(mins(x.sched, real))}</span></div>`;
}
async function runAirportSearch() {
  const code = $('apCode').value.trim().toUpperCase();
  if (!code) { $('apMsg').textContent = t('apNeedCode'); return; }
  $('apMsg').textContent = t('apSearching'); $('apList').innerHTML = ''; $('apGo').disabled = true;
  const [off, dur] = $('apWin').value.split(',').map(Number);
  const res = await window.api.airportBoard({ code, offset:off, duration:dur });
  $('apGo').disabled = false;
  if (res.error) {
    $('apMsg').innerHTML = `${esc(res.error)}${hasAdbKey ? '' : ` <button class="link" id="apKeys">${esc(t('planKeysBtn'))}</button>`}`;
    return;
  }
  const dir = $('apDir').value;
  const rows = [...(dir !== 'arr' ? res.departures.map(x => [x, true]) : []), ...(dir !== 'dep' ? res.arrivals.map(x => [x, false]) : [])]
    .sort((a, b) => String(a[0].sched || '').localeCompare(String(b[0].sched || '')));
  if (!rows.length) { $('apMsg').textContent = t('apNoFlights'); return; }
  $('apMsg').textContent = t('apSummary', { n:rows.length, t:new Date().toLocaleTimeString(LOCALE(), { hour:'2-digit', minute:'2-digit' }) });
  $('apList').innerHTML = rows.map(([x, d]) => apRow(x, d)).join('');
}
$('apGo').addEventListener('click', runAirportSearch);
$('apCode').addEventListener('keydown', e => { if (e.key === 'Enter') runAirportSearch(); });
$('apMsg').addEventListener('click', e => { if (e.target.id === 'apKeys') openSettings('keys'); });
// apre il tabellone di un aeroporto (usato dal clic sugli aeroporti della mappa)
function openAirportBoard(code) {
  showTab('board');
  $('apCode').value = code;
  runAirportSearch();
}
