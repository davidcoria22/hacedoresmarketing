// Respuestas automáticas de Instagram (como las automatizaciones de ManyChat):
// comentario / mensaje / mención en historia → mensaje de apertura → pedir que te sigan → link → recordatorio si no hace clic.
const crypto = require('crypto');
const datos = require('./automatizaciones-datos.js');

const GRAPH = 'https://graph.facebook.com/v21.0/';
const DISPARADORES = ['comentario', 'mensaje', 'historia', 'predeterminada'];
const token = () => String(process.env.META_PAGE_TOKEN || process.env.FACEBOOK_PAGE_TOKEN || '').replace(/\s+/g, '').replace(/^["']+|["']+$/g, '');
const panelUrl = () => String(process.env.PANEL_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : '')).replace(/\/+$/, '');

async function meta(ruta, cuerpo) {
  const r = await fetch(GRAPH + ruta + (ruta.includes('?') ? '&' : '?') + 'access_token=' + encodeURIComponent(token()), cuerpo
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(15000) }
    : { signal: AbortSignal.timeout(8000) });
  const t = await r.text();
  if (!r.ok) { let m = t; try { m = JSON.parse(t).error.message; } catch { /* texto plano */ } throw new Error('Instagram: ' + String(m).slice(0, 200)); }
  return JSON.parse(t || '{}');
}
const conBoton = (text, boton) => ({ attachment: { type: 'template', payload: { template_type: 'button', text, buttons: [boton] } } });
const enviar = (recipient, message) => meta('me/messages', { recipient, message });

// ---------- configuración ----------
const limpiar = (t, max) => String(t ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const plano = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim();
const listaPalabras = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map(p => limpiar(p, 60)).filter(p => plano(p)))].slice(0, 20);

function normalizar(e) {
  const a = e.apertura || {}, s = e.seguir || {}, l = e.enlace || {}, g = e.seguimiento || {}, p = e.publicacion || null;
  return {
    nombre: limpiar(e.nombre, 80),
    activa: !!e.activa,
    eliminada: !!e.eliminada,
    disparador: DISPARADORES.includes(e.disparador) ? e.disparador : 'comentario',
    publicacion: p && p.id ? { id: String(p.id), imagen: limpiar(p.imagen, 1500), texto: limpiar(p.texto, 120) } : null,   // null = cualquier publicación o reel
    palabras: listaPalabras(e.palabras),   // vacía = cualquier comentario o mensaje
    respuestas: (Array.isArray(e.respuestas) ? e.respuestas : []).map(r => limpiar(r, 300)).filter(Boolean).slice(0, 5),
    apertura: { activa: !!a.activa, texto: limpiar(a.texto, 640), boton: limpiar(a.boton, 20) },
    seguir: { activa: !!s.activa, texto: limpiar(s.texto, 640), boton: limpiar(s.boton, 20) || 'Ya te sigo' },
    enlace: { texto: limpiar(l.texto, 640), boton: limpiar(l.boton, 20), url: limpiar(l.url, 1000) },
    seguimiento: { activa: !!g.activa, texto: limpiar(g.texto, 1000), horas: Math.min(23, Math.max(1, Math.round(Number(g.horas) || 1))) },
  };
}

// Qué falta para poder encenderla ('' = está completa)
function falta(a) {
  if (!a.nombre) return 'Ponle un nombre.';
  if (a.apertura.activa && (!a.apertura.texto || !a.apertura.boton)) return 'Completa el texto y el botón del mensaje de apertura.';
  if (a.seguir.activa && !a.seguir.texto) return 'Escribe el mensaje que pide que te sigan.';
  if (!a.enlace.texto) return 'Escribe el mensaje que lleva el enlace.';
  if (a.enlace.url || a.enlace.boton) {
    let u; try { u = new URL(a.enlace.url); } catch { return 'El enlace debe ser una dirección completa (https://…).'; }
    if (!['http:', 'https:'].includes(u.protocol)) return 'El enlace debe empezar con https://.';
    if (!a.enlace.boton) return 'Ponle texto al botón del enlace.';
  }
  if (a.seguimiento.activa && !a.seguimiento.texto) return 'Escribe el mensaje de recordatorio.';
  return '';
}

let cache = { t: 0, v: null };
async function configuradas() {
  if (cache.v && Date.now() - cache.t < 10000) return cache.v;
  cache = { t: Date.now(), v: (await datos.todos('automatizaciones')).map(f => ({ ...f.datos, id: f.id })) };
  return cache.v;
}
async function escribir(id, a) { await datos.guardar('automatizaciones', id, a); cache = { t: 0, v: null }; }

async function guardar(entrada) {
  const a = normalizar(entrada);
  if (!a.nombre) return { ok: false, error: 'Ponle un nombre.' };
  const id = String(entrada.id || '') || 'a' + crypto.randomBytes(6).toString('hex');
  if (a.activa && falta(a)) return { ok: false, error: falta(a) };
  await escribir(id, { ...a, modificada: new Date().toISOString() });
  return { ok: true, id };
}
async function cambiar(id, cambios) {
  const a = (await configuradas()).find(x => x.id === id);
  if (!a) return { ok: false, error: 'No encontré esa automatización.' };
  const { id: _, ...resto } = a;
  await escribir(id, { ...resto, ...cambios, modificada: new Date().toISOString() });
  return { ok: true };
}
async function activar(id, si) {
  const a = (await configuradas()).find(x => x.id === id);
  if (a && si && falta(a)) return { ok: false, error: falta(a) };
  return cambiar(id, { activa: !!si });
}
const eliminar = id => cambiar(id, { eliminada: true, activa: false });
const restaurar = id => cambiar(id, { eliminada: false });

// Lista para el panel, con sus métricas
async function listar() {
  const [lista, envios] = [await configuradas(), await datos.todos('envios')];
  return lista.map(a => {
    const suyos = envios.filter(e => e.datos.auto === a.id);
    const enviados = suyos.filter(e => e.datos.enviado).length, clics = suyos.filter(e => e.datos.clic).length;
    const error = suyos.filter(e => e.datos.error).map(e => e.datos).sort((x, y) => String(y.creado).localeCompare(String(x.creado)))[0];
    return { ...a, envios: enviados, clics, ctr: enviados ? Math.round(clics * 1000 / enviados) / 10 : 0, ultimoError: error ? error.error : '' };
  }).sort((x, y) => String(y.modificada).localeCompare(String(x.modificada)));
}

// ---------- el recorrido de cada persona ----------
const coincide = (a, texto) => { if (!a.palabras.length) return true; const t = ' ' + plano(texto) + ' '; return a.palabras.some(p => t.includes(' ' + plano(p) + ' ')); };
const activas = async tipo => (await configuradas()).filter(a => a.activa && !a.eliminada && a.disparador === tipo);
const envio = async id => (await datos.todos('envios')).find(e => e.id === id)?.datos;
const anotar = (id, e) => datos.guardar('envios', id, e);

// Manda el paso que toca. recipient: { comment_id } la primera vez desde un comentario; después { id }.
async function avanzar(a, id, e, recipient, paso) {
  const sigo = 'AUTO:' + id + ':';
  if (paso === 'apertura' && a.apertura.activa) return enviar(recipient, conBoton(a.apertura.texto, { type: 'postback', title: a.apertura.boton, payload: sigo + 'abrir' }));
  if (a.seguir.activa) {
    const pedirSeguir = () => enviar(recipient, conBoton(a.seguir.texto, { type: 'postback', title: a.seguir.boton, payload: sigo + 'sigo' }));
    if (recipient.comment_id) return pedirSeguir();   // Instagram solo deja revisar si te sigue después de que la persona responde
    let siguiendo = false;
    try { siguiendo = !!(await meta(encodeURIComponent(recipient.id) + '?fields=is_user_follow_business')).is_user_follow_business; }
    catch (err) { e.error = 'No se pudo revisar si te sigue. ' + err.message; console.error('automatizaciones:', e.error); }
    if (!siguiendo) return pedirSeguir();
  }
  const url = a.enlace.url && panelUrl() ? panelUrl() + '/api/ir?e=' + id : a.enlace.url;
  const r = await enviar(recipient, url ? conBoton(a.enlace.texto, { type: 'web_url', title: a.enlace.boton, url }) : { text: a.enlace.texto });
  e.entregado = new Date().toISOString();
  if (a.seguimiento.activa && !recipient.comment_id) e.recordar = Date.now() + a.seguimiento.horas * 3600000;
  return r;
}

// Primer contacto de una automatización con una persona (una sola vez por id)
async function iniciar(a, id, persona, recipient, extra = {}) {
  const e = { auto: a.id, persona, creado: new Date().toISOString(), ...extra };
  if (!(await datos.guardar('envios', id, e, { soloNuevo: true }))) return false;
  try { await avanzar(a, id, e, recipient, 'apertura'); e.enviado = true; }
  catch (err) { e.error = err.message; console.error('automatizaciones:', err.message); }
  await anotar(id, e);
  return true;
}
const idDe = (...partes) => crypto.createHash('sha256').update(partes.join('|')).digest('hex').slice(0, 24);

// comentario: { id, texto, de, usuario, media, cuenta }
async function alComentar(c) {
  if (!c.id || !c.de || c.de === c.cuenta) return;   // nunca se contesta a la propia cuenta
  const candidatas = (await activas('comentario')).filter(a => (!a.publicacion || a.publicacion.id === c.media) && coincide(a, c.texto));
  const a = candidatas.find(x => x.publicacion) || candidatas[0];   // gana la de esa publicación sobre la de "cualquiera"
  if (!a) return;
  const nuevo = await iniciar(a, idDe('c', c.id), c.de, { comment_id: c.id }, { usuario: c.usuario || '' });
  if (nuevo && a.respuestas.length) {
    try { await meta(encodeURIComponent(c.id) + '/replies', { message: a.respuestas[crypto.randomInt(a.respuestas.length)] }); }
    catch (err) { console.error('automatizaciones (respuesta pública):', err.message); }
  }
}

// mensaje directo: { id, de, texto, historia }. Devuelve true si alguna automatización lo atendió.
async function alEscribir(m) {
  if (!m.id || !m.de) return false;
  let a, clave;
  if (m.historia) a = (await activas('historia'))[0];
  else {
    a = (await activas('mensaje')).find(x => x.palabras.length && coincide(x, m.texto));
    if (!a) { a = (await activas('predeterminada'))[0]; if (a) clave = idDe('p', a.id, m.de, new Date().toISOString().slice(0, 10)); }   // una vez al día por persona
  }
  if (!a) return false;
  await iniciar(a, clave || idDe('m', m.id), m.de, { id: m.de });
  return true;
}

// La persona tocó un botón: payload = AUTO:<envío>:<paso>
async function alTocarBoton({ de, payload }) {
  const m = String(payload || '').match(/^AUTO:([0-9a-f]{24}):(abrir|sigo)$/);
  if (!m || !de) return false;
  const [, id] = m, e = await envio(id);
  if (!e) return true;
  const a = (await configuradas()).find(x => x.id === e.auto);
  if (!a || !a.activa || a.eliminada) return true;
  e.igsid = de; e.error = '';
  try { await avanzar(a, id, e, { id: de }, 'boton'); }
  catch (err) { e.error = err.message; console.error('automatizaciones:', err.message); }
  await anotar(id, e);
  return true;
}

// Clic en el botón del enlace: lo cuenta y devuelve la dirección guardada ('' si no existe)
async function registrarClic(id) {
  const e = /^[0-9a-f]{24}$/.test(String(id || '')) ? await envio(id) : null;
  const a = e && (await configuradas()).find(x => x.id === e.auto);
  if (!a || !a.enlace.url) return '';
  if (!e.clic) { e.clic = new Date().toISOString(); e.recordar = 0; await anotar(id, e); }
  return a.enlace.url;
}

// Recordatorios vencidos (los llama el mismo reloj externo que los envíos de WhatsApp)
async function procesarSeguimientos(ahora = Date.now()) {
  const vencidos = (await datos.todos('envios')).filter(f => f.datos.recordar && f.datos.recordar <= ahora && !f.datos.clic).slice(0, 20);
  let enviados = 0;
  for (const { id, datos: e } of vencidos) {
    const a = (await configuradas()).find(x => x.id === e.auto);
    e.recordar = 0; await anotar(id, e);   // se marca antes de mandar: si algo falla no se repite
    if (!a || !a.activa || a.eliminada || !a.seguimiento.activa) continue;
    try { await enviar({ id: e.igsid || e.persona }, { text: a.seguimiento.texto }); enviados++; }
    catch (err) { e.error = err.message; await anotar(id, e); }
  }
  return { enviados };
}

module.exports = { guardar, listar, activar, eliminar, restaurar, alComentar, alEscribir, alTocarBoton, registrarClic, procesarSeguimientos };
