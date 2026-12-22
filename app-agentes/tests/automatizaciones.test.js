const test = require('node:test');
const assert = require('node:assert');
const { crear } = require('./helpers/supabase-falso.js');

let A, sb, meta, sigue;

function preparar() {
  process.env.SUPABASE_URL = 'https://abc.supabase.co'; process.env.SUPABASE_SERVICE_KEY = 'k';
  process.env.DB_AUTOMATIZACIONES = 'supabase';
  process.env.META_PAGE_TOKEN = 'TOKEN';
  process.env.PANEL_URL = 'https://panel.ejemplo.com';
  sb = crear(); meta = []; sigue = false;
  global.fetch = async (u, o = {}) => {
    if (String(u).includes('supabase.co')) return sb.fetch(u, o);
    meta.push({ url: String(u), cuerpo: o.body ? JSON.parse(o.body) : null });
    const json = String(u).includes('is_user_follow_business') ? { is_user_follow_business: sigue } : { message_id: 'mid.' + meta.length, recipient_id: 'IGSID1', id: 'r1' };
    return { ok: true, status: 200, text: async () => JSON.stringify(json) };
  };
  for (const m of ['../db.js', '../automatizaciones-datos.js', '../automatizaciones.js']) delete require.cache[require.resolve(m)];
  A = require('../automatizaciones.js');
}
const base = {
  nombre: 'Plantillas', activa: true, disparador: 'comentario', publicacion: { id: 'P1' }, palabras: 'Plantillas, gato',
  apertura: { activa: true, texto: 'Hola', boton: 'Obtener plantilla' }, seguir: { activa: true, texto: 'Sígueme', boton: 'Ya te sigo' },
  enlace: { texto: 'Aquí está', boton: 'Las plantillas', url: 'https://hacedores.com/p' }, seguimiento: { activa: true, texto: 'No olvides el link', horas: 1 },
};
const comentario = (extra = {}) => ({ id: 'C1', texto: 'quiero PLANTILLAS!', de: 'U1', usuario: 'ana', media: 'P1', cuenta: 'YO', ...extra });
const mensajes = () => meta.filter(m => m.url.includes('me/messages')).map(m => m.cuerpo);
const botones = c => c.message.attachment.payload.buttons;
const postback = () => botones(mensajes().at(-1))[0].payload;

test('un comentario con la palabra clave manda el mensaje de apertura en privado, una sola vez', async () => {
  preparar(); await A.guardar(base);
  await A.alComentar(comentario());
  await A.alComentar(comentario());   // Meta repite el aviso
  assert.strictEqual(mensajes().length, 1);
  assert.deepStrictEqual(mensajes()[0].recipient, { comment_id: 'C1' });
  assert.strictEqual(botones(mensajes()[0])[0].title, 'Obtener plantilla');
});

test('no reacciona a otra publicación, otra palabra, comentarios propios ni automatizaciones apagadas', async () => {
  preparar(); const { id } = await A.guardar(base);
  await A.alComentar(comentario({ id: 'C2', media: 'OTRA' }));
  await A.alComentar(comentario({ id: 'C3', texto: 'qué bonito' }));
  await A.alComentar(comentario({ id: 'C4', de: 'YO' }));
  await A.activar(id, false);
  await A.alComentar(comentario({ id: 'C5' }));
  assert.strictEqual(mensajes().length, 0);
});

test('solo entrega el link cuando la persona sigue la cuenta', async () => {
  preparar(); await A.guardar(base);
  await A.alComentar(comentario());
  await A.alTocarBoton({ de: 'IGSID1', payload: postback() });
  assert.strictEqual(mensajes().at(-1).message.attachment.payload.text, 'Sígueme');
  sigue = true;
  await A.alTocarBoton({ de: 'IGSID1', payload: postback() });
  const b = botones(mensajes().at(-1))[0];
  assert.strictEqual(b.type, 'web_url');
  assert.match(b.url, /^https:\/\/panel\.ejemplo\.com\/api\/ir\?e=/);
  const [fila] = await A.listar();
  assert.deepStrictEqual([fila.envios, fila.clics, fila.ctr], [1, 0, 0]);
});

test('el clic cuenta y redirige al link guardado; sin clic sale un solo recordatorio', async () => {
  preparar(); await A.guardar({ ...base, seguir: { activa: false } });
  await A.alComentar(comentario());
  await A.alTocarBoton({ de: 'IGSID1', payload: postback() });
  const antes = mensajes().length;
  await A.procesarSeguimientos(Date.now() + 2 * 3600000);
  await A.procesarSeguimientos(Date.now() + 3 * 3600000);
  assert.strictEqual(mensajes().length, antes + 1);
  const e = new URL(botones(mensajes()[antes - 1])[0].url).searchParams.get('e');
  assert.strictEqual(await A.registrarClic(e), 'https://hacedores.com/p');
  assert.strictEqual(await A.registrarClic('no-existe'), '');
  assert.strictEqual((await A.listar())[0].ctr, 100);
});

test('no deja activar una automatización incompleta', async () => {
  preparar();
  const r = await A.guardar({ ...base, enlace: { texto: 'x', boton: 'y', url: 'javascript:alert(1)' } });
  assert.strictEqual(r.ok, false);
});

test('el aviso firmado de Meta con un comentario llega hasta el mensaje privado', async () => {
  preparar(); await A.guardar(base);
  process.env.META_APP_SECRET = 'secreto';
  delete require.cache[require.resolve('../meta-mensajes.js')];
  const M = require('../meta-mensajes.js');
  const cuerpo = Buffer.from(JSON.stringify({ object: 'instagram', entry: [{ id: 'YO', changes: [{ field: 'comments', value: { id: 'C9', text: 'plantillas', from: { id: 'U9', username: 'ana' }, media: { id: 'P1' } } }] }] }));
  const firma = 'sha256=' + require('crypto').createHmac('sha256', 'secreto').update(cuerpo).digest('hex');
  const req = Object.assign(require('stream').Readable.from([cuerpo]), { method: 'POST', headers: { 'x-hub-signature-256': firma, host: 'panel.ejemplo.com' } });
  let estado; const res = { writeHead: c => { estado = c; }, end: () => {} };
  await M.manejarMeta(req, res, new URL('http://x/api/meta'));
  assert.strictEqual(estado, 200);
  assert.deepStrictEqual(mensajes()[0].recipient, { comment_id: 'C9' });
});
