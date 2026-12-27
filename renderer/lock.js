// Squawk - il volo seguito resta aggiornato anche fuori dallo schermo (solo quello)
(() => {
  let locked = null, away = false, seenAt = 0, busy = false;
  const back = document.createElement('button'); back.className = 'drw-btn'; back.hidden = true;
  back.style.cssText = 'right:auto;left:50%;top:64px;transform:translateX(-50%);display:none';
  $('mapwrap').append(back);

  // il pulsante "Segui" accende e spegne il blocco; trascinare la mappa lo lascia attivo
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-act="follow"]')) return;
    locked = following ? selected : null; seenAt = Date.now(); away = false;
  });
  const baseMatches = matches;
  matches = p => p.s[0] === locked || baseMatches(p);
  const baseData = onData;
  onData = states => {
    const p = locked && planes.get(locked);
    if (p) {
      away = !states.some(s => s[0] === locked && s[5] != null);
      if (away) states = [...states.filter(s => s[0] !== locked), p.s]; else seenAt = Date.now();
    }
    baseData(states);
  };

  setInterval(async () => {
    const p = locked && planes.get(locked);
    if (!away || !p || busy) return;
    busy = true;
    const hex = locked, a = await window.api.oneAircraft(hex);
    busy = false;
    if (hex !== locked) return;
    if (!a) { if (Date.now() - seenAt > 300000) { locked = null; away = false; } return; }   // 5 minuti senza segnale
    const s = [...p.s], t = Date.now() / 1000 - a.age;
    Object.assign(s, { 3:t, 4:t, 5:a.lon, 6:a.lat, 7:a.alt, 8:a.gnd, 9:a.speed, 10:a.track });
    p.s = s; p.base = { lat:a.lat, lon:a.lon, t:t * 1000 }; seenAt = Date.now();
  }, 6000);

  setInterval(() => {
    if (locked && selected !== locked) { locked = null; away = false; }
    back.hidden = !locked || following;
    back.style.display = back.hidden ? 'none' : '';   // non dipende dal foglio di stile
    if (!back.hidden) back.textContent = (LANG === 'it' ? 'Torna a ' : 'Back to ') + ((planes.get(locked)?.s[1] || '').trim() || locked);
  }, 500);
  back.onclick = () => {
    const p = planes.get(locked); if (!p) return;
    following = true; map.panTo([p.disp.lat, p.disp.lon]); refreshCard();
  };
})();
