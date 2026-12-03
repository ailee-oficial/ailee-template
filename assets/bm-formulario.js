/* Formulario propio contra entrega (sections/bm-formulario.liquid). Fuente canónica: claude-skills/core/tema_landing.
   Se abre con data-bm-cta, .cod-open, [data-cod-open] o los botones de Releasit; envía al App Proxy de la tienda.
   Nunca dice «recibido» sin respuesta del servidor; si el formulario está apagado en la app, devuelve el clic a Releasit. */
(function () {
  'use strict';
  if (window.BMFormulario) return;
  var raiz = document.querySelector('[data-bm-formulario]');
  if (!raiz) return;
  function leer(sel) { var n = raiz.querySelector(sel); try { return n ? JSON.parse(n.textContent) : null; } catch (e) { return null; } }
  var CFG = leer('[data-bm-formulario-config]');
  var PAIS = leer('[data-bm-formulario-pais]');
  if (!CFG || !PAIS || !CFG.producto || !CFG.producto.variantes.length) return;

  var DISPAROS = '[data-bm-cta],.cod-open,[data-cod-open]';
  var RELEASIT = '#_rsi-buy-now-button,._rsi-buy-now-button,._rsi-buy-now-button-product';
  var CLAVE_DATOS = 'bm_formulario_datos';
  var CLAVE_ATRIB = 'bm_formulario_atribucion';
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'ttclid', 'gclid'];
  var T = CFG.textos || {};
  var P = CFG.producto;
  var multi = !(P.variantes.length === 1 && /default/i.test(P.variantes[0].titulo || ''));
  var junto = CFG.apellido === 'junto', complementoOpcional = CFG.complemento === 'opcional';
  var ultimoEnvio = null;
  var dialogo = null, estado = null, enviando = false, cederReleasit = false, ultimoFoco = null, sondeo = null;
  var CLAVE_APAGADO = 'bm_formulario_apagado';
  // Si en esta visita la app ya dijo que el formulario está apagado (o sin configurar), los botones vuelven a Releasit.
  var apagado = !!guardado(sessionStorage, CLAVE_APAGADO);

  /* ---------- utilidades ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dinero(centavos) {
    var d = PAIS.dinero, v = (Number(centavos) || 0) / 100, ent = Math.floor(v), dec = Math.round((v - ent) * Math.pow(10, d.decimales));
    var miles = String(ent).replace(/\B(?=(\d{3})+(?!\d))/g, d.miles);
    return d.simbolo + miles + (d.decimales ? d.decimal + String(dec).padStart(d.decimales, '0') : '');
  }
  function guardado(alm, k) { try { return JSON.parse(alm.getItem(k) || 'null'); } catch (e) { return null; } }
  function guardar(alm, k, v) { try { alm.setItem(k, JSON.stringify(v)); } catch (e) { /* navegador sin almacenamiento */ } }
  function cookie(n) { var m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; }
  function nuevaClave() {
    var a = new Uint8Array(12);
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    return 'bf' + Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function varianteDe(prod, id) { for (var i = 0; i < prod.variantes.length; i++) if (String(prod.variantes[i].id) === String(id)) return prod.variantes[i]; return null; }
  function variante(id) { return varianteDe(P, id); }

  /* ---------- tallas, colores y variantes ----------
     Como Releasit: un selector por cada opción de Shopify (Color, Talla…) con su nombre, por unidad y numerado («1.», «2.»), dentro
     de la oferta elegida. La tienda decide: por opción (de fábrica), una sola lista con la variante completa, o sin selector (usa la
     variante que la persona eligió en la página, o la primera disponible). Una combinación agotada se marca y, si la eligen, salta a
     la disponible que más se parece. */
  var VAR = CFG.variantes || {};
  CFG.ofertas_estilo = CFG.ofertas_estilo || {};
  var EN_PAGINA = CFG.ofertas_estilo.lugar === 'pagina' && (CFG.ofertas || []).filter(function (x) { return x && x.cantidad >= 1; }).length >= 2;
  function opcionesDe(v) { return v && v.opciones && v.opciones.length ? v.opciones.map(String) : String((v && v.titulo) || '').split(' / '); }
  function nombresOpciones(prod) {
    var propios = prod === P && VAR.nombres ? String(VAR.nombres).split(',').map(function (x) { return x.trim(); }) : [];
    return (prod.opciones || []).map(function (n, k) { return propios[k] || n; });
  }
  function valoresOpcion(prod, k) {
    var out = [];
    prod.variantes.forEach(function (v) { var x = opcionesDe(v)[k]; if (x != null && out.indexOf(x) < 0) out.push(x); });
    return out;
  }
  function hayDisponible(prod, sel, k, valor) {
    return prod.variantes.some(function (v) {
      var o = opcionesDe(v);
      if (!v.disponible || o[k] !== valor) return false;
      for (var j = 0; j < sel.length; j++) if (j !== k && o[j] !== sel[j]) return false;
      return true;
    });
  }
  function elegirVariante(prod, sel, k) {
    var exacta = prod.variantes.filter(function (v) { var o = opcionesDe(v); return sel.every(function (x, j) { return o[j] === x; }); })[0];
    if (exacta && exacta.disponible) return exacta;
    var mejor = null, puntos = -1;
    prod.variantes.forEach(function (v) {
      var o = opcionesDe(v), n = 0;
      if (!v.disponible || o[k] !== sel[k]) return;
      sel.forEach(function (x, j) { if (o[j] === x) n++; });
      if (n > puntos) { puntos = n; mejor = v; }
    });
    return mejor || exacta || prod.variantes[0];
  }
  function conVariantesDe(prod) { return !(prod.variantes.length === 1 && /default/i.test(prod.variantes[0].titulo || '')); }
  /* Los selectores de una unidad. `attr` es data-bmf-unidad (formulario) o data-bmf-paso-unidad (después de comprar). */
  function selectoresUnidad(prod, id, i, cuantas, attr, pref) {
    var v = varianteDe(prod, id) || prod.variantes[0];
    var nums = cuantas > 1 && VAR.numeros !== false, etU = cuantas > 1 ? (CFG.unidad || 'Unidad') + ' ' + (i + 1) + ': ' : '';
    var cab = nums ? '<span class="bmf-u__n" aria-hidden="true">' + (i + 1) + '.</span>' : '';
    var nombres = nombresOpciones(prod);
    if (VAR.modo === 'lista' || !nombres.length) {
      var nombre = nombres.join(' / ') || 'Opción';
      return '<div class="bmf-u">' + cab + '<div class="bmf-u__ops"><div class="bmf-campo bmf-u__op"><label for="' + pref + i + '">' + esc(nums ? nombre : etU + nombre) + '</label>' +
        '<select id="' + pref + i + '" ' + attr + '="' + i + '">' + prod.variantes.map(function (x) {
          return '<option value="' + x.id + '"' + (String(x.id) === String(v.id) ? ' selected' : '') + (x.disponible ? '' : ' disabled') + '>' + esc(x.titulo) + (x.disponible ? '' : ' · agotado') + '</option>';
        }).join('') + '</select></div></div></div>';
    }
    var sel = opcionesDe(v);
    return '<div class="bmf-u">' + cab + '<div class="bmf-u__ops">' + nombres.map(function (nom, k) {
      var vals = valoresOpcion(prod, k), idb = pref + i + '-' + k;
      return '<div class="bmf-campo bmf-u__op"><label for="' + idb + '">' + esc(nums ? nom : etU + nom) + '</label><select id="' + idb + '" ' + attr + '="' + i + '" data-bmf-op="' + k + '">' +
        vals.map(function (x) { var ok = hayDisponible(prod, sel, k, x); return '<option value="' + esc(x) + '"' + (sel[k] === x ? ' selected' : '') + '>' + esc(x) + (ok ? '' : ' · agotado') + '</option>'; }).join('') +
        '</select></div>';
    }).join('') + '</div></div>';
  }
  /* Tras cambiar una opción: la variante que corresponde (o la disponible más parecida). */
  function varianteTrasCambio(prod, idActual, k, valor) {
    var sel = opcionesDe(varianteDe(prod, idActual) || prod.variantes[0]).slice();
    sel[k] = valor;
    return String(elegirVariante(prod, sel, k).id);
  }
  /* Vuelve a pintar unos selectores sin perder el foco del que se tocó. */
  function conFoco(t, pintar) {
    var id = t.id;
    pintar();
    var n = id ? document.getElementById(id) : null;
    if (n && n.focus) n.focus();
  }
  function celular(crudo) {
    var t = PAIS.telefono, d = String(crudo || '').replace(/\D/g, '');
    var pref = t.quitar_prefijos.slice().sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < pref.length; i++) if (d.length === t.digitos + pref[i].length && d.indexOf(pref[i]) === 0) { d = d.slice(pref[i].length); break; }
    return new RegExp(t.patron).test(d) ? d : null;
  }

  /* Variables en los textos (como Releasit): {producto}, {variante}, {precio}, {precio_antes}, {cantidad}, {oferta}, {total},
     {ahorro}, {descuento} y {nombre}. Salen del producto y de lo que la persona eligió: el formulario solo lee el JSON de su
     configuración, así que da igual quién lo pinte (el tema de Shopify hoy, nuestro sistema mañana). Una variable sin valor
     queda vacía, nunca se inventa. */
  function valores() {
    if (!estado) return {};
    var v = variante(estado.lineas[0]) || variante(P.inicial) || P.variantes[0], t = total(), o = ofertas()[estado.oferta] || {};
    var nombre = dialogo && dialogo.querySelector('[name=nombre]');
    return { producto: P.titulo, variante: multi ? v.titulo : '', precio: dinero(v.precio), precio_antes: dinero(Math.max(v.antes || 0, v.precio)),
      cantidad: String(estado.lineas.length), oferta: o.titulo || '', total: dinero(t.neto), ahorro: t.ahorro > 0 ? dinero(t.ahorro) : '',
      descuento: textoDescuento(o, t), nombre: nombre ? nombre.value.trim().split(/\s+/)[0] : '' };
  }
  /* Las variables de Releasit también sirven (un texto copiado de allá funciona igual). */
  var ALIAS = { product_name: 'producto', product_title: 'producto', first_name: 'nombre', order_total: 'total', discount: 'descuento',
    price: 'precio', product_quantity: 'cantidad', quantity: 'cantidad', compare_price: 'precio_antes', variant: 'variante', title: 'producto' };
  function conVariables(texto, vals) {
    var vv = vals || valores(), tiene = function (k) { return Object.prototype.hasOwnProperty.call(vv, k); };
    return String(texto || '').replace(/\{([a-z_]+)\}/g, function (m, k) { return tiene(k) ? vv[k] : ALIAS[k] && tiene(ALIAS[k]) ? vv[ALIAS[k]] : m; })
      .replace(/\s{2,}/g, ' ').trim();
  }
  function refrescarTextos() {
    if (!dialogo) return;
    var vals = valores();
    Array.prototype.forEach.call(dialogo.querySelectorAll('[data-bmf-texto]'), function (n) {
      var k = n.getAttribute('data-bmf-texto');
      var o = k === 'boton' && estado ? ofertas()[estado.oferta] || {} : {};
      if (!(enviando && k === 'boton')) n.textContent = conVariables(o.boton || T[k] || n.getAttribute('data-bmf-defecto') || '', vals);
    });
    Array.prototype.forEach.call(dialogo.querySelectorAll('[data-bmf-variable]'), function (n) { n.textContent = conVariables(n.getAttribute('data-bmf-variable'), vals); });
    var sub = dialogo.querySelector('[data-bmf-boton-sub]');
    if (sub) sub.textContent = conVariables(CFG.boton.subtexto, vals);
    var nota = dialogo.querySelector('[data-bmf-oferta-nota]'), elegida = estado ? ofertas()[estado.oferta] || {} : {};
    if (nota) { nota.hidden = !elegida.nota; nota.textContent = elegida.nota ? conVariables(elegida.nota, vals) : ''; }
  }

  // Atribución de la visita (primer toque de la sesión): viaja con el pedido.
  (function () {
    var q = new URLSearchParams(location.search), a = guardado(sessionStorage, CLAVE_ATRIB) || {}, cambio = false;
    UTM.forEach(function (k) { var v = q.get(k); if (v && !a[k]) { a[k] = v.slice(0, 200); cambio = true; } });
    if (cambio) guardar(sessionStorage, CLAVE_ATRIB, a);
  })();

  /* ---------- ofertas y total ---------- */
  function ofertas() {
    var o = (CFG.ofertas || []).filter(function (x) { return x && x.cantidad >= 1; });
    return o.length ? o : [{ titulo: '', cantidad: 1, descuento: 0, placa: '', destacada: true }];
  }
  /* Descuento de una oferta sobre su total, en centavos. Como Releasit: porcentaje, monto fijo («$199.700 menos») o precio final del
     paquete («los 2 por $199.700»). Nunca sube el precio. El que se cobra lo recalcula el servidor con la misma regla (precio.ts). */
  function descuentoOferta(o, bruto) {
    var t = o.tipo || 'porcentaje', val = Math.round((Number(o.valor) || 0) * 100);
    if (t === 'monto') return Math.min(bruto, Math.max(0, val));
    if (t === 'precio') return val > 0 ? Math.max(0, bruto - val) : 0;
    return Math.round(bruto * (o.descuento || 0) / 100);
  }
  function textoDescuento(o, t) {
    if (!o) return '';
    if ((o.tipo || 'porcentaje') === 'porcentaje') return o.descuento ? o.descuento + ' %' : '';
    return t && t.bruto > t.productos ? dinero(descuentoOferta(o, t.bruto)) : '';
  }
  function total() {
    // «Ahorras» es solo el descuento de la oferta elegida (el mismo que muestra su tarjeta), no contra el precio tachado.
    var bruto = 0;
    estado.lineas.forEach(function (id) { var v = variante(id) || {}; bruto += v.precio || 0; });
    var o = ofertas()[estado.oferta], desc = descuentoOferta(o, bruto);
    var paso = Math.pow(10, 2 - PAIS.dinero.decimales);
    // Descuento extra del «¡Espera!» (si la persona lo aceptó), sobre lo que queda tras la oferta.
    if (estado.downsell) desc += Math.round((bruto - desc) * estado.downsell / 100);
    var productos = Math.round((bruto - desc) / paso) * paso;
    // El envío lo define la tienda (0 = gratis) y suma al total; el que se cobra lo recalcula el servidor.
    var envio = Math.max(0, Math.round((Number(CFG.metodo_envio && CFG.metodo_envio.costo) || 0) * 100));
    // Código de descuento ya validado en Shopify (descuento.ts): se aplica sobre lo que queda tras la oferta.
    var r = estado.codigo, porCodigo = 0;
    if (r && r.tipo === 'porcentaje') porCodigo = Math.round(productos * r.valor / 100 / paso) * paso;
    else if (r && r.tipo === 'monto') porCodigo = Math.min(productos, r.por_unidad ? r.valor * estado.lineas.length : r.valor);
    else if (r && r.tipo === 'envio_gratis') envio = 0;
    // Casillas extra marcadas (p. ej. envío prioritario): suman su precio.
    var extras = 0;
    (CFG.casillas || []).forEach(function (c, i) { if (estado.casillas && estado.casillas[i]) extras += precioCasilla(c); });
    return { neto: productos - porCodigo + envio + extras, productos: productos, bruto: bruto, ahorro: bruto - productos, envio: envio, codigo: porCodigo, extras: extras };
  }
  function fijarOferta(i, inicial) {
    var o = ofertas(), n = o[i].cantidad, base = estado.lineas[0] || inicial || P.inicial;
    estado.oferta = i;
    while (estado.lineas.length < n) estado.lineas.push(estado.lineas[estado.lineas.length - 1] || base);
    estado.lineas.length = n;
  }

  /* ---------- pintar ---------- */
  function campo(nombre, etiqueta, attrs, opcional) {
    // Obligatorio: asterisco rojo (como Releasit); opcional: «(opcional)».
    return '<div class="bmf-campo"><label for="bmf-' + nombre + '">' + esc(etiqueta) + (opcional ? ' <span class="bmf-opc">(opcional)</span>' : ' <span class="bmf-req" aria-hidden="true">*</span>') + '</label>' +
      '<input id="bmf-' + nombre + '" name="' + nombre + '" ' + attrs + ' aria-describedby="bmf-' + nombre + '-e">' +
      '<p class="bmf-error" id="bmf-' + nombre + '-e" role="alert"></p></div>';
  }
  function lista(nombre, etiqueta) {
    return '<div class="bmf-campo"><label for="bmf-' + nombre + '">' + esc(etiqueta) + ' <span class="bmf-req" aria-hidden="true">*</span></label>' +
      '<select id="bmf-' + nombre + '" name="' + nombre + '" required aria-describedby="bmf-' + nombre + '-e"></select>' +
      '<p class="bmf-error" id="bmf-' + nombre + '-e" role="alert"></p></div>';
  }
  /* Partes del formulario en el orden que decide la tienda o la página (`orden`), con los bloques de texto e imagen donde se
     pusieron (`piezas`, cada una «antes de» una parte o al final). Una parte que falta en el orden va después, en el de fábrica. */
  var PARTES = ['producto', 'ofertas', 'extras', 'codigo', 'resumen', 'datos', 'boton'];
  function ordenPartes() {
    var pedido = String(CFG.orden || '').split(',').map(function (x) { return x.trim(); }).filter(function (x, i, a) { return PARTES.indexOf(x) >= 0 && a.indexOf(x) === i; });
    return pedido.concat(PARTES.filter(function (x) { return pedido.indexOf(x) < 0; }));
  }
  function pieza(x) {
    if (x.tipo === 'imagen') return x.imagen ? '<img class="bmf__imagen bmf-pieza" src="' + esc(x.imagen) + '" alt="" loading="lazy">' : '';
    if (!x.titulo && !x.texto) return '';
    var estilo = (x.fondo ? 'background:' + esc(x.fondo) + ';' : '') + (x.color ? 'color:' + esc(x.color) + ';' : '');
    return '<div class="bmf-pieza bmf-pieza--texto bmf-pieza--' + (x.alineacion === 'izquierda' ? 'izquierda' : 'centro') + (x.fondo ? ' bmf-pieza--fondo' : '') + '"' +
      (estilo ? ' style="' + estilo + '"' : '') + '>' +
      (x.titulo ? '<p class="bmf-pieza__titulo" data-bmf-variable="' + esc(x.titulo) + '"></p>' : '') +
      (x.texto ? '<p class="bmf-pieza__texto" data-bmf-variable="' + esc(x.texto) + '"></p>' : '') + '</div>';
  }
  function piezasEn(lugar) { return (CFG.piezas || []).filter(function (x) { return (x.posicion || 'datos') === lugar; }).map(pieza).join(''); }
  function armarPartes(f) { return ordenPartes().map(function (k) { return piezasEn(k) + f[k](); }).join('') + piezasEn('final'); }
  /* Íconos de botón (como Releasit: camión, carrito, bolsa, WhatsApp, candado). Dibujados aquí: sin fuentes ni archivos externos. */
  var ICONOS = {
    camion: '<path d="M3 6h11v9H3zM14 9h4l3 3v3h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
    carrito: '<path d="M3 4h2l2.4 11h10.2L20 8H6.2"/><circle cx="9" cy="19" r="1.6"/><circle cx="17" cy="19" r="1.6"/>',
    bolsa: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
    whatsapp: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9.5c.5 2 2 3.6 4 4.5l1.2-1.2 2 .9c-.3 1.2-1.3 1.8-2.5 1.6A7 7 0 0 1 8 9.7c-.2-1.2.4-2.2 1.6-2.5l.9 2z"/>',
    candado: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'
  };
  function icono(nombre) {
    return ICONOS[nombre] ? '<svg class="bmf__icono" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONOS[nombre] + '</svg>' : '';
  }
  function claseBoton(b) {
    b = b || {};
    return (b.forma === 'pildora' || b.forma === 'recto' ? ' bmf__boton--' + b.forma : '') + (b.animacion === 'latido' || b.animacion === 'sacudida' ? ' bmf__boton--' + b.animacion : '');
  }
  /* Precio de una casilla: con producto (upsell dentro del formulario), el de su variante con el descuento del bloque; sin producto,
     el número de la casilla (p. ej. envío prioritario). En centavos, redondeado como el resto. */
  function precioCasilla(c) {
    var paso = Math.pow(10, 2 - PAIS.dinero.decimales);
    if (c && c.producto && c.producto.precio) return Math.round(c.producto.precio * (100 - (Number(c.descuento) || 0)) / 100 / paso) * paso;
    return Math.round((Number(c && c.precio) || 0) * 100);
  }
  function construir() {
    var niveles = PAIS.direccion.niveles, campos = PAIS.direccion.campos, correo = CFG.correo || 'opcional';
    (CFG.campos || []).forEach(function (x, i) {
      REGLAS['extra' + i] = function (v) { return !x.obligatorio || v.trim() ? '' : 'Escribe ' + String(x.etiqueta).toLowerCase() + '.'; };
    });
    var h = '<dialog class="bmf' + (CFG.estilo === 'centro' ? ' bmf--centro' : '') + '" aria-labelledby="bmf-titulo">' +
      '<form class="bmf__caja" novalidate>' +
      (CFG.contador && CFG.contador.activo ? '<p class="bmf__contador bmf__contador--' + esc(CFG.contador.estilo || 'franja') + '" data-bmf-contador role="timer" aria-live="off"' +
        (CFG.contador.color ? ' style="--bmf-contador:' + esc(CFG.contador.color) + '"' : '') + '></p>' : '') +
      '<header class="bmf__cab"><div><h2 id="bmf-titulo" data-bmf-texto="titulo" data-bmf-defecto="Completa tu pedido"></h2>' +
      (T.subtitulo ? '<p class="bmf__sub" data-bmf-texto="subtitulo"></p>' : '') + '</div>' +
      '<button type="button" class="bmf__cerrar" data-bmf-cerrar aria-label="Cerrar">&times;</button></header>' +
      armarPartes({
        producto: function () { return ((CFG.mostrar_producto === false ? '' : '<div class="bmf__producto" data-bmf-producto></div>') +
              (CFG.imagenes && CFG.imagenes.arriba ? '<img class="bmf__imagen" src="' + esc(CFG.imagenes.arriba) + '" alt="" loading="lazy">' : '')); },
        ofertas: function () { return ('<div class="bmf__eleccion" data-bmf-eleccion hidden></div>' +
      '<fieldset class="bmf__ofertas" data-bmf-ofertas><legend class="bmf-oculto">Elige tu oferta</legend></fieldset>' +
      '<p class="bmf__oferta-nota" data-bmf-oferta-nota hidden></p>' +
              '<div class="bmf__unidades" data-bmf-unidades></div>'); },
        extras: function () { return ((CFG.casillas || []).map(function (c, i) {
                return '<label class="bmf-extra"><input type="checkbox" data-bmf-casilla="' + i + '"' + (c.marcada ? ' checked' : '') + '>' +
                  ((c.imagen || (c.producto && c.producto.imagen)) ? '<img src="' + esc(c.imagen || c.producto.imagen) + '" alt="" width="40" height="40" loading="lazy">' : '') +
                  '<span class="bmf-extra__txt"><b>' + esc(c.titulo) + '</b>' + (c.texto ? '<small>' + esc(c.texto) + '</small>' : '') + '</span>' +
                  '<b class="bmf-extra__precio">+ ' + dinero(precioCasilla(c)) +
            (c.producto && c.descuento && c.producto.precio ? '<s>' + dinero(c.producto.precio) + '</s>' : '') + '</b></label>';
              }).join('') +
              (CFG.regalos || []).map(function (g) {
                return '<div class="bmf-regalo">' + (g.imagen ? '<img src="' + esc(g.imagen) + '" alt="" width="40" height="40" loading="lazy">' : '<span class="bmf-regalo__icono" aria-hidden="true">🎁</span>') +
                  '<span class="bmf-extra__txt"><b>' + esc(g.titulo) + '</b>' + (g.texto ? '<small>' + esc(g.texto) + '</small>' : '') + '</span><b class="bmf-regalo__gratis">' + esc((CFG.metodo_envio || {}).gratis_texto || 'Gratis') + '</b></div>';
              }).join('')); },
        codigo: function () { return ((CFG.codigo && CFG.codigo.activo ? '<div class="bmf__codigo" data-bmf-codigo>' +
                '<button type="button" class="bmf__codigo-abrir" data-bmf-codigo-abrir aria-expanded="false">' + esc(CFG.codigo.texto || '¿Tienes un código de descuento?') + '</button>' +
                '<div class="bmf__codigo-fila" hidden><label class="bmf-oculto" for="bmf-codigo">Código de descuento</label>' +
                '<input id="bmf-codigo" type="text" autocomplete="off" autocapitalize="characters" maxlength="40" placeholder="Código" aria-describedby="bmf-codigo-e">' +
                '<button type="button" class="bmf__codigo-aplicar" data-bmf-codigo-aplicar>' + esc(CFG.codigo.boton || 'Aplicar') + '</button></div>' +
                '<p class="bmf-error" id="bmf-codigo-e" role="alert"></p><p class="bmf__codigo-ok" data-bmf-codigo-ok hidden></p></div>' : '')); },
        resumen: function () { return ('<div class="bmf__resumen" data-bmf-resumen aria-live="polite"></div>'); },
        datos: function () { return ('<h3 class="bmf__datos" data-bmf-texto="datos_titulo" data-bmf-defecto="¿A dónde te lo enviamos?"></h3>' +
              (junto ? campo('nombre', 'Nombre y apellido', 'type="text" autocomplete="name" maxlength="120" required')
                : '<div class="bmf__fila">' + campo('nombre', 'Nombre', 'type="text" autocomplete="given-name" maxlength="60" required') +
                  campo('apellido', 'Apellido', 'type="text" autocomplete="family-name" maxlength="60" required') + '</div>') +
              campo('telefono', 'Celular (WhatsApp)', 'type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="16" placeholder="' + esc(PAIS.telefono.ejemplo) + '" required') +
              '<div class="bmf__fila">' + lista('departamento', niveles[0].etiqueta) + lista('ciudad', niveles[1].etiqueta) + '</div>' +
              campo('direccion', campos[0].etiqueta, 'type="text" autocomplete="address-line1" maxlength="' + campos[0].max + '" placeholder="' + esc(campos[0].ejemplo) + '" required') +
              campo('complemento', campos[1].etiqueta, 'type="text" autocomplete="address-line2" maxlength="' + campos[1].max + '" placeholder="' + esc(campos[1].ejemplo) + '"' +
                (complementoOpcional ? '' : ' required'), complementoOpcional) +
              (CFG.campos || []).map(function (x, i) {
                return campo('extra' + i, x.etiqueta, 'type="text" maxlength="200" data-bmf-extra="' + i + '"' + (x.ejemplo ? ' placeholder="' + esc(x.ejemplo) + '"' : '') + (x.obligatorio ? ' required' : ''), !x.obligatorio);
              }).join('') +
              (correo === 'oculto' ? '' : campo('correo', 'Correo', 'type="email" autocomplete="email" maxlength="120" placeholder="tucorreo@ejemplo.com"' + (correo === 'obligatorio' ? ' required' : ''), correo === 'opcional')) +
              // Consentimiento de marketing (como Releasit): suscribe al cliente a correos y SMS de la tienda en Shopify. Los avisos del
              // pedido no dependen de esta casilla. Nace sin marcar salvo que la tienda decida otra cosa.
              (CFG.marketing && CFG.marketing.mostrar ? '<label class="bmf-casilla"><input type="checkbox" name="acepta_marketing"' + (CFG.marketing.marcada ? ' checked' : '') + '>' +
                '<span>' + esc(CFG.marketing.texto || 'Acepto recibir notificaciones de pedidos, nuevos productos y ofertas') + '</span></label>' : '')); },
        boton: function () { return ('<p class="bmf__mensaje" data-bmf-mensaje role="status" aria-live="polite"></p>' +
              '<button type="submit" class="bmf__boton' + claseBoton(CFG.boton) + '" data-bmf-enviar><span class="bmf__boton-linea">' + icono(CFG.boton && CFG.boton.icono) + '<span data-bmf-boton-texto data-bmf-texto="boton" data-bmf-defecto="Confirmar pedido"></span><b data-bmf-boton-total></b></span>' +
        (CFG.boton && CFG.boton.subtexto ? '<small class="bmf__boton-sub" data-bmf-boton-sub></small>' : '') + '</button>' +
              (T.nota_boton ? '<p class="bmf__nota" data-bmf-texto="nota_boton"></p>' : '') +
              (CFG.imagenes && CFG.imagenes.abajo ? '<img class="bmf__imagen bmf__imagen--abajo" src="' + esc(CFG.imagenes.abajo) + '" alt="" loading="lazy">' : '')); }
      }) +
      '<div data-bmf-propio-aqui></div>' +
      // El aviso de datos personales sale solo si la tienda lo enciende (titular, 2026-11-25: «no me parece necesario, quítalo»).
      (CFG.aviso_mostrar ? '<p class="bmf__aviso">' + (CFG.politica ? '<a href="' + esc(CFG.politica) + '" target="_blank" rel="noopener">' + esc(PAIS.aviso.texto) + '</a>' : esc(PAIS.aviso.texto)) + '</p>' : '') +
      '</form>' +
      '<div class="bmf__espera" data-bmf-espera hidden tabindex="-1" role="alertdialog" aria-labelledby="bmf-espera-t"></div>' +
      '<div class="bmf__embudo" data-bmf-embudo hidden tabindex="-1" aria-live="polite"></div>' +
      '<div class="bmf__listo" data-bmf-listo hidden tabindex="-1"><p class="bmf__check" aria-hidden="true">✓</p><p data-bmf-listo-texto></p>' +
      '<button type="button" class="bmf__boton" data-bmf-cerrar>Cerrar</button></div>' +
      '</dialog>';
    var w = document.createElement('div');
    w.innerHTML = h;
    dialogo = w.firstChild;
    dialogo.style.cssText = raiz.getAttribute('style') || '';
    document.body.appendChild(dialogo);
    var propio = raiz.querySelector('template[data-bmf-propio]');
    if (propio) dialogo.querySelector('[data-bmf-propio-aqui]').appendChild(propio.content.cloneNode(true));
    dialogo.addEventListener('click', function (e) {
      if (e.target === dialogo || e.target.closest('[data-bmf-cerrar]')) cerrar();
      if (e.target.closest('[data-bmf-espera-si]')) return responderEspera(true);
      if (e.target.closest('[data-bmf-espera-no]')) return responderEspera(false);
      if (e.target.closest('[data-bmf-codigo-abrir]')) return abrirCodigo();
      if (e.target.closest('[data-bmf-codigo-aplicar]')) return aplicarCodigo(dialogo.querySelector('#bmf-codigo').value, false);
      if (e.target.closest('[data-bmf-codigo-quitar]')) return quitarCodigo();
      if (e.target.closest('[data-bmf-cambiar]')) return volverAPagina();
      if (e.target.closest('[data-bmf-si]')) return responderPaso(true);
      if (e.target.closest('[data-bmf-no]')) return responderPaso(false);
      var mas = e.target.closest('[data-bmf-cant]');
      if (mas) return cambiarCantidadPaso(Number(mas.getAttribute('data-bmf-cant')));
      var of = e.target.closest('[data-bmf-oferta]');
      if (of) { fijarOferta(Number(of.getAttribute('data-bmf-oferta'))); pintarOfertas(); pintarUnidades(); pintarResumen(); revalidarCodigo(); sincronizarCarrito(); programarAbandono(); }
    });
    dialogo.addEventListener('cancel', function (e) {
      if (enviando) return e.preventDefault();
      if ((embudo && !embudo.fin) || debeEspera()) { e.preventDefault(); cerrar(); }
    });
    // Se cierra por la X, el fondo, «Cerrar» o Escape (nativo): siempre devuelve el desplazamiento y el foco.
    dialogo.addEventListener('close', function () {
      if (embudo) clearInterval(embudo.reloj);
      clearInterval(relojForm);
      if (dialogo.open) return; // el evento llegó tarde y ya se volvió a abrir
      document.documentElement.classList.remove('bmf-abierto');
      if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
    });
    dialogo.addEventListener('change', function (e) {
      var ca = e.target.getAttribute('data-bmf-casilla');
      if (ca !== null) { estado.casillas[Number(ca)] = e.target.checked; pintarResumen(); }
      var u = e.target.getAttribute('data-bmf-unidad'), op = e.target.getAttribute('data-bmf-op');
      if (u !== null) {
        var iu = Number(u);
        estado.lineas[iu] = op !== null ? varianteTrasCambio(P, estado.lineas[iu], Number(op), e.target.value) : e.target.value;
        conFoco(e.target, function () { if (iu === 0) pintarOfertas(); pintarUnidades(); });
        pintarResumen(); revalidarCodigo(); sincronizarCarrito();
      }
      var pu = e.target.getAttribute('data-bmf-paso-unidad');
      if (pu !== null && embudo) {
        var ip = Number(pu), pp = CFG.embudo[embudo.paso - 1];
        embudo.lineas[ip] = op !== null ? varianteTrasCambio(pp.producto, embudo.lineas[ip], Number(op), e.target.value) : e.target.value;
        conFoco(e.target, function () { dialogo.querySelector('[data-bmf-paso-unidades]').innerHTML = unidadesPaso(pp); });
        pintarPrecioPaso();
      }
      if (e.target.name === 'departamento') { llenarCiudades(e.target.value, ''); }
      if (e.target.name in REGLAS) validar(e.target.name);
    });
    dialogo.addEventListener('focusout', function (e) { if (e.target.name in REGLAS && e.target.value) validar(e.target.name); });
    dialogo.addEventListener('input', programarAbandono);
    dialogo.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      // Enter dentro del código lo aplica; el botón «Confirmar pedido» siempre envía.
      var porBoton = e.submitter && e.submitter.hasAttribute('data-bmf-enviar');
      if (!porBoton && document.activeElement && document.activeElement.id === 'bmf-codigo') return aplicarCodigo(document.activeElement.value, false);
      enviar();
    });
    llenarDepartamentos();
  }
  /* Las ofertas de cantidad en uno de dos diseños (los decide la tienda o la página): «lista» (filas con su radio, como Releasit) o
     «tarjetas» (columnas con foto arriba, precio, «Ahorra X %» y «Seleccionar», como el diseño de Releasit Pro). `attr` distingue el
     formulario (data-bmf-oferta) de la página (data-bmp-oferta). */
  var TARJETAS = CFG.ofertas_estilo && CFG.ofertas_estilo.diseno === 'tarjetas';
  var COLORES_AHORRO = ['#2e9e48', '#2f5bd3', '#e0670b', '#8e44ad'];
  function htmlOfertas(sel, lineas, attr, vals) {
    var o = ofertas(), v1 = variante(lineas[0]) || variante(P.inicial) || P.variantes[0], precio1 = v1.precio;
    // Precio anterior: el de la variante por las unidades o, si la tienda lo pide, el precio de comparación de Shopify (como
    // Releasit: el descuento se sigue calculando sobre el precio real).
    var antes1 = CFG.ofertas_estilo && CFG.ofertas_estilo.comparacion ? Math.max(v1.antes || 0, precio1) : precio1;
    var sinFoto = CFG.ofertas_estilo && CFG.ofertas_estilo.sin_foto, foto1 = v1.imagen || P.imagen;
    var paso = Math.pow(10, 2 - PAIS.dinero.decimales);
    return o.map(function (x, i) {
      var bruto = precio1 * x.cantidad, neto = Math.round((bruto - descuentoOferta(x, bruto)) / paso) * paso, antes = antes1 * x.cantidad;
      var pct = antes > neto ? Math.round((antes - neto) * 100 / antes) : 0, es = i === sel, foto = x.imagen || foto1;
      var titulo = esc(conVariables(x.titulo || (x.cantidad + ' ' + (CFG.unidad || 'Unidad')), vals));
      var colores = function (fondo) {
        var f = x.placa_color || fondo, c = x.placa_texto_color;
        return (f || c) ? ' style="' + (f ? 'background:' + esc(f) + ';' : '') + (c ? 'color:' + esc(c) + ';' : '') + '"' : '';
      };
      var insignia = x.insignia ? '<span class="bmf-oferta__insignia">' + esc(conVariables(x.insignia, vals)) + '</span>' : '';
      var tachado = neto < antes && !x.sin_antes ? '<s>' + dinero(antes) + '</s>' : '';
      if (TARJETAS) {
        // En la tarjeta, la franja de color es la etiqueta de la oferta o, sin etiqueta, «Ahorra X %».
        var franja = x.placa ? esc(conVariables(x.placa, vals)) : pct ? 'Ahorra ' + pct + ' %' : '';
        return '<button type="button" class="bmf-tarjeta' + (es ? ' is-sel' : '') + (x.insignia ? ' bmf-tarjeta--insignia' : '') + '" ' + attr + '="' + i + '" role="radio" aria-checked="' + es + '">' +
          insignia + (!sinFoto && foto ? '<span class="bmf-tarjeta__foto"><img src="' + esc(foto) + '" alt="" loading="lazy"></span>' : '') +
          '<span class="bmf-tarjeta__titulo">' + titulo + '</span><b class="bmf-tarjeta__precio">' + dinero(neto) + '</b>' + tachado +
          (franja ? '<span class="bmf-tarjeta__ahorro"' + colores(x.placa ? '' : COLORES_AHORRO[i % COLORES_AHORRO.length]) + '>' + franja + '</span>' : '') +
          '<span class="bmf-tarjeta__elegir">' + esc(es ? (CFG.ofertas_estilo.elegida || 'Seleccionado') : (CFG.ofertas_estilo.boton || 'Seleccionar')) + '</span></button>';
      }
      var placa = x.placa ? '<span class="bmf-oferta__placa"' + colores('') + '>' + esc(conVariables(x.placa, vals)) + '</span>' : '';
      return '<button type="button" class="bmf-oferta' + (es ? ' is-sel' : '') + (x.insignia ? ' bmf-oferta--insignia' : '') + '" ' + attr + '="' + i + '" role="radio" aria-checked="' + es + '">' +
        insignia + '<span class="bmf-oferta__radio" aria-hidden="true"></span>' +
        (!sinFoto && foto ? '<img class="bmf-oferta__foto" src="' + esc(foto) + '" alt="" width="44" height="44" loading="lazy">' : '') +
        '<span class="bmf-oferta__txt"><b>' + titulo + '</b>' + (pct ? '<small>Ahorras ' + pct + ' %</small>' : '') + placa + '</span>' +
        '<span class="bmf-oferta__precio">' + dinero(neto) + tachado + '</span></button>';
    }).join('');
  }
  /* Tallas y colores junto a las ofertas: dentro de la fila elegida (lista) o debajo de las tarjetas. */
  function ubicarUnidades(cont, unidades) {
    if (!unidades) return;
    var elegida = cont.querySelector('.is-sel'), dentro = !TARJETAS && elegida && VAR.en_oferta !== false;
    if (dentro) elegida.parentNode.insertBefore(unidades, elegida.nextSibling);
    else cont.parentNode.insertBefore(unidades, cont.nextSibling);
    unidades.classList.toggle('bmf__unidades--en-oferta', !!dentro);
    unidades.classList.toggle('bmf__unidades--bajo', !!(TARJETAS && VAR.en_oferta !== false));
  }
  function pintarOfertas() {
    var cont = dialogo.querySelector('[data-bmf-ofertas]'), o = ofertas();
    var eleccion = dialogo.querySelector('[data-bmf-eleccion]');
    // Con las ofertas en la página, el formulario solo muestra lo que eligió (con «Cambiar»).
    if (EN_PAGINA) { cont.hidden = true; pintarEleccion(eleccion); return; }
    if (o.length < 2) { cont.hidden = true; return; }
    cont.hidden = false;
    cont.classList.toggle('bmf__ofertas--tarjetas', TARJETAS);
    var unidades = dialogo.querySelector('[data-bmf-unidades]');
    if (unidades && unidades.parentNode === cont) cont.parentNode.insertBefore(unidades, cont.nextSibling);
    cont.innerHTML = '<legend class="bmf-oculto">Elige tu oferta</legend>' + htmlOfertas(estado.oferta, estado.lineas, 'data-bmf-oferta', valores());
    ubicarUnidades(cont, unidades);
  }
  function pintarEleccion(c) {
    if (!c) return;
    var x = ofertas()[estado.oferta] || {}, vals = valores();
    var tallas = multi && VAR.modo !== 'primera' ? estado.lineas.map(function (id, i) {
      var v = variante(id);
      return '<li>' + (estado.lineas.length > 1 ? esc((CFG.unidad || 'Unidad') + ' ' + (i + 1)) + ': ' : '') + esc(v ? v.titulo : '') + '</li>';
    }).join('') : '';
    c.hidden = false;
    c.innerHTML = '<div><b>' + esc(conVariables(x.titulo || (x.cantidad + ' ' + (CFG.unidad || 'Unidad')), vals)) + '</b>' +
      (tallas ? '<ul>' + tallas + '</ul>' : '') + '</div><button type="button" class="bmf__cambiar" data-bmf-cambiar>Cambiar</button>';
  }
  function pintarUnidades() {
    var cont = dialogo.querySelector('[data-bmf-unidades]');
    if (!multi || VAR.modo === 'primera' || EN_PAGINA) { cont.innerHTML = ''; cont.hidden = true; return; }
    cont.hidden = false;
    cont.innerHTML = estado.lineas.map(function (id, i) { return selectoresUnidad(P, id, i, estado.lineas.length, 'data-bmf-unidad', 'bmf-u'); }).join('');
  }
  function fotoElegida() { var v = variante(estado && estado.lineas[0]); return (v && v.imagen) || P.imagen; }
  function pintarProducto(t) {
    var c = dialogo.querySelector('[data-bmf-producto]');
    if (!c) return;
    var v = variante(estado.lineas[0]), foto = fotoElegida();
    c.innerHTML = '<span class="bmf__foto">' + (foto ? '<img src="' + esc(foto) + '" alt="" width="64" height="64" loading="lazy">' : '') +
      '<span class="bmf__cant" aria-label="' + estado.lineas.length + ' unidades">' + estado.lineas.length + '</span></span>' +
      '<span class="bmf__nombre">' + esc(P.titulo) + (multi && v && estado.lineas.length === 1 ? '<small>' + esc(v.titulo) + '</small>' : '') + '</span>' +
      '<b class="bmf__precio">' + dinero(t.neto) + '</b>';
  }
  function pintarResumen() {
    var t = total();
    pintarProducto(t);
    // Como el checkout de Releasit: subtotal, envío (opcional), descuentos en rojo y total; debajo, el método de envío.
    var R = CFG.resumen || {}, E = CFG.metodo_envio || {}, gratis = esc(E.gratis_texto || 'Gratis');
    var valorEnvio = t.envio ? dinero(t.envio) : gratis;
    dialogo.querySelector('[data-bmf-resumen]').innerHTML =
      '<div class="bmf__cuenta">' +
      '<p><span>' + esc(R.subtotal || 'Subtotal') + '</span><b>' + dinero(t.bruto) + '</b></p>' +
      (R.envio ? '<p><span>' + esc(R.envio_texto || 'Envío') + '</span><b>' + valorEnvio + '</b></p>' : '') +
      (t.ahorro > 0 ? '<p class="bmf__descuento"><span>' + esc(R.descuentos || 'Descuentos') + ' <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M21.4 11.6 12.4 2.6A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7c0 .5.2 1 .6 1.4l9 9a2 2 0 0 0 2.8 0l7-7a2 2 0 0 0 0-2.8ZM6.5 8A1.5 1.5 0 1 1 6.5 5a1.5 1.5 0 0 1 0 3Z"/></svg></span><b>- ' + dinero(t.ahorro) + '</b></p>' : '') +
      (estado.codigo ? '<p class="bmf__descuento"><span>' + esc(estado.codigo.codigo) + '</span><b>' +
        (estado.codigo.tipo === 'envio_gratis' ? esc(E.gratis_texto || 'Envío gratis') : '- ' + dinero(t.codigo)) + '</b></p>' : '') +
      (CFG.casillas || []).map(function (c, i) {
        return estado.casillas && estado.casillas[i] ? '<p><span>' + esc(c.titulo) + '</span><b>' + dinero(precioCasilla(c)) + '</b></p>' : '';
      }).join('') +
      (CFG.regalos || []).map(function (g) { return '<p class="bmf__regalo-linea"><span>🎁 ' + esc(g.titulo) + '</span><b>' + gratis + '</b></p>'; }).join('') +
      '<p class="bmf__total"><span>' + esc(R.total || 'Total') + '</span><b>' + dinero(t.neto) + '</b></p></div>' +
      (E.mostrar === false ? '' : '<p class="bmf__metodo-titulo">' + esc(E.titulo || 'Método de envío') + '</p>' +
        '<div class="bmf__metodo"><span class="bmf__metodo-radio" aria-hidden="true"></span>' +
        (E.icono ? '<img src="' + esc(E.icono) + '" alt="" width="28" height="28" loading="lazy">' : '') +
        '<span class="bmf__metodo-nombre">' + esc(conVariables(E.texto || T.envio_texto || 'Envío gratis')) + '</span><b>' + valorEnvio + '</b></div>');
    // Si el texto del botón ya lleva el total como variable («CONFIRMAR PEDIDO POR {order_total}»), no se repite al lado.
    var textoBoton = String((ofertas()[estado.oferta] || {}).boton || T.boton || '');
    dialogo.querySelector('[data-bmf-boton-total]').textContent = /\{(total|order_total)\}/.test(textoBoton) ? '' : ' · ' + dinero(t.neto);
    refrescarTextos();
  }
  function llenarDepartamentos() {
    var sel = dialogo.querySelector('[name=departamento]');
    // País sin lista de respaldo (p. ej. El Salvador): espera la cobertura de la tienda.
    if (!LUGARES.length) { sel.innerHTML = '<option value="">' + (sinLugares ? 'No disponible' : 'Cargando…') + '</option>'; sel.disabled = true; llenarCiudades('', ''); return; }
    sel.disabled = false;
    sel.innerHTML = '<option value="">Elige</option>' + LUGARES.map(function (d) { return '<option value="' + esc(d.c) + '">' + esc(d.n) + '</option>'; }).join('');
    llenarCiudades('', '');
  }
  function llenarCiudades(codigo, elegida) {
    var sel = dialogo.querySelector('[name=ciudad]'), d = LUGARES.filter(function (x) { return x.c === codigo; })[0];
    sel.innerHTML = '<option value="">Elige</option>' +
      (d ? d.ciudades.map(function (c) {
        return '<option value="' + esc(c.nombre) + '"' + (c.id ? ' data-id="' + esc(c.id) + '"' : '') + (c.nombre === elegida ? ' selected' : '') + '>' + esc(c.nombre) + '</option>';
      }).join('') : '');
    sel.disabled = !d;
  }

  /* ---------- lugares: cobertura de la tienda o lista de respaldo ---------- */
  // Respaldo: la lista del país que trae la sección (ciudades como texto, sin id). Si la app tiene cargado el catálogo de la logística
  // de la tienda, la cobertura llega al abrir (GET /apps/bm/cobertura) con ids y nombres EXACTOS de la logística y la reemplaza.
  var LUGARES = PAIS.lugares.map(function (d) {
    return { c: d.c, id: null, n: d.n, ciudades: d.ciudades.map(function (x) { return typeof x === 'string' ? { id: null, nombre: x } : x; }) };
  });
  var sinLugares = false;
  function marcarSinLugares() {
    if (LUGARES.length || !dialogo) return;
    sinLugares = true;
    llenarDepartamentos();
    mensaje('No pudimos cargar los lugares de entrega. Cierra y vuelve a abrir el formulario en un momento.', 'error');
    var b = dialogo.querySelector('[data-bmf-enviar]'); if (b) b.disabled = true;
  }
  function usarCobertura(cob) {
    if (!cob || !cob.departamentos || !cob.departamentos.length) return;
    var nuevos = cob.departamentos.filter(function (d) { return d.codigo; }).map(function (d) {
      return { c: d.codigo, id: d.id, n: d.nombre, ciudades: d.ciudades.map(function (x) { return { id: x.id, nombre: x.nombre }; }) };
    });
    if (!nuevos.length) return;
    LUGARES = nuevos;
    if (!dialogo) return;
    if (sinLugares) { sinLugares = false; mensaje('', ''); var be = dialogo.querySelector('[data-bmf-enviar]'); if (be) be.disabled = false; }
    var dep = dialogo.querySelector('[name=departamento]'), ciu = dialogo.querySelector('[name=ciudad]');
    var antesDep = dep.value, antesCiu = ciu.value;
    llenarDepartamentos();
    if (antesDep && LUGARES.some(function (d) { return d.c === antesDep; })) { dep.value = antesDep; llenarCiudades(antesDep, antesCiu); }
  }

  /* ---------- código de descuento ---------- */
  function urlHermana(nombre) { return (CFG.envio || '/apps/bm/pedido').replace(/pedido(\?.*)?$/, nombre + '$1'); }
  function abrirCodigo() {
    var b = dialogo.querySelector('[data-bmf-codigo-abrir]'), fila = dialogo.querySelector('.bmf__codigo-fila');
    fila.hidden = false; b.setAttribute('aria-expanded', 'true'); dialogo.querySelector('#bmf-codigo').focus();
  }
  function pintarCodigo(error) {
    var c = dialogo.querySelector('[data-bmf-codigo]');
    if (!c) return;
    var ok = c.querySelector('[data-bmf-codigo-ok]'), e = c.querySelector('#bmf-codigo-e'), inp = c.querySelector('#bmf-codigo');
    e.textContent = error || ''; inp.setAttribute('aria-invalid', error ? 'true' : 'false');
    ok.hidden = !estado.codigo;
    ok.innerHTML = estado.codigo ? '✓ <b>' + esc(estado.codigo.codigo) + '</b> aplicado <button type="button" data-bmf-codigo-quitar>Quitar</button>' : '';
  }
  function aplicarCodigo(texto, silencioso) {
    var codigo = String(texto || '').trim();
    if (!codigo) return pintarCodigo('Escribe el código.');
    var boton = dialogo.querySelector('[data-bmf-codigo-aplicar]'), t = total(), o = ofertas()[estado.oferta] || {};
    var ids = estado.lineas.map(String).filter(function (x, i, a) { return a.indexOf(x) === i; });
    boton.disabled = true; boton.setAttribute('aria-busy', 'true');
    return fetch(urlHermana('descuento'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ clave: estado.clave, codigo: codigo, producto_id: String(P.id), variante_ids: ids, cantidad: estado.lineas.length,
        subtotal: t.bruto, con_oferta: !!o.descuento }) })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (j) {
        boton.disabled = false; boton.removeAttribute('aria-busy');
        if (j.ok && j.regla) { estado.codigo = j.regla; pintarResumen(); return pintarCodigo(''); }
        var antes = estado.codigo; estado.codigo = null; pintarResumen();
        pintarCodigo(silencioso && antes ? 'Tu código ya no aplica a esta elección: ' + (j.mensaje || 'revísalo.') : (j.mensaje || 'Código de descuento no válido.'));
      })
      .catch(function () { boton.disabled = false; boton.removeAttribute('aria-busy'); pintarCodigo('No pudimos revisar el código. Intenta de nuevo.'); });
  }
  function revalidarCodigo() { if (estado.codigo) aplicarCodigo(estado.codigo.codigo, true); }
  function quitarCodigo() { estado.codigo = null; dialogo.querySelector('#bmf-codigo').value = ''; pintarResumen(); pintarCodigo(''); }

  /* ---------- validar ---------- */
  var REGLAS = {
    nombre: function (v) {
      if (junto) return partirNombre(v) ? '' : 'Escribe tu nombre y tu apellido.';
      return v.trim().length >= 2 ? '' : 'Escribe tu nombre.';
    },
    apellido: function (v) { return junto || v.trim().length >= 2 ? '' : 'Escribe tu apellido.'; },
    telefono: function (v) { return celular(v) ? '' : 'Escribe un celular de ' + PAIS.telefono.digitos + ' dígitos (ej. ' + PAIS.telefono.ejemplo + ').'; },
    departamento: function (v) { return v ? '' : 'Elige tu ' + PAIS.direccion.niveles[0].etiqueta.toLowerCase() + '.'; },
    ciudad: function (v) { return v ? '' : 'Elige tu ' + PAIS.direccion.niveles[1].etiqueta.toLowerCase() + '.'; },
    direccion: function (v) { return v.trim().length >= PAIS.direccion.campos[0].min ? '' : 'Escribe tu dirección completa.'; },
    complemento: function (v) {
      if (complementoOpcional && !v.trim()) return '';
      return v.trim().length >= PAIS.direccion.campos[1].min ? '' : 'Escribe barrio, apartamento o una referencia.';
    },
    correo: function (v) {
      if (!v.trim()) return CFG.correo === 'obligatorio' ? 'Escribe tu correo.' : '';
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'Revisa el correo.';
    }
  };
  // «Nombre y apellido» en un campo: la primera palabra es el nombre y el resto el apellido (como lo pide el pedido).
  function partirNombre(v) {
    var p = String(v || '').trim().split(/\s+/);
    return p.length >= 2 && p[0].length >= 2 && p.slice(1).join(' ').length >= 2 ? { nombre: p[0], apellido: p.slice(1).join(' ') } : null;
  }
  function marcar(nombre, msg) {
    var c = dialogo.querySelector('[name=' + nombre + ']'), e = dialogo.querySelector('#bmf-' + nombre + '-e');
    if (!c || !e) return;
    e.textContent = msg || '';
    c.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }
  function validar(nombre) {
    var c = dialogo.querySelector('[name=' + nombre + ']');
    if (!c) return '';
    var m = REGLAS[nombre](c.value || '');
    marcar(nombre, m);
    return m;
  }

  /* ---------- abrir y cerrar ---------- */
  function abrir(boton) {
    if (!dialogo) construir();
    sondear(boton);
    ultimoFoco = boton || document.activeElement;
    var o = ofertas(), cant = boton && Number(boton.getAttribute('data-quantity')), idx = boton && Number(boton.getAttribute('data-oferta'));
    var elegida = -1;
    if (idx >= 1 && idx <= o.length) elegida = idx - 1;
    else if (cant >= 1) o.forEach(function (x, i) { if (elegida < 0 && x.cantidad === cant) elegida = i; });
    if (elegida < 0) o.forEach(function (x, i) { if (elegida < 0 && x.destacada) elegida = i; });
    if (EN_PAGINA && pag) elegida = pag.oferta;
    var url = new URLSearchParams(location.search).get('variant');
    var inicial = (boton && boton.getAttribute('data-variant-id')) || (variante(url) ? url : P.inicial);
    estado = { clave: nuevaClave(), oferta: 0, lineas: [], codigo: null, downsell: 0,
      casillas: (CFG.casillas || []).map(function (c, i) { var x = dialogo.querySelector('[data-bmf-casilla="' + i + '"]'); if (x) x.checked = !!c.marcada; return !!c.marcada; }) };
    fijarOferta(Math.max(0, elegida), inicial);
    estado.lineas = EN_PAGINA && pag ? pag.lineas.slice() : estado.lineas.map(function () { return inicial; });
    pintarOfertas(); pintarUnidades(); pintarResumen();
    sincronizarCarrito();
    var previos = CFG.recordar ? guardado(localStorage, CLAVE_DATOS) : null;
    if (previos) {
      ['nombre', 'apellido', 'telefono', 'direccion', 'complemento', 'correo'].forEach(function (n) {
        var c = dialogo.querySelector('[name=' + n + ']'); if (c && previos[n] && !c.value) c.value = previos[n];
      });
      var nom = dialogo.querySelector('[name=nombre]');
      if (junto && previos.apellido && nom.value === previos.nombre) nom.value = previos.nombre + ' ' + previos.apellido;
      var dep = dialogo.querySelector('[name=departamento]');
      if (previos.departamento && !dep.value) { dep.value = previos.departamento; llenarCiudades(dep.value, previos.ciudad || ''); }
    }
    dialogo.querySelector('form').hidden = false;
    dialogo.querySelector('[data-bmf-listo]').hidden = true;
    dialogo.querySelector('[data-bmf-embudo]').hidden = true;
    dialogo.querySelector('[data-bmf-espera]').hidden = true;
    if (embudo) clearInterval(embudo.reloj);
    embudo = null;
    mensaje('', '');
    pintarCodigo('');
    iniciarContador();
    pixel('InitiateCheckout', datosPixel(total()), 'ic-' + estado.clave);
    if (typeof dialogo.showModal === 'function') dialogo.showModal(); else dialogo.setAttribute('open', '');
    document.documentElement.classList.add('bmf-abierto');
    var primero = dialogo.querySelector('[name=nombre]');
    if (primero && !primero.value) setTimeout(function () { primero.focus(); }, 60);
  }
  /* Contador del formulario (opcional, lo decide cada tienda): empieza al abrir y sigue igual en la misma visita (no se reinicia
     al cerrar y volver a abrir). Al terminar se oculta, vuelve a empezar o se queda en 0:00, según la sección. */
  var relojForm = null;
  function iniciarContador() {
    var k = CFG.contador, n = dialogo.querySelector('[data-bmf-contador]');
    if (!k || !k.activo || !n) return;
    var dur = Math.max(1, Number(k.minutos) || 10) * 60000, clave = 'bm_formulario_contador_' + P.id;
    var inicio = Number(guardado(sessionStorage, clave)) || 0;
    if (!inicio) { inicio = Date.now(); guardar(sessionStorage, clave, inicio); }
    clearInterval(relojForm);
    var tic = function () {
      var resta = inicio + dur - Date.now();
      if (resta <= 0) {
        if (k.al_terminar === 'reiniciar') { inicio = Date.now(); guardar(sessionStorage, clave, inicio); resta = dur; }
        else if (k.al_terminar === 'cero') { resta = 0; clearInterval(relojForm); }
        else { n.hidden = true; clearInterval(relojForm); return; }
      }
      var s = Math.ceil(resta / 1000), t = Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
      var vals = valores(); vals.tiempo = t;
      var texto = conVariables(k.texto || 'Tu oferta está reservada por {tiempo}', vals);
      n.hidden = false;
      n.innerHTML = esc(texto).replace(esc(t), '<b>' + esc(t) + '</b>');
    };
    tic(); relojForm = setInterval(tic, 1000);
  }
  function cerrar() {
    if (enviando || !dialogo) return;
    if (embudo) clearInterval(embudo.reloj);
    // Salir de una oferta después de comprar no cancela nada: lleva a gracias (y en modo real, a su página).
    if (embudo && !embudo.fin) return gracias(embudo.respuesta);
    if (debeEspera()) return mostrarEspera();
    if (!dialogo.querySelector('form').hidden) avisarAbandono();
    if (dialogo.close) dialogo.close(); else dialogo.removeAttribute('open');
    document.documentElement.classList.remove('bmf-abierto');
  }
  /* «¡Espera!»: si intenta cerrar sin pedir, una vez por visita, un descuento extra (lo decide la tienda). Si dice «No, gracias»,
     no se le vuelve a ofrecer en ese producto durante `recordar_dias` (en su navegador; 0 = solo esta visita). */
  var CLAVE_ESPERA = 'bm_formulario_espera_' + P.id, CLAVE_ESPERA_NO = 'bm_formulario_espera_no_' + P.id;
  function rechazoVigente() {
    var dias = Number(CFG.downsell && CFG.downsell.recordar_dias), cuando = Number(guardado(localStorage, CLAVE_ESPERA_NO)) || 0;
    return dias > 0 && cuando > 0 && Date.now() - cuando < dias * 86400000;
  }
  function debeEspera() {
    var k = CFG.downsell;
    return !!(k && k.activo && estado && !estado.downsell && !embudo && !dialogo.querySelector('form').hidden && !guardado(sessionStorage, CLAVE_ESPERA) && !rechazoVigente());
  }
  function mostrarEspera() {
    guardar(sessionStorage, CLAVE_ESPERA, 1);
    var k = CFG.downsell, c = dialogo.querySelector('[data-bmf-espera]');
    var antes = estado.downsell; estado.downsell = k.descuento; var conDesc = total(); estado.downsell = antes;
    var vals = valores(); vals.descuento = k.descuento + ' %'; vals.total = dinero(conDesc.neto);
    c.innerHTML = '<p class="bmf__espera-icono" aria-hidden="true">🎁</p><h3 id="bmf-espera-t">' + esc(conVariables(k.titulo || '¡Espera! Te damos {descuento} extra', vals)) + '</h3>' +
      (k.texto ? '<p>' + esc(conVariables(k.texto, vals)) + '</p>' : '') +
      (k.placa ? '<p class="bmf__espera-placa">' + esc(conVariables(k.placa, vals)) + '</p>' : '') +
      '<button type="button" class="bmf__boton" data-bmf-espera-si>' + esc(conVariables(k.si || 'Quiero mi descuento', vals)) + '</button>' +
      '<button type="button" class="bmf__no" data-bmf-espera-no>' + esc(conVariables(k.no || 'No, gracias', vals)) + '</button>';
    c.hidden = false; c.focus();
  }
  function responderEspera(acepta) {
    dialogo.querySelector('[data-bmf-espera]').hidden = true;
    if (!acepta) { guardar(localStorage, CLAVE_ESPERA_NO, Date.now()); return cerrar(); }
    estado.downsell = CFG.downsell.descuento;
    pintarOfertas(); pintarResumen(); revalidarCodigo();
    var primero = dialogo.querySelector('[aria-invalid="true"]') || dialogo.querySelector('[name=nombre]');
    if (primero) primero.focus();
  }

  /* ---------- pixel de Meta (navegador) ---------- */
  // InitiateCheckout al abrir y Purchase al confirmar (no en simulación), con el MISMO id que el Purchase del servidor (la clave del
  // envío) para que Meta no lo cuente dos veces. Usa el pixel que ya carga la página; si no hay, el ID de la sección.
  // TikTok (2026-12-02): los MISMOS eventos con el MISMO id (event_id) van también al pixel de TikTok si la tienda lo conectó.
  function pixel(evento, datos, id) {
    pixelTiktok(evento, datos, id);
    if (!CFG.pixel || CFG.pixel.eventos === false) return;
    try {
      if (typeof window.fbq !== 'function' && CFG.pixel.id) {
        (function (f, b, e, v, n, t, s2) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
          if (!f._fbq) f._fbq = n; n.push = n; n.loaded = true; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = true; t.src = v;
          s2 = b.getElementsByTagName(e)[0]; s2.parentNode.insertBefore(t, s2); })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
        window.fbq('init', String(CFG.pixel.id));
      }
      if (typeof window.fbq === 'function') window.fbq('track', evento, datos, { eventID: id });
    } catch (e) { /* el pixel nunca frena el pedido */ }
  }
  // Pixel de TikTok (código base oficial de TikTok: ttq.load + ttq.page; los eventos con ttq.track(evento, datos, {event_id})). Mismos
  // nombres que Meta (InitiateCheckout, Purchase: eventos estándar de TikTok). Sin código del pixel no carga ni manda nada; un error
  // nunca frena el pedido ni el pixel de Meta.
  function pixelTiktok(evento, datos, id) {
    var cod = CFG.tiktok && CFG.tiktok.id ? String(CFG.tiktok.id) : '';
    if (!cod || !/^[A-Z0-9]{10,40}$/i.test(cod)) return;
    try {
      if (!window.ttq || typeof window.ttq.track !== 'function') {
        !function (w, d, t) { w.TiktokAnalyticsObject = t; var ttq = w[t] = w[t] || []; ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie'];
          ttq.setAndDefer = function (t, e) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; };
          for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
          ttq.instance = function (t) { for (var e = ttq._i[t] || [], n = 0; n < ttq.methods.length; n++) ttq.setAndDefer(e, ttq.methods[n]); return e; };
          ttq.load = function (e, n) { var i = 'https://analytics.tiktok.com/i18n/pixel/events.js'; ttq._i = ttq._i || {}; ttq._i[e] = []; ttq._i[e]._u = i; ttq._t = ttq._t || {}; ttq._t[e] = +new Date; ttq._o = ttq._o || {}; ttq._o[e] = n || {};
            var o = d.createElement('script'); o.type = 'text/javascript'; o.async = !0; o.src = i + '?sdkid=' + e + '&lib=' + t; var a = d.getElementsByTagName('script')[0]; a.parentNode.insertBefore(o, a); };
        }(window, document, 'ttq');
      }
      if (!window.BMFormularioTiktok) { window.BMFormularioTiktok = cod; window.ttq.load(cod); window.ttq.page(); }
      var cuenta = {};
      estado.lineas.forEach(function (v) { cuenta[String(v)] = (cuenta[String(v)] || 0) + 1; });
      var props = { value: datos.value, currency: datos.currency, content_type: 'product',
        contents: Object.keys(cuenta).map(function (v) { return { content_id: v, quantity: cuenta[v] }; }) };
      window.ttq.track(evento, props, { event_id: id });
    } catch (e) { /* el pixel nunca frena el pedido */ }
  }
  function datosPixel(t) {
    return { value: Math.round(t.neto) / 100, currency: CFG.moneda || 'COP', content_type: 'product',
      content_ids: estado.lineas.map(String), num_items: estado.lineas.length };
  }

  function aReleasit(boton) {
    // El formulario está apagado o sin configurar en la app: el clic vuelve a Releasit como si esta sección no existiera, y
    // el resto de la visita también. Sin botón de Releasit visible, se repite el clic en el botón original (el CTA del kit
    // espera a que Releasit cargue).
    apagado = true;
    guardar(sessionStorage, CLAVE_APAGADO, 1);
    var r = Array.prototype.slice.call(document.querySelectorAll(RELEASIT)).filter(function (x) { return x.offsetWidth * x.offsetHeight; })[0];
    var destino = r || boton || ultimoFoco;
    if (dialogo && dialogo.open) { enviando = false; cerrar(); }
    if (destino && destino.click && !(dialogo && dialogo.contains(destino))) { cederReleasit = true; destino.click(); }
  }
  // Al abrir por primera vez: una consulta vacía dice si la app tiene el formulario encendido para esta tienda (404 «apagado»)
  // o sin configurar (503), antes de que la persona escriba. Encendido responde 422 (faltan los datos) y no guarda nada.
  function sondear(boton) {
    if (sondeo) return;
    // Una sola consulta: si el formulario está encendido en la app (404 «apagado» → Releasit) y la cobertura de la tienda.
    sondeo = fetch(urlHermana('cobertura'), { method: 'GET', headers: { 'Accept': 'application/json' }, credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
        var no = (r.status === 404 && j.codigo === 'apagado') || (r.status === 503 && (j.codigo === 'sin_credencial' || j.codigo === 'sin_configurar'));
        if (no && !enviando) return aReleasit(boton);
        if (j.ok) usarCobertura(j.cobertura);
        if (!LUGARES.length) marcarSinLugares();
      }); })
      .catch(function () { sondeo = null; if (!LUGARES.length) marcarSinLugares(); });
  }

  /* ---------- enviar ---------- */
  function mensaje(txt, tipo) {
    var m = dialogo.querySelector('[data-bmf-mensaje]');
    m.textContent = txt; m.className = 'bmf__mensaje' + (tipo ? ' bmf__mensaje--' + tipo : '');
  }
  function ocupado(si) {
    enviando = si;
    var b = dialogo.querySelector('[data-bmf-enviar]');
    b.disabled = si; b.setAttribute('aria-busy', si ? 'true' : 'false');
    dialogo.querySelector('[data-bmf-boton-texto]').textContent = si ? 'Enviando…' : conVariables((ofertas()[estado.oferta] || {}).boton || T.boton || 'Confirmar pedido');
  }
  /* ---------- carrito de Shopify y carrito abandonado (como Releasit) ---------- */
  // Al abrir, el producto elegido queda en el carrito de Shopify (solo ese, como Releasit con «solo el producto actual»): así Shopify ve
  // el carrito activo en la Vista en vivo y en su embudo. Se mantiene al día con la oferta y la talla y se vacía al confirmar. El precio
  // que se cobra lo decide el servidor, nunca el carrito.
  var enShopify = !!(window.Shopify && window.Shopify.shop), relojCarrito = null, ultimoCarrito = '';
  function agrupar() {
    var lineas = [];
    (estado ? estado.lineas : []).forEach(function (id) {
      var l = lineas.filter(function (x) { return x.variante_id === String(id); })[0];
      if (l) l.cantidad++; else lineas.push({ variante_id: String(id), cantidad: 1 });
    });
    return lineas;
  }
  function sincronizarCarrito() {
    if (CFG.carrito === false || !enShopify || apagado || !estado) return;
    clearTimeout(relojCarrito);
    relojCarrito = setTimeout(function () {
      var items = agrupar().map(function (l) { return { id: Number(l.variante_id), quantity: l.cantidad }; }), k = JSON.stringify(items);
      if (k === ultimoCarrito) return;
      ultimoCarrito = k;
      var h = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
      fetch('/cart/clear.js', { method: 'POST', headers: h, credentials: 'same-origin' })
        .then(function () { return fetch('/cart/add.js', { method: 'POST', headers: h, credentials: 'same-origin', body: JSON.stringify({ items: items }) }); })
        .catch(function () { ultimoCarrito = ''; });
    }, 400);
  }
  function vaciarCarrito() {
    if (CFG.carrito === false || !enShopify) return;
    clearTimeout(relojCarrito); ultimoCarrito = '';
    fetch('/cart/clear.js', { method: 'POST', headers: { 'Accept': 'application/json' }, credentials: 'same-origin' }).catch(function () {});
  }
  // Carrito abandonado: con nombre y celular válidos, si la persona cierra sin pedir, se va de la página o pasan unos minutos sin
  // tocar nada, el formulario le avisa a la app (/apps/bm/abandonado), que lo guarda como borrador en Shopify (lo que hace Releasit:
  // de ahí sale la recuperación por WhatsApp). Un mismo borrador por visita y producto; si confirma después, la app lo borra.
  var VISITA = 'bm_formulario_visita_' + P.id, abandono = { firma: '', reloj: null, pedido: false };
  function visita() {
    var x = guardado(sessionStorage, VISITA);
    if (!x) { x = 'v' + nuevaClave().slice(2); guardar(sessionStorage, VISITA, x); }
    return x;
  }
  function programarAbandono() {
    var k = CFG.abandono;
    clearTimeout(abandono.reloj);
    if (!k || !k.activo) return;
    abandono.reloj = setTimeout(function () { avisarAbandono(); }, Math.max(1, Number(k.minutos) || 3) * 60000);
  }
  function avisarAbandono() {
    var k = CFG.abandono;
    if (!k || !k.activo || !estado || !dialogo || abandono.pedido || enviando || apagado || !enShopify) return;
    var f = dialogo.querySelector('form'), tel = f.querySelector('[name=telefono]'), nom = f.querySelector('[name=nombre]');
    if (!tel || !celular(tel.value) || !nom || nom.value.trim().length < 2) return;
    var c = cuerpoEnvio(), firma = JSON.stringify([c.lineas, c.oferta, c.nombre, c.apellido, c.telefono, c.departamento, c.ciudad, c.direccion, c.complemento, c.correo, c.casillas, c.descuento_espera]);
    if (firma === abandono.firma) return;
    abandono.firma = firma;
    fetch(urlHermana('abandonado'), { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify(c) })
      .catch(function () { abandono.firma = ''; });
  }
  window.addEventListener('pagehide', function () { avisarAbandono(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') avisarAbandono(); });

  /* El cuerpo del envío: lo mismo para el pedido y para el carrito abandonado. */
  function cuerpoEnvio() {
    var f = dialogo.querySelector('form'), v = function (n) { var c = f.querySelector('[name=' + n + ']'); return c ? c.value.trim() : ''; };
    // Una línea por variante, en el orden en que se eligieron (la primera es la variante del envío).
    var lineas = agrupar();
    var o = ofertas()[estado.oferta], t = total(), nom = junto ? partirNombre(v('nombre')) : null;
    return {
      clave: estado.clave, variante_id: String(estado.lineas[0]), cantidad: estado.lineas.length, lineas: lineas,
      oferta: { titulo: conVariables(o.titulo || '').slice(0, 120), cantidad: o.cantidad, descuento: o.descuento || 0, tipo: o.tipo || 'porcentaje', valor: Number(o.valor) || 0 },
      nombre: junto ? (nom ? nom.nombre : v('nombre')) : v('nombre'), apellido: junto ? (nom ? nom.apellido : '') : v('apellido'), telefono: celular(v('telefono')) || v('telefono'), departamento: v('departamento'), ciudad: v('ciudad'),
      departamento_id: (LUGARES.filter(function (d) { return d.c === v('departamento'); })[0] || {}).id || undefined,
      ciudad_id: ((f.querySelector('[name=ciudad]') || {}).selectedOptions || [])[0] ? (f.querySelector('[name=ciudad]').selectedOptions[0].getAttribute('data-id') || undefined) : undefined,
      direccion: v('direccion'), complemento: v('complemento'), correo: v('correo'), pagina: location.pathname,
      codigo_descuento: estado.codigo ? estado.codigo.codigo : undefined,
      acepta_marketing: !!(f.querySelector('[name=acepta_marketing]') || {}).checked,
      casillas: (CFG.casillas || []).filter(function (c, i) { return estado.casillas[i]; }).map(function (c) { return String(c.titulo).slice(0, 80); }),
      regalos: (CFG.regalos || []).map(function (g) { return String(g.titulo).slice(0, 80); }),
      descuento_espera: estado.downsell || 0,
      extras: (CFG.campos || []).reduce(function (m, x, i) { var val = v('extra' + i); if (val) m[String(x.etiqueta).slice(0, 40)] = val; return m; }, {}),
      visita: visita(), total_mostrado: t.neto / 100, atribucion: guardado(sessionStorage, CLAVE_ATRIB) || {}, fbp: cookie('_fbp'), fbc: cookie('_fbc'),
      // Cookies de TikTok para la compra del servidor (solo si existen: la app las acepta desde el 2026-12-02).
      ttp: cookie('_ttp') || undefined, ttclid: cookie('ttclid') || undefined
    };
  }

  function enviar() {
    if (enviando) return;
    var errores = Object.keys(REGLAS).map(function (n) { return [n, validar(n)]; }).filter(function (x) { return x[1]; });
    if (errores.length) {
      mensaje('Revisa los datos marcados.', 'error');
      var c = dialogo.querySelector('[name=' + errores[0][0] + ']'); if (c) c.focus();
      return;
    }
    var f = dialogo.querySelector('form'), v = function (n) { var c = f.querySelector('[name=' + n + ']'); return c ? c.value.trim() : ''; };
    var t = total(), cuerpo = cuerpoEnvio();
    ultimoEnvio = cuerpo;
    if (CFG.recordar) guardar(localStorage, CLAVE_DATOS, { nombre: cuerpo.nombre, apellido: cuerpo.apellido, telefono: v('telefono'),
      departamento: cuerpo.departamento, ciudad: cuerpo.ciudad, direccion: cuerpo.direccion, complemento: cuerpo.complemento, correo: cuerpo.correo });
    ocupado(true);
    mensaje('', '');
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var corte = setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
    var aviso = setTimeout(function () { if (enviando) mensaje('Estamos registrando tu pedido, un momento…', 'espera'); }, 3000);
    fetch(CFG.envio || '/apps/bm/pedido', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(cuerpo), credentials: 'same-origin', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (res) {
        clearTimeout(corte); clearTimeout(aviso); ocupado(false);
        var j = res.j || {};
        if (res.status === 404 && j.codigo === 'apagado') return aReleasit(null);
        if (j.ok) {
          abandono.pedido = true; clearTimeout(abandono.reloj); vaciarCarrito();
          if (!j.dry) pixel('Purchase', datosPixel(t), cuerpo.clave);
          return listo(j);
        }
        // El servidor respondió y no lo recibió (datos, bloqueo, falla): el próximo intento es un envío nuevo. Solo sin respuesta
        // se reintenta con la misma clave, para no duplicar.
        estado.clave = nuevaClave();
        if (j.errores && j.errores.length) {
          j.errores.forEach(function (e) { marcar(e.campo, e.mensaje); });
          var c = f.querySelector('[name=' + j.errores[0].campo + ']'); if (c) c.focus();
        }
        mensaje(j.mensaje || 'No pudimos registrar tu pedido. Intenta de nuevo en un minuto.', 'error');
      })
      .catch(function () {
        clearTimeout(corte); clearTimeout(aviso); ocupado(false);
        // Sin respuesta: no se sabe si llegó. Reintentar con la MISMA clave no duplica (el servidor la reconoce).
        mensaje('No tuvimos respuesta. Revisa tu conexión y vuelve a tocar el botón: no se duplicará tu pedido.', 'error');
      });
  }
  function listo(j) {
    dialogo.querySelector('form').hidden = true;
    // El pedido ya quedó: si la página tiene ofertas después de comprar, se muestran antes de «gracias». Lo que se acepte suma al
    // mismo pedido; cerrar o rechazar no cambia lo ya confirmado.
    if (!embudo && (CFG.embudo || []).length && j.clave) return iniciarEmbudo(j);
    gracias(j);
  }
  function gracias(j) {
    if (embudo) { embudo.fin = true; clearInterval(embudo.reloj); }
    dialogo.querySelector('form').hidden = true;
    dialogo.querySelector('[data-bmf-embudo]').hidden = true;
    var l = dialogo.querySelector('[data-bmf-listo]');
    var texto = conVariables(j.dry ? (T.simulacion || j.mensaje) : (T.exito || j.mensaje));
    if (j.agregado) texto = (j.mensaje || 'Lo agregamos a tu pedido.') + ' ' + texto;
    l.querySelector('[data-bmf-listo-texto]').textContent = texto;
    var digitales = (CFG.regalos || []).filter(function (g) { return g.tipo === 'digital' && g.enlace; });
    var cont = l.querySelector('[data-bmf-regalos]');
    if (!cont) { cont = document.createElement('div'); cont.setAttribute('data-bmf-regalos', ''); l.insertBefore(cont, l.querySelector('.bmf__boton')); }
    cont.innerHTML = digitales.map(function (g) { return '<a class="bmf__descarga" href="' + esc(g.enlace) + '" target="_blank" rel="noopener">🎁 ' + esc(g.titulo) + '</a>'; }).join('');
    l.hidden = false;
    l.focus();
    var destino = destinoGracias(j);
    if (!j.dry && destino) setTimeout(function () { location.href = destino; }, 1200);
  }
  /* A dónde va después de confirmar (lo decide la tienda): la página de gracias de Shopify (de fábrica), un chat de WhatsApp con el
     mensaje ya escrito (con las variables del pedido) o una dirección propia. El pedido ya quedó registrado en los tres casos. */
  function destinoGracias(j) {
    var d = CFG.despues || {};
    if (d.tipo === 'whatsapp' && d.numero) {
      var num = String(d.numero).replace(/\D/g, ''), c = ultimoEnvio || {}, vals = valores();
      vals.nombre_completo = ((c.nombre || '') + ' ' + (c.apellido || '')).trim();
      ['telefono', 'departamento', 'ciudad', 'direccion', 'complemento'].forEach(function (k) { vals[k] = c[k] || ''; });
      vals.first_name = c.nombre || vals.nombre; vals.last_name = c.apellido || ''; vals.province = vals.departamento; vals.city = vals.ciudad; vals.address = vals.direccion;
      var texto = conVariables(d.mensaje || 'Hola, acabo de hacer mi pedido de {producto} por {total}. Mi nombre es {nombre_completo}.', vals);
      if (num.length >= 8) return 'https://wa.me/' + num + '?text=' + encodeURIComponent(texto);
    }
    if (d.tipo === 'url' && /^https:\/\//.test(d.url || '')) return d.url;
    return j.gracias || '';
  }

  /* ---------- embudo después de comprar ---------- */
  var embudo = null;
  function urlOferta() { return (CFG.envio || '/apps/bm/pedido').replace(/pedido(\?.*)?$/, 'oferta$1'); }
  function avisarPaso(decision, lineas) {
    var p = CFG.embudo[embudo.paso - 1];
    var cuerpo = { clave: embudo.clave, paso: embudo.paso, decision: decision, producto_id: String(p.producto.id), descuento: p.descuento || 0 };
    if (lineas) cuerpo.lineas = lineas;
    return fetch(urlOferta(), { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(cuerpo), credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); });
  }
  function iniciarEmbudo(j) { embudo = { clave: j.clave, respuesta: j, paso: 0 }; siguientePaso(); }
  function siguientePaso() {
    clearInterval(embudo.reloj);
    embudo.paso++;
    var p = CFG.embudo[embudo.paso - 1];
    if (!p) return gracias(embudo.respuesta);
    var inicial = (p.producto.variantes.filter(function (v) { return v.disponible; })[0] || p.producto.variantes[0]).id;
    embudo.lineas = [inicial];
    embudo.ocupado = false;
    pintarPaso(p);
    avisarPaso('vista').catch(function () {});
  }
  function precioPaso(p) {
    var bruto = 0, paso = Math.pow(10, 2 - PAIS.dinero.decimales);
    embudo.lineas.forEach(function (id) { var v = p.producto.variantes.filter(function (x) { return String(x.id) === String(id); })[0]; bruto += v ? v.precio : 0; });
    return { bruto: bruto, neto: Math.round(bruto * (100 - (p.descuento || 0)) / 100 / paso) * paso };
  }
  function pintarPaso(p) {
    var c = dialogo.querySelector('[data-bmf-embudo]'), conVariantes = !(p.producto.variantes.length === 1 && /default/i.test(p.producto.variantes[0].titulo || ''));
    var foto = p.imagen || p.producto.imagen;
    var pv = precioPaso(p), base = valores();
    var vp = { producto: p.producto.titulo, precio: dinero(pv.neto), precio_antes: dinero(pv.bruto), descuento: p.descuento ? p.descuento + ' %' : '',
      ahorro: pv.bruto > pv.neto ? dinero(pv.bruto - pv.neto) : '', cantidad: '1', nombre: base.nombre || '', total: base.total || '', oferta: '', variante: '' };
    var tx = function (t, defecto) { return esc(conVariables(t || defecto, vp)); };
    var imgs = (p.imagenes || []).length ? p.imagenes : (foto ? [foto] : []), alt = tx(p.titulo, p.producto.titulo), tarjeta = p.formato === 'tarjeta' || !imgs.length;
    var medios = tarjeta ? '' : p.formato === 'carrusel' && imgs.length > 1
      ? '<div class="bmf-paso__carrusel" data-bmf-carrusel tabindex="0" role="region" aria-label="Imágenes de la oferta">' +
        imgs.map(function (u, i) { return '<img src="' + esc(u) + '" alt="' + (i ? '' : alt) + '" loading="' + (i ? 'lazy' : 'eager') + '">'; }).join('') + '</div>' +
        '<p class="bmf-paso__puntos" aria-hidden="true">' + imgs.map(function (u, i) { return '<span' + (i ? '' : ' class="is-sel"') + '></span>'; }).join('') + '</p>'
      : (p.formato === 'larga' ? imgs : imgs.slice(0, 1)).map(function (u, i) {
          return '<img class="bmf-paso__lamina" src="' + esc(u) + '" alt="' + (i ? '' : alt) + '" loading="' + (i ? 'lazy' : 'eager') + '">'; }).join('');
    c.classList.toggle('bmf__embudo--fijos', p.fijos !== false);
    c.innerHTML = '<p class="bmf__confirmado">✓ Tu pedido quedó registrado</p>' + medios +
      '<div class="bmf-paso' + (tarjeta ? '' : ' bmf-paso--imagen') + '">' +
      (tarjeta && foto ? '<img class="bmf-paso__foto" src="' + esc(foto) + '" alt="" width="96" height="96">' : '') +
      '<div class="bmf-paso__txt">' + (p.placa ? '<span class="bmf-oferta__placa bmf-paso__placa">' + esc(p.placa) + '</span>' : '') +
      '<h3>' + tx(p.titulo, '¡Espera! Agrégalo a tu pedido') + '</h3><p class="bmf-paso__producto">' + esc(p.producto.titulo) + '</p>' +
      (p.texto ? '<p class="bmf-paso__texto">' + tx(p.texto) + '</p>' : '') + '</div></div>' +
      (p.contador ? '<p class="bmf-paso__reloj" data-bmf-reloj></p>' : '') +
      ((p.max || 1) > 1 ? '<div class="bmf-paso__cant"><span>Cantidad</span><button type="button" data-bmf-cant="-1" aria-label="Una menos">−</button>' +
        '<b data-bmf-cant-n>1</b><button type="button" data-bmf-cant="1" aria-label="Una más">+</button></div>' : '') +
      '<div data-bmf-paso-unidades>' + (conVariantes ? unidadesPaso(p) : '') + '</div>' +
      '<p class="bmf-paso__precio" data-bmf-paso-precio></p>' +
      '<p class="bmf__mensaje" data-bmf-paso-mensaje role="status"></p>' +
      '<div class="bmf-paso__botones"><button type="button" class="bmf__boton" data-bmf-si>' + tx(p.si, 'Sí, agrégalo a mi pedido') + '</button>' +
      '<button type="button" class="bmf__no" data-bmf-no>' + tx(p.no, 'No, gracias') + '</button></div>' +
      '<button type="button" class="bmf__cerrar bmf-paso__cerrar" data-bmf-cerrar aria-label="Cerrar e ir a la confirmación">&times;</button>';
    c.hidden = false;
    c.scrollTop = 0;
    pintarPrecioPaso();
    c.focus();
    var car = c.querySelector('[data-bmf-carrusel]');
    if (car) car.addEventListener('scroll', function () {
      var i = Math.round(car.scrollLeft / Math.max(1, car.clientWidth));
      Array.prototype.forEach.call(c.querySelectorAll('.bmf-paso__puntos span'), function (sp, k) { sp.classList.toggle('is-sel', k === i); });
    }, { passive: true });
    if (p.contador) {
      var fin = Date.now() + p.contador * 60000, reloj = c.querySelector('[data-bmf-reloj]'), este = embudo, paso = embudo.paso;
      var tic = function () {
        // Si el embudo ya cambió (otra pantalla, gracias o el formulario se volvió a abrir), este reloj se apaga.
        if (embudo !== este || este.paso !== paso || este.fin) return clearInterval(este.reloj);
        var s = Math.max(0, Math.round((fin - Date.now()) / 1000));
        reloj.textContent = 'Esta oferta termina en ' + Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
        // Al terminar el tiempo la oferta se cierra de verdad: pasa a la siguiente o a «gracias».
        if (!s) { clearInterval(este.reloj); if (!este.ocupado) responderPaso(false); }
      };
      tic(); embudo.reloj = setInterval(tic, 1000);
    }
  }
  function unidadesPaso(p) {
    return embudo.lineas.map(function (id, i) { return selectoresUnidad(p.producto, id, i, embudo.lineas.length, 'data-bmf-paso-unidad', 'bmf-pu'); }).join('');
  }
  function cambiarCantidadPaso(d) {
    var p = CFG.embudo[embudo.paso - 1], n = Math.min(Math.max(1, embudo.lineas.length + d), p.max || 1);
    while (embudo.lineas.length < n) embudo.lineas.push(embudo.lineas[embudo.lineas.length - 1]);
    embudo.lineas.length = n;
    dialogo.querySelector('[data-bmf-cant-n]').textContent = n;
    var conVariantes = !(p.producto.variantes.length === 1 && /default/i.test(p.producto.variantes[0].titulo || ''));
    if (conVariantes) dialogo.querySelector('[data-bmf-paso-unidades]').innerHTML = unidadesPaso(p);
    pintarPrecioPaso();
  }
  function pintarPrecioPaso() {
    var p = CFG.embudo[embudo.paso - 1], t = precioPaso(p);
    dialogo.querySelector('[data-bmf-paso-precio]').innerHTML = '<b>+ ' + dinero(t.neto) + '</b>' + (t.neto < t.bruto ? ' <s>' + dinero(t.bruto) + '</s>' : '') +
      '<span>Se suma a tu pedido · lo pagas al recibir</span>';
  }
  function responderPaso(acepta) {
    if (!embudo || embudo.ocupado) return;
    embudo.ocupado = true;
    var c = dialogo.querySelector('[data-bmf-embudo]'), msg = c.querySelector('[data-bmf-paso-mensaje]');
    if (!acepta) {
      avisarPaso('rechazada').catch(function () {});
      // Cada pantalla decide a dónde lleva su «No, gracias»: a la siguiente oferta o directo a gracias.
      if (CFG.embudo[embudo.paso - 1].al_rechazar === 'gracias') { clearInterval(embudo.reloj); return gracias(embudo.respuesta); }
      return siguientePaso();
    }
    var lineas = [];
    embudo.lineas.forEach(function (id) {
      var l = lineas.filter(function (x) { return x.variante_id === String(id); })[0];
      if (l) l.cantidad++; else lineas.push({ variante_id: String(id), cantidad: 1 });
    });
    c.querySelector('[data-bmf-si]').disabled = true; msg.textContent = 'Agregando a tu pedido…'; msg.className = 'bmf__mensaje bmf__mensaje--espera';
    avisarPaso('aceptada', lineas).then(function (r) {
      clearInterval(embudo.reloj);
      if (r.j && r.j.ok) {
        embudo.respuesta = { ok: true, dry: r.j.dry, gracias: embudo.respuesta.gracias, mensaje: r.j.mensaje, agregado: true };
        return gracias(embudo.respuesta);
      }
      // No se sumó (vencido, cerrado o falla): el pedido original sigue en pie y se dice tal cual.
      embudo.ocupado = false; c.querySelector('[data-bmf-si]').disabled = false;
      msg.textContent = (r.j && r.j.mensaje) || 'No pudimos agregarlo. Tu pedido sigue registrado.'; msg.className = 'bmf__mensaje bmf__mensaje--error';
    }).catch(function () {
      embudo.ocupado = false; c.querySelector('[data-bmf-si]').disabled = false;
      msg.textContent = 'No tuvimos respuesta. Tu pedido sigue registrado; puedes intentar de nuevo.'; msg.className = 'bmf__mensaje bmf__mensaje--error';
    });
  }

  /* ---------- disparos ---------- */
  document.addEventListener('click', function (e) {
    if (cederReleasit) { cederReleasit = false; return; }
    if (apagado) return;
    var b = e.target.closest && e.target.closest(DISPAROS + ',' + RELEASIT);
    if (!b || (dialogo && dialogo.contains(b))) return;
    e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
    abrir(b);
  }, true);

  /* ---------- ofertas en la página (como Releasit Pro) ----------
     Con `ofertas_lugar: pagina`, las ofertas (y las tallas y colores de cada unidad) salen en la página, justo antes del botón de
     compra; el formulario abre con eso ya elegido y solo muestra el resumen, con «Cambiar». El precio lo decide el servidor igual. */
  var pag = null, widget = null;
  function iniciarPagina() {
    var o = ofertas(), el = -1;
    o.forEach(function (x, i) { if (el < 0 && x.destacada) el = i; });
    var url = new URLSearchParams(location.search).get('variant'), ini = variante(url) ? url : String(P.inicial);
    pag = { oferta: Math.max(0, el), lineas: [] };
    while (pag.lineas.length < o[pag.oferta].cantidad) pag.lineas.push(ini);
    widget = document.createElement('div');
    widget.className = 'bmf-pagina';
    widget.setAttribute('data-bmf-pagina', '');
    widget.style.cssText = raiz.getAttribute('style') || '';
    widget.innerHTML = (CFG.ofertas_estilo.titulo ? '<p class="bmf-pagina__titulo" id="bmp-titulo">' + esc(CFG.ofertas_estilo.titulo) + '</p>' : '') +
      '<div class="bmf__ofertas' + (TARJETAS ? ' bmf__ofertas--tarjetas' : '') + '" role="radiogroup" aria-label="' + esc(CFG.ofertas_estilo.titulo || 'Elige tu oferta') + '" data-bmp-ofertas></div>' +
      '<div class="bmf__unidades" data-bmp-unidades></div>';
    widget.addEventListener('click', function (e) {
      var b = e.target.closest('[data-bmp-oferta]');
      if (!b) return;
      var i = Number(b.getAttribute('data-bmp-oferta')), n = o[i].cantidad;
      pag.oferta = i;
      while (pag.lineas.length < n) pag.lineas.push(pag.lineas[pag.lineas.length - 1] || ini);
      pag.lineas.length = n;
      pintarPagina();
      var nb = widget.querySelector('[data-bmp-oferta="' + i + '"]'); if (nb) nb.focus();
    });
    widget.addEventListener('change', function (e) {
      var u = e.target.getAttribute('data-bmp-unidad'), op = e.target.getAttribute('data-bmf-op');
      if (u === null) return;
      var iu = Number(u);
      pag.lineas[iu] = op !== null ? varianteTrasCambio(P, pag.lineas[iu], Number(op), e.target.value) : e.target.value;
      conFoco(e.target, pintarPagina);
    });
    pintarPagina();
    colocarWidget(0);
  }
  function pintarPagina() {
    var cont = widget.querySelector('[data-bmp-ofertas]'), unidades = widget.querySelector('[data-bmp-unidades]');
    if (unidades.parentNode === cont) widget.appendChild(unidades);
    var vals = { producto: P.titulo, cantidad: String(pag.lineas.length), nombre: '' };
    cont.innerHTML = htmlOfertas(pag.oferta, pag.lineas, 'data-bmp-oferta', vals);
    unidades.hidden = !multi || VAR.modo === 'primera';
    unidades.innerHTML = unidades.hidden ? '' : pag.lineas.map(function (id, i) { return selectoresUnidad(P, id, i, pag.lineas.length, 'data-bmp-unidad', 'bmp-u'); }).join('');
    ubicarUnidades(cont, unidades);
  }
  /* Justo antes del botón de compra (el del formulario de toda la tienda, el de la plantilla o el de Releasit). El botón puede llegar
     después (lo pone el cargador): se espera hasta 8 s y, si no aparece, queda donde está la sección. */
  function colocarWidget(intento) {
    var cta = Array.prototype.filter.call(document.querySelectorAll('.bmfg-cta:not(.bmfg-cta--flotante),' + DISPAROS + ',' + RELEASIT), function (b) {
      return !(dialogo && dialogo.contains(b)) && !widget.contains(b) && b.offsetParent !== null;
    })[0] || document.querySelector('.bmfg-cta');
    if (cta && cta.parentNode) { cta.parentNode.insertBefore(widget, cta); return; }
    if (intento < 16) return setTimeout(function () { colocarWidget(intento + 1); }, 500);
    raiz.parentNode.insertBefore(widget, raiz);
  }
  function volverAPagina() {
    if (dialogo.close) dialogo.close(); else dialogo.removeAttribute('open');
    document.documentElement.classList.remove('bmf-abierto');
    if (widget) { widget.scrollIntoView({ block: 'center', behavior: 'smooth' }); var b = widget.querySelector('.is-sel'); if (b) b.focus({ preventScroll: true }); }
  }
  if (EN_PAGINA) iniciarPagina();

  window.BMFormulario = { abrir: abrir, cerrar: cerrar, _celular: celular };
})();
