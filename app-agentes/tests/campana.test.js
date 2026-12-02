const test = require('node:test');
const assert = require('node:assert');

const pedido = (id, items) => ({ id, date_created: '2026-11-18T10:00:00', date_created_gmt: '2026-11-18T16:00:00', total: '0', currency: 'MXN', status: 'processing', line_items: items });
const item = (name, total, quantity = 1) => ({ name, total: String(total), quantity });

function cargar({ pedidos = [], meta = {} } = {}) {
  process.env.WOO_CONSUMER_KEY = 'k'; process.env.WOO_CONSUMER_SECRET = 's';
  process.env.META_ADS_TOKEN = 't'; process.env.META_ADS_ACCOUNT_ID = '123';
  global.fetch = async url => {
    const u = String(url);
    const j = cuerpo => ({ ok: true, status: 200, json: async () => cuerpo });
    if (u.includes('/wp-json/wc/v3/orders')) return j(pedidos);
    for (const [ruta, cuerpo] of Object.entries(meta)) if (u.includes(ruta)) return j(cuerpo);
    return j({ data: [] });
  };
  for (const m of ['../woocommerce.js', '../meta-ads.js', '../campana.js']) delete require.cache[require.resolve(m)];
  return { W: require('../woocommerce.js'), C: require('../campana.js') };
}

test('ventasDe suma solo los productos de Viernes de Consejo Maker, de las dos sedes', async () => {
  const { W } = cargar({ pedidos: [
    pedido(3, [item('Viernes de Consejo Maker – Hacedores Interlomas 27 de noviembre', 980, 2), item('Camiseta', 300)]),
    pedido(2, [item('Curso de impresión 3D', 1500)]),
    pedido(1, [item('Viernes de Consejo Maker', 490)]),
  ] });
  const r = await W.ventasDe(/consejo maker/i);
  assert.strictEqual(r.cantidad, 3);
  assert.strictEqual(r.total, 980 + 490);
  assert.deepStrictEqual(r.ultimas.map(c => c.id), [3, 1]);
  assert.ok(!('cliente' in r.ultimas[0]) && !('billing' in r.ultimas[0]));
});

test('resumen de ventas sigue funcionando con la misma consulta compartida', async () => {
  const { W } = cargar({ pedidos: [pedido(1, [item('Algo', 10)])] });
  const r = await W.resumen();
  assert.strictEqual(r.configurado, true);
  assert.strictEqual(r.ultimas.length, 1);
});

test('embedDe solo acepta páginas de Instagram o Facebook', () => {
  const { C } = cargar();
  assert.strictEqual(C.embedDe('https://www.instagram.com/reel/ABC/?utm=1', '').embed, 'https://www.instagram.com/reel/ABC/embed/');
  assert.strictEqual(C.embedDe('https://malo.com/reel/ABC/', ''), null);
  assert.strictEqual(C.embedDe('javascript:alert(1)', ''), null);
  assert.match(C.embedDe('', '12345678').embed, /^https:\/\/www\.facebook\.com\/plugins\/video\.php/);
});

test('campana elige la de Consejo Maker, con su reel y sus visualizaciones', async () => {
  const { C } = cargar({ meta: {
    '/act_123/campaigns': { data: [{ id: '1', name: 'Curso 3D', effective_status: 'ACTIVE' }, { id: '2', name: 'Viernes de Consejo Maker', effective_status: 'ACTIVE', start_time: '2026-11-17' }] },
    '/2/insights': { data: [{ impressions: '5000', reach: '3200', spend: '150.5', clicks: '90', actions: [{ action_type: 'video_view', value: '1200' }, { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '7' }] }] },
    '/2/ads': { data: [{ name: 'Reel', effective_status: 'ACTIVE', creative: { instagram_permalink_url: 'https://www.instagram.com/reel/XYZ/', thumbnail_url: 'https://scontent.fbcdn.net/x.jpg' } }] },
  } });
  const c = await C.campana();
  assert.strictEqual(c.encontrada, true);
  assert.strictEqual(c.nombre, 'Viernes de Consejo Maker');
  assert.strictEqual(c.visualizaciones, 5000);
  assert.strictEqual(c.reproducciones, 1200);
  assert.strictEqual(c.mensajes, 7);
  assert.strictEqual(c.gasto, 150.5);
  assert.strictEqual(c.reel.embed, 'https://www.instagram.com/reel/XYZ/embed/');
});

test('muestra el anuncio que está activo ahora (el más reciente de la cuenta) con su reel', async () => {
  const cr = url => ({ instagram_permalink_url: url });
  const { C } = cargar({ meta: {
    '/act_123/ads': { data: [
      { id: 'a1', name: 'Viernes', effective_status: 'ACTIVE', created_time: '2026-11-17T10:00:00+0000', campaign_id: '1', campaign: { id: '1', name: 'Viernes de Consejo Maker', effective_status: 'ACTIVE', start_time: '2026-11-17T10:00:00+0000' }, creative: cr('https://www.instagram.com/reel/VIEJO/') },
      { id: 'a2', name: 'Taller', effective_status: 'ACTIVE', created_time: '2026-12-01T10:00:00+0000', campaign_id: '9', campaign: { id: '9', name: 'Taller de verano', effective_status: 'ACTIVE', start_time: '2026-12-01T10:00:00+0000' }, creative: cr('https://www.instagram.com/reel/NUEVO/') },
    ] },
    '/9/insights': { data: [{ impressions: '321', reach: '300', actions: [] }] },
  } });
  const c = await C.campana();
  assert.strictEqual(c.nombre, 'Taller de verano');
  assert.strictEqual(c.esViernes, false);
  assert.strictEqual(c.reel.embed, 'https://www.instagram.com/reel/NUEVO/embed/');
  assert.strictEqual(c.visualizaciones, 321);
});

test('si el anuncio no trae enlace de Instagram se usa la publicación de Facebook en la que salió', async () => {
  const { C } = cargar({ meta: { '/act_123/ads': { data: [
    { id: 'a2', name: 'Taller', effective_status: 'ACTIVE', created_time: '2026-12-01T10:00:00+0000', campaign_id: '9', campaign: { id: '9', name: 'Taller', effective_status: 'ACTIVE' }, creative: { effective_object_story_id: '11111_22222' } },
  ] } } });
  const c = await C.campana();
  assert.strictEqual(c.reel.red, 'facebook');
  assert.match(decodeURIComponent(c.reel.embed), /facebook\.com\/plugins\/post\.php.*href=https:\/\/www\.facebook\.com\/11111\/posts\/22222/);
});

test('muestra la campaña activa más reciente aunque no sea la de Consejo Maker', async () => {
  const { C } = cargar({ meta: { '/act_123/campaigns': { data: [
    { id: '1', name: 'Viernes de Consejo Maker', effective_status: 'PAUSED', start_time: '2026-11-17T10:00:00+0000' },
    { id: '2', name: 'Curso 3D', effective_status: 'ACTIVE', start_time: '2026-11-25T10:00:00+0000' },
    { id: '3', name: 'Taller de verano', effective_status: 'ACTIVE', start_time: '2026-12-01T10:00:00+0000' },
  ] } } });
  const c = await C.campana();
  assert.strictEqual(c.nombre, 'Taller de verano');
  assert.strictEqual(c.esViernes, false);
});

test('si hay una activa de Consejo Maker y otra de otro tema con el mismo inicio, gana la de Consejo Maker y se marca como Viernes', async () => {
  const { C } = cargar({ meta: { '/act_123/campaigns': { data: [
    { id: '1', name: 'Curso 3D', effective_status: 'ACTIVE', start_time: '2026-11-17T10:00:00+0000' },
    { id: '2', name: 'Viernes de Consejo Maker', effective_status: 'ACTIVE', start_time: '2026-11-17T10:00:00+0000' },
  ] } } });
  const c = await C.campana();
  assert.strictEqual(c.nombre, 'Viernes de Consejo Maker');
  assert.strictEqual(c.esViernes, true);
});

test('sin campañas activas muestra la última de Consejo Maker; si tampoco hay, lo dice sin fallar', async () => {
  let r = cargar({ meta: { '/act_123/campaigns': { data: [{ id: '1', name: 'Viernes de Consejo Maker', effective_status: 'PAUSED', start_time: '2026-11-17T10:00:00+0000' }, { id: '2', name: 'Curso 3D', effective_status: 'PAUSED', start_time: '2026-11-30T10:00:00+0000' }] } } });
  assert.strictEqual((await r.C.campana()).nombre, 'Viernes de Consejo Maker');
  r = cargar({ meta: { '/act_123/campaigns': { data: [{ id: '1', name: 'Curso 3D', effective_status: 'PAUSED' }] } } });
  assert.deepStrictEqual(await r.C.campana(), { encontrada: false, activas: [], total: 1 });
});

test('resumen: si WooCommerce falla, la campaña y los mensajes se siguen mostrando', async () => {
  const { C } = cargar({ pedidos: [] });
  delete process.env.WOO_CONSUMER_KEY;
  delete require.cache[require.resolve('../woocommerce.js')]; delete require.cache[require.resolve('../campana.js')];
  const r = await require('../campana.js').resumen();
  assert.match(r.compras.error, /WooCommerce/);
  assert.ok('campana' in r && 'mensajes' in r);
});

test('mensajesDelAnuncio cuenta solo lo que llegó del anuncio de Consejo Maker y no expone el número', async () => {
  const { crear } = require('./helpers/supabase-falso.js');
  process.env.SUPABASE_URL = 'https://abc.supabase.co'; process.env.SUPABASE_SERVICE_KEY = 'k';
  process.env.DB_MENSAJES = 'supabase'; process.env.DB_PENDIENTES = 'supabase';
  const ahora = new Date().toISOString();
  const f = (seq, origen, extra = {}) => ({ seq, clave: 'k' + seq, fecha: ahora, red: 'whatsapp', nombre: 'Ana', telefono: '+52••••5678', tipo: 'text', texto: 'hola ' + seq, origen, respuesta: '', id: 'M' + seq, direccion: 'entrada', contacto: '5215512345678', ref: '', media: null, autor: '', ...extra });
  const sb = crear({ mensajes: [f(1, 'anuncio:viernes-de-consejo-maker'), f(2, 'anuncio:viernes-de-consejo-maker', { fecha: '2026-01-01T10:00:00.000Z' }), f(3, 'anuncio:inventors'), f(4, 'directo')], pendientes: [] }, { mensajes: 'seq' });
  global.fetch = sb.fetch;
  const rutaServer = require.resolve('../server.js');
  require.cache[rutaServer] = { id: rutaServer, filename: rutaServer, loaded: true, exports: { ayudas: {} } };
  for (const m of ['../db.js', '../pendientes.js', '../mensajes.js', '../campana.js']) delete require.cache[require.resolve(m)];
  const r = await require('../campana.js').mensajesDelAnuncio();
  assert.strictEqual(r.total, 2);
  assert.strictEqual(r.hoy, 1);
  assert.ok(!JSON.stringify(r).includes('5215512345678'));
});

test('campana usa el periodo desde la última vez que se activó, y pide los números solo de ese rango', async () => {
  let rangoPedido = '';
  const { C } = cargar({ meta: {
    '/act_123/campaigns': { data: [{ id: '2', name: 'Viernes de Consejo Maker', effective_status: 'ACTIVE', start_time: '2026-11-01T10:00:00-0600', updated_time: '2026-11-18T10:00:00-0600' }] },
    '/act_123/activities': { data: [
      { object_id: '2', event_type: 'update_campaign_run_status', event_time: '2026-11-05T12:00:00+0000', extra_data: '{"new_value":"Active"}' },
      { object_id: '2', event_type: 'update_campaign_run_status', event_time: '2026-11-08T12:00:00+0000', extra_data: '{"new_value":"Paused"}' },
      { object_id: '2', event_type: 'update_campaign_run_status', event_time: '2026-11-17T15:00:00+0000', extra_data: '{"new_value":"Active"}' },
      { object_id: '9', event_type: 'update_campaign_run_status', event_time: '2026-11-18T15:00:00+0000', extra_data: '{"new_value":"Paused"}' },
    ] },
    '/2/insights': { data: [{ impressions: '10', reach: '5', actions: [] }] },
  } });
  const f = global.fetch; global.fetch = async (u, o) => { if (String(u).includes('/2/insights')) rangoPedido = decodeURIComponent(String(u)); return f(u, o); };
  const c = await C.campana();
  assert.strictEqual(c.desde, '2026-11-17T15:00:00.000Z');
  assert.strictEqual(c.hasta, '');
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  assert.ok(rangoPedido.includes('"since":"' + hoy + '","until":"' + hoy + '"'), rangoPedido);   // visualizaciones y mensajes iniciados: solo de hoy
});

test('resumen pide los mensajes de WhatsApp solo de hoy', async () => {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  const inicioHoy = Date.parse(hoy + 'T00:00:00-06:00');
  const { C } = cargar({ meta: { '/act_123/campaigns': { data: [{ id: '2', name: 'Viernes de Consejo Maker', effective_status: 'ACTIVE', start_time: '2026-11-01T10:00:00-0600' }] } } });
  const r = await C.resumen();
  assert.ok(r.campana.encontrada);
  assert.ok(r.mensajes.error || r.mensajes.total >= 0);
  assert.strictEqual(C.inicioDeHoy(), inicioHoy);
});

test('si la campaña ya se apagó, el periodo termina cuando se pausó', async () => {
  const { C } = cargar({ meta: {
    '/act_123/campaigns': { data: [{ id: '2', name: 'Viernes de Consejo Maker', effective_status: 'PAUSED', start_time: '2026-11-01T10:00:00-0600' }] },
    '/act_123/activities': { data: [
      { object_id: '2', event_type: 'update_campaign_run_status', event_time: '2026-11-17T15:00:00+0000', extra_data: '{"new_value":"Active"}' },
      { object_id: '2', event_type: 'update_campaign_run_status', event_time: '2026-11-19T01:00:00+0000', extra_data: '{"new_value":"Paused"}' },
    ] },
  } });
  const c = await C.campana();
  assert.strictEqual(c.desde, '2026-11-17T15:00:00.000Z');
  assert.strictEqual(c.hasta, '2026-11-19T01:00:00.000Z');
});

test('sin historial de cambios usa la fecha de inicio de la campaña', async () => {
  const { C } = cargar({ meta: { '/act_123/campaigns': { data: [{ id: '2', name: 'Viernes de Consejo Maker', effective_status: 'ACTIVE', start_time: '2026-11-10T00:00:00+0000' }] } } });
  const c = await C.campana();
  assert.strictEqual(c.desde, '2026-11-10T00:00:00.000Z');
});

test('ventasDe solo cuenta lo comprado dentro del periodo', async () => {
  const p = (id, gmt) => ({ id, date_created: gmt, date_created_gmt: gmt, total: '0', status: 'processing', line_items: [item('Viernes de Consejo Maker', 490)] });
  const { W } = cargar({ pedidos: [p(3, '2026-11-18T10:00:00'), p(2, '2026-11-16T10:00:00'), p(1, '2026-11-10T10:00:00')] });
  const r = await W.ventasDe(/consejo maker/i, 8, { desde: Date.parse('2026-11-15T00:00:00Z'), hasta: Date.parse('2026-11-17T00:00:00Z') });
  assert.deepStrictEqual(r.ultimas.map(x => x.id), [2]);
});

test('las compras se cuentan desde el 13 de noviembre, sin importar cuándo se activó la campaña', async () => {
  const p = (id, gmt) => ({ id, date_created: gmt, date_created_gmt: gmt, total: '0', status: 'processing', line_items: [item('Viernes de Consejo Maker', 490)] });
  const { C } = cargar({ pedidos: [p(3, '2026-11-13T07:00:00'), p(2, '2026-11-13T05:00:00'), p(1, '2026-11-10T10:00:00')] });
  const r = await C.resumen();
  assert.strictEqual(r.compras.cantidad, 1);   // 13 nov 00:00 en México = 06:00 GMT: solo cuenta la de las 07:00
});

test('resumen separa los lugares vendidos de Interlomas y de Chapultepec', async () => {
  const { C } = cargar({ pedidos: [
    pedido(3, [item('Viernes de Consejo Maker – Hacedores Interlomas 27 de noviembre', 980, 2)]),
    pedido(2, [item('Viernes de Consejo Maker', 490)]),
    pedido(1, [item('Viernes de Consejo Maker', 490)]),
  ] });
  const r = await C.resumen();
  assert.strictEqual(r.compras.interlomas, 2);
  assert.strictEqual(r.compras.chapultepec, 2);
});

test('ventasDesde cuenta los pedidos pagados desde el lunes y suma lo vendido', async () => {
  const p = (id, gmt, total) => ({ id, date_created: gmt, date_created_gmt: gmt, total, currency: 'MXN', status: 'processing', line_items: [item('Algo', total)] });
  const { W } = cargar({ pedidos: [p(3, '2026-12-01T16:00:00', '980.00'), p(2, '2026-11-30T07:00:00', '490.00'), p(1, '2026-11-29T20:00:00', '300.00')] });
  const r = await W.ventasDesde(Date.parse('2026-11-30T00:00:00-06:00'));   // lunes 00:00 en México = 06:00 GMT
  assert.deepStrictEqual({ n: r.n, total: r.total }, { n: 2, total: 1470 });
});

test('conversacionesDesde cuenta personas distintas que escribieron desde el lunes, por red', async () => {
  const { crear } = require('./helpers/supabase-falso.js');
  process.env.SUPABASE_URL = 'https://abc.supabase.co'; process.env.SUPABASE_SERVICE_KEY = 'k';
  process.env.DB_MENSAJES = 'supabase'; process.env.DB_PENDIENTES = 'supabase';
  const f = (seq, extra = {}) => ({ seq, clave: 'k' + seq, fecha: '2026-12-01T10:00:00.000Z', red: 'whatsapp', nombre: 'Ana', telefono: '+52••••5678', tipo: 'text', texto: 'hola', origen: 'directo', respuesta: '', id: 'M' + seq, direccion: 'entrada', contacto: '5215512345678', ref: 'aaaaaaaaaaaa', media: null, autor: '', ...extra });
  const sb = crear({ mensajes: [
    f(1), f(2),   // la misma persona escribe dos veces: cuenta una
    f(3, { contacto: '5215599990000' }),
    f(4, { red: 'instagram', contacto: '1784140001' }),
    f(5, { red: 'facebook', contacto: '555', fecha: '2026-11-20T10:00:00.000Z' }),   // antes del lunes
  ], pendientes: [] }, { mensajes: 'seq' });
  global.fetch = sb.fetch;
  const rutaServer = require.resolve('../server.js');
  require.cache[rutaServer] = { id: rutaServer, filename: rutaServer, loaded: true, exports: { ayudas: {} } };
  for (const m of ['../db.js', '../pendientes.js', '../mensajes.js', '../campana.js']) delete require.cache[require.resolve(m)];
  const r = await require('../campana.js').conversacionesDesde(Date.parse('2026-11-30T00:00:00-06:00'));
  assert.deepStrictEqual(r, { total: 3, porRed: { whatsapp: 2, instagram: 1, facebook: 0 } });
});

test('resumen incluye las ventas y las conversaciones desde el lunes', async () => {
  const { C } = cargar({ pedidos: [] });
  const r = await C.resumen();
  assert.ok('ventas' in r && 'conversaciones' in r);
  assert.strictEqual(r.desde, '2026-11-30T06:00:00.000Z');
});
