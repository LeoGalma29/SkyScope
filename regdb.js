// Squawk - registrazioni e tipi da un database locale (tar1090-db, dati Mictronics)
// Si scarica una volta, si rinnova ogni settimana; la ricerca poi non usa la rete.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const URL_DB = 'https://raw.githubusercontent.com/wiedehopf/tar1090-db/csv/aircraft.csv.gz';
const WEEK = 7 * 86400000;

// Il testo resta in un unico Buffer; l'indice tiene solo dove comincia ogni riga "HEX;registrazione;tipo;..."
function parse(gz) {
  const text = zlib.gunzipSync(gz), index = new Map();
  for (let i = 0, end; i < text.length; i = end + 1) {
    end = text.indexOf(10, i); if (end < 0) end = text.length;
    if (text[i + 6] === 59) index.set(parseInt(text.toString('latin1', i, i + 6), 16), i);   // 59 = ';'
  }
  return { size: index.size, get(hex) {
    const i = index.get(parseInt(hex, 16)); if (i === undefined) return null;
    const end = text.indexOf(10, i), [, reg = '', type = '', , , , op = ''] = text.toString('utf8', i, end < 0 ? text.length : end).split(';');
    return reg || type ? [reg, type, op.trim()] : null;
  } };
}

module.exports = function regDb(dir, fetch) {
  const file = path.join(dir, 'aircraft.csv.gz');
  let loading = null, retryAt = 0;
  async function download() {
    const r = await fetch(URL_DB);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const gz = Buffer.from(await r.arrayBuffer()), map = parse(gz);
    if (map.size < 100000) throw new Error('database incompleto');
    fs.writeFileSync(file, gz);
    return map;
  }
  async function load() {
    let map = null, age = Infinity;
    try { age = Date.now() - fs.statSync(file).mtimeMs; map = parse(fs.readFileSync(file)); } catch { /* mai scaricato o rovinato */ }
    if (!map || age > WEEK) {
      try { map = await download(); } catch (e) { console.warn('Database aerei:', e.message); }   // resta la copia vecchia
    }
    return map;
  }
  // risponde { hex: [registrazione, tipo] }; null = database non disponibile, si riprova più tardi
  return async function lookup(hexes) {
    if (!loading) {
      if (Date.now() < retryAt) return null;
      loading = load();
    }
    const map = await loading;
    if (!map) { loading = null; retryAt = Date.now() + 600000; return null; }
    const out = {};
    for (const h of hexes) { const v = map.get(h); if (v) out[h] = v; }
    return out;
  };
};
