// Squawk - il volo aperto resta sulla mappa, con la sua rotta, anche quando esce dall'area scaricata
// (per esempio dopo "Tutta la rotta"): si aggiorna da solo, senza allargare l'area né usare crediti OpenSky
(() => {
  let followed = null;                                       // acceso con "Segui"
  let held = null, away = false, seenAt = 0, gone = false;   // volo aperto, fuori area, ultimo segnale, perso
  let busy = false;
  const back = $('back');

  // il pulsante "Segui" accende e spegne l'inseguimento; trascinare la mappa lo lascia attivo
  document.addEventListener('click', e => {
    if (e.target.closest('[data-act="follow"]')) followed = following ? selected : null;
  });
  const baseMatches = matches;
  matches = p => p.s[0] === followed || baseMatches(p);

  const hold = () => {
    if (held !== selected) { held = selected; away = gone = false; seenAt = Date.now(); }
    return held && !gone ? planes.get(held) : null;
  };
  const inBox = s => { const b = computeBox(); return s[6] > b.s && s[6] < b.n && s[5] > b.w && s[5] < b.e; };

  const baseData = onData;
  onData = states => {
    const p = hold(), here = states.some(s => s[0] === held && s[5] != null);
    if (here) { away = gone = false; seenAt = Date.now(); }
    else if (p) { away = true; states = [...states.filter(s => s[0] !== held), p.s]; }
    baseData(states);
  };

  setInterval(async () => {
    const p = hold();
    if (!away || !p || busy) return;
    busy = true;
    const hex = held, a = await window.api.oneAircraft(hex).catch(() => null);
    busy = false;
    if (hex !== held || hex !== selected) return;
    if (!a) {
      // senza segnale si lascia andare: dopo 5 minuti se è lontano o seguito, dopo 1 se era nell'area scaricata
      if (Date.now() - seenAt > (followed || !inBox(p.s) ? 300000 : 60000)) { gone = true; away = false; followed = null; }
      return;
    }
    const s = [...p.s], t = Date.now() / 1000 - a.age;
    Object.assign(s, { 3:t, 4:t, 5:a.lon, 6:a.lat, 7:a.alt, 8:a.gnd, 9:a.speed, 10:a.track });
    p.s = s; p.base = { lat:a.lat, lon:a.lon, t:t * 1000 }; seenAt = Date.now();
  }, 6000);

  setInterval(() => {
    hold();
    if (followed && selected !== followed) followed = null;
    back.hidden = !followed || following;
    if (!back.hidden) back.textContent = (LANG === 'it' ? 'Torna a ' : 'Back to ') + ((planes.get(followed)?.s[1] || '').trim() || followed);
  }, 500);
  back.onclick = () => {
    const p = planes.get(followed); if (!p) return;
    following = true; panVisible([p.disp.lat, p.disp.lon]); refreshCard();
  };
})();
