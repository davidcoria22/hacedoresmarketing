// Sección Automatizaciones: lista, básico y editor de respuestas automáticas de Instagram.
window.Automatizaciones = (() => {
  const $ = s => document.querySelector(s);
  const h = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let lista = [], pestana = 'mias', editando = null, publicaciones = null, cargando = false;
  const filtro = { texto: '', disparador: '', estado: '', papelera: false };
  const NOMBRES = { comentario: 'Comentario en publicación o reel', mensaje: 'Palabra clave en un mensaje', historia: 'Mención en una historia', predeterminada: 'Respuesta predeterminada' };
  const editar = () => typeof puede !== 'function' || puede('automatizaciones_editar');

  async function pedir(cuerpo, ruta = '/api/automatizaciones') {
    const r = await fetch(ruta, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-panel': '1' }, body: JSON.stringify(cuerpo) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'No se pudo completar (' + r.status + ')');
    return j;
  }
  async function abrir() {
    if (editando || cargando) return;
    const c = $('#auto-cuerpo');
    if (!lista.length) c.innerHTML = '<p class="neu">Cargando…</p>';
    cargando = true;
    try { lista = (await pedir()).automatizaciones; pintar(); }
    catch (e) { c.innerHTML = '<p class="neu">' + h(e.message) + '</p>'; }
    finally { cargando = false; }
  }

  const nueva = (disparador = 'comentario') => ({
    nombre: disparador === 'comentario' ? 'Auto-DM de links desde comentarios' : NOMBRES[disparador], activa: false, disparador, publicacion: null, palabras: [], respuestas: [],
    apertura: { activa: disparador === 'comentario', texto: '¡Hola! Estamos muy felices de que estés aquí, muchas gracias por tu interés 😊', boton: 'Enviarme el enlace' },
    seguir: { activa: disparador === 'comentario', texto: '¡Ya casi estamos! El enlace es principalmente para nuestros seguidores ✨\n\nJusto después de que nos sigas, te enviaremos el enlace.', boton: 'Ya te sigo' },
    enlace: { texto: 'Aquí lo tienes 👇', boton: 'Ver enlace', url: '' },
    seguimiento: { activa: false, texto: 'Si todavía tienes curiosidad, no te olvides de presionar en el enlace ⬆️', horas: 1 },
  });

  function resumen(a) {
    if (a.disparador !== 'comentario') return h(NOMBRES[a.disparador]) + (a.palabras.length ? ' · contiene ' + chips(a.palabras) : '');
    const donde = a.publicacion ? (a.publicacion.imagen ? '<img src="' + h(a.publicacion.imagen) + '" alt="" referrerpolicy="no-referrer"> ' : '') + 'una publicación o reel específico' : 'cualquier publicación o reel';
    return 'El usuario comenta en ' + donde + (a.palabras.length ? ' y el comentario contiene ' + chips(a.palabras) : '');
  }
  const chips = p => p.slice(0, 3).map(x => '<i class="au-chip">' + h(x) + '</i>').join('');
  const hace_ = f => { const d = Math.floor((Date.now() - new Date(f)) / 86400000); return !f ? '' : d < 1 ? 'hoy' : d < 30 ? 'hace ' + d + (d === 1 ? ' día' : ' días') : 'hace ' + Math.round(d / 30) + ' meses'; };

  function pintar() {
    const c = $('#auto-cuerpo');
    const tabs = [['mias', 'Mis automatizaciones'], ['basico', 'Básico'], ['secuencias', 'Secuencias']];
    c.innerHTML = '<div class="au-barra"><div class="segmento">' + tabs.map(([id, t]) => '<button class="seg-op ' + (pestana === id ? 'activo' : '') + '" data-tab="' + id + '">' + t + '</button>').join('') + '</div>' +
      (pestana === 'mias' && editar() ? '<button class="au-btn principal" id="au-nueva">+ Nueva automatización</button>' : '') + '</div><div id="au-contenido"></div>';
    c.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { pestana = b.dataset.tab; pintar(); }));
    $('#au-nueva')?.addEventListener('click', () => abrirEditor(nueva()));
    const cont = $('#au-contenido');
    if (pestana === 'secuencias') cont.innerHTML = '<section class="tarjeta au-vacio"><h3>Secuencias</h3><p class="neu">Las series de mensajes programados todavía no están en este panel. En tu ManyChat tampoco tienes ninguna creada.</p></section>';
    else if (pestana === 'basico') pintarBasico(cont);
    else pintarMias(cont);
  }

  function pintarBasico(cont) {
    const basicos = [['historia', 'Respuesta a mención en una historia', 'Contesta a quien menciona tu cuenta de Instagram en su historia.'], ['predeterminada', 'Respuesta predeterminada', 'Contesta los mensajes directos que no coinciden con ninguna palabra clave (una vez al día por persona).'], ['mensaje', 'Palabra clave en un mensaje', 'Contesta cuando te escriben una palabra por mensaje directo.']];
    cont.innerHTML = basicos.map(([d, t, x]) => {
      const a = lista.find(y => y.disparador === d && !y.eliminada);
      return '<section class="tarjeta au-basico"><div><h3>' + t + (a ? ' <span class="au-badge ' + (a.activa ? 'live' : '') + '">' + (a.activa ? 'LIVE' : 'APAGADA') + '</span>' : '') + '</h3><p class="neu">' + x + '</p></div>' + (editar() ? '<button class="au-btn" data-basico="' + d + '">Configurar</button>' : '') + '</section>';
    }).join('');
    cont.querySelectorAll('[data-basico]').forEach(b => b.addEventListener('click', () => abrirEditor(lista.find(y => y.disparador === b.dataset.basico && !y.eliminada) || nueva(b.dataset.basico))));
  }

  function pintarMias(cont) {
    const op = (v, t, sel) => '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + t + '</option>';
    cont.innerHTML = '<div class="au-filtros"><input type="search" id="au-buscar" placeholder="Buscar todas las automatizaciones" aria-label="Buscar" value="' + h(filtro.texto) + '">' +
      '<select id="au-disparador" aria-label="Disparador">' + op('', 'Cualquier disparador', filtro.disparador) + Object.entries(NOMBRES).map(([v, t]) => op(v, t, filtro.disparador)).join('') + '</select>' +
      '<select id="au-estado" aria-label="Estado">' + op('', 'Cualquier estado del disparador', filtro.estado) + op('si', 'Encendidas', filtro.estado) + op('no', 'Apagadas', filtro.estado) + '</select>' +
      '<button class="au-btn" id="au-papelera">' + (filtro.papelera ? '← Volver' : 'Papelera') + '</button></div><section class="tarjeta au-tabla" id="au-filas"></section>';
    $('#au-buscar').addEventListener('input', e => { filtro.texto = e.target.value; filas(); });
    $('#au-disparador').addEventListener('change', e => { filtro.disparador = e.target.value; filas(); });
    $('#au-estado').addEventListener('change', e => { filtro.estado = e.target.value; filas(); });
    $('#au-papelera').addEventListener('click', () => { filtro.papelera = !filtro.papelera; pintar(); });
    filas();
  }
  const INFO_CTR = '<span class="au-info" tabindex="0" role="note" aria-label="CTR es el porcentaje de clics: de las personas que recibieron el mensaje, cuántas tocaron el enlace.">i<span aria-hidden="true">CTR es el porcentaje de clics: de las personas que recibieron el mensaje, cuántas tocaron el enlace.</span></span>';
  function filas() {
    const t = filtro.texto.toLowerCase();
    const v = lista.filter(a => !!a.eliminada === filtro.papelera && (!filtro.disparador || a.disparador === filtro.disparador) && (!filtro.estado || a.activa === (filtro.estado === 'si')) && (!t || (a.nombre + ' ' + a.palabras.join(' ')).toLowerCase().includes(t)));
    $('#au-filas').innerHTML = '<div class="au-fila au-enc"><span></span><span>Nombre</span><span>Ejecuciones</span><span>CTR' + INFO_CTR + '</span><span>Modificado</span></div>' + (v.length ? v.map(a =>
      '<button class="au-fila" data-id="' + h(a.id) + '"><span class="au-badge ' + (a.activa ? 'live' : '') + '">' + (a.activa ? 'LIVE' : 'APAGADA') + '</span><span class="au-nombre"><b>' + h(a.nombre) + '</b><small>' + resumen(a) + '</small></span><span>' + a.envios + '</span><span>' + a.ctr + '%</span><span class="neu">' + hace_(a.modificada) + '</span></button>').join('')
      : '<p class="neu au-nada">' + (filtro.papelera ? 'La papelera está vacía.' : lista.some(a => !a.eliminada) ? 'Ninguna coincide con la búsqueda.' : 'Todavía no hay automatizaciones. Crea la primera.') + '</p>');
    $('#au-filas').querySelectorAll('[data-id]').forEach(b => b.addEventListener('click', async () => {
      const a = lista.find(x => x.id === b.dataset.id);
      if (!a.eliminada) return abrirEditor(a);
      if (editar() && confirm('¿Restaurar "' + a.nombre + '"?')) { try { await pedir({ accion: 'restaurar', id: a.id }); await abrir(); } catch (e) { alert(e.message); } }
    }));
  }

  // ---------- editor ----------
  const campo = (ruta, etiqueta, max, filasT) => {
    const v = valor(ruta);
    return '<label class="au-campo">' + etiqueta + (filasT ? '<textarea rows="' + filasT + '" data-c="' + ruta + '" maxlength="' + max + '">' + h(v) + '</textarea>' : '<input data-c="' + ruta + '" maxlength="' + max + '" value="' + h(v) + '">') + '</label>';
  };
  const interruptor = (ruta, t) => '<label class="au-switch"><input type="checkbox" data-c="' + ruta + '"' + (valor(ruta) ? ' checked' : '') + '><span>' + t + '</span></label>';
  const radio = (grupo, valorR, marcado, t) => '<label class="au-switch"><input type="radio" name="' + grupo + '" value="' + valorR + '"' + (marcado ? ' checked' : '') + '><span>' + t + '</span></label>';
  const valor = ruta => ruta.split('.').reduce((o, k) => o?.[k], editando) ?? '';
  const poner = (ruta, v) => { const p = ruta.split('.'), k = p.pop(); p.reduce((o, x) => o[x], editando)[k] = v; };

  function abrirEditor(a) {
    editando = JSON.parse(JSON.stringify(a));
    editando.palabrasTexto = editando.palabras.join(', ');
    editando.respuestasTexto = editando.respuestas.join('\n');
    editando.especifica = !!editando.publicacion || (editando.disparador === 'comentario' && !editando.id);
    editando.conPalabras = !!editando.palabras.length || (editando.disparador !== 'predeterminada' && !editando.id);
    pintarEditor();
  }
  function cerrar() { editando = null; pintar(); abrir(); }
  const datosAGuardar = () => ({ ...editando, publicacion: editando.especifica ? editando.publicacion : null, palabras: editando.conPalabras ? editando.palabrasTexto.split(',') : [], respuestas: editando.respuestasTexto.split('\n') });
  function problema() {
    if (editando.disparador === 'comentario' && editando.especifica && !editando.publicacion) return 'Elige la publicación o el reel.';
    if (['comentario', 'mensaje'].includes(editando.disparador) && editando.conPalabras && !editando.palabrasTexto.trim()) return 'Escribe al menos una palabra.';
    if (editando.disparador === 'mensaje' && !editando.conPalabras) return 'Escribe al menos una palabra.';
    return '';
  }

  function pintarEditor() {
    const a = editando, com = a.disparador === 'comentario', c = $('#auto-cuerpo');
    let izq = '';
    if (com) izq += '<h3>Cuando alguien comenta sobre</h3><div class="au-bloque">' + radio('au-donde', 'una', a.especifica, 'una publicación o reel específico') + (a.especifica ? '<div class="au-medios" id="au-medios"></div>' : '') + radio('au-donde', 'todas', !a.especifica, 'cualquier publicación o reel') + '</div>';
    else izq += '<h3>Cuando</h3><div class="au-bloque">' + NOMBRES[a.disparador] + '</div>';
    if (com || a.disparador === 'mensaje') {
      izq += '<h3>Y este ' + (com ? 'comentario' : 'mensaje') + ' tiene</h3><div class="au-bloque">' + radio('au-que', 'palabras', a.conPalabras, 'una o varias palabras específicas') + (a.conPalabras ? campo('palabrasTexto', 'Separadas por comas', 400) : '') + (com ? radio('au-que', 'todo', !a.conPalabras, 'cualquier palabra') : '') + '</div>';
    }
    if (com) izq += '<div class="au-bloque">' + campo('respuestasTexto', 'Respuesta pública al comentario (opcional, una por línea)', 1500, 3) + '</div>';
    izq += '<h3>Obtendrán</h3><div class="au-bloque">' + interruptor('apertura.activa', 'un DM de apertura') + (a.apertura.activa ? campo('apertura.texto', 'Mensaje', 640, 4) + campo('apertura.boton', 'Botón', 20) : '') + '</div>';
    izq += '<div class="au-bloque">' + interruptor('seguir.activa', 'un DM que les pide que te sigan antes de recibir el enlace') + (a.seguir.activa ? campo('seguir.texto', 'Mensaje', 640, 5) + campo('seguir.boton', 'Botón', 20) : '') + '</div>';
    izq += '<h3>Y entonces, recibirán</h3><div class="au-bloque">un DM con un enlace' + campo('enlace.texto', 'Mensaje', 640, 4) + campo('enlace.boton', 'Texto del botón', 20) + campo('enlace.url', 'Enlace de descarga (https://…)', 1000) + '</div>';
    izq += '<div class="au-bloque">' + interruptor('seguimiento.activa', 'un DM de seguimiento si no hacen clic en el enlace') + (a.seguimiento.activa ? campo('seguimiento.texto', 'Mensaje', 1000, 4) + campo('seguimiento.horas', 'Horas después (1 a 23)', 2) : '') + '</div>';

    c.innerHTML = '<div class="au-barra"><button class="au-btn" id="au-volver">‹ Volver</button><input class="au-titulo" data-c="nombre" maxlength="80" aria-label="Nombre" value="' + h(a.nombre) + '"><span class="au-badge ' + (a.activa ? 'live' : '') + '">' + (a.activa ? 'LIVE' : 'APAGADA') + '</span>' +
      (editar() ? '<span class="au-acciones">' + (a.id ? '<button class="au-btn peligro" id="au-eliminar">Eliminar</button><button class="au-btn" id="au-duplicar">Duplicar</button>' : '') + '<button class="au-btn" id="au-guardar">Guardar</button><button class="au-btn principal" id="au-activar">' + (a.activa ? 'Detener' : 'Activar') + '</button></span>' : '') + '</div>' +
      '<p class="au-error" id="au-error" role="alert">' + (a.ultimoError ? 'Último error: ' + h(a.ultimoError) : '') + '</p>' +
      (a.id ? '<div class="au-metricas">' + [['Envíos', a.envios], ['Clics', a.clics], ['CTR', a.ctr + '%']].map(([t, v]) => '<section class="tarjeta"><span class="neu">' + t + (t === 'CTR' ? INFO_CTR : '') + '</span><strong>' + h(v ?? 0) + '</strong></section>').join('') + '</div>' : '') +
      '<div class="au-editor"><section class="tarjeta au-pasos">' + izq + '</section><section class="tarjeta au-previa"><div class="tit"><h3>Vista previa</h3></div><div id="au-previa"></div></section></div>';

    c.querySelectorAll('[data-c]').forEach(el => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
      poner(el.dataset.c, el.type === 'checkbox' ? el.checked : el.value);
      if (el.type === 'checkbox') pintarEditor(); else previa();
    }));
    c.querySelectorAll('[name=au-donde]').forEach(r => r.addEventListener('change', () => { a.especifica = r.value === 'una'; pintarEditor(); }));
    c.querySelectorAll('[name=au-que]').forEach(r => r.addEventListener('change', () => { a.conPalabras = r.value === 'palabras'; pintarEditor(); }));
    $('#au-volver').addEventListener('click', cerrar);
    $('#au-guardar')?.addEventListener('click', () => guardar(a.activa));
    $('#au-activar')?.addEventListener('click', () => guardar(!a.activa));
    $('#au-duplicar')?.addEventListener('click', () => { const copia = { ...datosAGuardar(), id: '', activa: false, nombre: (a.nombre + ' copia').slice(0, 80) }; abrirEditor({ ...copia, palabras: copia.palabras.map(x => x.trim()).filter(Boolean), respuestas: copia.respuestas.filter(Boolean) }); });
    $('#au-eliminar')?.addEventListener('click', async () => { if (!confirm('¿Mover "' + a.nombre + '" a la papelera?')) return; try { await pedir({ accion: 'eliminar', id: a.id }); cerrar(); } catch (e) { $('#au-error').textContent = e.message; } });
    if (com && a.especifica) pintarMedios();
    previa();
  }

  async function guardar(activa) {
    const aviso = $('#au-error');
    if (activa && problema()) { aviso.textContent = problema(); return; }
    if (activa && !editando.activa && !confirm('Al activarla, el panel empezará a mandar estos mensajes por Instagram.\n\nSi la misma automatización sigue encendida en ManyChat, apágala allá para que la gente no reciba dos mensajes.')) return;
    try {
      const r = await pedir({ datos: { ...datosAGuardar(), activa } });
      editando.id = r.id; editando.activa = activa;
      lista = (await pedir()).automatizaciones;
      abrirEditor(lista.find(x => x.id === r.id));
      $('#au-error').textContent = 'Guardado.'; $('#au-error').classList.add('bien');
    } catch (e) { aviso.textContent = e.message; }
  }

  async function pintarMedios() {
    const cont = () => $('#au-medios');
    if (!publicaciones) {
      cont().innerHTML = '<p class="neu">Cargando publicaciones…</p>';
      try { publicaciones = (await pedir(null, '/api/automatizaciones/publicaciones')).publicaciones; }
      catch (e) { if (cont()) cont().innerHTML = '<p class="neu">No pude cargar tus publicaciones: ' + h(e.message) + '</p>'; return; }
    }
    if (!cont() || !editando) return;
    const sel = editando.publicacion;
    const todas = sel && !publicaciones.some(p => p.id === sel.id) ? [sel, ...publicaciones] : publicaciones;
    cont().innerHTML = todas.map(p => '<button type="button" class="au-medio ' + (sel?.id === p.id ? 'activo' : '') + '" data-m="' + h(p.id) + '" title="' + h(p.texto) + '" aria-pressed="' + (sel?.id === p.id) + '" aria-label="' + h(p.texto || 'Publicación') + '">' + (p.imagen ? '<img src="' + h(p.imagen) + '" alt="" referrerpolicy="no-referrer">' : h(p.texto.slice(0, 30))) + '</button>').join('');
    cont().querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => { editando.publicacion = todas.find(p => p.id === b.dataset.m); pintarMedios(); }));
  }

  function previa() {
    const a = editando, bot = (t, b) => '<div class="au-bur">' + h(t || '…').replace(/\n/g, '<br>') + (b ? '<span>' + h(b) + '</span>' : '') + '</div>', yo = t => '<div class="au-bur yo">' + h(t) + '</div>';
    let s = '';
    if (a.disparador === 'comentario') s += yo('💬 ' + (a.conPalabras ? a.palabrasTexto.split(',')[0].trim() || 'PALABRA' : 'cualquier comentario'));
    if (a.apertura.activa) s += bot(a.apertura.texto, a.apertura.boton) + yo(a.apertura.boton);
    if (a.seguir.activa) s += bot(a.seguir.texto, a.seguir.boton) + yo(a.seguir.boton);
    s += bot(a.enlace.texto, a.enlace.boton);
    if (a.seguimiento.activa) s += '<p class="neu">' + h(a.seguimiento.horas) + ' h después, si no hizo clic:</p>' + bot(a.seguimiento.texto);
    $('#au-previa').innerHTML = s;
  }

  return { abrir };
})();
