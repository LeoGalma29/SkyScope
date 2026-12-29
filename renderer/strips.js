// Squawk - la rastrelliera: ogni aereo è una strip, come quelle di carta usate in torre di controllo.
// Bordo colorato = quota. Se la quota cambia, il valore di prima viene barrato a penna.
// La strip dell'aereo aperto sporge dalle altre.
const MAX_STRIPS = 120;
const strips = new Map();                 // hex -> elemento della strip
const altNum = m => m == null ? '—' : nf(Math.round(prefs.units === 'metric' ? m : m * 3.281));
const spdNum = v => v == null ? '—' : nf(Math.round(v * (prefs.units === 'metric' ? 3.6 : 1.944)));
const flightLevel = m => 'FL' + String(Math.max(0, Math.round(m * 3.281 / 100))).padStart(3, '0');
const degrees = d => String(Math.round(d) % 360).padStart(3, '0') + '°';
const trendOf = s => s[8] || s[11] == null ? '' : s[11] > 1.5 ? 'up' : s[11] < -1.5 ? 'down' : '';
const EMERGENCY = { 7500:'sq7500', 7600:'sq7600', 7700:'sq7700' };

function makeStrip(hex) {
  const el = document.createElement('button');
  el.className = 'strip'; el.dataset.hex = hex; el.tabIndex = -1; el.shown = {};
  el.innerHTML = `<span class="cap"></span>
    <span class="cel f"><b></b><small></small></span>
    <span class="cel k"><svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"></svg><small></small></span>
    <span class="cel q"><b></b><small></small></span>
    <span class="cel v"><b></b><small></small></span>`;
  return el;
}
// aggiorna solo le caselle cambiate; p è un aereo della mappa oppure { s, was, type } per la ricerca mondiale
function fillStrip(el, p) {
  const s = p.s, alt = altOf(s), cs = (s[1] || '').trim(), i = infos.get(s[0]), box = n => el.querySelector(n);
  const put = (key, val, draw) => { if (el.shown[key] !== val) { el.shown[key] = val; draw(); } };
  const cap = altColor(alt, s[8], 'deep');
  put('cap', cap, () => el.style.setProperty('--cap', cap));

  const logo = prefs.labelMode === 'logo' && airlineOf(cs);
  put('cs', cs + s[0] + !!logo, () => { box('.f b').innerHTML = `${esc(cs || s[0].toUpperCase())}${logoPH(cs)}`; hydrateLogos(box('.f b'), 13); });
  const r = i && i !== 'loading' ? i.route : null, code = a => a ? a.iata || a.icao : '?';
  const what = r ? `${code(r.origin)} – ${code(r.dest)}` : airlineOf(cs)?.name || (p.reg ? '' : s[2] || '');
  const who = [p.reg, what].filter(Boolean).join(' · ');
  put('who', who, () => { box('.f small').textContent = who; box('.f small').classList.toggle('rt', !!r); });

  const kind = kindFor(p), ty = p.type || types[s[0]] || '';
  put('kind', kind, () => { box('.k svg').innerHTML = shapeSVG(kind); });
  put('ty', ty, () => { box('.k small').textContent = ty; });

  const trend = trendOf(s);
  put('alt', altNum(alt) + trend + s[8] + LANG, () => {
    box('.q b').innerHTML = s[8] ? `<em>${esc(t('gndShort'))}</em>` : `${trend ? icon(trend, 11) : ''}${altNum(alt)}`;
  });
  // il nodo <s> è sempre nuovo: è la sua comparsa che fa partire il tratto di penna (strips.css)
  const under = s[8] || alt == null ? '' : p.was != null ? 'w' + altNum(p.was) + '>' + altNum(alt) : flightLevel(alt);
  put('under', under, () => { box('.q small').innerHTML = under[0] === 'w' ? `<s>${altNum(p.was)}</s>` : under; });

  put('spd', spdNum(s[9]), () => { box('.v b').textContent = spdNum(s[9]); });
  const hd = s[10] == null ? '' : degrees(s[10]);
  put('hd', hd, () => { box('.v small').textContent = hd; });

  el.classList.toggle('on', s[0] === selected);
  el.classList.toggle('sos', s[14] in EMERGENCY);
  put('aria', cs + under + who, () => el.setAttribute('aria-label', [cs || s[0], who, s[8] ? t('onGround') : U.alt(alt), U.spd(s[9])].filter(Boolean).join(', ')));
}
function refreshStrip(p) { const el = strips.get(p.s[0]); if (el) fillStrip(el, p); }

// ---------- ordine ----------
const SORT = {
  cs:  p => (p.s[1] || '').trim() || null,
  ty:  p => p.type || types[p.s[0]] || null,
  alt: p => p.s[8] ? null : altOf(p.s),
  spd: p => p.s[9]
};
function order(list) {
  const { k, d } = prefs.sort, val = SORT[k] || SORT.alt;
  return list.map(p => [p, val(p), p.s[14] in EMERGENCY]).sort((a, b) =>
    b[2] - a[2] ||                                        // le emergenze stanno sempre in cima
    (a[1] == null) - (b[1] == null) ||                    // chi non ha il dato va in fondo
    (a[1] == null ? 0 : typeof a[1] === 'string' ? a[1].localeCompare(b[1]) * d : (a[1] - b[1]) * d) ||
    (SORT.cs(a[0]) || '~').localeCompare(SORT.cs(b[0]) || '~')).map(x => x[0]);
}
function drawCols() {
  $('colAlt').textContent = `${t('altitude')} ${U.altUnit()}`;
  $('colSpd').textContent = prefs.units === 'metric' ? 'km/h' : 'kt';
  $('cols').querySelectorAll('button').forEach(b => {
    const on = b.dataset.sort === prefs.sort.k;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    b.title = t('sortBy', { c:b.textContent.trim() });
    b.querySelector('.ic')?.remove();
    if (on) b.insertAdjacentHTML('beforeend', icon(prefs.sort.d > 0 ? 'up' : 'down', 11));
  });
}
$('cols').addEventListener('click', e => {
  const k = e.target.closest('[data-sort]')?.dataset.sort; if (!k) return;
  prefs.sort = prefs.sort.k === k ? { k, d:-prefs.sort.d } : { k, d:k === 'alt' || k === 'spd' ? -1 : 1 };
  store.set('sort', prefs.sort); drawCols(); sync();
});

// ---------- elenco ----------
function renderList(vis, total) {
  const list = $('list'), cut = order(vis).slice(0, MAX_STRIPS), open = !$('bay').classList.contains('shut') && prefs.tab === 'flights';
  const move = open && !calm.matches && !document.hidden;
  if (!cut.length) {
    strips.clear();
    const why = $('q').value.trim() ? 'noMatch' : band != null || prefs.seg !== 'all' ? 'noFiltered' : lastOk ? 'noPlanes' : 'loadingTraffic';
    list.innerHTML = `<div class="rack-note">${esc(t(why))}</div>`; $('more').textContent = '';
    return;
  }
  const first = !strips.size;
  if (first) list.textContent = '';
  const before = new Map(), focus = document.activeElement?.closest?.('#list .strip');
  if (move) for (const [hex, el] of strips) before.set(hex, el.offsetTop);

  const keep = new Set(cut.map(p => p.s[0])), fresh = [];
  for (const [hex, el] of strips) if (!keep.has(hex)) { el.remove(); strips.delete(hex); }
  let at = list.firstElementChild;
  for (const p of cut) {
    const hex = p.s[0]; let el = strips.get(hex);
    if (!el) { el = makeStrip(hex); strips.set(hex, el); fresh.push(el); }
    fillStrip(el, p);
    if (el === at) at = at.nextElementSibling; else list.insertBefore(el, at);
  }
  list.querySelectorAll('.strip[tabindex="0"]').forEach(el => { el.tabIndex = -1; });
  (strips.get(selected) || list.firstElementChild).tabIndex = 0;
  if (focus?.isConnected && focus !== document.activeElement) focus.focus({ preventScroll:true });

  const extra = [];
  if (total > vis.length) extra.push(t('thin', { a:vis.length, b:total }));
  if (vis.length > cut.length) extra.push(t('more', { n:vis.length - cut.length }));
  $('more').textContent = extra.join(' ');

  if (!move) return;
  // le strip scorrono fino al nuovo posto; quelle nuove si infilano nella rastrelliera da sinistra
  const box = list.parentElement, top = box.scrollTop - 60, end = top + box.clientHeight + 120;
  for (const [hex, y] of before) {
    const el = strips.get(hex); if (!el) continue;
    const now = el.offsetTop, d = y - now;
    if (d && ((now > top && now < end) || (y > top && y < end))) el.animate({ translate:[`0 ${clamp(d, -600, 600)}px`, '0 0'] }, { duration:460, easing:'cubic-bezier(.2,.8,.2,1)' });
  }
  fresh.slice(0, 24).forEach((el, i) => el.animate({ translate:['-48px 0', '0 0'], opacity:[0, 1] },
    { duration:320, delay:first ? i * 28 : 0, easing:'cubic-bezier(.2,.8,.2,1)', fill:'backwards' }));
}

$('list').addEventListener('click', e => { const el = e.target.closest('.strip'); if (el) select(el.dataset.hex, true); });
// passando su una strip si accende l'aereo sulla mappa, e viceversa
for (const [ev, on] of [['mouseover', true], ['mouseout', false], ['focusin', true], ['focusout', false]])
  $('list').addEventListener(ev, e => { const el = e.target.closest('.strip'); if (el) hoverMarker(el.dataset.hex, on); });
function hoverStrip(hex, on) { strips.get(hex)?.classList.toggle('hov', on); }
$('list').addEventListener('keydown', e => {
  const el = e.target.closest('.strip'), to = e.key === 'ArrowDown' ? el?.nextElementSibling : e.key === 'ArrowUp' ? el?.previousElementSibling : null;
  if (to) { e.preventDefault(); el.tabIndex = -1; to.tabIndex = 0; to.focus(); }
});

// ---------- in volo / a terra ----------
function drawSegs() { $('segs').querySelectorAll('button').forEach(b => { const on = b.dataset.seg === prefs.seg; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }
$('segs').addEventListener('click', e => {
  const k = e.target.closest('[data-seg]')?.dataset.seg; if (!k) return;
  prefs.seg = k; store.set('seg', k); drawSegs(); sync();
});

// ---------- scala delle quote: quanti aerei ci sono in ogni fascia, clic per vederne una sola ----------
const bandText = i => {
  const v = n => prefs.units === 'metric' ? nf(Math.round(n * BAND_FT / 3.281 / 100) * 100) : nf(n * BAND_FT);
  return i === BANDS - 1 ? t('bandOver', { a:v(i), u:U.altUnit() }) : t('bandRange', { a:v(i), b:v(i + 1), u:U.altUnit() });
};
$('bandBars').innerHTML = Array.from({ length:BANDS }, (_, i) => `<button data-band="${i}" style="--c:${altColor((i + .5) * BAND_FT / 3.281, false, 'deep')};--cb:${altColor((i + .5) * BAND_FT / 3.281, false, 'bright')}"><i></i></button>`).join('');
function drawBands(pool) {
  const n = Array(BANDS).fill(0);
  for (const p of pool) { const b = bandOf(p.s); if (b >= 0) n[b]++; }
  const top = Math.max(4, ...n);
  $('bandBars').querySelectorAll('button').forEach((el, i) => {
    el.firstElementChild.style.transform = `scaleY(${n[i] ? Math.max(.12, n[i] / top) : 0})`;
    el.title = `${bandText(i)}: ${t('nPlanes', { n:nf(n[i]) })}`; el.setAttribute('aria-label', el.title);
    el.setAttribute('aria-pressed', band === i);
    el.classList.toggle('off', band != null && band !== i);
  });
  $('narrow').innerHTML = band == null ? '' : `<button class="chip" id="bandOff">${esc(bandText(band))}${icon('close', 12)}</button>`;
}
function setBand(i) { band = band === i ? null : i; sync(); }
$('bandBars').addEventListener('click', e => { const b = e.target.closest('[data-band]'); if (b) setBand(+b.dataset.band); });
$('narrow').addEventListener('click', e => { if (e.target.closest('#bandOff')) setBand(band); });

// legenda: estremi della scala nell'unità scelta e sagome per tipo
function renderLegend() {
  $('legT').textContent = t('altitude');
  $('bandMax').textContent = `${prefs.units === 'metric' ? nf(13700) : nf(BAND_FT * BANDS)} ${U.altUnit()}`;
  $('catlegend').innerHTML = Object.keys(SHAPES).map(k =>
    `<div><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">${shapeSVG(k)}</svg><span>${esc(t('k_' + k))}</span></div>`).join('');
  drawCols(); drawSegs();
}
