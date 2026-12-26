// SkyScope - profilo del volo, filtri salvati, esportazione, diario, giorno e notte
(() => {
  const tx = (it, en) => LANG === 'it' ? it : en;
  const add = (title, html) => { const s = document.createElement('div'); s.className = 'drw-sec'; s.innerHTML = `<h4>${title}</h4>${html}`; document.querySelector('.drw-body').append(s); };
  const inp = (id, ph) => `<input id="${id}" type="text" placeholder="${ph}" style="margin-bottom:8px">`;
  const btn = (id, label) => `<button class="btn sm" id="${id}" style="margin:0 6px 6px 0">${label}</button>`;
  const trackOf = async hex => hex ? planes.get(hex)?.track?.path || (await window.api.flightTrack(hex))?.path || null : null;

  // ---- filtri ----
  add(tx('Filtri', 'Filters'), `<select id="flSaved" style="margin-bottom:8px"></select>${inp('flType', tx('Tipo ICAO, es. A388', 'ICAO type, e.g. A388'))}${inp('flAir', tx('Sigla compagnia, es. RYR', 'Airline code, e.g. RYR'))}${inp('flAlt', tx('Sopra la quota (piedi)', 'Above altitude (feet)'))}
    <label class="tg"><input type="checkbox" id="flHeli"> <span>${tx('Solo elicotteri', 'Helicopters only')}</span></label>${inp('flName', tx('Nome del filtro', 'Filter name'))}${btn('flSave', tx('Salva', 'Save'))}${btn('flDel', tx('Elimina', 'Delete'))}${btn('flClear', tx('Azzera', 'Clear'))}
    <div class="note">${tx('Il tipo viene riconosciuto gradualmente: con quel filtro gli aerei compaiono poco alla volta.', 'Types are resolved gradually, so aircraft appear a few at a time with that filter.')}</div>`);
  let saved = store.get('filters', {});
  const read = () => ({ type:$('flType').value.trim().toUpperCase(), air:$('flAir').value.trim().toUpperCase(), alt:+$('flAlt').value || 0, heli:$('flHeli').checked });
  const fill = f => { $('flType').value = f.type || ''; $('flAir').value = f.air || ''; $('flAlt').value = f.alt || ''; $('flHeli').checked = !!f.heli; sync(); };
  const options = () => { $('flSaved').innerHTML = `<option value="">${tx('Filtri salvati', 'Saved filters')}</option>` + Object.keys(saved).map(n => `<option>${esc(n)}</option>`).join(''); };
  const base = matches;
  matches = p => {
    if (!base(p)) return false;
    const f = read(), s = p.s;
    return s[0] === selected || ((!f.type || (types[s[0]] || '').startsWith(f.type)) && (!f.air || (s[1] || '').startsWith(f.air)) && (!f.alt || (s[7] || 0) * 3.281 >= f.alt) && (!f.heli || kindFor(p) === 'heli'));
  };
  for (const id of ['flType', 'flAir', 'flAlt', 'flHeli']) $(id).addEventListener('input', sync);
  $('flSaved').onchange = () => { const n = $('flSaved').value; if (n) { $('flName').value = n; fill(saved[n]); } };
  $('flSave').onclick = () => { const n = $('flName').value.trim(); if (n) { saved[n] = read(); store.set('filters', saved); options(); $('flSaved').value = n; } };
  $('flDel').onclick = () => { delete saved[$('flSaved').value]; store.set('filters', saved); options(); };
  $('flClear').onclick = () => { fill({}); $('flSaved').value = ''; };
  options();

  // ---- esportazione ----
  add(tx('Esporta', 'Export'), `<div class="note">${tx('Traccia del volo selezionato', 'Selected flight track')}</div>${btn('xKml', 'KML')}${btn('xGpx', 'GPX')}${btn('xCsv', 'CSV')}<br>${btn('xList', tx('Elenco aerei (CSV)', 'Aircraft list (CSV)'))}${btn('xShot', tx('Foto della mappa', 'Map screenshot'))}<div class="note" id="xMsg"></div>`);
  const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const iso = t => new Date(t * 1000).toISOString();
  async function exportTrack(kind) {
    const hex = selected, path = await trackOf(hex);
    $('xMsg').textContent = path ? '' : tx('Seleziona un volo con una traccia disponibile.', 'Select a flight with an available track.');
    if (!path) return;
    const name = (planes.get(hex)?.s[1] || '').trim() || hex;
    const out = kind === 'csv' ? 'time,lat,lon,alt_m,ground\n' + path.map(p => [iso(p[0]), p[1], p[2], p[3] ?? '', p[4]].join()).join('\n')
      : kind === 'gpx' ? `<?xml version="1.0"?><gpx version="1.1" creator="SkyScope" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(name)}</name><trkseg>${path.map(p => `<trkpt lat="${p[1]}" lon="${p[2]}"><ele>${p[3] || 0}</ele><time>${iso(p[0])}</time></trkpt>`).join('')}</trkseg></trk></gpx>`
      : `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>${esc(name)}</name><LineString><altitudeMode>absolute</altitudeMode><coordinates>${path.map(p => `${p[2]},${p[1]},${p[3] || 0}`).join(' ')}</coordinates></LineString></Placemark></kml>`;
    download(`${name}.${kind}`, out);
  }
  for (const k of ['Kml', 'Gpx', 'Csv']) $('x' + k).onclick = () => exportTrack(k.toLowerCase());
  $('xList').onclick = () => download('aerei.csv', 'hex,callsign,lat,lon,alt_m,speed_ms,track\n' + [...planes.values()].filter(p => p.shown).map(p => [0,1,6,5,7,9,10].map(i => String(p.s[i] ?? '').trim()).join()).join('\n'));
  $('xShot').onclick = async () => {
    document.querySelector('#drawer header button').click();
    await new Promise(r => setTimeout(r, 400));
    const b = $('mapwrap').getBoundingClientRect();
    await window.api.screenshot({ x:Math.round(b.x), y:Math.round(b.y), width:Math.round(b.width), height:Math.round(b.height) });
  };

  // ---- diario ----
  add(tx('Diario avvistamenti', 'Sighting log'), `${btn('dAdd', tx('Segna l’aereo selezionato', 'Log selected aircraft'))}${btn('dCsv', 'CSV')}<div class="note" id="dStats"></div><div id="dList"></div>`);
  let log = store.get('diary', []);
  const diary = () => {
    const count = {}; log.forEach(e => e.type && (count[e.type] = (count[e.type] || 0) + 1));
    const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    $('dStats').textContent = `${tx('Avvistamenti', 'Sightings')}: ${log.length} · ${tx('aerei diversi', 'unique aircraft')}: ${new Set(log.map(e => e.hex)).size}${top ? ` · ${tx('tipo più visto', 'top type')}: ${top[0]}` : ''}`;
    $('dList').innerHTML = log.slice(-20).reverse().map(e => `<div class="arow">${/^https:/.test(e.photo) ? `<img src="${esc(e.photo)}" width="64" alt="">` : ''}<div class="wh"><b>${esc(e.reg || e.cs || e.hex)}</b><span class="cy">${esc([e.type, e.cs, new Date(e.at).toLocaleDateString(LOCALE())].filter(Boolean).join(' · '))}</span></div></div>`).join('');
  };
  $('dAdd').onclick = async () => {
    const hex = selected, p = planes.get(hex); if (!p) return;
    const photo = $('photo')?.src || '';
    const a = (await window.api.nearby({ lat:p.s[6], lon:p.s[5], radius:10 }))?.find(x => x.hex === hex);
    log.push({ hex, cs:(p.s[1] || '').trim(), reg:a?.reg || '', type:a?.type || types[hex] || '', photo, at:Date.now() });
    store.set('diary', log); diary();
  };
  $('dCsv').onclick = () => download('diario.csv', 'data,hex,matricola,volo,tipo\n' + log.map(e => [new Date(e.at).toISOString(), e.hex, e.reg, e.cs, e.type].join()).join('\n'));
  diary();

  // ---- giorno e notte ----
  add(tx('Giorno e notte', 'Day and night'), `<label class="tg"><input type="checkbox" id="nOn"> <span>${tx('Ombra della notte', 'Night shadow')}</span></label>`);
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
  const prof = document.createElement('div'); $('info').after(prof);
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
    const x = t => ((t - t0) / span * 300).toFixed(1), y = (v, m) => (80 - v / m * 76).toFixed(1);
    const alt = path.slice(1).map((p, i) => { const q = path[i], vr = ((p[3] || 0) - (q[3] || 0)) / Math.max(1, p[0] - q[0]);
      return `<line x1="${x(q[0])}" y1="${y(q[3] || 0, maxA)}" x2="${x(p[0])}" y2="${y(p[3] || 0, maxA)}" stroke="${vr > 1.5 ? '#2ee6a6' : vr < -1.5 ? '#ffb454' : '#38bdf8'}" stroke-width="2"/>`; }).join('');
    prof.innerHTML = `<h3>${tx('Profilo del volo', 'Flight profile')}</h3><svg viewBox="0 0 300 82" width="100%">${alt}<polyline fill="none" stroke="#93a6c8" stroke-dasharray="3 2" points="${spd.map(s => x(s[0]) + ',' + y(s[1], maxS)).join(' ')}"/></svg>
      <div class="note"><b style="color:#2ee6a6">${tx('Salita', 'Climb')}</b> <b style="color:#38bdf8">${tx('Crociera', 'Cruise')}</b> <b style="color:#ffb454">${tx('Discesa', 'Descent')}</b><br>${tx('Quota max', 'Max altitude')} ${esc(U.alt(maxA))}. ${tx('Tratteggio: velocità al suolo stimata, max', 'Dashed: estimated ground speed, max')} ${esc(U.spd(maxS))}.</div>`;
  }
  setInterval(() => { if (selected !== shown) { shown = selected; prof.innerHTML = ''; profile(); } }, 1000);
  setInterval(profile, 30000);
})();
