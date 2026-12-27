// Squawk - cerca in tutto il mondo e riduzione nell'area di notifica
(() => {
  const out = $('world');
  let found = [];
  const offer = () => {
    found = []; const q = $('q').value.trim();
    out.innerHTML = q.length < 3 ? '' : `<button class="btn" id="wGo">${icon('world')}${esc(t('worldGo', { q:q.toUpperCase() }))}</button>`;
  };
  $('q').addEventListener('input', offer);
  document.addEventListener('squawk:lang', offer);

  async function go() {
    const q = $('q').value.trim().toUpperCase().replace(/\s+/g, ''), btn = $('wGo');
    // numero di volo IATA (es. FR1234) -> nominativo ICAO (RYR1234)
    const m = /^([A-Z][A-Z0-9]|[0-9][A-Z])(\d{1,4}[A-Z]?)$/.exec(q);
    const extra = m ? Object.entries(window.SKY_AIRLINES || {}).filter(([, v]) => v[0] === m[1]).slice(0, 2).map(([icao]) => icao + m[2]) : [];
    btn.disabled = true; btn.textContent = t('apSearching');
    found = await window.api.search([q, ...extra]);
    if ($('q').value.trim().toUpperCase().replace(/\s+/g, '') !== q) return;      // intanto è cambiato il testo cercato
    out.innerHTML = `<div class="rack-note">${esc(t(found.length ? 'worldFound' : 'worldNone'))}</div>`;
    found.forEach((a, i) => {
      const el = makeStrip(a.hex); el.dataset.i = i; el.tabIndex = 0;
      fillStrip(el, { type:a.type, reg:a.reg, s:[a.hex, a.cs || a.reg, '', 0, 0, a.lon, a.lat, a.alt, a.gnd, a.speed, a.track, null, null, null, a.squawk || null, false, 0, 0] });
      out.append(el);
    });
  }
  out.onclick = e => {
    if (e.target.closest('#wGo')) { go(); return; }
    const a = found[e.target.closest('[data-i]')?.dataset.i]; if (!a) return;
    const at = Date.now() / 1000 - a.age;
    map.setView([a.lat, a.lon], Math.max(map.getZoom(), 8), { animate:false });
    if (!planes.has(a.hex)) onData([...[...planes.values()].map(p => p.s),
      [a.hex, a.cs, '', at, at, a.lon, a.lat, a.alt, a.gnd, a.speed, a.track, null, null, null, a.squawk || null, false, 0, 0]]);
    select(a.hex, true);
  };

  // ---- area di notifica ----
  const tray = () => { store.set('tray', $('gTray').checked); window.api.setTray($('gTray').checked, LANG); };
  $('gTray').checked = store.get('tray', false);
  $('gTray').onchange = tray;
  document.addEventListener('squawk:lang', tray);
})();
