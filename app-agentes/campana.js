// Resumen de la campaña "Viernes de Consejo Maker" para la sección Redes:
// el reel que se promociona y sus visualizaciones (Meta), los mensajes que llegan del anuncio (WhatsApp) y las compras (WooCommerce).
// Cada parte se pide por separado: si una falla, las otras se siguen viendo.
const ID_ANUNCIO = 'anuncio:viernes-de-consejo-maker';   // así marca whatsapp.js los mensajes de ese anuncio (origen)
const PATRON = /consejo maker/i;                       // productos de la tienda
const COMPRAS_DESDE = Date.parse('2026-11-13T00:00:00-06:00');   // las compras se cuentan desde el 13 de noviembre (hora de México)
const DESDE_LUNES = Date.parse('2026-11-30T00:00:00-06:00');   // las ventas y las conversaciones de la tarjeta se cuentan desde este lunes (hora de México)
const PATRON_CAMPANA = /consejo\s*maker|viernes/i;     // nombre de la campaña en Meta

const diaMX = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(ms));
// Las visualizaciones y los mensajes se muestran solo de hoy (hora de México)
const inicioDeHoy = () => Date.parse(diaMX(Date.now()) + 'T00:00:00-06:00');

const num = v => Number(v) || 0;
const accion = (acciones, tipo) => (acciones || []).filter(a => a.action_type === tipo).reduce((s, a) => s + num(a.value), 0);
// Solo se incrustan páginas de Instagram o Facebook
const urlSegura = u => { try { const x = new URL(String(u || '')); return x.protocol === 'https:' && /(^|\.)(instagram|facebook)\.com$/.test(x.hostname) ? x.href : ''; } catch { return ''; } };
const CAMPOS_ANUNCIO = 'name,effective_status,creative{instagram_permalink_url,thumbnail_url,video_id,object_story_spec,effective_object_story_id}';
const embedDe = (igUrl, videoId, historiaFb) => {
  const ig = urlSegura(igUrl);
  if (ig) return { red: 'instagram', url: ig, embed: ig.replace(/[?#].*$/, '').replace(/\/?$/, '/') + 'embed/' };
  if (/^\d{5,25}$/.test(String(videoId || ''))) {
    const v = 'https://www.facebook.com/watch/?v=' + videoId;
    return { red: 'facebook', url: v, embed: 'https://www.facebook.com/plugins/video.php?show_text=false&href=' + encodeURIComponent(v) };
  }
  const h = String(historiaFb || '').match(/^(\d{5,25})_(\d{5,25})$/);   // publicación de Facebook donde salió el anuncio (página_publicación)
  if (h) {
    const p = 'https://www.facebook.com/' + h[1] + '/posts/' + h[2];
    return { red: 'facebook', url: p, embed: 'https://www.facebook.com/plugins/post.php?show_text=false&href=' + encodeURIComponent(p) };
  }
  return null;
};

// Cuándo se activó la campaña por última vez y, si ya se apagó, cuándo. Se lee del historial de cambios de la cuenta
// (cada vez que se pausa o reactiva); si ese historial no se puede leer se usan las fechas de inicio y fin de la campaña.
async function periodoDe(M, c) {
  const activa = c.effective_status === 'ACTIVE';
  const t = v => { const x = Date.parse(v || ''); return isNaN(x) ? 0 : x; };
  try {
    const h = await M.graph('/' + M.cuentaId() + '/activities', { fields: 'event_time,event_type,object_id,extra_data', since: String(Math.floor((t(c.start_time) || Date.now() - 90 * 86400000) / 1000) - 86400), limit: '200' });
    const cambios = (h.data || []).filter(e => String(e.object_id) === String(c.id) && e.event_type === 'update_campaign_run_status')
      .map(e => { let nuevo = ''; try { const x = JSON.parse(e.extra_data || '{}'); nuevo = String(x.new_value ?? ''); } catch { /* sin detalle */ } return { t: t(e.event_time), activo: /active/i.test(nuevo) && !/inactive/i.test(nuevo) }; })
      .filter(e => e.t).sort((a, b) => a.t - b.t);
    const enciende = cambios.filter(e => e.activo).pop();
    if (enciende) {
      const apaga = cambios.find(e => !e.activo && e.t > enciende.t);
      return { desde: enciende.t, hasta: activa ? null : (apaga ? apaga.t : t(c.updated_time) || null) };
    }
  } catch { /* se usan las fechas de la campaña */ }
  return { desde: t(c.start_time) || 0, hasta: activa ? null : (t(c.stop_time) || t(c.updated_time) || null) };
}

// La campaña activa (o la más reciente) cuyo nombre trae "Consejo Maker", con su anuncio, el reel y sus números totales
async function campana() {
  const M = require('./meta-ads.js');
  if (!M.configurado()) throw new Error('Faltan las variables de Meta en Vercel (META_ADS_TOKEN y META_ADS_ACCOUNT_ID).');
  let todas = [], after = '';
  for (let n = 0; n < 5; n++) {   // hasta 500 campañas, por si la cuenta tiene muchas
    const p = await M.graph('/' + M.cuentaId() + '/campaigns', { fields: 'name,effective_status,start_time,stop_time,updated_time', limit: '100', ...(after ? { after } : {}) });
    todas = todas.concat(p.data || []);
    after = p.paging?.cursors?.after;
    if (!p.paging?.next || !after) break;
  }
  // Se muestra lo que se está promocionando ahora: la campaña activa que empezó más reciente (a igual inicio, la de Consejo Maker).
  // Si no hay ninguna activa, la última de Consejo Maker.
  const esViernes = c => PATRON_CAMPANA.test(c.name || '');
  const inicio = c => Date.parse(c.start_time || '') || 0;
  const porReciente = (a, b) => inicio(b) - inicio(a) || (esViernes(b) ? 1 : 0) - (esViernes(a) ? 1 : 0);
  // Primero se busca el anuncio que está corriendo ahora en toda la cuenta (el más reciente); si no hay, se usa la lógica de campañas
  let anuncioActivo = null;
  try {
    const act = await M.graph('/' + M.cuentaId() + '/ads', { fields: CAMPOS_ANUNCIO + ',created_time,campaign{name,effective_status,start_time,stop_time,updated_time}', effective_status: JSON.stringify(['ACTIVE']), limit: '50' });
    const creado = a => Date.parse(a.created_time || '') || 0;
    anuncioActivo = (act.data || []).filter(a => a.campaign && a.campaign.id).sort((a, b) => creado(b) - creado(a) || (esViernes(b.campaign) ? 1 : 0) - (esViernes(a.campaign) ? 1 : 0))[0] || null;
  } catch { /* se usan las campañas */ }
  const c = anuncioActivo ? anuncioActivo.campaign : todas.filter(x => x.effective_status === 'ACTIVE').sort(porReciente)[0] || todas.filter(esViernes).sort(porReciente)[0];
  if (!c) return { encontrada: false, activas: [], total: todas.length };
  const periodo = await periodoDe(M, c);
  const rango = { time_range: JSON.stringify({ since: diaMX(Date.now()), until: diaMX(Date.now()) }) };
  const ins = await M.graph('/' + c.id + '/insights', { fields: 'impressions,reach,spend,clicks,actions', ...rango }).catch(() => ({ data: [] }));
  const i = (ins.data || [])[0] || {};
  let ad = anuncioActivo;
  if (!ad) {
    const ads = await M.graph('/' + c.id + '/ads', { fields: CAMPOS_ANUNCIO, limit: '10' }).catch(() => ({ data: [] }));
    const lista = ads.data || [];
    ad = lista.find(a => a.effective_status === 'ACTIVE') || lista[0];
  }
  const cr = ad?.creative || {};
  const video = embedDe(cr.instagram_permalink_url, cr.video_id || cr.object_story_spec?.video_data?.video_id, cr.effective_object_story_id);
  return {
    encontrada: true, esViernes: esViernes(c), desde: periodo.desde ? new Date(periodo.desde).toISOString() : '', hasta: periodo.hasta ? new Date(periodo.hasta).toISOString() : '', nombre: String(c.name || '').slice(0, 100), activa: c.effective_status === 'ACTIVE', estado: String(c.effective_status || '').toLowerCase(),
    reel: video ? { ...video, miniatura: urlSegura(cr.thumbnail_url) || '' } : null,
    visualizaciones: num(i.impressions), alcance: num(i.reach), reproducciones: accion(i.actions, 'video_view'), clics: num(i.clicks),
    mensajes: (i.actions || []).filter(a => /messaging_conversation_started/.test(a.action_type)).reduce((s, a) => s + num(a.value), 0),
    gasto: Math.round(num(i.spend) * 100) / 100,
  };
}

// Mensajes de WhatsApp que llegaron desde este anuncio (solo nombre, teléfono ya enmascarado y texto)
async function mensajesDelAnuncio(periodo = {}) {
  const todos = await require('./mensajes.js').leerMensajes(800, 'whatsapp', false);
  const suyos = todos.filter(m => m.origen === ID_ANUNCIO && (!periodo.desde || Date.parse(m.fecha) >= periodo.desde) && (!periodo.hasta || Date.parse(m.fecha) <= periodo.hasta));
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' });
  const hoyTxt = hoy.format(new Date());
  return {
    total: suyos.length, hoy: suyos.filter(m => m.fecha && hoy.format(new Date(m.fecha)) === hoyTxt).length,
    ultimos: suyos.slice(0, 8).map(m => ({ fecha: m.fecha, nombre: m.nombre || '', telefono: m.telefono || '', texto: String(m.texto || '').slice(0, 140), ref: m.ref })),
  };
}

// Personas distintas que escribieron (WhatsApp, Instagram y Facebook) desde una fecha, en total y por red
async function conversacionesDesde(desde) {
  const todos = await require('./mensajes.js').leerMensajes(800, '', false);
  const vistas = new Map();
  for (const m of todos) {
    if (!(Date.parse(m.fecha) >= desde)) continue;
    const k = m.red + '|' + (m.ref || m.telefono || m.nombre);
    if (!vistas.has(k)) vistas.set(k, m.red);
  }
  const porRed = { whatsapp: 0, instagram: 0, facebook: 0 };
  for (const red of vistas.values()) if (red in porRed) porRed[red]++;
  return { total: porRed.whatsapp + porRed.instagram + porRed.facebook, porRed };
}

const quitar = r => (r.status === 'fulfilled' ? r.value : { error: String(r.reason?.message || r.reason).slice(0, 300) });
async function resumen() {
  const W = require('./woocommerce.js');
  const [c] = await Promise.allSettled([campana()]);
  const k = quitar(c), periodo = { desde: Math.max(inicioDeHoy(), k.desde ? Date.parse(k.desde) : 0), hasta: k.hasta ? Date.parse(k.hasta) : 0 };   // mensajes solo de hoy (y solo mientras estuvo activa)
  const [m, v, ve, cv] = await Promise.allSettled([mensajesDelAnuncio(periodo), W.ventasDe(PATRON, 8, { desde: COMPRAS_DESDE }), W.ventasDesde(DESDE_LUNES), conversacionesDesde(DESDE_LUNES)]);
  const compras = quitar(v);
  if (!compras.error) {   // cantidad de lugares por sede: Interlomas tiene su producto; el otro es Chapultepec
    const sede = re => Object.entries(compras.porProducto || {}).filter(([n]) => re.test(n)).reduce((s, [, q]) => s + q, 0);
    compras.interlomas = sede(/interlomas/i);
    compras.chapultepec = compras.cantidad - compras.interlomas;
  }
  return { campana: k, mensajes: quitar(m), compras, ventas: quitar(ve), conversaciones: quitar(cv), desde: new Date(DESDE_LUNES).toISOString(), actualizado: new Date().toISOString() };
}

module.exports = { resumen, campana, mensajesDelAnuncio, conversacionesDesde, embedDe, ID_ANUNCIO, inicioDeHoy };
