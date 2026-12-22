/* SkyScope - compagnia aerea dal callsign: badge con il codice (disegno originale)
   e, se disponibile, il logo caricato da un servizio esterno al momento dell'uso.
   Nessun logo è incluso nell'app: appartengono alle rispettive compagnie. */
(function () {
  const DATA = window.SKY_AIRLINES || {};

  // Servizio dei loghi, per codice IATA. Cambia qui per usarne un altro (o metti null per i soli badge).
  const LOGO_URL = (iata, w, h) => `https://pics.avs.io/${w}/${h}/${iata}.png`;

  // callsign commerciale = designatore ICAO (3 lettere) + numero, es. RYR23YD, EZY48DR, AZA1587
  function fromCallsign(callsign) {
    const m = /^([A-Z]{3})[0-9]/.exec(String(callsign || '').trim().toUpperCase());
    if (!m) return null;
    const e = DATA[m[1]];
    return { icao: m[1], iata: e ? e[0] : '', name: e ? e[1] : null, known: !!e };
  }

  // colore stabile ricavato dal codice: ogni compagnia ha sempre lo stesso badge
  function hue(code) { let h = 7; for (const c of code) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
  function badge(info) {
    const b = document.createElement('span');
    b.className = 'abadge';
    b.textContent = info.iata || info.icao;
    b.style.background = `hsl(${hue(info.icao)} 55% 38%)`;
    return b;
  }

  // chiave -> immagine già scaricata, oppure 0 se non esiste: così non si ripetono richieste inutili
  const logos = new Map();
  const keyOf = (iata, w, h) => iata + '|' + w + 'x' + h;
  function loadLogo(iata, w, h) {
    const k = keyOf(iata, w, h);
    if (!LOGO_URL || !iata || logos.get(k) === 0) return Promise.resolve(null);
    if (logos.get(k)) return Promise.resolve(logos.get(k));
    return new Promise(res => {
      const img = new Image();
      img.onload = () => { logos.set(k, img); res(img); };
      img.onerror = () => { logos.set(k, 0); res(null); };
      img.alt = ''; img.width = w; img.height = h;
      img.src = LOGO_URL(iata, w * 2, h * 2);      // il doppio per gli schermi ad alta densità
    });
  }

  // riempie "el" con il badge e lo sostituisce col logo appena questo è disponibile
  function render(el, info, h = 18) {
    el.textContent = '';
    el.classList.add('alogo');
    if (!info) return;
    const w = Math.round(h * 2.6), k = keyOf(info.iata, w, h);
    el.dataset.k = k;
    const put = img => {
      const c = img.cloneNode();
      c.className = 'alimg'; c.title = info.name || info.icao;
      el.textContent = ''; el.appendChild(c);
    };
    const hit = logos.get(k);
    if (hit) { put(hit); return; }                 // già in cache: nessun passaggio dal badge
    el.appendChild(badge(info));
    loadLogo(info.iata, w, h).then(img => { if (img && el.isConnected && el.dataset.k === k) put(img); });
  }

  window.SkyAirlines = { fromCallsign, render, badge };
})();
