// Squawk - cerca in tutto il mondo e riduzione nell'area di notifica
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const go = document.createElement('button'); go.className = 'btn sm'; go.style.marginTop = '8px';
  const out = document.createElement('div'); out.style.cssText = 'max-height:180px;overflow:auto';
  $('q').after(go, out);
  const label = () => { go.textContent = tx('Cerca in tutto il mondo', 'Search worldwide'); };
  let found = [];
  $('q').addEventListener('input', () => { out.innerHTML = ''; });

  go.onclick = async () => {
    const q = $('q').value.trim().toUpperCase().replace(/\s+/g, '');
    if (q.length < 3) { out.textContent = tx('Scrivi volo, matricola o codice hex.', 'Type a flight, registration or hex code.'); return; }
    // numero di volo IATA (es. FR1234) -> nominativo ICAO (RYR1234)
    const m = /^([A-Z][A-Z0-9]|[0-9][A-Z])(\d{1,4}[A-Z]?)$/.exec(q);
    const extra = m ? Object.entries(window.SKY_AIRLINES || {}).filter(([, v]) => v[0] === m[1]).slice(0, 2).map(([icao]) => icao + m[2]) : [];
    go.disabled = true; out.textContent = tx('Ricerca…', 'Searching…');
    found = await window.api.search([q, ...extra]);
    go.disabled = false;
    out.innerHTML = found.map((a, i) => `<div class="it" data-i="${i}"><span class="c">${esc(a.cs || a.reg || a.hex)}</span><span class="m">${esc([a.reg, a.type, a.gnd ? tx('a terra', 'on ground') : U.alt(a.alt)].filter(Boolean).join(' · '))}</span></div>`).join('')
      || tx('Nessun aereo in volo o con segnale.', 'No aircraft currently transmitting.');
  };
  out.onclick = e => {
    const a = found[e.target.closest('[data-i]')?.dataset.i]; if (!a) return;
    const t = Date.now() / 1000 - a.age;
    map.setView([a.lat, a.lon], Math.max(map.getZoom(), 8), { animate:false });
    if (!planes.has(a.hex)) onData([...[...planes.values()].map(p => p.s),
      [a.hex, a.cs, '', t, t, a.lon, a.lat, a.alt, a.gnd, a.speed, a.track, null, null, null, a.squawk || null, false, 0, 0]]);
    select(a.hex, true);
  };

  // ---- area di notifica ----
  const row = document.createElement('label'); row.className = 'tg'; row.style.marginTop = '12px';
  row.innerHTML = '<input type="checkbox" id="gTray"> <span></span>';
  document.querySelector('[data-pane="general"]').append(row);
  const tray = () => {
    row.querySelector('span').textContent = tx('Chiudendo la finestra, resta nell’area di notifica', 'Keep running in the tray when the window is closed');
    store.set('tray', $('gTray').checked); window.api.setTray($('gTray').checked, LANG);
  };
  $('gTray').checked = store.get('tray', false);
  $('gTray').onchange = tray;
  $('gLang').addEventListener('change', () => { label(); tray(); });
  label(); tray();
})();
