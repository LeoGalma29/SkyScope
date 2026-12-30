// Squawk - profilo del volo, filtri salvati, esportazione, diario, giorno e notte
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const trackOf = async hex => hex ? planes.get(hex)?.track?.path || (await window.api.flightTrack(hex))?.path || null : null;

  // ---- filtri ----
  let saved = store.get('filters', {});
  const read = () => ({ type:$('flType').value.trim().toUpperCase(), air:$('flAir').value.trim().toUpperCase(), reg:$('flReg').value.trim().toUpperCase(), alt:+$('flAlt').value || 0, heli:$('flHeli').checked });
  const fill = f => { $('flType').value = f.type || ''; $('flAir').value = f.air || ''; $('flReg').value = f.reg || ''; $('flAlt').value = f.alt || ''; $('flHeli').checked = !!f.heli; sync(); };
  const options = () => { $('flSaved').innerHTML = `<option value="">${tx('Scegli un filtro', 'Choose a filter')}</option>` + Object.keys(saved).map(n => `<option>${esc(n)}</option>`).join(''); };
  const base = matches;
  // "I-" è un prefisso di nazione; una registrazione intera vale con o senza trattino; più voci separate da virgola
  const bare = v => v.replace(/-/g, '');
  const regOk = (p, list) => { const r = (p.reg || '').toUpperCase(); return list.split(/[,\s]+/).filter(Boolean).some(w => r.startsWith(w) || bare(r) === bare(w)); };
  // operatore: sigla ICAO del volo, nome della compagnia oppure operatore registrato nel database
  const opOk = (p, q) => { const cs = (p.s[1] || '').trim(); return cs.startsWith(q) || [airlineOf(cs)?.name, p.op].some(n => (n || '').toUpperCase().includes(q)); };
  matches = p => {
    if (!base(p)) return false;
    const f = read(), s = p.s;
    return s[0] === selected || ((!f.type || (p.type || types[s[0]] || '').startsWith(f.type)) && (!f.air || opOk(p, f.air)) && (!f.reg || regOk(p, f.reg)) && (!f.alt || (s[7] || 0) * 3.281 >= f.alt) && (!f.heli || kindFor(p) === 'heli'));
  };
  for (const id of ['flType', 'flAir', 'flReg', 'flAlt', 'flHeli']) $(id).addEventListener('input', sync);
  $('flSaved').onchange = () => { const n = $('flSaved').value; if (n) { $('flName').value = n; fill(saved[n]); } };
  $('flSave').onclick = () => { const n = $('flName').value.trim(); if (n) { saved[n] = read(); store.set('filters', saved); options(); $('flSaved').value = n; } };
  $('flDel').onclick = () => { delete saved[$('flSaved').value]; store.set('filters', saved); options(); };
  $('flClear').onclick = () => { fill({}); $('flSaved').value = ''; };
  options();
  document.addEventListener('squawk:lang', options);

  // ---- esportazione ----
  const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const iso = t => new Date(t * 1000).toISOString();
  async function exportTrack(kind) {
    const hex = selected, path = await trackOf(hex);
    $('xMsg').textContent = path ? '' : tx('Seleziona un volo con una traccia disponibile.', 'Select a flight with an available track.');
    if (!path) return;
    const name = (planes.get(hex)?.s[1] || '').trim() || hex;
    const out = kind === 'csv' ? 'time,lat,lon,alt_m,ground\n' + path.map(p => [iso(p[0]), p[1], p[2], p[3] ?? '', p[4]].join()).join('\n')
      : kind === 'gpx' ? `<?xml version="1.0"?><gpx version="1.1" creator="Squawk" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(name)}</name><trkseg>${path.map(p => `<trkpt lat="${p[1]}" lon="${p[2]}"><ele>${p[3] || 0}</ele><time>${iso(p[0])}</time></trkpt>`).join('')}</trkseg></trk></gpx>`
      : `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>${esc(name)}</name><LineString><altitudeMode>absolute</altitudeMode><coordinates>${path.map(p => `${p[2]},${p[1]},${p[3] || 0}`).join(' ')}</coordinates></LineString></Placemark></kml>`;
    download(`${name}.${kind}`, out);
  }
  for (const k of ['Kml', 'Gpx', 'Csv']) $('x' + k).onclick = () => exportTrack(k.toLowerCase());
  $('xList').onclick = () => download('aerei.csv', 'hex,callsign,lat,lon,alt_m,speed_ms,track\n' + [...planes.values()].filter(p => p.shown).map(p => [0,1,6,5,7,9,10].map(i => String(p.s[i] ?? '').trim()).join()).join('\n'));
  $('xShot').onclick = async () => {
    // via i pannelli: nella foto restano solo mappa, aerei e attribuzione delle fonti
    document.body.classList.add('shot');
    await new Promise(r => setTimeout(r, 200));
    const b = $('mapwrap').getBoundingClientRect();
    try { await window.api.screenshot({ x:Math.round(b.x), y:Math.round(b.y), width:Math.round(b.width), height:Math.round(b.height) }); }
    finally { document.body.classList.remove('shot'); }
  };

  // ---- diario ----
  let log = store.get('diary', []);
  const diary = () => {
    const count = {}; log.forEach(e => e.type && (count[e.type] = (count[e.type] || 0) + 1));
    const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    $('dStats').textContent = `${tx('Avvistamenti', 'Sightings')}: ${log.length} · ${tx('aerei diversi', 'unique aircraft')}: ${new Set(log.map(e => e.hex)).size}${top ? ` · ${tx('tipo più visto', 'top type')}: ${top[0]}` : ''}`;
    $('dList').innerHTML = log.slice(-20).reverse().map(e => `<div class="slip">${/^https:/.test(e.photo) ? `<img src="${esc(e.photo)}" alt="">` : ''}<span class="s-w"><b>${esc(e.reg || e.cs || e.hex)}</b><small>${esc([e.type, e.cs, new Date(e.at).toLocaleDateString(LOCALE())].filter(Boolean).join(' · '))}</small></span></div>`).join('');
  };
  $('dAdd').onclick = async () => {
    const hex = selected, p = planes.get(hex); if (!p) { $('dStats').textContent = t('diaryNone'); return; }
    const photo = $('photo')?.src || '';
    const a = (await window.api.nearby({ lat:p.s[6], lon:p.s[5], radius:10 }))?.find(x => x.hex === hex);
    log.push({ hex, cs:(p.s[1] || '').trim(), reg:a?.reg || p.reg || '', type:a?.type || p.type || types[hex] || '', photo, at:Date.now() });
    store.set('diary', log); diary();
    document.dispatchEvent(new CustomEvent('squawk:diary'));
  };
  $('dCsv').onclick = () => download('diario.csv', 'data,hex,matricola,volo,tipo\n' + log.map(e => [new Date(e.at).toISOString(), e.hex, e.reg, e.cs, e.type].join()).join('\n'));
  diary();
  document.addEventListener('squawk:lang', diary);

  // ---- giorno e notte ----
  map.createPane('night').style.zIndex = 360;
  const night = L.polygon([], { pane:'night', stroke:false, fillColor:'#000018', fillOpacity:.38, interactive:false });
  function shade() {
    if (!$('nOn').checked) { night.remove(); return; }
    const now = new Date(), R = Math.PI / 180, day = (now - Date.UTC(now.getUTCFullYear(), 0, 0)) / 864e5;
    const dec = -23.44 * Math.cos(R * 360 / 365 * (day + 10)) || .01;
    const sun = (12 - now.getUTCHours() - now.getUTCMinutes() / 60) * 15, pole = dec > 0 ? -90 : 90, pts = [];
    for (let lon = -540; lon <= 540; lon += 3) pts.push([Math.atan(-Math.cos((lon - sun) * R) / Math.tan(dec * R)) / R, lon]);
    night.setLatLngs([...pts, [pole, 540], [pole, -540]]).addTo(map);
  }
  $('nOn').checked = store.get('night', false);
  $('nOn').onchange = () => { store.set('night', $('nOn').checked); shade(); };
  setInterval(shade, 60000); shade();

  // ---- profilo del volo, nella scheda ----
  const prof = $('prof');
  let shown;
  async function profile() {
    const hex = selected, path = await trackOf(hex);
    if (hex !== selected) return;
    if (!path || path.length < 3) { prof.innerHTML = ''; return; }
    const t0 = path[0][0], span = path.at(-1)[0] - t0 || 1;
    const spd = []; let j = 0;
    path.forEach((p, i) => { while (j < i - 1 && p[0] - path[j + 1][0] >= 60) j++; const q = path[j], dt = p[0] - q[0];
      if (dt >= 20) spd.push([p[0], map.distance([p[1], p[2]], [q[1], q[2]]) / dt]); });
    const maxA = Math.max(1, ...path.map(p => p[3] || 0)), maxS = Math.max(1, ...spd.map(s => s[1]));
    // area sotto la quota, tratto colorato come sulla mappa; tratteggio = velocità
    const x = v => ((v - t0) / span * 340).toFixed(1), y = (v, m) => (92 - v / m * 84).toFixed(1);
    const line = path.slice(1).map((p, i) => { const q = path[i];
      return `<line x1="${x(q[0])}" y1="${y(q[3] || 0, maxA)}" x2="${x(p[0])}" y2="${y(p[3] || 0, maxA)}" stroke="${altColor(p[3] || 0, false, 'deep')}"/>`; }).join('');
    const area = `M0 94 L${path.map(p => x(p[0]) + ' ' + y(p[3] || 0, maxA)).join(' L')} L340 94Z`, clock = v => new Date(v * 1000).toLocaleTimeString(LOCALE(), { hour:'2-digit', minute:'2-digit' });
    prof.innerHTML = `<h3>${tx('Profilo del volo', 'Flight profile')}</h3><svg class="chart" viewBox="0 0 340 96" role="img" aria-label="${tx('Quota e velocità dal decollo', 'Altitude and speed since takeoff')}"><path class="area" d="${area}"/><g class="alt">${line}</g><polyline class="spd" points="${spd.map(s => x(s[0]) + ',' + y(s[1], maxS)).join(' ')}"/></svg>
      <div class="axis"><span>${clock(t0)}</span><span>${clock(path.at(-1)[0])}</span></div>
      <div class="keys"><span><i class="k-alt"></i>${tx('Quota, max', 'Altitude, max')} ${esc(U.alt(maxA))}</span><span><i class="k-spd"></i>${tx('Velocità stimata, max', 'Estimated speed, max')} ${esc(U.spd(maxS))}</span></div>`;
  }
  setInterval(() => { if (selected !== shown) { shown = selected; prof.innerHTML = ''; profile(); } }, 1000);
  setInterval(profile, 30000);
})();
