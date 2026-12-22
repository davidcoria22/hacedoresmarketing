// Dónde se guardan las automatizaciones y sus envíos: Supabase (DB_AUTOMATIZACIONES=supabase) o dos pestañas de la hoja de Google.
// Cada registro es { id, datos } y "datos" es un objeto libre.
const db = require('./db.js');
const ayudas = () => require('./server.js').ayudas;
const TABLAS = { automatizaciones: { tabla: 'automatizaciones', pestana: 'Automatizaciones' }, envios: { tabla: 'auto_envios', pestana: 'AutoEnvios' } };

const base = h => 'https://sheets.googleapis.com/v4/spreadsheets/' + h.SHEET_ID;
const cab = token => ({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' });
const rango = (h, p, a) => base(h) + '/values/' + encodeURIComponent(p + '!' + a);

async function filasHoja(pestana) {
  const h = ayudas(), token = await h.tokenGoogle('spreadsheets');
  const r = await h.petición('GET', rango(h, pestana, 'A2:C20000'), null, cab(token));
  if (r.status === 400) return { h, token, filas: null };   // la pestaña aún no existe
  if (r.status !== 200) throw new Error('Google Sheets respondió ' + r.status);
  return { h, token, filas: JSON.parse(r.body).values || [] };
}
const leer = f => { try { return { id: f[0], datos: JSON.parse(f[1]) }; } catch { return null; } };

async function todos(cual) {
  const { tabla, pestana } = TABLAS[cual];
  if (db.usa('automatizaciones')) return (await db.select(tabla)).map(f => ({ id: f.id, datos: f.datos }));
  return ((await filasHoja(pestana)).filas || []).map(leer).filter(Boolean);
}

// Guarda un registro. Con soloNuevo devuelve false si el id ya existía (así un aviso repetido de Meta no manda dos mensajes).
async function guardar(cual, id, datos, { soloNuevo = false } = {}) {
  const { tabla, pestana } = TABLAS[cual];
  const actualizado = new Date().toISOString();
  if (db.usa('automatizaciones')) {
    const fila = [{ id, datos, actualizado }];
    if (soloNuevo) return (await db.insert(tabla, fila, { ignorarDuplicados: true, conflicto: 'id' })).length > 0;
    await db.upsert(tabla, fila, 'id'); return true;
  }
  let { h, token, filas } = await filasHoja(pestana);
  if (filas === null) {
    const c = await h.petición('POST', base(h) + ':batchUpdate', JSON.stringify({ requests: [{ addSheet: { properties: { title: pestana } } }] }), cab(token));
    if (c.status !== 200 && !/already exists/i.test(c.body)) throw new Error('No se pudo crear la pestaña (' + c.status + ')');
    await h.petición('PUT', rango(h, pestana, 'A1:C1') + '?valueInputOption=RAW', JSON.stringify({ values: [['id', 'datos', 'actualizado']] }), cab(token));
    filas = [];
  }
  const i = filas.findIndex(f => f[0] === id);
  if (i >= 0 && soloNuevo) return false;
  const valores = JSON.stringify({ values: [[id, JSON.stringify(datos), actualizado]] });
  const r = i >= 0
    ? await h.petición('PUT', rango(h, pestana, 'A' + (i + 2) + ':C' + (i + 2)) + '?valueInputOption=RAW', valores, cab(token))
    : await h.petición('POST', rango(h, pestana, 'A:C') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', valores, cab(token));
  if (r.status !== 200) throw new Error('Google Sheets respondió ' + r.status);
  return true;
}

module.exports = { todos, guardar };
