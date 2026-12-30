// Squawk - contatore degli aeromobili per tipo e per compagnia: quelli nell'area oppure quelli del diario
(() => {
  let src = 'live';
  // un aereo conta una volta sola, anche se nel diario compare più volte: vale l'avvistamento più recente
  const aircraft = () => src === 'live'
    ? [...planes.values()].map(p => ({ type:p.type || types[p.s[0]], cs:p.s[1] }))
    : [...new Map(store.get('diary', []).map(e => [e.hex, e])).values()];

  function fill(id, names) {
    const count = new Map();
    for (const n of names) count.set(n, (count.get(n) || 0) + 1);
    const unknown = t('cntUnknown');
    // le voci ignote restano in fondo, le altre dalla più numerosa
    const rows = [...count].sort((a, b) => (a[0] === unknown) - (b[0] === unknown) || b[1] - a[1] || a[0].localeCompare(b[0]));
    const max = Math.max(1, ...count.values());
    $(id).innerHTML = rows.map(([name, n]) => `<li style="--w:${(n / max * 100).toFixed(1)}%"><span>${esc(name)}</span><b>${n}</b></li>`).join('');
  }
  function draw() {
    if (document.querySelector('#bay [data-bay="count"]').hidden) return;
    const all = aircraft();
    $('cntSum').textContent = all.length ? t('cntSum', { n:all.length }) : t(src === 'live' ? 'cntNoneLive' : 'cntNoneDiary');
    fill('cntTypes', all.map(a => a.type || t('cntUnknown')));
    fill('cntAirlines', all.map(a => { const al = airlineOf(a.cs); return al ? al.name || al.icao : t('cntUnknown'); }));
  }
  $('cntSrc').onclick = e => {
    const b = e.target.closest('[data-src]'); if (!b) return;
    src = b.dataset.src;
    for (const x of $('cntSrc').children) x.classList.toggle('on', x === b);
    draw();
  };
  $('bayTabs').addEventListener('click', draw);
  document.addEventListener('squawk:lang', draw);
  document.addEventListener('squawk:diary', draw);
  setInterval(draw, 3000);
  draw();
})();
