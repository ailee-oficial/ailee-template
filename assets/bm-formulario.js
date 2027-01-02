/* Formulario propio contra entrega (sections/bm-formulario.liquid). Fuente canónica: claude-skills/core/tema_landing.
   Se abre con data-bm-cta, .cod-open, [data-cod-open] o los botones y enlaces que dejó Releasit; envía al App Proxy de la tienda.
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
  // Enlaces que dejó Releasit en una descripción («/rsi-btn-hook»): sin su app llevan a una página que no existe.
  var HEREDADOS = 'a[href*="rsi-btn-hook"]';
  var CLAVE_DATOS = 'bm_formulario_datos';
  var CLAVE_ATRIB = 'bm_formulario_atribucion';
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'fbclid', 'ttclid', 'gclid'];
  var T = CFG.textos || {};
  var P = CFG.producto;
  var multi = !(P.variantes.length === 1 && /default/i.test(P.variantes[0].titulo || ''));
  // En la vista previa (la de la app o el editor de temas de Shopify) se ven los huecos por llenar, como la imagen sin elegir.
  var VISTA = window.BMF_VISTA === true || !!(window.Shopify && window.Shopify.designMode);
  // El nonce de la página (si su CSP lo pide): el código propio de la tienda corre con él.
  var NONCE = (document.currentScript && (document.currentScript.nonce || document.currentScript.getAttribute('nonce'))) || '';
  var CAMPOS = listaCampos(), OCULTAS = CFG.etiquetas_ocultas === true;
  var junto = CAMPOS.some(function (x) { return x.clave === 'nombre_completo'; });
  var complementoOpcional = !CAMPOS.some(function (x) { return x.clave === 'complemento' && x.requerido !== 'opcional'; });
  var correoObligatorio = CAMPOS.some(function (x) { return x.clave === 'correo' && x.requerido !== 'opcional'; });
  var ultimoEnvio = null;
  var dialogo = null, estado = null, enviando = false, cederReleasit = false, ultimoFoco = null, sondeo = null;
  var CLAVE_APAGADO = 'bm_formulario_apagado';
  // Si en esta visita la app ya dijo que el formulario está apagado (o sin configurar), los botones vuelven a Releasit.
  var apagado = !!guardado(sessionStorage, CLAVE_APAGADO);

  /* ---------- utilidades ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // BM-FORMULARIO-ENTEROS-V1: un monto entero se escribe sin centavos («$30»); con centavos, con sus dos decimales («$19.99»). Igual que
  // la página (`money_without_trailing_zeros`). Titular, 2026-12-26.
  function dinero(centavos) {
    var d = PAIS.dinero, v = (Number(centavos) || 0) / 100, ent = Math.floor(v), dec = Math.round((v - ent) * Math.pow(10, d.decimales));
    var miles = String(ent).replace(/\B(?=(\d{3})+(?!\d))/g, d.miles);
    return d.simbolo + miles + (d.decimales && dec ? d.decimal + String(dec).padStart(d.decimales, '0') : '');
  }
  // La etiqueta «Ahorras $30.00» que se guardó antes de ese cambio se lee «Ahorras $30», sin volver a guardarla. Otro texto, tal cual.
  function sinCeros(texto) {
    var d = PAIS.dinero, t = String(texto || ''), cola = d.decimales ? d.decimal + '0'.repeat(d.decimales) : '';
    if (!cola || t.indexOf('Ahorras ' + d.simbolo) !== 0) return t;
    var i = t.indexOf(cola);
    return i > 0 && !/\d/.test(t.charAt(i + cola.length)) ? t.slice(0, i) + t.slice(i + cola.length) : t;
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
  /* BM-FORMULARIO-PRUEBA-V1: la prueba de dos textos («¿Cuál texto vende más?», titular, 2026-12-26). La app la deja junto a la
     configuración: {id, texto, b, bloque?}. Aquí se decide A o B (mitad y mitad), siempre igual para la misma persona: queda en su
     navegador, sin cookies ni datos personales. Sin prueba, en la vista previa, sin almacenamiento o ante cualquier duda: A, sin contar. */
  var PRUEBA = iniciarPrueba();
  function iniciarPrueba() {
    try {
      var p = leer('[data-bm-formulario-prueba]');
      if (VISTA || !p || !/^[a-z0-9]{6,16}$/.test(p.id) || typeof p.b !== 'string' || !p.b.trim()) return null;
      var k = 'bm_formulario_prueba_' + p.id, x = guardado(localStorage, k);
      if (!x || x.id !== p.id || (x.v !== 'a' && x.v !== 'b') || !/^[0-9a-f]{24}$/.test(x.c)) {
        var c = nuevaClave().slice(2);
        guardar(localStorage, k, { id: p.id, v: parseInt(c.slice(-2), 16) % 2 ? 'b' : 'a', c: c });
        x = guardado(localStorage, k);
        if (!x || x.c !== c) return null; // sin almacenamiento vería un texto distinto en cada visita
      }
      var de = p.texto === 'titulo' || p.texto === 'boton' ? T : p.texto === 'frase' || p.texto === 'insignia'
        ? (CFG.ofertas || []).filter(function (o) { return o && o.bloque && String(o.bloque) === String(p.bloque); })[0] : null;
      if (!de) return null;
      if (x.v === 'b') de[p.texto === 'frase' ? 'placa' : p.texto] = p.b;
      return { clave: 'ab-' + p.id + '-' + x.v + '-' + x.c, oferta: de !== T, vista: false };
    } catch (e) { return null; }
  }
  /* Una vista por persona: al abrir el formulario o, si el texto está en las ofertas de la página, cuando esas ofertas se ven. */
  function contarPrueba() {
    if (!PRUEBA || PRUEBA.vista) return;
    PRUEBA.vista = true;
    avisarDecision(PRUEBA.clave, 'vista');
  }
  function verPrueba(nodo) {
    if (!PRUEBA || !PRUEBA.oferta || typeof IntersectionObserver !== 'function') return;
    var ob = new IntersectionObserver(function (es) { if (es[es.length - 1].isIntersecting) { ob.disconnect(); contarPrueba(); } });
    ob.observe(nodo);
  }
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
      for (var j = 0; j < sel.length; j++) if (j !== k && sel[j] != null && o[j] !== sel[j]) return false;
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
  /* Chips o desplegables (2026-12-08): de fábrica cada opción es una fila de chips (Talla: 36 37 38…), con 44 px de toque, y nada
     sale elegido: la persona toca su talla y su color en cada unidad (en contraentrega una talla equivocada se devuelve en la puerta).
     Lo que ya eligió en la página llega elegido. La tienda puede volver a los desplegables o a «la primera disponible». */
  var CHIPS = VAR.control === 'chips'; // por defecto, desplegables lado a lado; los chips son opcionales
  var ELEGIR = VAR.inicial !== 'primera' && VAR.modo !== 'primera';
  // Unidad a medio elegir (p. ej. color sí, talla no): lo elegido por opción, por unidad. Clave: prefijo + número de la unidad.
  var PARCIAL = {};
  function hayAlguna(prod, k, valor) { return prod.variantes.some(function (v) { return v.disponible && opcionesDe(v)[k] === valor; }); }
  /* La variante de partida de una unidad: sin elegir (null) si la tienda pide que la persona elija y hay de dónde; si no, la dada. */
  function sinElegir(prod, dada) {
    prod = prod || P;
    var disp = prod.variantes.filter(function (v) { return v.disponible; });
    if (!conVariantesDe(prod) || VAR.modo === 'primera') return String(dada || (disp[0] || prod.variantes[0]).id);
    if (disp.length === 1) return String(disp[0].id);
    return ELEGIR ? null : String(dada || (disp[0] || prod.variantes[0]).id);
  }
  /* Los selectores de una unidad. `attr` es data-bmf-unidad (formulario), data-bmp-unidad (página) o data-bmf-paso-unidad (después
     de comprar); `pref` hace únicos sus id y su selección a medias. */
  /* «color y talla», «color, talla y material»: los nombres de las opciones en minúscula para la línea de arriba. */
  function listaOpciones(nombres) {
    var n = nombres.length ? nombres.map(function (x) { return String(x).toLowerCase(); }) : ['la opción'];
    return n.length > 1 ? n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1] : n[0];
  }
  function selectoresUnidad(prod, id, i, cuantas, attr, pref) {
    var v = varianteDe(prod, id);
    var nums = cuantas > 1 && VAR.numeros !== false, etU = (CFG.unidad || 'Unidad') + ' ' + (i + 1);
    var nombres = nombresOpciones(prod), err = '<p class="bmf-error" id="' + pref + i + '-e" data-bmf-u-error role="alert"></p>';
    // Con varias unidades, cada una dice cuál es («Par 1 de 2») y si ya está lista (con lo elegido) o le falta algo, y arriba de
    // la primera una línea dice cuántas son y qué se elige en cada una: así se entiende que cada unidad lleva su propia elección.
    var cab = nums ? '<p class="bmf-u__cab"><b>' + esc(etU) + '</b><span class="bmf-u__de"> de ' + cuantas + '</span>' +
      (v ? '<span class="bmf-u__listo"><span aria-hidden="true">✓ </span>' + esc(String(v.titulo).split(' / ').join(' · ')) + '</span>' : '<span class="bmf-u__falta">Falta elegir</span>') + '</p>' : '';
    var intro = nums && i === 0 ? '<p class="bmf-u__intro">Elige ' + esc(listaOpciones(nombres)) + ' para cada ' + esc(String(CFG.unidad || 'Unidad').toLowerCase()) +
      ' <span class="bmf-u__total">(' + cuantas + ' en total)</span></p>' : '';
    var grupo = function (cuerpo) {
      return intro + '<div class="bmf-u' + (nums ? ' bmf-u--cab' : '') + (v ? ' is-listo' : '') + '" data-bmf-u="' + pref + i + '"' + (cuantas > 1 ? ' role="group" aria-label="' + esc(etU + ' de ' + cuantas) + '"' : '') + '>' +
        cab + '<div class="bmf-u__ops' + (!CHIPS && nombres.length > 1 ? ' bmf-u__ops--lado' : '') + '">' + cuerpo + err + '</div></div>';
    };
    var chips = function (nombre, nameAttr, valores) {
      // valores: [{valor, texto, elegido, agotado, apagado, id, attrs}]
      var elegido = valores.filter(function (x) { return x.elegido; })[0];
      return '<fieldset class="bmf-chips"><legend>' + esc(nombre) + (elegido ? '<span class="bmf-chips__valor">: ' + esc(elegido.texto) + '</span>' : '') + '</legend><div class="bmf-chips__lista">' +
        valores.map(function (x) {
          return '<label class="bmf-chip' + (x.agotado ? ' is-agotado' : '') + '"><input type="radio" class="bmf-chip__radio" name="' + nameAttr + '" id="' + x.id + '" ' + x.attrs +
            ' value="' + esc(x.valor) + '"' + (x.elegido ? ' checked' : '') + (x.apagado ? ' disabled' : '') + '><span>' + esc(x.texto) +
            (x.agotado ? '<span class="bmf-oculto"> (agotado)</span>' : '') + '</span></label>';
        }).join('') + '</div></fieldset>';
    };
    if (VAR.modo === 'lista' || !nombres.length) {
      var nombre = nombres.join(' / ') || 'Opción', idl = pref + i, rot = nums || cuantas < 2 ? nombre : etU + ': ' + nombre;
      if (CHIPS) return grupo(chips(rot, idl, prod.variantes.map(function (x, j) {
        return { valor: x.id, texto: x.titulo, elegido: !!v && String(x.id) === String(v.id), agotado: !x.disponible, apagado: !x.disponible, id: idl + '-' + j, attrs: attr + '="' + i + '"' };
      })));
      return grupo('<div class="bmf-campo bmf-u__op"><label for="' + idl + '">' + esc(rot) + '</label>' +
        '<select id="' + idl + '" ' + attr + '="' + i + '">' + (v ? '' : '<option value="" selected disabled>Elige</option>') + prod.variantes.map(function (x) {
          return '<option value="' + x.id + '"' + (v && String(x.id) === String(v.id) ? ' selected' : '') + (x.disponible ? '' : ' disabled') + '>' + esc(x.titulo) + (x.disponible ? '' : ' · agotado') + '</option>';
        }).join('') + '</select></div>');
    }
    var sel = v ? opcionesDe(v) : (PARCIAL[pref + i] || []);
    return grupo(nombres.map(function (nom, k) {
      var vals = valoresOpcion(prod, k), idb = pref + i + '-' + k, rotulo = nums || cuantas < 2 ? nom : etU + ': ' + nom;
      if (CHIPS) return chips(rotulo, idb, vals.map(function (x, j) {
        return { valor: x, texto: x, elegido: sel[k] === x, agotado: !hayDisponible(prod, sel, k, x), apagado: !hayAlguna(prod, k, x), id: idb + '-' + j,
          attrs: attr + '="' + i + '" data-bmf-op="' + k + '"' };
      }));
      return '<div class="bmf-campo bmf-u__op"><label for="' + idb + '">' + esc(rotulo) + '</label><select id="' + idb + '" ' + attr + '="' + i + '" data-bmf-op="' + k + '">' +
        (sel[k] == null ? '<option value="" selected disabled>Elige</option>' : '') +
        vals.map(function (x) { var ok = hayDisponible(prod, sel, k, x); return '<option value="' + esc(x) + '"' + (sel[k] === x ? ' selected' : '') + '>' + esc(x) + (ok ? '' : ' · agotado') + '</option>'; }).join('') +
        '</select></div>';
    }).join(''));
  }
  /* Tras tocar una opción: la variante que corresponde (o la disponible más parecida). Si aún falta otra opción, queda a medias (null)
     y se recuerda lo elegido. */
  function varianteTrasCambio(prod, idActual, k, valor, clave) {
    var v = varianteDe(prod, idActual), sel = (v ? opcionesDe(v) : (PARCIAL[clave] || [])).slice();
    sel[k] = valor;
    var n = Math.max(1, (prod.opciones || []).length);
    for (var j = 0; j < n; j++) if (sel[j] == null) { PARCIAL[clave] = sel; return null; }
    delete PARCIAL[clave];
    return String(elegirVariante(prod, sel, k).id);
  }
  /* La primera unidad sin variante completa (null si están todas) y lo que le falta, en palabras («talla», «color y talla»). */
  function unidadIncompleta(prod, lineas, pref) {
    // `prod` puede ser una función (unidad → producto): después de comprar, cada unidad puede ser de otro producto.
    var de = typeof prod === 'function' ? prod : function () { return prod; };
    if (VAR.modo === 'primera') return null;
    for (var i = 0; i < lineas.length; i++) {
      var pr = de(i);
      if (!conVariantesDe(pr) || varianteDe(pr, lineas[i])) continue;
      var nombres = nombresOpciones(pr), sel = PARCIAL[pref + i] || [];
      var faltan = VAR.modo === 'lista' || !nombres.length ? [nombres.join(' / ') || 'opción'] : nombres.filter(function (x, k) { return sel[k] == null; });
      return { i: i, texto: faltan.map(function (x) { return String(x).toLowerCase(); }).join(' y ') };
    }
    return null;
  }
  /* Marca la unidad que falta y lleva el foco a su primera opción. */
  function marcarUnidad(cont, pref, falta, cuantas) {
    var e = cont.querySelector('[id="' + pref + falta.i + '-e"]');
    if (e) e.textContent = (falta.nombre ? falta.nombre + ': elige ' : cuantas > 1 ? String(CFG.unidad || 'Unidad') + ' ' + (falta.i + 1) + ': elige ' : 'Elige ') + falta.texto + '.';
    var g = cont.querySelector('[data-bmf-u="' + pref + falta.i + '"]'), x = g && g.querySelector('input:not(:disabled),select');
    if (g && g.scrollIntoView) g.scrollIntoView({ block: 'center' });
    if (x) x.focus({ preventScroll: true });
  }
  /* Borra lo elegido a medias de las unidades que ya no están (la oferta bajó de 3 a 1, por ejemplo). */
  function limpiarParcial(pref, n) { for (var c in PARCIAL) if (c.indexOf(pref) === 0 && Number(c.slice(pref.length)) >= n) delete PARCIAL[c]; }
  /* La variante con la que se cuenta el precio de una unidad sin elegir (todas suelen valer lo mismo) o se llena el carrito. */
  function varianteCuenta(id) { return variante(id) || variante(P.inicial) || P.variantes.filter(function (v) { return v.disponible; })[0] || P.variantes[0]; }
  /* Vuelve a pintar unos selectores sin perder el foco del que se tocó. */
  function conFoco(t, pintar) {
    var id = t.id;
    pintar();
    var n = id ? document.getElementById(id) : null;
    if (n && n.focus) n.focus();
  }
  /* El campo del celular solo recibe dígitos y no pasa de los de su país (Colombia 10, El Salvador 8: config/paises.json). Un número
     pegado con el indicativo (+57…, 503…) se limpia solo; el indicativo ya lo pone el sistema al crear el pedido. */
  function limitarCelular(inp) {
    var t = PAIS.telefono, d = String(inp.value || '').replace(/\D/g, '');
    var pref = t.quitar_prefijos.slice().sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < pref.length; i++) if (d.length > t.digitos && d.indexOf(pref[i]) === 0) { d = d.slice(pref[i].length); break; }
    d = d.slice(0, t.digitos);
    if (inp.value !== d) inp.value = d;
  }
  document.addEventListener('input', function (e) { var t = e.target; if (t && t.hasAttribute && t.hasAttribute('data-bmf-tel')) limitarCelular(t); });
  function celular(crudo) {
    var t = PAIS.telefono, d = String(crudo || '').replace(/\D/g, '');
    var pref = t.quitar_prefijos.slice().sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < pref.length; i++) if (d.length === t.digitos + pref[i].length && d.indexOf(pref[i]) === 0) { d = d.slice(pref[i].length); break; }
    return d.length === t.digitos && new RegExp(t.patron).test(d) ? d : null;
  }

  /* Variables en los textos (como Releasit): {producto}, {variante}, {precio}, {precio_antes}, {cantidad}, {oferta}, {total},
     {ahorro}, {descuento} y {nombre}. Salen del producto y de lo que la persona eligió: el formulario solo lee el JSON de su
     configuración, así que da igual quién lo pinte (el tema de Shopify hoy, nuestro sistema mañana). Una variable sin valor
     queda vacía, nunca se inventa. */
  function valores() {
    if (!estado) return {};
    var v = varianteCuenta(estado.lineas[0]), t = total(), o = ofertas()[estado.oferta] || {}, elegida = variante(estado.lineas[0]);
    var nombre = dialogo && dialogo.querySelector('[name=nombre]');
    return conMejor(estado.oferta, estado.lineas, { producto: P.titulo, variante: multi && elegida ? elegida.titulo : '', precio: dinero(v.precio), precio_antes: dinero(Math.max(v.antes || 0, v.precio)),
      subtotal: dinero(t.productos), envio: t.envio ? dinero(t.envio) : ((CFG.metodo_envio || {}).gratis_texto || 'Gratis'),
      cantidad: String(estado.lineas.length), oferta: o.titulo || '', total: dinero(t.neto), ahorro: t.ahorro > 0 ? dinero(t.ahorro) : '',
      descuento: textoDescuento(o, t), nombre: nombre ? nombre.value.trim().split(/\s+/)[0] : '' });
  }
  /* Lo que gana la persona con la oferta recomendada frente a la que tiene elegida: {mejor_oferta},
     {mejor_ahorro}, {faltan} y {oferta_ahorro}. La misma cuenta que «Ahorras…» en cada fila. Sirve igual en el formulario y en la página. */
  function ahorroFila(x, v1) {
    var con = (CFG.ofertas_estilo || {}).comparacion, bruto = v1.precio * x.cantidad, paso = Math.pow(10, 2 - PAIS.dinero.decimales);
    var neto = Math.round((bruto - descuentoOferta(x, bruto)) / paso) * paso;
    return Math.max(0, (con ? Math.max(v1.antes || 0, v1.precio) : v1.precio) * x.cantidad - neto);
  }
  function recomendada() { var o = ofertas(), i = -1; if (o.length > 1) o.forEach(function (x, k) { if (i < 0 && x.destacada) i = k; }); return i; }
  function conMejor(sel, lineas, vals) {
    var o = ofertas(), k = recomendada(), x = o[sel] || {}, m = o[k], v1 = varianteCuenta(lineas[0]) || { precio: 0 };
    var suyo = x.cantidad ? ahorroFila(x, v1) : 0, mas = m ? ahorroFila(m, v1) - suyo : 0;
    // El nombre de una oferta puede traer variables («2x1 en tus {product_name}»): dentro de otra frase va ya resuelto, porque
    // las variables se reemplazan en una sola pasada y si no quien compra leería la llave tal cual.
    if (vals.oferta) vals.oferta = conVariables(vals.oferta, vals);
    vals.oferta_ahorro = suyo > 0 ? dinero(suyo) : '';
    vals.mejor_oferta = m ? conVariables(String(m.titulo || (m.cantidad + ' ' + (CFG.unidad || 'Unidad'))), vals) : '';
    vals.mejor_ahorro = mas > 0 ? dinero(mas) : '';
    vals.faltan = m && m.cantidad > (x.cantidad || 0) ? String(m.cantidad - (x.cantidad || 0)) : '';
    return vals;
  }
  /* La frase bajo las ofertas: la propia de la oferta elegida; si no, la de quien elige menos que la recomendada o la de quien acierta. Las
     dos usan el mismo lugar (con su alto reservado), así que cambiar de oferta no mueve el formulario. */
  function notaOferta(sel, vals) {
    var o = ofertas(), x = o[sel] || {}, k = recomendada(), e = CFG.ofertas_estilo || {};
    if (x.nota) return x.nota;
    if (k < 0) return '';
    if (x.cantidad < o[k].cantidad) return e.menos && vals.mejor_ahorro ? e.menos : '';
    return e.mejor && vals.oferta_ahorro ? e.mejor : '';
  }
  function pintarNota(n, sel, vals) {
    if (!n) return;
    var t = notaOferta(sel, vals), e = CFG.ofertas_estilo || {}, x = ofertas()[sel] || {}, k = recomendada();
    n.hidden = !t;
    n.textContent = t ? conVariables(t, vals) : '';
    n.classList.toggle('bmf__oferta-nota--fija', !!(e.menos && e.mejor));
    n.classList.toggle('bmf__oferta-nota--menos', !!(t && t === e.menos && !x.nota && k >= 0));
  }
  function lineaOferta(cual) {
    var t = (CFG.ofertas_estilo || {})[cual];
    return t ? '<p class="bmf__oferta-linea bmf__oferta-linea--' + cual + '" data-bmf-linea="' + cual + '"></p>' : '';
  }
  function pintarLineas(donde, vals) {
    Array.prototype.forEach.call(donde.querySelectorAll('[data-bmf-linea]'), function (n) {
      n.textContent = conVariables((CFG.ofertas_estilo || {})[n.getAttribute('data-bmf-linea')], vals);
    });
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
    // Con las ofertas en la página, sus frases salen allá.
    if (!EN_PAGINA) { pintarNota(dialogo.querySelector('[data-bmf-oferta-nota]'), estado ? estado.oferta : 0, vals); pintarLineas(dialogo, vals); }
  }

  // Atribución de la visita (primer toque de la sesión): viaja con el pedido.
  (function () {
    var q = new URLSearchParams(location.search), a = guardado(sessionStorage, CLAVE_ATRIB) || {}, cambio = false;
    UTM.forEach(function (k) { var v = q.get(k); if (v && !a[k]) { a[k] = v.slice(0, 200); cambio = true; } });
    if (cambio) guardar(sessionStorage, CLAVE_ATRIB, a);
  })();

  /* ---------- ofertas y total ---------- */
  /* Sin bloques de oferta, la tienda puede poner un selector de cantidad (− 1 +): cada unidad con su talla y color, sin descuento.
     El servidor acepta de 1 al máximo (precio.ts → cantidad_libre). */
  var LIBRE = CFG.cantidad_libre && CFG.cantidad_libre.activo && !(CFG.ofertas || []).filter(function (x) { return x && x.cantidad >= 1; }).length
    ? Math.max(2, Math.min(10, Number(CFG.cantidad_libre.max) || 5)) : 0;
  function ofertas() {
    if (LIBRE) return [{ titulo: '', cantidad: estado && estado.lineas.length ? estado.lineas.length : 1, descuento: 0, placa: '', destacada: true }];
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
    if ((o.tipo || 'porcentaje') === 'porcentaje') return o.descuento ? o.descuento + '\u00a0%' : '';
    return t && t.bruto > t.productos ? dinero(descuentoOferta(o, t.bruto)) : '';
  }
  /* Descuento del «¡Espera!» sobre lo que queda tras la oferta: un porcentaje o un monto fijo que nunca pasa de la mitad. El que se
     cobra lo recalcula el servidor con la misma regla (precio.ts). */
  function valorEspera() { var k = CFG.downsell || {}; return k.tipo === 'monto' ? Number(k.monto) || 0 : Number(k.descuento) || 0; }
  function descuentoEspera(base, valor) {
    if (!valor) return 0;
    if ((CFG.downsell || {}).tipo === 'monto') return Math.min(Math.round(valor * 100), Math.floor(base / 2));
    return Math.round(base * valor / 100);
  }
  function textoEspera() { var k = CFG.downsell || {}; return k.tipo === 'monto' ? dinero(Math.round(valorEspera() * 100)) : valorEspera() + '\u00a0%'; }
  function total() {
    // `antes` es la suma del precio de comparación de Shopify (o el de venta, si no hay): el resumen parte de ahí si la tienda quiere.
    var bruto = 0, antes = 0;
    estado.lineas.forEach(function (id) { var v = varianteCuenta(id) || {}; bruto += v.precio || 0; antes += Math.max(v.antes || 0, v.precio || 0); });
    var o = ofertas()[estado.oferta], descOferta = descuentoOferta(o, bruto), desc = descOferta;
    var paso = Math.pow(10, 2 - PAIS.dinero.decimales);
    desc += descuentoEspera(bruto - descOferta, estado.downsell);
    var productos = Math.round((bruto - desc) / paso) * paso;
    // El envío lo define la tienda (0 = gratis) y suma al total; el que se cobra lo recalcula el servidor.
    var envio = Math.max(0, Math.round((Number(CFG.metodo_envio && CFG.metodo_envio.costo) || 0) * 100));
    // Código de descuento ya validado en Shopify (descuento.ts): se aplica sobre lo que queda tras la oferta.
    var r = estado.codigo, porCodigo = 0;
    if (r && r.tipo === 'porcentaje') porCodigo = Math.round(productos * r.valor / 100 / paso) * paso;
    else if (r && r.tipo === 'monto') porCodigo = Math.min(productos, r.por_unidad ? r.valor * estado.lineas.length : r.valor);
    else if (r && r.tipo === 'envio_gratis') envio = 0;
    // Casillas extra marcadas (p. ej. envío prioritario): suman su precio. Las que suman dinero nunca llegan marcadas (ver marcadaAlAbrir).
    var extras = 0;
    (CFG.casillas || []).forEach(function (c, i) { if (estado.casillas && estado.casillas[i]) extras += precioCasilla(c); });
    return { neto: productos - porCodigo + envio + extras, productos: productos, bruto: bruto, antes: antes, ahorro: bruto - productos, descOferta: descOferta,
      descEspera: bruto - descOferta - productos, envio: envio, codigo: porCodigo, extras: extras };
  }
  /* Las unidades nuevas de una oferta salen sin elegir (la persona toca su talla y color) o, si la tienda lo pide, como la anterior. */
  /* Regla 20: una casilla que suma dinero (precio o producto) nunca llega marcada, aunque la tienda la tenga guardada así. En
     contra entrega, un cobro que la persona no eligió termina en un pedido rechazado en la puerta. Las que no suman nada sí pueden. */
  function marcadaAlAbrir(c) { return !!c.marcada && !(c.producto || Number(c.precio) > 0); }
  function nuevaUnidad(lineas, base) { return ELEGIR && multi ? null : lineas[lineas.length - 1] || base || String(P.inicial); }
  function fijarOferta(i, inicial) {
    var o = ofertas(), n = o[i].cantidad;
    estado.oferta = i;
    if (!estado.lineas.length) estado.lineas.push(inicial === undefined ? sinElegir() : inicial);
    while (estado.lineas.length < n) estado.lineas.push(nuevaUnidad(estado.lineas, inicial));
    estado.lineas.length = n;
    limpiarParcial('bmf-u', n);
  }

  /* ---------- pintar ---------- */
  function etiquetaCampo(nombre, etiqueta, opcional) {
    // Obligatorio: asterisco rojo (como Releasit); opcional: «(opcional)». Con los nombres ocultos queda para el lector de pantalla.
    return '<label for="bmf-' + nombre + '"' + (OCULTAS ? ' class="bmf-oculto"' : '') + '>' + esc(etiqueta) +
      (opcional ? ' <span class="bmf-opc">(opcional)</span>' : ' <span class="bmf-req" aria-hidden="true">*</span>') + '</label>';
  }
  function campo(nombre, etiqueta, attrs, opcional, ic) {
    return '<div class="bmf-campo' + (ic ? ' bmf-campo--icono' : '') + '">' + etiquetaCampo(nombre, etiqueta, opcional) +
      '<span class="bmf-campo__caja">' + iconoCampo(ic) + '<input id="bmf-' + nombre + '" name="' + nombre + '" ' + attrs + ' aria-describedby="bmf-' + nombre + '-e"></span>' +
      '<p class="bmf-error" id="bmf-' + nombre + '-e" role="alert"></p></div>';
  }
  function lista(nombre, etiqueta, ic, vacio) {
    /* Con la etiqueta a la vista, la lista no la repite adentro («Departame…» se cortaba en dos columnas): dice «Elige». */
    if (!OCULTAS && vacio && String(vacio).toLowerCase() === String(etiqueta || '').toLowerCase()) vacio = 'Elige';
    return '<div class="bmf-campo' + (ic ? ' bmf-campo--icono' : '') + '">' + etiquetaCampo(nombre, etiqueta, false) +
      '<span class="bmf-campo__caja">' + iconoCampo(ic) + '<select id="bmf-' + nombre + '" name="' + nombre + '" required data-bmf-vacio="' + esc(vacio || 'Elige') + '" aria-describedby="bmf-' + nombre + '-e"></select></span>' +
      '<p class="bmf-error" id="bmf-' + nombre + '-e" role="alert"></p></div>';
  }
  /* ---------- campos de datos ----------
     Como Releasit: cada campo es un bloque «Campo de datos» que la tienda muestra u oculta, ordena, nombra y pone a lo ancho o a la
     mitad (dos seguidos a la mitad van lado a lado). Sin bloques, salen los de siempre con las opciones de la sección. Nombre,
     apellido (o los dos en uno), celular, región, ciudad y dirección siempre se piden: si faltan, van al final. */
  function listaCampos() {
    // Se llama al cargar, antes de que corran las demás asignaciones: sus listas van aquí adentro.
    var CLAVES_CAMPO = ['nombre', 'apellido', 'nombre_completo', 'telefono', 'departamento', 'ciudad', 'direccion', 'complemento', 'correo', 'texto'];
    var SIEMPRE = ['nombre', 'apellido', 'nombre_completo', 'telefono', 'departamento', 'ciudad', 'direccion'];
    var ic = CFG.iconos_campos !== false, l;
    var propios = (CFG.datos_campos || []).filter(function (x) { return x && CLAVES_CAMPO.indexOf(x.clave) >= 0; });
    if (propios.length) l = propios.map(function (x) { var y = {}; for (var k in x) y[k] = x[k]; if (y.icono == null) y.icono = ic; return y; });
    else {
      var correo = CFG.correo || 'opcional';
      l = (CFG.apellido === 'junto' ? [{ clave: 'nombre_completo' }] : [{ clave: 'nombre', ancho: 'mitad' }, { clave: 'apellido', ancho: 'mitad' }])
        .concat([{ clave: 'telefono' }, { clave: 'departamento', ancho: 'mitad' }, { clave: 'ciudad', ancho: 'mitad' }, { clave: 'direccion' },
          { clave: 'complemento', requerido: CFG.complemento === 'obligatorio' ? 'obligatorio' : 'opcional' }])
        .concat((CFG.campos || []).map(function (x) { return { clave: 'texto', etiqueta: x.etiqueta, ejemplo: x.ejemplo, requerido: x.obligatorio ? 'obligatorio' : 'opcional' }; }))
        .concat(correo === 'oculto' ? [] : [{ clave: 'correo', requerido: correo === 'obligatorio' ? 'obligatorio' : 'opcional' }]);
      l.forEach(function (x) { x.icono = ic; });
    }
    // «Datos adicionales para la transportadora» (complemento) sale siempre, salvo que la tienda lo oculte con su bloque: armar la
    // lista con bloques y no agregarlo no lo quita (2026-12-02: barrio, apartamento y referencias son de la guía de Dropi).
    var ocultos = {};
    l.forEach(function (x) { if (x.visible === false) ocultos[x.clave] = 1; });
    l = l.filter(function (x) { return x.visible !== false || SIEMPRE.indexOf(x.clave) >= 0; });
    var completo = l.some(function (x) { return x.clave === 'nombre_completo'; }), vistos = {}, textos = 0;
    l = l.filter(function (x) {
      if (completo && (x.clave === 'nombre' || x.clave === 'apellido')) return false;
      if (x.clave === 'texto') { if (!String(x.etiqueta || '').trim() || textos >= 5) return false; x.n = textos++; return true; }
      if (vistos[x.clave]) return false;
      vistos[x.clave] = 1; return true;
    });
    (completo ? ['nombre_completo'] : ['nombre', 'apellido']).concat(['telefono', 'departamento', 'ciudad', 'direccion']).forEach(function (k) {
      if (!vistos[k]) l.push({ clave: k, icono: ic });
    });
    if (!vistos.complemento && !ocultos.complemento) {
      var dir = -1;
      l.forEach(function (x, i) { if (x.clave === 'direccion') dir = i; });
      l.splice(dir + 1, 0, { clave: 'complemento', icono: ic, requerido: CFG.complemento === 'obligatorio' ? 'obligatorio' : 'opcional' });
    }
    l.forEach(function (x) { if (SIEMPRE.indexOf(x.clave) >= 0) x.requerido = 'obligatorio'; x.min = Number(x.min) || 0; x.max = Number(x.max) || 0; });
    return l;
  }
  var ICONOS_CAMPO = {
    persona: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    telefono: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    lugar: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    casa: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
    edificio: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4"/>',
    correo: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    lapiz: '<path d="M4 20h4L19 9l-4-4L4 16z"/>'
  };
  var ICONO_DE = { nombre: 'persona', apellido: 'persona', nombre_completo: 'persona', telefono: 'telefono', departamento: 'lugar', ciudad: 'lugar',
    direccion: 'casa', complemento: 'edificio', correo: 'correo', texto: 'lapiz' };
  function iconoCampo(n) {
    return ICONOS_CAMPO[n] ? '<svg class="bmf-campo__icono" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONOS_CAMPO[n] + '</svg>' : '';
  }
  function htmlCampo(x) {
    var niveles = PAIS.direccion.niveles, dirs = PAIS.direccion.campos, opc = x.requerido === 'opcional', ic = x.icono ? ICONO_DE[x.clave] : '';
    var largo = function (def) { return ' maxlength="' + (x.max > 0 ? Math.min(x.max, def) : def) + '"'; };
    var ph = function (def, et) { var p = x.ejemplo || def || (OCULTAS ? et : ''); return p ? ' placeholder="' + esc(p) + '"' : ''; };
    var req = opc ? '' : ' required', et;
    switch (x.clave) {
      // De fábrica, los nombres y ejemplos del formulario de Releasit de Cosmos (2026-12-02): «Nombre» con «Ejemplo: Oscar»,
      // «Celular con WhatsApp» con «Ejemplo: 3102334223»… La tienda cambia el nombre y el «Texto dentro del campo» de cada uno.
      case 'nombre': et = x.etiqueta || 'Nombre'; return campo('nombre', et, 'type="text" autocomplete="given-name"' + largo(60) + ph('Ejemplo: Oscar', et) + ' required', false, ic);
      case 'apellido': et = x.etiqueta || 'Apellido'; return campo('apellido', et, 'type="text" autocomplete="family-name"' + largo(60) + ph('Ejemplo: Ospina', et) + ' required', false, ic);
      case 'nombre_completo': et = x.etiqueta || 'Nombre y apellido'; return campo('nombre', et, 'type="text" autocomplete="name"' + largo(120) + ph('Ejemplo: Oscar Ospina', et) + ' required', false, ic);
      case 'telefono': et = x.etiqueta || 'Celular con WhatsApp';
        return campo('telefono', et, 'type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="24" data-bmf-tel' + ph('Ejemplo: ' + String(PAIS.telefono.ejemplo).replace(/\s/g, ''), et) + ' required', false, ic);
      case 'departamento': et = x.etiqueta || niveles[0].etiqueta; return lista('departamento', et, ic, x.ejemplo || et);
      case 'ciudad': et = x.etiqueta || niveles[1].etiqueta; return lista('ciudad', et, ic, x.ejemplo || et);
      case 'direccion': et = x.etiqueta || dirs[0].etiqueta;
        return campo('direccion', et, 'type="text" autocomplete="address-line1"' + largo(dirs[0].max) + ph('Ejemplo: ' + dirs[0].ejemplo, et) + ' required', false, ic);
      case 'complemento': et = x.etiqueta || dirs[1].etiqueta;
        return campo('complemento', et, 'type="text" autocomplete="address-line2"' + largo(dirs[1].max) + ph('Ejemplo: ' + dirs[1].ejemplo, et) + req, opc, ic);
      case 'correo': et = x.etiqueta || 'Correo electrónico';
        return campo('correo', et, 'type="email" autocomplete="email"' + largo(120) + ph('Ejemplo: nombre@correo.com', et) + req, opc, ic);
      default: return campoPropio(x, opc, req, ic, largo, ph);
    }
  }
  /* Campo propio como en Releasit: texto, número, fecha, desplegable, selección única o casilla. Las opciones van separadas por
     comas. Viaja a «Detalles adicionales» del pedido con su nombre. */
  function campoPropio(x, opc, req, ic, largo, ph) {
    var et = x.etiqueta, n = 'extra' + x.n, ops = String(x.opciones || '').split(',').map(function (o) { return o.trim(); }).filter(Boolean).slice(0, 30);
    var err = '<p class="bmf-error" id="bmf-' + n + '-e" role="alert"></p>';
    if (x.formato === 'lista' && ops.length) {
      return '<div class="bmf-campo' + (ic ? ' bmf-campo--icono' : '') + '">' + etiquetaCampo(n, et, opc) + '<span class="bmf-campo__caja">' + iconoCampo(ic) +
        '<select id="bmf-' + n + '" name="' + n + '"' + req + ' aria-describedby="bmf-' + n + '-e"><option value="">' + esc(x.ejemplo || (OCULTAS ? et : 'Elige')) + '</option>' +
        ops.map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + '</option>'; }).join('') + '</select></span>' + err + '</div>';
    }
    if (x.formato === 'opciones' && ops.length) {
      return '<fieldset class="bmf-campo bmf-opciones" aria-describedby="bmf-' + n + '-e"><legend>' + esc(et) +
        (opc ? ' <span class="bmf-opc">(opcional)</span>' : ' <span class="bmf-req" aria-hidden="true">*</span>') + '</legend>' +
        ops.map(function (o, i) { return '<label class="bmf-casilla"><input type="radio" name="' + n + '" value="' + esc(o) + '"' + (i ? '' : ' id="bmf-' + n + '"') + req + '><span>' + esc(o) + '</span></label>'; }).join('') +
        err + '</fieldset>';
    }
    if (x.formato === 'casilla') {
      return '<div class="bmf-campo"><label class="bmf-casilla"><input type="checkbox" id="bmf-' + n + '" name="' + n + '" value="Sí"' + req + ' aria-describedby="bmf-' + n + '-e"><span>' + esc(et) +
        (opc ? '' : ' <span class="bmf-req" aria-hidden="true">*</span>') + '</span></label>' + err + '</div>';
    }
    if (x.formato === 'fecha') return campo(n, et, 'type="date" data-bmf-extra="' + x.n + '"' + req, opc, ic);
    if (x.formato === 'numero') return campo(n, et, 'type="text" inputmode="numeric"' + largo(40) + ' data-bmf-extra="' + x.n + '"' + ph(et, et) + req, opc, ic);
    return campo(n, et, 'type="text"' + largo(200) + ' data-bmf-extra="' + x.n + '"' + ph(et, et) + req, opc, ic);
  }
  function htmlCampos() {
    var out = '', i = 0;
    while (i < CAMPOS.length) {
      var a = CAMPOS[i], b = CAMPOS[i + 1];
      if (a.ancho === 'mitad' && b && b.ancho === 'mitad') { out += '<div class="bmf__fila">' + htmlCampo(a) + htmlCampo(b) + '</div>'; i += 2; }
      else { out += htmlCampo(a); i++; }
    }
    return out;
  }
  /* Partes del formulario en el orden que decide la tienda o la página (`orden`), con los bloques de texto e imagen donde se
     pusieron (`piezas`, cada una «antes de» una parte o al final). Una parte que falta en el orden va después, en el de fábrica. */
  var PARTES = ['producto', 'ofertas', 'extras', 'codigo', 'resumen', 'datos', 'boton'];
  function ordenPartes() {
    var pedido = String(CFG.orden || '').split(',').map(function (x) { return x.trim(); }).filter(function (x, i, a) { return PARTES.indexOf(x) >= 0 && a.indexOf(x) === i; });
    return pedido.concat(PARTES.filter(function (x) { return pedido.indexOf(x) < 0; }));
  }
  /* La imagen de un bloque: la elegida de Files o cualquier enlace público https (el CDN de Shopify u otro). Sin ninguna, en la
     tienda no sale nada; en la vista previa, un recuadro que dice dónde va. */
  function enlaceImagen(u) {
    u = String(u || '').trim();
    return /^https:\/\/[^\s"'<>]{4,1000}$/i.test(u) ? u : '';
  }
  function pieza(x) {
    if (x.tipo === 'imagen') {
      var src = x.imagen || enlaceImagen(x.enlace);
      if (src) return '<img class="bmf__imagen bmf-pieza" src="' + esc(src) + '" alt="" loading="lazy">';
      return VISTA ? '<div class="bmf-pieza bmf-pieza--hueco" role="img" aria-label="Imagen sin elegir"><b>Tu imagen aquí</b>' +
        '<span>Elige una foto de tu tienda o pega el enlace de la imagen. En la tienda no sale hasta que tenga imagen.</span></div>' : '';
    }
    if (!x.titulo && !x.texto) return '';
    var estilo = (x.fondo ? 'background:' + esc(x.fondo) + ';' : '') + (x.color ? 'color:' + esc(x.color) + ';' : '');
    return '<div class="bmf-pieza bmf-pieza--texto bmf-pieza--' + (x.alineacion === 'izquierda' ? 'izquierda' : 'centro') + (x.fondo ? ' bmf-pieza--fondo' : '') + '"' +
      (estilo ? ' style="' + estilo + '"' : '') + '>' +
      (x.titulo ? '<p class="bmf-pieza__titulo" data-bmf-variable="' + esc(x.titulo) + '"></p>' : '') +
      (x.texto ? '<p class="bmf-pieza__texto" data-bmf-variable="' + esc(x.texto) + '"></p>' : '') + '</div>';
  }
  function piezasEn(lugar) { return (CFG.piezas || []).filter(function (x) { return (x.posicion || 'datos') === lugar; }).map(pieza).join(''); }
  /* Lo que vale el regalo, tachado junto a «Gratis» (titular, 2026-12-27). Es solo la referencia: no entra a ningún total ni al «Ahorras». */
  function valorRegalo(g) {
    var v = Math.round((Number(g.valor) || 0) * 100);
    return v > 0 ? '<s aria-label="Valor ' + dinero(v) + '">' + dinero(v) + '</s> ' : '';
  }
  /* Casillas y regalos van en «extras» salvo que la tienda los ponga en otro lugar (p. ej. justo antes del botón, como el envío
     prioritario de Releasit). Los bloques de código, igual: un hueco que se llena con su HTML al construir. */
  function extrasEn(lugar) {
    return (CFG.casillas || []).map(function (c, i) { return (c.posicion || 'extras') === lugar ? htmlCasilla(c, i) : ''; }).join('') +
      (CFG.regalos || []).map(function (g) { return (g.posicion || 'extras') === lugar ? htmlRegalo(g) : ''; }).join('');
  }
  function codigosEn(lugar) {
    return (CFG.codigos || []).map(function (x) { return (x.posicion || 'final') === lugar ? '<div class="bmf-propio" data-bmf-codigo-aqui="' + Number(x.n) + '"></div>' : ''; }).join('');
  }
  function armarPartes(f) {
    return ordenPartes().map(function (k) { return piezasEn(k) + (k === 'extras' ? '' : extrasEn(k)) + codigosEn(k) + f[k](); }).join('') +
      piezasEn('final') + extrasEn('final') + codigosEn('final');
  }
  function estiloExtra(x) {
    var e = x.estilo === 'destacada' || x.estilo === 'animada' ? x.estilo : '';
    var st = (x.fondo ? '--bmf-extra-fondo:' + esc(x.fondo) + ';' : '') + (x.borde ? '--bmf-extra-borde:' + esc(x.borde) + ';' : '');
    return { clase: e ? ' bmf-extra--destacada' + (e === 'animada' ? ' bmf-extra--animada' : '') : '', style: st ? ' style="' + st + '"' : '' };
  }
  /* BM-FORMULARIO-FOTO-PROPIA-V1: la foto del proveedor nunca se muestra (titular, 2026-12-27). Una foto de Shopify es propia si la puso
     el sistema: su archivo es «bm-…» o su texto alternativo es de los que pone al subirla («galeria_1», «material-…» o el color). Es la
     misma regla del motor (galeria_shopify.fotos_ajenas). Lo que la tienda elige en un ajuste es suyo y sale tal cual. */
  function claveColor(t) {
    return String(t || '').toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\/\\]/g, '-').replace(/[^a-z0-9\s-]/g, '').replace(/[\s-]+/g, '-');
  }
  function fotoPropia(url, alt, producto) {
    var f = String(url || '').split(/[?#]/)[0].split('/').pop().toLowerCase(), a = String(alt || '').trim();
    if (!url || /^bm-retrato/.test(f)) return '';
    var color = a.replace(/_\d+$/, '');
    var suya = /^bm-/.test(f) || /^(galeria_\d+|material-[0-9a-f-]+)$/.test(a) || (!!color && ((producto && producto.variantes) || []).some(function (v) {
      return claveColor((v.opciones || [])[0]) === color;
    }));
    return suya ? String(url) : '';
  }
  /* La foto del producto de esta página: la que eligió la tienda, la principal si es propia, la primera propia de la portada o la del
     «¡Espera!». Sin ninguna, el formulario va sin foto. La vista previa de la app no tiene la página: trae las de la portada en
     `fotos_portada` ([{url, alt}]) y se eligen con el mismo orden y la misma regla. */
  function fotosPortada() {
    if (VISTA && P.fotos_portada && P.fotos_portada.length) return P.fotos_portada.map(function (x) { return { src: (x || {}).url, alt: (x || {}).alt }; });
    return document.querySelectorAll('[data-bm-foto] img');
  }
  function fotoBase() {
    if (CFG.producto_imagen) return CFG.producto_imagen;
    var f = fotoPropia(P.imagen, P.imagen_alt, P), d = CFG.downsell || {};
    if (f) return f;
    [].some.call(fotosPortada(), function (im) { return (f = fotoPropia(im.currentSrc || im.src, im.alt, P)); });
    return f || (d.activo && d.imagen ? String(d.imagen).replace(/([?&]width=)\d+/, '$1240') : '');
  }
  function fotoDe(pr) { return !pr ? '' : String(pr.id) === String(P.id) ? fotoBase() : fotoPropia(pr.imagen, pr.imagen_alt, pr); }
  function fotoVariante(v) { return (v && fotoPropia(v.imagen, v.imagen_alt, P)) || fotoBase(); }
  function htmlCasilla(c, i) {
    var e = estiloExtra(c), precio = dinero(precioCasilla(c)), foto = c.imagen || fotoDe(c.producto);
    var propio = c.casilla_texto ? conVariables(c.casilla_texto, { titulo: c.titulo, title: c.titulo, precio: precio, price: precio }) : '';
    return '<label class="bmf-extra' + e.clase + '"' + e.style + '><input type="checkbox" data-bmf-casilla="' + i + '"' + (marcadaAlAbrir(c) ? ' checked' : '') + '>' +
      (foto ? '<img src="' + esc(foto) + '" alt="" width="40" height="40" loading="lazy">' : '') +
      '<span class="bmf-extra__txt"><b>' + esc(propio || c.titulo) + '</b>' + (c.texto ? '<small>' + esc(c.texto) + '</small>' : '') + '</span>' +
      (propio ? '' : '<b class="bmf-extra__precio">+ ' + precio + (c.producto && c.descuento && c.producto.precio ? '<s>' + dinero(c.producto.precio) + '</s>' : '') + '</b>') + '</label>';
  }
  function htmlRegalo(g) {
    var e = estiloExtra(g);
    return '<div class="bmf-regalo' + e.clase + '"' + e.style + '>' + (g.imagen ? '<img src="' + esc(g.imagen) + '" alt="" width="40" height="40" loading="lazy">' : '<span class="bmf-regalo__icono" aria-hidden="true">🎁</span>') +
      '<span class="bmf-extra__txt"><b>' + esc(g.titulo) + '</b>' + (g.texto ? '<small>' + esc(g.texto) + '</small>' : '') + '</span><span class="bmf-regalo__precio">' + valorRegalo(g) + '<b class="bmf-regalo__gratis">' + esc((CFG.metodo_envio || {}).gratis_texto || 'Gratis') + '</b></span></div>';
  }
  /* Íconos de botón: camión, carrito (y con + o con cajas), tarjeta, cupón, bolsa, compra, WhatsApp y candado. Dibujos propios (los
     mismos de la app, src/lib/formulario/iconos-boton.ts), aquí: sin fuentes ni archivos externos. Toman el color del texto. */
  var ICONOS = {
    camion: '<path d="M3 6h11v9H3zM14 9h4l3 3v3h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
    carrito: '<path d="M3 4h2l2.4 11h10.2L20 8H6.2"/><circle cx="9" cy="19" r="1.6"/><circle cx="17" cy="19" r="1.6"/>',
    bolsa: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
    carrito_2: '<path d="M3 4.5h2.2l2.2 10.2h10.1l2-7.2H6.3"/><circle cx="9.2" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/><path d="M12.6 8.6v4M10.6 10.6h4"/>',
    carrito_3: '<path d="M3 4.5h2.2l2.2 10.2h10.1l2-7.2H6.3"/><circle cx="9.2" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/><path d="M9.8 9.6h2.6v2.6H9.8zM13.6 9.6h2.6v2.6h-2.6z"/>',
    tarjeta: '<rect x="2.5" y="5.5" width="19" height="13" rx="2"/><path d="M2.5 9.5h19M6 15h4"/>',
    cupon: '<path d="M3 7.5a2 2 0 0 0 0 4v-4zM3 7.5V6h18v1.5a2 2 0 0 0 0 4V18H3v-6.5a2 2 0 0 0 0-4"/><path d="M9.5 14.5l5-5"/><circle cx="9.8" cy="9.8" r=".9"/><circle cx="14.2" cy="14.2" r=".9"/>',
    compra: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/><path d="M9.5 14l1.8 1.8 3.4-3.6"/>',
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
  /* ---------- código propio de la tienda (HTML, CSS y JavaScript) ----------
     El HTML de un bloque admite variables ({producto}, {total}…): cada texto con una queda como hueco que se repinta cuando la
     persona elige. El JavaScript va como texto en la página y corre aquí, una vez, con `bmf` (su lugar, el total y los eventos). */
  function conHuecos(frag) {
    var w = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT, null), nodos = [], n;
    while ((n = w.nextNode())) if (/\{[a-z_]+\}/.test(n.nodeValue) && !(n.parentNode && /^(STYLE|SCRIPT)$/.test(n.parentNode.nodeName))) nodos.push(n);
    nodos.forEach(function (t) { var sp = document.createElement('span'); sp.setAttribute('data-bmf-variable', t.nodeValue); sp.textContent = conVariables(t.nodeValue); t.parentNode.replaceChild(sp, t); });
    return frag;
  }
  var ESCUCHAS = { abrir: [], cambio: [], enviado: [] };
  function emitir(ev, dato) { (ESCUCHAS[ev] || []).forEach(function (fn) { try { fn(dato); } catch (e) { /* el código de la tienda nunca frena el pedido */ } }); }
  function contexto(lugar, extra) {
    var c = { raiz: lugar, formulario: dialogo, total: function () { var t = estado ? total() : null; return t ? { total: t.neto / 100, productos: t.productos / 100, ahorro: t.ahorro / 100, cantidad: estado.lineas.length } : null; },
      valores: function () { return valores(); }, on: function (ev, fn) { if (ESCUCHAS[ev] && typeof fn === 'function') ESCUCHAS[ev].push(fn); } };
    for (var k in (extra || {})) c[k] = extra[k];
    return c;
  }
  var nCodigo = 0;
  function correrJs(clave, ctx) {
    var fuente = raiz.querySelector('script[data-bmf-js="' + clave + '"]');
    if (!fuente || !String(fuente.textContent).trim()) return;
    var id = 'c' + (++nCodigo);
    window.BMFormularioCodigo = window.BMFormularioCodigo || {};
    window.BMFormularioCodigo[id] = ctx;
    var sc = document.createElement('script');
    if (NONCE) sc.nonce = NONCE;
    sc.textContent = '(function (bmf) {\ntry {\n' + fuente.textContent + '\n} catch (e) { console.warn("bm-formulario: código propio", e); }\n})(window.BMFormularioCodigo[' + JSON.stringify(id) + ']);';
    document.head.appendChild(sc);
    sc.parentNode.removeChild(sc);
  }
  function correrCodigos() {
    correrJs('propio', contexto(dialogo.querySelector('form')));
    (CFG.codigos || []).forEach(function (x) {
      var lugar = dialogo.querySelector('[data-bmf-codigo-aqui="' + Number(x.n) + '"]');
      if (lugar) correrJs('codigo-' + Number(x.n), contexto(lugar));
    });
  }
  function construir() {
    // Reglas de cada campo: las del país, más el largo mínimo y el texto de error que puso la tienda en su bloque.
    CAMPOS.forEach(function (x) {
      var nombre = x.clave === 'nombre_completo' ? 'nombre' : x.clave === 'texto' ? 'extra' + x.n : x.clave;
      var elige = x.clave === 'texto' && /^(lista|opciones|casilla|fecha)$/.test(x.formato || '');
      var base = x.clave === 'texto' ? function (v) {
        if (x.requerido === 'opcional' || v.trim()) return x.formato === 'numero' && v.trim() && !/^\d+$/.test(v.trim()) ? 'Escribe solo números.' : '';
        return x.formato === 'casilla' ? 'Marca la casilla.' : (elige ? 'Elige ' : 'Escribe ') + String(x.etiqueta).toLowerCase() + '.';
      } : REGLAS[nombre];
      if (!base) return;
      var esLista = x.clave === 'departamento' || x.clave === 'ciudad' || elige;
      REGLAS[nombre] = function (v) {
        var t = String(v || '').trim();
        if (x.requerido === 'opcional' && !t) return '';
        var m = base(v);
        if (!m && !esLista && x.min > 0 && t.length < x.min) m = 'Escribe al menos ' + x.min + ' caracteres.';
        return m && x.error ? x.error : m;
      };
    });
    var h = '<dialog class="bmf' + (CFG.estilo === 'centro' ? ' bmf--centro' : '') + (OCULTAS ? ' bmf--sin-etiquetas' : '') + '" aria-labelledby="bmf-titulo">' +
      '<form class="bmf__caja" novalidate>' +
      (CFG.contador && CFG.contador.activo ? '<p class="bmf__contador bmf__contador--' + esc(CFG.contador.estilo || 'franja') + '" data-bmf-contador role="timer" aria-live="off"' +
        (CFG.contador.color ? ' style="--bmf-contador:' + esc(CFG.contador.color) + '"' : '') + '></p>' : '') +
      /* BM-FORMULARIO-ENCABEZADO-V2: el encabezado abre con un sello y la frase de pago destacada; antes era solo texto y, con el
         recuadro que el tema le pone a lo enfocado, parecía un campo por llenar (titular, 2026-12-28). */
      '<header class="bmf__cab"><span class="bmf__cab-sello" aria-hidden="true">' + icono('compra') + '</span>' +
      '<div class="bmf__cab-texto"><h2 id="bmf-titulo" data-bmf-texto="titulo" data-bmf-defecto="Completa tu pedido"></h2>' +
      (T.subtitulo ? '<p class="bmf__sub">' + (/^[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ¡¿"«(]/.test(String(T.subtitulo).trim()) ? '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7 5.3-5.6"/></svg>' : '') + '<span data-bmf-texto="subtitulo"></span></p>' : '') + '</div>' +
      '<button type="button" class="bmf__cerrar" data-bmf-cerrar aria-label="Cerrar">&times;</button></header>' +
      armarPartes({
        producto: function () { return ((CFG.mostrar_producto === false ? '' : '<div class="bmf__producto" data-bmf-producto></div>') +
              (CFG.imagenes && CFG.imagenes.arriba ? '<img class="bmf__imagen" src="' + esc(CFG.imagenes.arriba) + '" alt="" loading="lazy">' : '')); },
        ofertas: function () { return ('<div class="bmf__eleccion" data-bmf-eleccion hidden></div>' + (EN_PAGINA ? '' : lineaOferta('arriba')) +
      '<fieldset class="bmf__ofertas" data-bmf-ofertas><legend class="bmf-oculto">Elige tu oferta</legend></fieldset>' +
      '<p class="bmf__oferta-nota" data-bmf-oferta-nota aria-live="polite" hidden></p>' + (EN_PAGINA ? '' : lineaOferta('abajo')) +
              '<div class="bmf__unidades" data-bmf-unidades></div>'); },
        extras: function () { return extrasEn('extras'); },
        codigo: function () { return ((CFG.codigo && CFG.codigo.activo ? '<div class="bmf__codigo" data-bmf-codigo>' +
                '<button type="button" class="bmf__codigo-abrir" data-bmf-codigo-abrir aria-expanded="false">' + esc(CFG.codigo.texto || '¿Tienes un código de descuento?') + '</button>' +
                '<div class="bmf__codigo-fila" hidden><label class="bmf-oculto" for="bmf-codigo">Código de descuento</label>' +
                '<input id="bmf-codigo" type="text" autocomplete="off" autocapitalize="characters" maxlength="40" placeholder="Código" aria-describedby="bmf-codigo-e">' +
                '<button type="button" class="bmf__codigo-aplicar" data-bmf-codigo-aplicar>' + esc(CFG.codigo.boton || 'Aplicar') + '</button></div>' +
                '<p class="bmf-error" id="bmf-codigo-e" role="alert"></p><p class="bmf__codigo-ok" data-bmf-codigo-ok hidden></p></div>' : '')); },
        resumen: function () { return ('<div class="bmf__resumen" data-bmf-resumen aria-live="polite"></div>'); },
        datos: function () { return ('<h3 class="bmf__datos" data-bmf-texto="datos_titulo" data-bmf-defecto="¿A dónde te lo enviamos?"></h3>' +
              htmlCampos() +
              // Consentimiento de marketing (como Releasit): suscribe al cliente a correos y SMS de la tienda en Shopify. Los avisos del
              // pedido no dependen de esta casilla. Nace sin marcar salvo que la tienda decida otra cosa.
              (CFG.marketing && CFG.marketing.mostrar ? '<label class="bmf-casilla"><input type="checkbox" name="acepta_marketing"' + (CFG.marketing.marcada ? ' checked' : '') + '>' +
                '<span>' + esc(CFG.marketing.texto || 'Acepto recibir notificaciones de mi pedido, nuevos productos y ofertas') + '</span></label>' : '')); },
        boton: function () { return ('<p class="bmf__mensaje" data-bmf-mensaje role="status" aria-live="polite"></p>' +
              '<button type="submit" class="bmf__boton' + claseBoton(CFG.boton) + '" data-bmf-enviar><span class="bmf__boton-linea">' + icono(CFG.boton && CFG.boton.icono) + '<span data-bmf-boton-texto data-bmf-texto="boton" data-bmf-defecto="Confirmar pedido"></span><b data-bmf-boton-total></b></span>' +
        (CFG.boton && CFG.boton.subtexto ? '<small class="bmf__boton-sub" data-bmf-boton-sub></small>' : '') + '</button>' +
              (T.nota_boton ? '<p class="bmf__nota" data-bmf-texto="nota_boton"></p>' : '') +
              (CFG.imagenes && CFG.imagenes.abajo ? '<img class="bmf__imagen bmf__imagen--abajo" src="' + esc(CFG.imagenes.abajo) + '" alt="" loading="lazy">' : '')); }
      }) +
      '<div data-bmf-propio-aqui></div>' +
      // El aviso de datos personales sale solo si la tienda lo enciende (titular, 2026-11-25: «no me parece necesario, quítalo»).
      (CFG.aviso_mostrar ? '<p class="bmf__aviso">' + (CFG.politica ? '<a href="' + esc(CFG.politica) + '" target="_blank" rel="noopener">' + esc(PAIS.aviso.texto) + '</a>' : esc(PAIS.aviso.texto)) + '</p>' : '') +
      // Barra del total (2026-12-08): mientras el botón de confirmar no se ve, el total con envío queda abajo, con su botón.
      (CFG.barra_total === false ? '' : '<div class="bmf__barra" data-bmf-barra hidden><p class="bmf__barra-total"><small data-bmf-barra-etiqueta>Total</small><b data-bmf-barra-total></b></p>' +
        '<button type="submit" class="bmf__boton bmf__barra-boton" data-bmf-enviar data-bmf-barra-boton>' + esc(CFG.barra_boton || 'Confirmar') + '</button></div>') +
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
    if (propio) dialogo.querySelector('[data-bmf-propio-aqui]').appendChild(conHuecos(propio.content.cloneNode(true)));
    Array.prototype.forEach.call(dialogo.querySelectorAll('[data-bmf-codigo-aqui]'), function (n) {
      var t = raiz.querySelector('template[data-bmf-codigo="' + n.getAttribute('data-bmf-codigo-aqui') + '"]');
      if (t) n.appendChild(conHuecos(t.content.cloneNode(true)));
    });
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
      var lb = e.target.closest('[data-bmf-libre]');
      if (lb && LIBRE) {
        var paso = Number(lb.getAttribute('data-bmf-libre')), n = Math.max(1, Math.min(LIBRE, estado.lineas.length + paso));
        while (estado.lineas.length < n) estado.lineas.push(nuevaUnidad(estado.lineas));
        estado.lineas.length = n; limpiarParcial('bmf-u', n);
        pintarOfertas(); pintarUnidades(); pintarResumen(); revalidarCodigo(); sincronizarCarrito(); programarAbandono(); aPagina();
        var otra = dialogo.querySelector('[data-bmf-libre="' + paso + '"]');
        (otra && !otra.disabled ? otra : dialogo.querySelector('[data-bmf-libre="' + -paso + '"]')).focus();
        return;
      }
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
        estado.lineas[iu] = op !== null ? varianteTrasCambio(P, estado.lineas[iu], Number(op), e.target.value, 'bmf-u' + iu) : e.target.value;
        conFoco(e.target, function () { if (iu === 0) pintarOfertas(); pintarUnidades(); });
        pintarResumen(); revalidarCodigo(); sincronizarCarrito(); aPagina();
      }
      var pu = e.target.getAttribute('data-bmf-paso-unidad');
      if (pu !== null && embudo) {
        var ip = Number(pu), pp = CFG.embudo[embudo.paso - 1];
        embudo.lineas[ip] = op !== null ? varianteTrasCambio(prodU(ip), embudo.lineas[ip], Number(op), e.target.value, 'bmf-pu' + ip) : e.target.value;
        if (embudo.kU) embudo.idPorProd[embudo.kU[ip]] = embudo.lineas[ip];
        conFoco(e.target, function () { dialogo.querySelector('[data-bmf-paso-unidades]').innerHTML = unidadesPaso(pp); });
        pintarPrecioPaso();
      }
      // Después de comprar: el escalón de cantidad («2 por $Y») o los productos elegidos de la lista.
      var esn = e.target.getAttribute('data-bmf-escalon');
      if (esn !== null && embudo) conFoco(e.target, function () { cambiarCantidadPaso(Number(esn) - embudo.lineas.length); });
      var elg = e.target.getAttribute('data-bmf-elige');
      if (elg !== null && embudo) conFoco(e.target, function () { elegirProductoPaso(Number(elg), e.target.checked); });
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
    correrCodigos();
    vigilarBarra();
  }
  function vigilarBarra() {
    var barra = dialogo.querySelector('[data-bmf-barra]'), principal = dialogo.querySelector('[data-bmf-enviar]:not([data-bmf-barra-boton])');
    if (!barra || !principal || typeof IntersectionObserver !== 'function') return;
    new IntersectionObserver(function (es) { barra.hidden = es[es.length - 1].isIntersecting; }, { root: dialogo.querySelector('form') }).observe(principal);
  }
  /* Las ofertas de cantidad en uno de dos diseños (los decide la tienda o la página): «lista» (filas con su radio, como Releasit) o
     «tarjetas» (columnas con foto arriba, precio, «Ahorra X %» y «Seleccionar», como el diseño de Releasit Pro). `attr` distingue el
     formulario (data-bmf-oferta) de la página (data-bmp-oferta). */
  var TARJETAS = CFG.ofertas_estilo && CFG.ofertas_estilo.diseno === 'tarjetas';
  var COLORES_AHORRO = ['#1e7a34', '#2f5bd3', '#a84c05', '#7d3c98']; // texto blanco encima: contraste AA
  function htmlOfertas(sel, lineas, attr, vals) {
    var o = ofertas(), v1 = varianteCuenta(lineas[0]), precio1 = v1.precio;
    // Precio anterior: el de la variante por las unidades o, si la tienda lo pide, el precio de comparación de Shopify (como
    // Releasit: el descuento se sigue calculando sobre el precio real).
    var antes1 = CFG.ofertas_estilo && CFG.ofertas_estilo.comparacion ? Math.max(v1.antes || 0, precio1) : precio1;
    var sinFoto = CFG.ofertas_estilo && CFG.ofertas_estilo.sin_foto, foto1 = fotoVariante(v1);
    var paso = Math.pow(10, 2 - PAIS.dinero.decimales);
    // El envío, si cuesta, se dice en cada oferta: el total que va a pagar nunca aparece de sorpresa al final.
    var envio = Math.max(0, Math.round((Number(CFG.metodo_envio && CFG.metodo_envio.costo) || 0) * 100));
    return o.map(function (x, i) {
      var bruto = precio1 * x.cantidad, neto = Math.round((bruto - descuentoOferta(x, bruto)) / paso) * paso, antes = antes1 * x.cantidad;
      var pct = antes > neto ? Math.round((antes - neto) * 100 / antes) : 0, es = i === sel, foto = x.imagen || foto1;
      // Lo que ahorra en dinero (no solo en %), y el precio por unidad cuando lleva varias.
      var porUnidad = x.cantidad > 1 ? dinero(Math.round(neto / x.cantidad / paso) * paso) + ' c/u' : '';
      var conEnvio = envio ? '<small class="bmf-oferta__envio">+ envío ' + dinero(envio) + '</small>' : '';
      var nombre = conVariables(x.titulo || (x.cantidad + ' ' + (CFG.unidad || 'Unidad')), vals), titulo = esc(nombre);
      // BM-FORMULARIO-UN-PORCENTAJE-V1: si el nombre ya dice un porcentaje y no es el de esta cuenta (pasa al tachar el precio de
      // comparación: «3 frascos con 33 % de descuento» junto a «(50 %)»), «Ahorras» va solo en dinero: nunca dos porcentajes distintos.
      var dicho = /(\d{1,3})\s*%/.exec(nombre), otroPct = !!dicho && Number(dicho[1]) !== pct;
      var ahorro = pct ? 'Ahorras ' + dinero(antes - neto) + (otroPct ? '' : ' (' + pct + '\u00a0%)') : '';
      var colores = function (fondo) {
        var f = x.placa_color || fondo, c = x.placa_texto_color;
        return (f || c) ? ' style="' + (f ? 'background:' + esc(f) + ';' : '') + (c ? 'color:' + esc(c) + ';' : '') + '"' : '';
      };
      var insignia = x.insignia ? '<span class="bmf-oferta__insignia">' + esc(conVariables(x.insignia, vals)) + '</span>' : '';
      var tachado = neto < antes && !x.sin_antes ? '<s>' + dinero(antes) + '</s>' : '';
      if (TARJETAS) {
        // En la tarjeta, la franja de color es la etiqueta de la oferta o, sin etiqueta, «Ahorra X %».
        var franja = x.placa ? esc(sinCeros(conVariables(x.placa, vals))) : pct ? 'Ahorras ' + dinero(antes - neto) : '';
        return '<button type="button" class="bmf-tarjeta' + (es ? ' is-sel' : '') + (x.insignia ? ' bmf-tarjeta--insignia' : '') + '" ' + attr + '="' + i + '" role="radio" aria-checked="' + es + '">' +
          insignia + (!sinFoto && foto ? '<span class="bmf-tarjeta__foto"><img src="' + esc(foto) + '" alt="" loading="lazy"></span>' : '') +
          '<span class="bmf-tarjeta__titulo">' + titulo + '</span><b class="bmf-tarjeta__precio">' + dinero(neto) + '</b>' + tachado +
          (porUnidad ? '<small class="bmf-tarjeta__unidad">' + porUnidad + '</small>' : '') + conEnvio +
          (franja ? '<span class="bmf-tarjeta__ahorro"' + colores(x.placa ? '' : COLORES_AHORRO[i % COLORES_AHORRO.length]) + '>' + franja + '</span>' : '') +
          '<span class="bmf-tarjeta__elegir">' + esc(es ? (CFG.ofertas_estilo.elegida || 'Seleccionado') : (CFG.ofertas_estilo.boton || 'Seleccionar')) + '</span></button>';
      }
      var placa = x.placa ? '<span class="bmf-oferta__placa"' + colores('') + '>' + esc(sinCeros(conVariables(x.placa, vals))) + '</span>' : '';
      return '<button type="button" class="bmf-oferta' + (es ? ' is-sel' : '') + (x.insignia ? ' bmf-oferta--insignia' : '') + '" ' + attr + '="' + i + '" role="radio" aria-checked="' + es + '">' +
        insignia + '<span class="bmf-oferta__radio" aria-hidden="true"></span>' +
        (!sinFoto && foto ? '<img class="bmf-oferta__foto" src="' + esc(foto) + '" alt="" width="44" height="44" loading="lazy">' : '') +
        '<span class="bmf-oferta__txt"><b>' + titulo + '</b>' + (porUnidad ? '<small class="bmf-oferta__unidad">' + porUnidad + '</small>' : '') +
        (ahorro ? '<small class="bmf-oferta__ahorro">' + ahorro + '</small>' : '') + placa + '</span>' +
        '<span class="bmf-oferta__precio">' + dinero(neto) + tachado + conEnvio + '</span></button>';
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
  function htmlCantidad(n, attr, idTxt) {
    var txt = esc(CFG.cantidad_libre.texto || 'Cantidad');
    return '<div class="bmf-cantidad"><span class="bmf-cantidad__txt" id="' + idTxt + '">' + txt + '</span><span class="bmf-cantidad__control" role="group" aria-labelledby="' + idTxt + '">' +
      '<button type="button" ' + attr + '="-1" aria-label="Quitar una"' + (n <= 1 ? ' disabled' : '') + '>−</button><output aria-live="polite">' + n + '</output>' +
      '<button type="button" ' + attr + '="1" aria-label="Agregar una"' + (n >= LIBRE ? ' disabled' : '') + '>+</button></span></div>';
  }
  function pintarOfertas() {
    var cont = dialogo.querySelector('[data-bmf-ofertas]'), o = ofertas();
    var eleccion = dialogo.querySelector('[data-bmf-eleccion]');
    // Con las ofertas en la página, el formulario solo muestra lo que eligió (con «Cambiar»).
    if (EN_PAGINA) { cont.hidden = true; pintarEleccion(eleccion); return; }
    if (LIBRE) {
      var n = estado.lineas.length;
      cont.hidden = false;
      cont.classList.remove('bmf__ofertas--tarjetas');
      cont.innerHTML = '<legend class="bmf-oculto">' + esc(CFG.cantidad_libre.texto || 'Cantidad') + '</legend>' + htmlCantidad(n, 'data-bmf-libre', 'bmf-cant-txt');
      return;
    }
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
      return '<li>' + (estado.lineas.length > 1 ? esc((CFG.unidad || 'Unidad') + ' ' + (i + 1)) + ': ' : '') + (v ? esc(String(v.titulo).split(' / ').join(' · ')) : '<b class="bmf__falta">Falta elegir</b>') + '</li>';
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
  function fotoElegida() { return fotoVariante(variante(estado && estado.lineas[0])); }
  /* La fila del producto: con ofertas de cantidad en el formulario no sale (la oferta ya lo muestra). Si sale, lleva el precio con
     los descuentos ya aplicados, el anterior tachado y el porcentaje que se ahorra. */
  function conComparacion() { return (CFG.resumen || {}).comparacion !== false || (CFG.ofertas_estilo || {}).comparacion === true; }
  function pintarProducto(t) {
    var c = dialogo.querySelector('[data-bmf-producto]');
    if (!c) return;
    c.hidden = !EN_PAGINA && ofertas().length >= 2;
    if (c.hidden) return;
    var v = variante(estado.lineas[0]), foto = fotoElegida(), ref = conComparacion() ? t.antes : t.bruto;
    var pct = ref > t.productos ? Math.round((ref - t.productos) * 100 / ref) : 0;
    c.innerHTML = '<span class="bmf__foto' + (foto ? '' : ' bmf__foto--sin') + '">' + (foto ? '<img src="' + esc(foto) + '" alt="" width="64" height="64" loading="lazy">' : icono('bolsa')) +
      '<span class="bmf__cant" aria-label="' + estado.lineas.length + ' unidades">' + estado.lineas.length + '</span></span>' +
      '<span class="bmf__nombre">' + esc(P.titulo) + (multi && v && estado.lineas.length === 1 ? '<small>' + esc(v.titulo) + '</small>' : '') +
      (pct ? '<span class="bmf__chip">−' + pct + '&nbsp;%</span>' : '') + '</span>' +
      '<span class="bmf__precio"><b>' + dinero(t.productos) + '</b>' + (pct ? '<s>' + dinero(ref) + '</s>' : '') + '</span>';
  }
  /* Cada descuento dice de dónde sale (2026-12-02: «Descuento de la oferta» y «Descuento extra» se confundían). Una tienda que
     guardó el nombre de antes sin cambiarlo ve el nuevo; uno escrito por ella se respeta. */
  function nombreResumen(propio, viejo, nuevo) { return !propio || propio === viejo ? nuevo : propio; }
  function pintarResumen() {
    var t = total();
    pintarProducto(t);
    // Como el checkout de Releasit: subtotal, envío (opcional), descuentos en rojo y total; debajo, el método de envío.
    var R = CFG.resumen || {}, E = CFG.metodo_envio || {}, gratis = esc(E.gratis_texto || 'Gratis');
    var valorEnvio = t.envio ? dinero(t.envio) : gratis;
    // Como Releasit: parte del precio de comparación de Shopify (si la tienda lo quiere) y muestra cada descuento en su línea.
    var base = conComparacion() ? t.antes : t.bruto, ahorroTotal = base - t.productos + t.codigo;
    var linea = function (etq, monto) {
      return monto > 0 ? '<p class="bmf__descuento"><span>' + esc(etq) + ' <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M21.4 11.6 12.4 2.6A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7c0 .5.2 1 .6 1.4l9 9a2 2 0 0 0 2.8 0l7-7a2 2 0 0 0 0-2.8ZM6.5 8A1.5 1.5 0 1 1 6.5 5a1.5 1.5 0 0 1 0 3Z"/></svg></span><b>- ' + dinero(monto) + '</b></p>' : '';
    };
    var vals = valores(); vals.ahorro = ahorroTotal > 0 ? dinero(ahorroTotal) : '';
    var R2 = R.ahorro === undefined || R.ahorro === null ? 'Ahorras {ahorro}' : R.ahorro;
    dialogo.querySelector('[data-bmf-resumen]').innerHTML =
      '<div class="bmf__cuenta">' +
      '<p><span>' + esc(R.subtotal || 'Subtotal') + '</span><b>' + dinero(base) + '</b></p>' +
      (R.envio ? '<p><span>' + esc(R.envio_texto || 'Envío') + '</span><b>' + valorEnvio + '</b></p>' : '') +
      linea(nombreResumen(R.oferta, 'Descuento de la oferta', 'Descuento del precio'), base - t.bruto) +
      linea(nombreResumen(R.descuentos, 'Descuentos', 'Descuento por cantidad'), t.descOferta) +
      linea(nombreResumen(R.extra, 'Descuento extra', 'Descuento especial'), t.descEspera) +
      (estado.codigo ? '<p class="bmf__descuento"><span>' + esc(estado.codigo.codigo) + '</span><b>' +
        (estado.codigo.tipo === 'envio_gratis' ? esc(E.gratis_texto || 'Envío gratis') : '- ' + dinero(t.codigo)) + '</b></p>' : '') +
      (CFG.casillas || []).map(function (c, i) {
        return estado.casillas && estado.casillas[i] ? '<p><span>' + esc(c.titulo) + '</span><b>' + dinero(precioCasilla(c)) + '</b></p>' : '';
      }).join('') +
      (CFG.regalos || []).map(function (g) { return '<p class="bmf__regalo-linea"><span>🎁 ' + esc(g.titulo) + '</span><span class="bmf-regalo__precio">' + valorRegalo(g) + '<b>' + gratis + '</b></span></p>'; }).join('') +
      '<p class="bmf__total"><span>' + esc(R.total || 'Total') + '</span><b>' + dinero(t.neto) + '</b></p>' +
      (R2 && ahorroTotal > 0 ? '<p class="bmf__ahorro">' + esc(conVariables(R2, vals)) + '</p>' : '') + '</div>' +
      (E.mostrar === false ? '' : '<p class="bmf__metodo-titulo">' + esc(E.titulo || 'Método de envío') + '</p>' +
        '<div class="bmf__metodo"><span class="bmf__metodo-radio" aria-hidden="true"></span>' +
        (E.icono ? '<img src="' + esc(E.icono) + '" alt="" width="28" height="28" loading="lazy">' : '') +
        '<span class="bmf__metodo-nombre">' + esc(conVariables(E.texto || T.envio_texto || 'Envío gratis')) + '</span><b>' + valorEnvio + '</b></div>');
    // Si el texto del botón ya lleva el total como variable («CONFIRMAR PEDIDO POR {order_total}»), no se repite al lado.
    var textoBoton = String((ofertas()[estado.oferta] || {}).boton || T.boton || '');
    dialogo.querySelector('[data-bmf-boton-total]').textContent = /\{(total|order_total)\}/.test(textoBoton) ? '' : ' · ' + dinero(t.neto);
    var bt = dialogo.querySelector('[data-bmf-barra-total]');
    if (bt) { bt.textContent = dinero(t.neto); dialogo.querySelector('[data-bmf-barra-etiqueta]').textContent = t.envio ? 'Total con envío' : 'Total · envío ' + String(E.gratis_texto || 'Gratis').toLowerCase(); }
    refrescarTextos();
    emitir('cambio', { total: t.neto / 100 });
  }
  function llenarDepartamentos() {
    var sel = dialogo.querySelector('[name=departamento]');
    // País sin lista de respaldo (p. ej. El Salvador): espera la cobertura de la tienda.
    if (!LUGARES.length) { sel.innerHTML = '<option value="">' + (sinLugares ? 'No disponible' : 'Cargando…') + '</option>'; sel.disabled = true; llenarCiudades('', ''); return; }
    sel.disabled = false;
    sel.innerHTML = '<option value="">' + esc(sel.getAttribute('data-bmf-vacio') || 'Elige') + '</option>' + LUGARES.map(function (d) { return '<option value="' + esc(d.c) + '">' + esc(d.n) + '</option>'; }).join('');
    llenarCiudades('', '');
  }
  function llenarCiudades(codigo, elegida) {
    var sel = dialogo.querySelector('[name=ciudad]'), d = LUGARES.filter(function (x) { return x.c === codigo; })[0];
    sel.innerHTML = '<option value="">' + esc(sel.getAttribute('data-bmf-vacio') || 'Elige') + '</option>' +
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
      if (!v.trim()) return correoObligatorio ? 'Escribe tu correo.' : '';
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
  /* El valor de un campo por su nombre: de una lista de opciones, la marcada; de una casilla, «Sí» si está marcada. */
  function valorCampo(raizCampos, n) {
    var c = raizCampos.querySelector('[name="' + n + '"]');
    if (!c) return '';
    if (c.type === 'radio') { var k = raizCampos.querySelector('[name="' + n + '"]:checked'); return k ? k.value : ''; }
    if (c.type === 'checkbox') return c.checked ? (c.value || 'Sí') : '';
    return c.value || '';
  }
  function validar(nombre) {
    var c = dialogo.querySelector('[name=' + nombre + ']');
    if (!c) return '';
    var m = REGLAS[nombre](valorCampo(dialogo, nombre));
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
    // Si en la página puso 2 o más en el selector de cantidad del tema, abre en la oferta de esa cantidad (si la hay).
    var qp = cantidadDePagina();
    if (elegida < 0 && qp > 1) o.forEach(function (x, i) { if (elegida < 0 && x.cantidad === qp) elegida = i; });
    if (elegida < 0) elegida = ofertaInicial();
    if (EN_PAGINA && pag) elegida = pag.oferta;
    // La talla y el color que ya eligió en la página (nuestro selector, el del tema o ?variant=) son los de la primera unidad; las
    // demás de la oferta salen igual y la persona las cambia.
    var inicial = (boton && variante(boton.getAttribute('data-variant-id')) && String(boton.getAttribute('data-variant-id'))) || varianteDePagina();
    estado = { clave: nuevaClave(), oferta: 0, lineas: [], codigo: null, downsell: 0,
      casillas: (CFG.casillas || []).map(function (c, i) { var x = dialogo.querySelector('[data-bmf-casilla="' + i + '"]'); var m = marcadaAlAbrir(c); if (x) x.checked = m; return m; }) };
    fijarOferta(Math.max(0, elegida), inicial);
    // La primera unidad lleva lo que eligió en la página; las demás salen sin elegir (o iguales, si la tienda no pide elegir).
    estado.lineas = EN_PAGINA && pag ? pag.lineas.slice() : estado.lineas.map(function (x, i) { return i && ELEGIR && multi ? null : inicial; });
    for (var c in PARCIAL) if (c.indexOf('bmf-u') === 0) delete PARCIAL[c];
    if (EN_PAGINA && pag) for (var cp in PARCIAL) if (cp.indexOf('bmp-u') === 0) PARCIAL['bmf-u' + cp.slice(5)] = PARCIAL[cp].slice();
    if (LIBRE) {
      // Lo que ya eligió en la página (nuestro selector con la talla y color de cada una, el de cantidad del tema o el del botón).
      if (pag && !EN_PAGINA && pag.lineas.length) estado.lineas = pag.lineas.slice(0, LIBRE);
      else {
        var nq = Math.max(1, Math.min(LIBRE, cant >= 1 ? cant : qp));
        while (estado.lineas.length < nq) estado.lineas.push(estado.lineas.length && ELEGIR && multi ? null : inicial);
      }
    }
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
    quitarEspera();
    if (embudo) clearInterval(embudo.reloj);
    embudo = null;
    mensaje('', '');
    pintarCodigo('');
    iniciarContador();
    pixel('InitiateCheckout', datosPixel(total()), 'ic-' + estado.clave);
    emitir('abrir', { total: total().neto / 100 });
    contarPrueba();
    if (typeof dialogo.showModal === 'function') dialogo.showModal(); else dialogo.setAttribute('open', '');
    document.documentElement.classList.add('bmf-abierto');
    alInicio();
  }
  /* BM-FORMULARIO-ARRIBA-V1: el formulario abre arriba del todo, con las ofertas a la vista. Antes el cursor iba a «Nombre»: el navegador
     bajaba hasta ese campo (y el celular abría el teclado) y las ofertas quedaban atrás sin verse (titular, 2026-12-27). El foco va al
     título: el teclado y el lector de pantalla siguen desde el principio. */
  function alInicio() {
    var t = dialogo.querySelector('#bmf-titulo'), f = dialogo.querySelector('form');
    if (t) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
    f.scrollTop = 0;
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
  /* «¡Espera!»: si intenta cerrar sin pedir, un descuento extra (lo decide la tienda). Si dice «No, gracias», no se le vuelve a ofrecer
     en ese producto durante `recordar_dias` (en su navegador). Con 0 (titular, 2026-12-03) no se recuerda nada: sale una vez por
     carga de la página, así que si recarga o sale y vuelve a entrar al producto, el descuento vuelve a salir (hasta que lo acepte).
     Con 1 o más días, «una vez por visita» como antes y, tras «No, gracias», se calla ese número de días. De fábrica 0 (titular,
     2027-01-01: «cada vez que recarga o sale o entra en la página le debe aparecer»). Volver con «atrás» también es entrar: el
     navegador devuelve la página como estaba, sin cargarla, y por eso se olvida lo ya mostrado. */
  var CLAVE_ESPERA = 'bm_formulario_espera_' + P.id, CLAVE_ESPERA_NO = 'bm_formulario_espera_no_' + P.id;
  var esperaMostrada = false;
  window.addEventListener('pageshow', function (e) { if (e.persisted) esperaMostrada = false; });
  function diasEspera() { return Number(CFG.downsell && CFG.downsell.recordar_dias) || 0; }
  function esperaYaVista() { return diasEspera() > 0 ? !!guardado(sessionStorage, CLAVE_ESPERA) : esperaMostrada; }
  function rechazoVigente() {
    var dias = Number(CFG.downsell && CFG.downsell.recordar_dias), cuando = Number(guardado(localStorage, CLAVE_ESPERA_NO)) || 0;
    return dias > 0 && cuando > 0 && Date.now() - cuando < dias * 86400000;
  }
  function debeEspera() {
    var k = CFG.downsell;
    return !!(k && k.activo && estado && !estado.downsell && !embudo && !dialogo.querySelector('form').hidden && !esperaYaVista() && !rechazoVigente());
  }
  /* BM-FORMULARIO-ESPERA-V2 (titular, 2026-12-27): la ventana del «¡Espera!» vende. De fábrica («producto»), la foto grande con el sello del
     descuento, el total nuevo frente al de antes, por qué terminar ahora y los botones siempre a la vista. «cupon»: un cupón para
     recortar; «estrella»: el sello en grande; «simple»: lo justo. La tienda puede cambiar foto, textos y colores o reemplazarla con su
     HTML, CSS y JavaScript (con variables). La foto es solo la propia
     (`imagen`): nunca la del producto en Shopify, que suele ser la del proveedor. Sin ella, el sello en grande hace de portada. */
  var DISENOS_ESPERA = ['producto', 'cupon', 'estrella', 'simple'];
  var TEXTO_ESPERA_DE_FABRICA = 'Solo por terminar tu pedido ahora: {total}.';
  var VISTO = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" d="m5 12.5 4.2 4.2L19 7"/></svg>';
  var bajado = 0;
    /* Lo que dice el sello: «5 % EXTRA», «$1.50 MENOS» o «ENVÍO GRATIS» (el monto es justo lo que cobra el formulario de envío). */
  function selloEspera() {
    var k = CFG.downsell, costo = Number(CFG.metodo_envio && CFG.metodo_envio.costo) || 0;
    if (k.tipo !== 'monto') return { grande: textoEspera(), chico: 'extra', cupon: 'extra en este pedido' };
    if (costo > 0 && Math.round(valorEspera() * 100) === Math.round(costo * 100)) return { grande: 'Envío', chico: 'gratis', cupon: 'gratis en este pedido', envio: true };
    return { grande: textoEspera(), chico: 'menos', cupon: 'menos en este pedido' };
  }
  function mostrarEspera() {
    esperaMostrada = true;
    if (diasEspera() > 0) guardar(sessionStorage, CLAVE_ESPERA, 1);
    var k = CFG.downsell, c = dialogo.querySelector('[data-bmf-espera]');
    bajado = dialogo.querySelector('form').scrollTop;
    var antes = estado.downsell, sinDesc = total(); estado.downsell = valorEspera(); var conDesc = total(); estado.downsell = antes;
    var vals = valores(); vals.descuento = textoEspera(); vals.total = dinero(conDesc.neto); vals.ahorro = dinero(conDesc.descEspera);
    var txt = function (x, def) { return esc(conVariables(x || def || '', vals)); };
    var propio = raiz.querySelector('template[data-bmf-espera-propio]');
    var diseno = DISENOS_ESPERA.indexOf(k.diseno) > 0 ? k.diseno : 'producto';
    c.className = 'bmf__espera bmf-espera bmf-espera--' + (propio ? 'propio' : diseno);
    c.style.cssText = (k.color_1 ? '--bmf-espera-1:' + k.color_1 + ';' : '') + (k.color_2 ? '--bmf-espera-2:' + k.color_2 + ';' : '');
    var x = '<button type="button" class="bmf-espera__x" data-bmf-espera-no aria-label="Cerrar">&times;</button>';
    if (propio) {
      c.innerHTML = x;
      var frag = propio.content.cloneNode(true), w = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT, null), n;
      while ((n = w.nextNode())) if (!(n.parentNode && /^(STYLE|SCRIPT)$/.test(n.parentNode.nodeName))) n.nodeValue = conVariables(n.nodeValue, vals);
      c.appendChild(frag);
      var t1 = c.querySelector('h1,h2,h3,h4'); if (t1 && !t1.id) t1.id = 'bmf-espera-t';
    } else {
      var foto = k.imagen || '', v1 = variante(estado.lineas[0]), cuantas = estado.lineas.length, sello = selloEspera();
      var ahorra = Math.max(0, sinDesc.neto - conDesc.neto), largo = sello.grande.length;
      var talla = largo > 7 ? ' bmf-espera__sello--largo' : largo > 4 ? ' bmf-espera__sello--medio' : '';
      var img = foto ? '<img src="' + esc(foto) + '" alt="" data-bmf-espera-img>' : '';
      var htmlSello = '<p class="bmf-espera__sello' + talla + '"><b>' + esc(sello.grande) + '</b><small>' + sello.chico + '</small></p>';
      var elegido = cuantas > 1 ? cuantas + ' unidades' : multi && v1 ? v1.titulo : '';
      var titulo = '<h3 id="bmf-espera-t" class="bmf-espera__titulo">' + txt(k.titulo, '¡Espera! Te damos {descuento} extra') + '</h3>' +
        (k.subtitulo ? '<p class="bmf-espera__sub">' + txt(k.subtitulo) + '</p>' : '');
      var producto = '<p class="bmf-espera__producto"><b>' + esc(P.titulo) + '</b>' + (elegido ? '<span>' + esc(elegido) + '</span>' : '') + '</p>';
      var cifras = '<div class="bmf-espera__cifras"><p class="bmf-espera__ahora"><span>Ahora pagas</span><b>' + dinero(conDesc.neto) + '</b>' +
        (ahorra ? '<s aria-label="Antes ' + dinero(sinDesc.neto) + '">' + dinero(sinDesc.neto) + '</s>' : '') + '</p>' +
        (ahorra ? '<p class="bmf-espera__ahorro">Ahorras ' + dinero(ahorra) + '</p>' : '') + '</div>';
      var razon = '<p class="bmf-espera__razon">' + txt(k.razon, 'Ya casi es tuyo: termina ahora y pagas menos. Si cierras, pierdes este descuento.') + '</p>';
      var puntos = String(k.puntos || '').split(/\n+/).map(function (y) { return y.trim(); }).filter(Boolean).slice(0, 3);
      var lista = puntos.length ? '<ul class="bmf-espera__puntos">' + puntos.map(function (y) { return '<li>' + VISTO + '<span>' + txt(y) + '</span></li>'; }).join('') + '</ul>' : '';
      // El texto de fábrica repite el total que ya está en grande: solo sale el que escribió la tienda.
      var extra = (k.placa ? '<p class="bmf-espera__placa">' + txt(k.placa) + '</p>' : '') +
        (k.texto && k.texto !== TEXTO_ESPERA_DE_FABRICA ? '<p class="bmf-espera__texto">' + txt(k.texto) + '</p>' : '');
      // Contador y «quedan pocas» (recurso de venta: el contador vuelve a empezar; el descuento no vence).
      var apura = ((k.contador || 0) > 0 ? '<p class="bmf-urgencia__reloj" data-bmf-espera-reloj role="timer" aria-live="off"></p>' : '') + htmlEscasez(k.escasez, k.quedan, vals);
      if (apura) apura = '<div class="bmf-espera__urgencia">' + apura + '</div>';
      var pregunta = k.pregunta ? '<p class="bmf-espera__pregunta">' + txt(k.pregunta) + '</p>' : '';
      var marco = img ? '<div class="bmf-espera__foto">' + img + (diseno === 'simple' ? '' : htmlSello) + '</div>'
        : diseno === 'simple' ? '' : '<div class="bmf-espera__foto bmf-espera__foto--sin">' + htmlSello + '</div>';
      var mini = img ? '<div class="bmf-espera__mini">' + img + '</div>' : '';
      var cupon = '<div class="bmf-espera__cupon"><div class="bmf-espera__valor' + (largo > 7 ? ' bmf-espera__valor--largo' : '') + '"><span>Tu cupón</span><b>' + esc(sello.grande) + '</b><small>' + sello.cupon + '</small></div>' +
        '<div class="bmf-espera__talon">' + mini + '<div>' + producto + cifras + '</div></div></div>';
      var cuerpo = diseno === 'cupon' ? titulo + cupon + razon + lista + extra + apura + pregunta
        : diseno === 'simple' ? mini + titulo + producto + cifras + (k.razon ? razon : '') + lista + extra + apura + pregunta
          : titulo + producto + cifras + razon + lista + extra + apura + pregunta;
      c.innerHTML = x + '<div class="bmf-espera__desliza">' + (diseno === 'producto' || diseno === 'estrella' ? marco : '') + '<div class="bmf-espera__cuerpo">' + cuerpo + '</div></div>' +
        '<div class="bmf-espera__pie"><button type="button" class="bmf__boton bmf-espera__si" data-bmf-espera-si><span class="bmf__boton-linea">' + icono(k.icono) + '<span>' + txt(k.si, 'Quiero mi descuento') + '</span></span></button>' +
        '<button type="button" class="bmf-espera__no" data-bmf-espera-no>' + txt(k.no, 'No, gracias') + '</button></div>';
      // Una foto que no carga no deja un hueco: queda el encabezado con el sello.
      var im = c.querySelector('[data-bmf-espera-img]');
      if (im) im.addEventListener('error', function () {
        var q = im.parentNode; im.remove();
        if (q.classList.contains('bmf-espera__foto')) { q.classList.add('bmf-espera__foto--sin'); dialogo.classList.remove('bmf--espera-ancha'); } else q.remove();
      });
      dialogo.classList.add('bmf--espera-hoja');
      dialogo.classList.toggle('bmf--espera-ancha', !!img && diseno === 'producto');
    }
    c.hidden = false; dialogo.classList.add('bmf--espera'); c.focus({ preventScroll: true }); // la barra del total no se monta encima
    avisarEspera('vista');
    relojVenta(c.querySelector('[data-bmf-espera-reloj]'), k.contador || 0, k.contador_texto || 'Tu descuento está reservado por {tiempo}', false);
    correrJs('espera', contexto(c, { descuento: vals.descuento, aceptar: function () { responderEspera(true); }, salir: function () { responderEspera(false); } }));
  }
  /* Cifras del ¡Espera! (Fase 2, app#904): vista, sí o no, una por clave. Sin esperar respuesta, sin frenar nada y nunca en la vista
     previa. Si la ruta no existe todavía (app anterior a #904), el 404 se ignora. */
  function avisarEspera(decision) { avisarDecision(estado.clave, decision); }
  function avisarDecision(clave, decision) {
    if (VISTA || !window.fetch) return;
    try {
      fetch(urlHermana('espera'), { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ clave: clave, decision: decision, pagina: location.pathname }) }).catch(function () {});
    } catch (e) { /* nada */ }
  }
  function responderEspera(acepta) {
    var c = dialogo.querySelector('[data-bmf-espera]');
    if (c.hidden) return;
    c.hidden = true; quitarEspera();
    avisarEspera(acepta ? 'si' : 'no');
    if (!acepta) { if (diasEspera() > 0) guardar(localStorage, CLAVE_ESPERA_NO, Date.now()); return cerrar(); }
    estado.downsell = valorEspera();
    pintarOfertas(); pintarResumen(); revalidarCodigo();
    // Vuelve al formulario: a lo que quedó mal; a donde iba si ya escribía; y si no, arriba, para que vea su total con el descuento.
    var mal = dialogo.querySelector('[aria-invalid="true"]'), nombre = dialogo.querySelector('[name=nombre]');
    if (mal) mal.focus();
    else if (nombre && nombre.value) dialogo.querySelector('form').scrollTop = bajado;
    else alInicio();
  }
  function quitarEspera() { dialogo.classList.remove('bmf--espera', 'bmf--espera-hoja', 'bmf--espera-ancha'); }

  /* ---------- pixel de Meta (navegador) ---------- */
  // InitiateCheckout al abrir y Purchase al confirmar (no en simulación), con el MISMO id que el Purchase del servidor (la clave del
  // envío) para que Meta no lo cuente dos veces. Usa el pixel que ya carga la página; si no hay, el ID de la sección.
  // TikTok (2026-12-02): los MISMOS eventos con el MISMO id (event_id) van también al pixel de TikTok si la tienda lo conectó.
  function pixel(evento, datos, id, cliente) {
    pixelTiktok(evento, datos, id, cliente);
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
  // Pixel de TikTok (código base oficial de TikTok con ttq.load; los eventos con ttq.track(evento, datos, {event_id})). Mismos
  // nombres que Meta (InitiateCheckout, Purchase: eventos estándar de TikTok). Sin código del pixel no carga ni manda nada; un error
  // nunca frena el pedido ni el pixel de Meta.
  // Sin ttq.page() (2026-12-18): la vista de página ya la manda la app de TikTok de Shopify; aquí sumaba una de más al abrir.
  // Con los datos del cliente (2026-12-18): TikTok se queda con el PRIMER evento de un mismo event_id, casi siempre este del navegador,
  // y antes llegaba sin datos. ttq.identify va antes de la compra con correo, teléfono y external_id ya cifrados (clienteCifrado).
  function pixelTiktok(evento, datos, id, cliente) {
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
      if (!window.BMFormularioTiktok) { window.BMFormularioTiktok = cod; window.ttq.load(cod); }
      if (cliente && typeof window.ttq.identify === 'function') window.ttq.identify(cliente);
      var cuenta = {};
      estado.lineas.forEach(function (v) { var k = String(varianteCuenta(v).id); cuenta[k] = (cuenta[k] || 0) + 1; });
      var props = { value: datos.value, currency: datos.currency, content_type: 'product',
        contents: Object.keys(cuenta).map(function (v) { return { content_id: v, quantity: cuenta[v] }; }) };
      window.ttq.track(evento, props, { event_id: id });
    } catch (e) { /* el pixel nunca frena el pedido */ }
  }
  function datosPixel(t) {
    return { value: Math.round(t.neto) / 100, currency: CFG.moneda || 'COP', content_type: 'product',
      content_ids: estado.lineas.map(function (x) { return String(varianteCuenta(x).id); }), num_items: estado.lineas.length };
  }
  /* Datos del cliente para el pixel de TikTok, cifrados en SHA-256 en el navegador (nunca viajan en claro) y normalizados igual que
     la compra del servidor (app: formulario/tiktok-events.ts): correo sin espacios y en minúsculas, teléfono en E.164 con «+» y el
     indicativo del país, external_id = indicativo + celular. crypto.subtle es asíncrono: se cifra al enviar y la compra usa el
     resultado al confirmar (la respuesta del servidor tarda mucho más). Si el navegador no puede cifrar, la compra sale sin ellos,
     como antes. Meta no los lleva aquí: su pixel no admite cambiar los datos después de iniciar y su compra del servidor ya los trae. */
  var huellas = null;
  function sha256(txt) {
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    });
  }
  function cifrarCliente(cuerpo) {
    var turno = huellas = { clave: cuerpo.clave, datos: null };
    if (!(CFG.tiktok && CFG.tiktok.id) || !window.crypto || !window.crypto.subtle || typeof TextEncoder !== 'function') return;
    var ind = String(PAIS.indicativo || '').replace(/\D/g, ''), cel = String(cuerpo.telefono || '').replace(/\D/g, '');
    var correo = String(cuerpo.correo || '').trim().toLowerCase();
    try {
      Promise.all([correo ? sha256(correo) : '', ind && cel ? sha256('+' + ind + cel) : '', ind && cel ? sha256(ind + cel) : ''])
        .then(function (r) {
          var d = {};
          if (r[0]) d.email = r[0];
          if (r[1]) d.phone_number = r[1];
          if (r[2]) d.external_id = r[2];
          if (huellas === turno && (r[0] || r[1])) turno.datos = d;
        }, function () { /* sin cifrar, la compra sale sin datos */ });
    } catch (e) { /* el pixel nunca frena el pedido */ }
  }
  function clienteCifrado(clave) { return huellas && huellas.clave === clave ? huellas.datos : null; }

  function aReleasit(boton) {
    // El formulario está apagado o sin configurar en la app: el clic vuelve a Releasit como si esta sección no existiera, y
    // el resto de la visita también. Sin botón de Releasit visible, se repite el clic en el botón original (el CTA del kit
    // espera a que Releasit cargue).
    var r = Array.prototype.slice.call(document.querySelectorAll(RELEASIT)).filter(function (x) { return x.offsetWidth * x.offsetHeight; })[0];
    // Sin un botón de Releasit visible (la tienda ya no lo usa) no hay a dónde volver: antes el clic se reenviaba a un botón que
    // espera a Releasit y la persona veía el botón «cargando» sin que abriera nada (titular, 2026-12-03). Ahora el formulario se queda.
    if (!r) return;
    apagado = true;
    guardar(sessionStorage, CLAVE_APAGADO, 1);
    var destino = r;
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
        if (j.ok) {
          if (j.telefono && Number.isInteger(Number(j.telefono.digitos)) && Number(j.telefono.digitos) >= 6 && Number(j.telefono.digitos) <= 15
            && typeof j.telefono.patron === 'string' && Array.isArray(j.telefono.quitar_prefijos)) {
            try { new RegExp(j.telefono.patron); PAIS.telefono = Object.assign({}, PAIS.telefono, j.telefono); } catch (_) {}
          }
          usarCobertura(j.cobertura);
        }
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
    Array.prototype.forEach.call(dialogo.querySelectorAll('[data-bmf-enviar]'), function (b) { b.disabled = si; b.setAttribute('aria-busy', si ? 'true' : 'false'); });
    dialogo.querySelector('[data-bmf-boton-texto]').textContent = si ? 'Enviando…' : conVariables((ofertas()[estado.oferta] || {}).boton || T.boton || 'Confirmar pedido');
  }
  /* ---------- carrito de Shopify y carrito abandonado (como Releasit) ---------- */
  // Al abrir, el producto elegido queda en el carrito de Shopify (solo ese, como Releasit con «solo el producto actual»): así Shopify ve
  // el carrito activo en la Vista en vivo y en su embudo. Se mantiene al día con la oferta y la talla y se vacía al confirmar. El precio
  // que se cobra lo decide el servidor, nunca el carrito.
  var enShopify = !!(window.Shopify && window.Shopify.shop), relojCarrito = null, ultimoCarrito = '';
  function agrupar() {
    var lineas = [];
    (estado ? estado.lineas : []).forEach(function (x) {
      var id = String(varianteCuenta(x).id), l = lineas.filter(function (y) { return y.variante_id === id; })[0];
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
    var f = dialogo.querySelector('form'), v = function (n) { return valorCampo(f, n).trim(); };
    // Una línea por variante, en el orden en que se eligieron (la primera es la variante del envío).
    var lineas = agrupar();
    var o = ofertas()[estado.oferta], t = total(), nom = junto ? partirNombre(v('nombre')) : null;
    return {
      clave: estado.clave, variante_id: String(varianteCuenta(estado.lineas[0]).id), cantidad: estado.lineas.length, lineas: lineas,
      // bloque_id (Fase 2, app#904): el block.id de la oferta elegida, para separar dos ofertas de la misma cantidad. Solo si existe.
      oferta: Object.assign({ titulo: conVariables(o.titulo || '').slice(0, 120), cantidad: o.cantidad, descuento: o.descuento || 0, tipo: o.tipo || 'porcentaje', valor: Number(o.valor) || 0 },
        o.bloque ? { bloque_id: String(o.bloque).slice(0, 80) } : {}),
      nombre: junto ? (nom ? nom.nombre : v('nombre')) : v('nombre'), apellido: junto ? (nom ? nom.apellido : '') : v('apellido'), telefono: celular(v('telefono')) || v('telefono'), departamento: v('departamento'), ciudad: v('ciudad'),
      departamento_id: (LUGARES.filter(function (d) { return d.c === v('departamento'); })[0] || {}).id || undefined,
      ciudad_id: ((f.querySelector('[name=ciudad]') || {}).selectedOptions || [])[0] ? (f.querySelector('[name=ciudad]').selectedOptions[0].getAttribute('data-id') || undefined) : undefined,
      direccion: v('direccion'), complemento: v('complemento'), correo: v('correo'), pagina: location.pathname,
      codigo_descuento: estado.codigo ? estado.codigo.codigo : undefined,
      acepta_marketing: !!(f.querySelector('[name=acepta_marketing]') || {}).checked,
      casillas: (CFG.casillas || []).filter(function (c, i) { return estado.casillas[i]; }).map(function (c) { return String(c.titulo).slice(0, 80); }),
      regalos: (CFG.regalos || []).map(function (g) { return String(g.titulo).slice(0, 80); }),
      descuento_espera: estado.downsell || 0,
      extras: CAMPOS.filter(function (x) { return x.clave === 'texto'; }).reduce(function (m, x) { var val = v('extra' + x.n); if (val) m[String(x.etiqueta).slice(0, 40)] = val; return m; }, {}),
      visita: visita(), total_mostrado: t.neto / 100, atribucion: Object.assign({}, guardado(sessionStorage, CLAVE_ATRIB), PRUEBA ? { prueba: PRUEBA.clave } : {}), fbp: cookie('_fbp'), fbc: cookie('_fbc'),
      // Cookies de TikTok para la compra del servidor (solo si existen: la app las acepta desde el 2026-12-02).
      ttp: cookie('_ttp') || undefined, ttclid: cookie('ttclid') || undefined
    };
  }

  function enviar() {
    if (enviando) return;
    var falta = unidadIncompleta(P, estado.lineas, 'bmf-u');
    if (falta) {
      mensaje('Elige ' + falta.texto + (estado.lineas.length > 1 ? ' de cada ' + String(CFG.unidad || 'Unidad').toLowerCase() : '') + ' antes de confirmar.', 'error');
      if (EN_PAGINA) { pintarEleccion(dialogo.querySelector('[data-bmf-eleccion]')); var cb = dialogo.querySelector('[data-bmf-cambiar]'); if (cb) cb.focus(); return; }
      marcarUnidad(dialogo, 'bmf-u', falta, estado.lineas.length);
      return;
    }
    var errores = Object.keys(REGLAS).map(function (n) { return [n, validar(n)]; }).filter(function (x) { return x[1]; });
    if (errores.length) {
      mensaje('Revisa los datos marcados.', 'error');
      var c = dialogo.querySelector('[name=' + errores[0][0] + ']'); if (c) c.focus();
      return;
    }
    var f = dialogo.querySelector('form'), v = function (n) { return valorCampo(f, n).trim(); };
    var t = total(), cuerpo = cuerpoEnvio();
    ultimoEnvio = cuerpo;
    cifrarCliente(cuerpo);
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
          if (!j.dry) pixel('Purchase', datosPixel(t), cuerpo.clave, clienteCifrado(cuerpo.clave));
          emitir('enviado', { prueba: !!j.dry, total: t.neto / 100 });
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
    var destino = destinoGracias(j);
    /* Sin pantalla de «¡Listo!» (titular, 2026-12-03): en un pedido real la persona va directo a la página de gracias de Shopify de su
       pedido. Si Shopify aún no lo sincronizó, esa misma dirección (/apps/bm/gracias) la lleva a la de la tienda. Solo la prueba
       (dry) conserva el aviso, para que quien configura vea que funcionó. */
    if (!j.dry && destino) {
      l.querySelector('[data-bmf-listo-texto]').textContent = 'Un momento…';
      var b = l.querySelector('.bmf__boton'); if (b) b.hidden = true;
      var rg = l.querySelector('[data-bmf-regalos]'); if (rg) rg.innerHTML = '';
      l.hidden = false;
      location.href = destino;
      return;
    }
    var texto = conVariables(j.dry ? (T.simulacion || j.mensaje) : (T.exito || j.mensaje));
    if (j.agregado) texto = (j.mensaje || 'Lo agregamos a tu pedido.') + ' ' + texto;
    l.querySelector('[data-bmf-listo-texto]').textContent = texto;
    var digitales = (CFG.regalos || []).filter(function (g) { return g.tipo === 'digital' && g.enlace; });
    var cont = l.querySelector('[data-bmf-regalos]');
    if (!cont) { cont = document.createElement('div'); cont.setAttribute('data-bmf-regalos', ''); l.insertBefore(cont, l.querySelector('.bmf__boton')); }
    cont.innerHTML = digitales.map(function (g) { return '<a class="bmf__descarga" href="' + esc(g.enlace) + '" target="_blank" rel="noopener">🎁 ' + esc(g.titulo) + '</a>'; }).join('');
    l.hidden = false;
    l.focus();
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

  /* ---------- después de comprar: flujos con ramas (2026-12-08) ----------
     Cada bloque «Oferta después de comprar» es una pantalla. El pedido ya quedó: la pantalla solo ofrece sumar algo al MISMO envío, y
     lo dice arriba. Cada una decide a dónde lleva su «Sí» (de fábrica, a gracias) y su «No, gracias» (de fábrica, a la siguiente;
     puede ser a gracias o saltar a una pantalla posterior, p. ej. una rebaja del mismo producto). Solo se salta hacia adelante, así
     que no hay vueltas. Tras un «Sí» solo se sigue a otra oferta si el servidor lo permite (`sigue: true` en su respuesta); hoy el
     servidor suma una sola oferta por pedido, así que de fábrica el «Sí» termina en gracias. El precio que se cobra lo decide el
     servidor con el bloque de ese número de pantalla (precio.ts). */
  var embudo = null;
  function urlOferta() { return (CFG.envio || '/apps/bm/pedido').replace(/pedido(\?.*)?$/, 'oferta$1'); }
  function avisarPaso(decision, lineas) {
    var p = CFG.embudo[embudo.paso - 1];
    // En la vista previa (editor de la app o de Shopify) nada se envía: se contesta como el modo prueba del servidor.
    if (VISTA) return Promise.resolve({ status: 200, j: { ok: true, dry: true, clave: embudo.clave } });
    // bloque_id: el id del bloque en la plantilla (estable aunque se reordenen las pantallas) y formato: con ellos la app mide la
    // aceptación de cada pantalla y de cada formato.
    // Con varios productos, producto_id es el primero elegido; el descuento es el del escalón de lo que lleva (el servidor lo recalcula).
    var cuerpo = { clave: embudo.clave, paso: embudo.paso, decision: decision, producto_id: String(((embudo.prods || [])[0] || p.producto).id),
      descuento: decision === 'aceptada' ? descuentoPaso(p) : (p.descuento || 0),
      bloque_id: String(p.bloque || ''), formato: p.formato || 'tarjeta' };
    if (lineas) cuerpo.lineas = lineas;
    // Al aceptar, a qué pantalla lleva el «Sí» (0 = gracias): el servidor espera otra oferta antes de crear el pedido solo si es
    // una pantalla posterior, y responde sigue: true. El precio de cada oferta aceptada lo valida él con la plantilla publicada.
    if (decision === 'aceptada') cuerpo.siguiente = destinoPaso(embudo.paso, true);
    return fetch(urlOferta(), { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(cuerpo), credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); });
  }
  var PC = CFG.postcompra || {};
  /* A qué pantalla lleva un «Sí» o un «No» de la pantalla n (0 = gracias). «pantalla_N» solo vale hacia adelante. */
  function destinoPaso(n, acepta) {
    var p = (CFG.embudo || [])[n - 1], total = (CFG.embudo || []).length;
    if (!p) return 0;
    var d = acepta ? (p.al_aceptar || 'gracias') : (p.al_rechazar || 'siguiente');
    if (d === 'siguiente') return n < total ? n + 1 : 0;
    var m = /^pantalla_(\d+)$/.exec(String(d)), k = m ? Number(m[1]) : 0;
    return k > n && k <= total ? k : 0;
  }
  /* Cuántas pantallas puede ver todavía desde la n, contándola (el camino más largo): para «Oferta 1 de 2». */
  function pantallasDesde(n, memo) {
    if (!n) return 0;
    memo = memo || {};
    if (memo[n] == null) memo[n] = 1 + Math.max(pantallasDesde(destinoPaso(n, true), memo), pantallasDesde(destinoPaso(n, false), memo));
    return memo[n];
  }
  function iniciarEmbudo(j) {
    // `base`: el total del pedido que acaba de confirmar (con envío y descuentos), para decir el total nuevo en cada oferta.
    embudo = { clave: j.clave, respuesta: j, paso: 0, vistas: 0, base: estado ? total().neto : 0, sumado: 0, rechazo: null };
    irAPaso(1);
  }
  function irAPaso(n) {
    clearInterval(embudo.reloj);
    var p = (CFG.embudo || [])[n - 1];
    if (!n || !p) return gracias(embudo.respuesta);
    embudo.paso = n; embudo.vistas++;
    embudo.lineas = [sinElegir(p.producto)];
    embudo.prods = [p.producto];
    // Con otros productos para elegir: de entrada va el principal; `kU` dice de qué producto es cada unidad y `idPorProd` recuerda
    // la variante elegida de cada uno aunque lo quite y lo vuelva a poner.
    embudo.kU = variosPaso(p) ? [0] : null; embudo.idPorProd = { 0: embudo.lineas[0] };
    for (var c in PARCIAL) if (c.indexOf('bmf-pu') === 0) delete PARCIAL[c];
    embudo.ocupado = false;
    pintarPaso(p);
    avisarPaso('vista').catch(function () {});
  }
  /* Urgencia y escasez como recurso de venta (decisión de la persona, 2026-12-09: manda AGENTS.md; se permiten sin tiempo ni stock real
     detrás, configurables por la tienda). `cierra`: al llegar a cero llama a alTerminar (la oferta se cierra de verdad); si no, el
     contador vuelve a empezar. Se apaga solo cuando su elemento sale de la pantalla. */
  function relojVenta(el, minutos, texto, cierra, alTerminar) {
    if (!el || !(minutos > 0)) return null;
    var dur = minutos * 60000, fin = Date.now() + dur, id;
    var tic = function () {
      if (!el.isConnected) return clearInterval(id);
      var s = Math.max(0, Math.round((fin - Date.now()) / 1000));
      el.textContent = String(texto || 'Esta oferta se cierra en {tiempo}').replace('{tiempo}', Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2));
      if (!s) { if (cierra) { clearInterval(id); if (alTerminar) alTerminar(); } else fin = Date.now() + dur; }
    };
    tic(); id = setInterval(tic, 1000);
    return id;
  }
  function htmlEscasez(texto, quedan, vals) {
    if (!texto) return '';
    var v = {}; for (var k in vals) v[k] = vals[k]; v.quedan = quedan > 0 ? String(quedan) : '';
    return '<p class="bmf-urgencia__escasez">' + esc(conVariables(texto, v)) + '</p>';
  }

  /* Escalones de cantidad y varios productos (2026-12-09). El descuento de una pantalla depende de cuántas unidades lleva: 3 o más
     con «descuento_3», 2 con «descuento_2» (0 = el anterior). Con otros productos, cada producto elegido es una unidad. El servidor
     cobra con la misma regla (precio.ts → descuentoPaso). */
  function variosPaso(p) { return (p.extras || []).length > 0; }
  function todosPaso(p) { return [p.producto].concat(p.extras || []); }
  function escalonesPaso(p) { return !variosPaso(p) && ((p.descuento_2 || 0) > 0 || (p.descuento_3 || 0) > 0); }
  function maxPaso(p) { return Math.min(5, Math.max(p.max || 1, (p.descuento_3 || 0) > 0 ? 3 : (p.descuento_2 || 0) > 0 ? 2 : 1)); }
  function descuentoPaso(p, n) {
    n = n == null ? embudo.lineas.length : n;
    return n >= 3 && (p.descuento_3 || 0) > 0 ? p.descuento_3 : n >= 2 && (p.descuento_2 || 0) > 0 ? p.descuento_2 : (p.descuento || 0);
  }
  function refDe(prod) { return prod.variantes.filter(function (x) { return x.disponible; })[0] || prod.variantes[0]; }
  function prodU(i) { return (embudo && embudo.prods && embudo.prods[i]) || CFG.embudo[embudo.paso - 1].producto; }
  function titulosPaso(p) { return variosPaso(p) ? embudo.prods.map(function (x) { return x.titulo; }).join(' + ') : p.producto.titulo; }
  function redondeo(x) { var paso = Math.pow(10, 2 - PAIS.dinero.decimales); return Math.round(x / paso) * paso; }
  /* Lo que cuestan n unidades del producto de la pantalla (para los botones de escalón). */
  function precioCantidad(p, n) {
    var v = varianteDe(p.producto, embudo.lineas[0]) || refDe(p.producto), bruto = (v ? v.precio : 0) * n;
    return { bruto: bruto, neto: redondeo(bruto * (100 - descuentoPaso(p, n)) / 100) };
  }
  function precioPaso(p) {
    var bruto = 0, antes = 0, paso = Math.pow(10, 2 - PAIS.dinero.decimales);
    embudo.lineas.forEach(function (id, i) {
      var pr = prodU(i), v = varianteDe(pr, id) || refDe(pr);
      bruto += v ? v.precio : 0; antes += v ? Math.max(v.antes || 0, v.precio) : 0;
    });
    // `antes` (lo tachado): con descuento en la pantalla, el precio normal; así «Ahorras N %», la placa del escalón y la ruleta dicen el
    // mismo % que la oferta (Fase 4, 2026-12-09: «30 %» en el editor salía «−53 %» contra el precio de comparación). Sin descuento, el
    // precio de comparación de Shopify, si es mayor, como el resto del formulario. El que se cobra sale siempre del precio real.
    var d = descuentoPaso(p);
    return { bruto: bruto, antes: d > 0 ? bruto : antes, neto: Math.round(bruto * (100 - d) / 100 / paso) * paso };
  }
  // Títulos de fábrica (el de antes y el de ahora): una rebaja que no cambió el suyo dice el precio en vez de «agrégalo».
  var TITULOS_FABRICA = ['¡Espera! Agrégalo a tu pedido', 'Agrégalo a tu pedido'];
  function valoresPaso(p) {
    var pv = precioPaso(p), base = valores();
    var d = descuentoPaso(p);
    return { producto: titulosPaso(p), precio: dinero(pv.neto), precio_antes: dinero(pv.antes), descuento: d ? d + '\u00a0%' : '',
      ahorro: pv.antes > pv.neto ? dinero(pv.antes - pv.neto) : '', cantidad: String(embudo.lineas.length), nombre: base.nombre || '',
      total: dinero(embudo.base + embudo.sumado + pv.neto), oferta: '', variante: '' };
  }
  /* HTML propio de una pantalla (bloque «Oferta después de comprar» → formato «Diseño propio»): sus variables ({precio}, {ahorro},
     {total}…) se reemplazan ya escapadas y {boton} pone el botón para agregar (solo sin «Botones siempre a la vista»). Cualquier elemento con data-bmf-si agrega y con
     data-bmf-no rechaza; los botones fijos de abajo siguen siempre. */
  function htmlPropio(tpl, vp) {
    return tpl.innerHTML.replace(/\{([a-z_]+)\}/g, function (m, k) { return k === 'boton' ? m : Object.prototype.hasOwnProperty.call(vp, k) ? esc(vp[k]) : m; });
  }
  /* Ruleta: la persona la gira y cae en el descuento de esta oferta (el mejor de la rueda). Hasta girarla no se ve el precio;
     tocar «Sí» antes la gira. Con «movimiento reducido» se detiene sin animación. */
  function premiosRuleta(d) {
    var otros = [Math.round(d * 0.5), Math.round(d * 0.75), Math.max(5, Math.round(d * 0.3)), Math.round(d * 0.6)].map(function (x) { return Math.min(x, d - 1); }).filter(function (x) { return x > 0; });
    while (otros.length < 4) otros.push(Math.max(1, Math.round(d / 2)));
    return [d, otros[0], otros[1], otros[2], d, otros[3], otros[1], otros[2]];
  }
  function htmlRuleta(p) {
    var premios = premiosRuleta(p.descuento), n = premios.length, r = 100, cx = 110, cy = 110, rebanadas = '';
    premios.forEach(function (x, i) {
      var a0 = (i / n) * 2 * Math.PI - Math.PI / 2 - Math.PI / n, a1 = a0 + 2 * Math.PI / n, am = (a0 + a1) / 2;
      var p0 = (cx + r * Math.cos(a0)).toFixed(1) + ' ' + (cy + r * Math.sin(a0)).toFixed(1), p1 = (cx + r * Math.cos(a1)).toFixed(1) + ' ' + (cy + r * Math.sin(a1)).toFixed(1);
      var tx0 = cx + r * .62 * Math.cos(am), ty0 = cy + r * .62 * Math.sin(am), giro = am * 180 / Math.PI + 90;
      rebanadas += '<path d="M' + cx + ' ' + cy + 'L' + p0 + 'A' + r + ' ' + r + ' 0 0 1 ' + p1 + 'Z" class="bmf-ruleta__r' + (i % 2) + (x === p.descuento ? ' bmf-ruleta__premio' : '') + '"/>' +
        '<text x="' + tx0.toFixed(1) + '" y="' + ty0.toFixed(1) + '" transform="rotate(' + giro.toFixed(1) + ' ' + tx0.toFixed(1) + ' ' + ty0.toFixed(1) + ')">-' + x + '%</text>';
    });
    return '<div class="bmf-ruleta" data-bmf-ruleta><p class="bmf-ruleta__titulo">' + esc(conVariables(p.ruleta || 'Gira la ruleta y descubre tu descuento', valoresPaso(p))) + '</p>' +
      '<div class="bmf-ruleta__marco"><svg class="bmf-ruleta__rueda" data-bmf-rueda viewBox="0 0 220 220" aria-hidden="true" style="transform: rotate(67.5deg)">' + rebanadas + '<circle cx="110" cy="110" r="16" class="bmf-ruleta__eje"/></svg>' +
      '<span class="bmf-ruleta__flecha" aria-hidden="true"></span></div>' +
      '<button type="button" class="bmf__boton bmf-ruleta__girar" data-bmf-girar>Girar la ruleta</button>' +
      '<p class="bmf-ruleta__resultado" data-bmf-ruleta-res role="status"></p></div>';
  }
  function girarRuleta() {
    if (!embudo || embudo.girada || embudo.girando) return;
    var c = dialogo.querySelector('[data-bmf-embudo]'), p = CFG.embudo[embudo.paso - 1], rueda = c.querySelector('[data-bmf-rueda]'), este = embudo;
    var quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    embudo.girando = true;
    var b = c.querySelector('[data-bmf-girar]'); if (b) b.disabled = true;
    // Cae en la casilla 0 o 4 (las dos del descuento), con 5 vueltas completas.
    var fin = function () {
      if (embudo !== este) return;
      este.girando = false; este.girada = true;
      c.classList.remove('bmf-paso--sin-girar');
      if (b && b.parentNode) b.parentNode.removeChild(b);
      var res = c.querySelector('[data-bmf-ruleta-res]');
      pintarPrecioPaso();
      var pv = precioPaso(p);
      if (res) res.textContent = '¡Te salió ' + p.descuento + '\u00a0% de descuento! Lo agregas por ' + dinero(pv.neto) + ' en vez de ' + dinero(pv.antes) + '.';
    };
    if (quieto || !rueda) return fin();
    rueda.style.transition = 'transform 3.2s cubic-bezier(.17,.67,.21,1)';
    rueda.style.transform = 'rotate(' + (360 * 5 + (Math.random() < .5 ? 0 : 180)) + 'deg)';
    setTimeout(fin, 3300);
  }
  function pintarPaso(p) {
    var c = dialogo.querySelector('[data-bmf-embudo]'), rebaja = p.rol === 'rebaja';
    var foto = p.imagen || fotoDe(p.producto), vp = valoresPaso(p);
    var tx = function (t, defecto) { return esc(conVariables(t || defecto, vp)); };
    var titulo = rebaja && (!p.titulo || TITULOS_FABRICA.indexOf(p.titulo) >= 0) ? 'Te lo dejamos en {precio}' : p.titulo;
    var imgs = (p.imagenes || []).length ? p.imagenes : (foto ? [foto] : []), alt = esc(p.producto.titulo), f = p.formato || 'tarjeta';
    var propio = f === 'html' ? raiz.querySelector('template[data-bmf-paso-propio="' + embudo.paso + '"]') : null;
    var tarjeta = f === 'tarjeta' || f === 'ruleta' || (!imgs.length && f !== 'html') || (f === 'html' && !propio);
    // Botón «Agregar» dentro del contenido (landing, híbrido, HTML propio): es el mismo «Sí» de abajo, con lo que suma.
    // «Sí» ya va siempre fijo abajo: dentro del contenido no se repite el botón (titular, 2026-12-27). Solo sale si la tienda apagó
    // «Botones siempre a la vista». Vale para landing, híbrido y {boton} del diseño propio.
    var cta = function () {
      return p.fijos !== false ? '' : '<button type="button" class="bmf__boton bmf-paso__cta" data-bmf-si>' + icono(p.icono || 'carrito') + '<span>' + tx(p.cta, 'Agregar a mi pedido') + '</span><b data-bmf-si-monto></b></button>';
    };
    var lineas = function (t) { return String(t || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean); };
    var mensajes = lineas(p.mensajes), puntos = lineas(p.puntos);
    // Cinta de mensajes en movimiento (urgencia, envío, garantía…): el texto va dos veces para que el giro no tenga cortes.
    var cinta = mensajes.length ? '<div class="bmf-paso__cinta" role="marquee" aria-label="' + esc(mensajes.map(function (m) { return conVariables(m, vp); }).join('. ')) + '"><div class="bmf-paso__pista" aria-hidden="true">' +
      [0, 1].map(function () { return mensajes.map(function (m) { return '<span>' + tx(m) + '</span>'; }).join(''); }).join('') + '</div></div>' : '';
    var medios = propio ? '<div class="bmf-paso__propio">' + htmlPropio(propio, vp).replace(/\{boton\}/g, cta()) + '</div>'
      : tarjeta ? (foto ? '<img class="bmf-paso__grande" src="' + esc(foto) + '" alt="' + alt + '" width="480" height="480">' : '')
      : f === 'landing'
      // Landing de imágenes: las imágenes persuasivas van seguidas, como una página de venta.
      ? imgs.map(function (u, i) {
          return '<img class="bmf-paso__lamina" src="' + esc(u) + '" alt="' + (i ? '' : alt) + '" loading="' + (i ? 'lazy' : 'eager') + '">' + (i < imgs.length - 1 || imgs.length === 1 ? cta() : '');
        }).join('')
      : f === 'hibrido'
      // Híbrido: las imágenes pasan solas en una cinta (se detiene al tocarla y con «movimiento reducido»).
      ? '<div class="bmf-paso__vitrina" tabindex="0" role="region" aria-label="Imágenes de ' + alt + '"><div class="bmf-paso__pista">' +
        [0, 1].map(function (k) { return (imgs.length > 1 ? imgs : imgs.concat(imgs)).map(function (u, i) { return '<img src="' + esc(u) + '" alt="' + (k || i ? '' : alt) + '"' + (k ? ' aria-hidden="true"' : '') + ' loading="' + (i || k ? 'lazy' : 'eager') + '">'; }).join(''); }).join('') +
        '</div></div>'
      : f === 'carrusel' && imgs.length > 1
      ? '<div class="bmf-paso__carrusel" data-bmf-carrusel tabindex="0" role="region" aria-label="Imágenes de ' + alt + '">' +
        imgs.map(function (u, i) { return '<img src="' + esc(u) + '" alt="' + (i ? '' : alt) + '" loading="' + (i ? 'lazy' : 'eager') + '">'; }).join('') + '</div>' +
        '<p class="bmf-paso__puntos" aria-hidden="true">' + imgs.map(function (u, i) { return '<span' + (i ? '' : ' class="is-sel"') + '></span>'; }).join('') + '</p>'
      : (p.formato === 'larga' ? imgs : imgs.slice(0, 1)).map(function (u, i) {
          return '<img class="bmf-paso__lamina" src="' + esc(u) + '" alt="' + (i ? '' : alt) + '" loading="' + (i ? 'lazy' : 'eager') + '">'; }).join('');
    // «Oferta 1 de 2»: cuánto falta, contando el camino más largo que queda.
    var cuantas = embudo.vistas - 1 + pantallasDesde(embudo.paso);
    var razon = rebaja ? (p.razon || 'Como ya pagas un envío, despacharlo junto no nos cuesta más: te pasamos ese ahorro.') : p.razon;
    // «Sí» y «No, gracias» siempre a la vista, fijos abajo, en todos los formatos (con el precio encima).
    c.classList.add('bmf__embudo--fijos');
    c.className = c.className.replace(/\s*bmf-paso--[a-z]+/g, '') + ' bmf-paso--' + (propio ? 'html' : f) + (rebaja ? ' bmf-paso--rebaja' : '');
    var ruleta = f === 'ruleta' && (p.descuento || 0) > 0;
    // Para qué sirve, en dos segundos (titular, 2026-12-27): el problema (el título o su línea) y la solución junto al nombre del producto.
    // Va antes de las imágenes (menos en la ruleta y el diseño propio): la persona entiende qué le ofrecen sin bajar. Sin esos textos, todo queda como estaba.
    var cabeza = (p.placa ? '<span class="bmf-oferta__placa bmf-paso__placa">' + tx(p.placa) + '</span>' : '') +
      '<h3 id="bmf-paso-t">' + tx(titulo, 'Agrégalo a tu pedido') + '</h3>' +
      (p.problema ? '<p class="bmf-paso__problema">' + tx(p.problema) + '</p>' : '') +
      (p.causa ? '<p class="bmf-paso__causa">' + tx(p.causa) + '</p>' : '') +
      (p.beneficio ? '<div class="bmf-paso__solucion">' : '') + '<p class="bmf-paso__producto">' + esc(p.producto.titulo) + '</p>' +
      (p.beneficio ? '<p class="bmf-paso__beneficio"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m5 12.5 4.2 4.2L19 7"/></svg><span>' + tx(p.beneficio) + '</span></p></div>' : '');
    var primero = f !== 'ruleta' && !propio && !!(p.problema || p.causa || p.beneficio);
    // El descuento se ve (titular, 2026-12-27): el sello, de la familia del «¡Espera!», en la esquina de la foto (sin foto o con las imágenes en movimiento, junto al título), y en
    // la rebaja, más grande y con su franja de «solo en este paso». Lo llena pintarPrecioPaso: cambia con la cantidad y sin descuento no sale.
    var sello = propio ? '' : '<p class="bmf-paso__sello" data-bmf-paso-sello hidden></p>', enFoto = !!medios && !propio && f !== 'hibrido';
    if (enFoto) medios = '<div class="bmf-paso__marco">' + medios + sello + '</div>';
    else cabeza = sello + cabeza;
    var ultima = rebaja ? '<p class="bmf-paso__ultima" data-bmf-paso-ultima hidden></p>' : '';
    c.innerHTML = '<div class="bmf-paso__arriba"><p class="bmf__confirmado">' + esc(conVariables(PC.confirmado || '✓ Tu pedido está confirmado. No tienes que hacer nada más.', vp)) + '</p>' +
      (PC.progreso !== false && cuantas > 1 ? '<p class="bmf-paso__progreso">Oferta ' + embudo.vistas + ' de ' + cuantas + '</p>' : '') + '</div>' +
      (PC.antes ? '<p class="bmf-paso__antes">' + esc(conVariables(PC.antes, vp)) + '</p>' : '') +
      ultima + cinta + (ruleta ? htmlRuleta(p) : '') + (primero ? '<div class="bmf-paso__info bmf-paso__info--primero">' + cabeza + '</div>' : '') + medios +
      '<div class="bmf-paso__info">' + (primero ? '' : cabeza) +
      (razon ? '<p class="bmf-paso__razon"><b>' + (rebaja ? 'Por qué más barato: ' : '') + '</b>' + tx(razon) + '</p>' : '') +
      (puntos.length ? '<ul class="bmf-paso__puntos-lista">' + puntos.map(function (x) {
        return '<li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m5 12.5 4.2 4.2L19 7"/></svg><span>' + tx(x) + '</span></li>'; }).join('') + '</ul>' : '') +
      (p.texto ? '<p class="bmf-paso__texto">' + tx(p.texto) + '</p>' : '') +
      (f === 'hibrido' ? cta() : '') + '</div>' +
      (p.contador ? '<p class="bmf-paso__reloj" data-bmf-reloj role="timer" aria-live="off"></p>' : '') + htmlEscasez(p.escasez, p.quedan, vp) +
      '<div data-bmf-paso-cant-zona>' + cantidadPaso(p) + '</div>' +
      '<div data-bmf-paso-unidades>' + (VAR.modo !== 'primera' ? unidadesPaso(p) : '') + '</div>' +
      '<div class="bmf-paso__cifras" data-bmf-paso-precio aria-live="polite"></div>' +
      '<p class="bmf__mensaje" data-bmf-paso-mensaje role="status"></p>' +
      '<div class="bmf-paso__botones"><p class="bmf-paso__barra-precio" data-bmf-barra-precio aria-hidden="true"></p><button type="button" class="bmf__boton bmf-paso__si" data-bmf-si><span class="bmf__boton-linea"><span>' + tx(p.si, 'Sí, agregar a mi pedido') + '</span><b data-bmf-si-monto></b></span></button>' +
      '<button type="button" class="bmf-paso__no" data-bmf-no>' + tx(p.no, 'No, gracias') + '</button></div>' +
      '<button type="button" class="bmf__cerrar bmf-paso__cerrar" data-bmf-cerrar aria-label="Cerrar e ir a la confirmación de mi pedido">&times;</button>';
    c.setAttribute('aria-labelledby', 'bmf-paso-t');
    c.hidden = false;
    c.scrollTop = 0;
    embudo.girada = !ruleta;
    c.classList.toggle('bmf-paso--sin-girar', ruleta);
    pintarPrecioPaso();
    c.focus();
    if (propio) correrJs('paso-' + embudo.paso, contexto(c, { aceptar: function () { responderPaso(true); }, rechazar: function () { responderPaso(false); }, valores: function () { return valoresPaso(p); } }));
    var car = c.querySelector('[data-bmf-carrusel]');
    if (car) car.addEventListener('scroll', function () {
      var i = Math.round(car.scrollLeft / Math.max(1, car.clientWidth));
      Array.prototype.forEach.call(c.querySelectorAll('.bmf-paso__puntos span'), function (sp, k) { sp.classList.toggle('is-sel', k === i); });
    }, { passive: true });
    if (p.contador) {
      // «cierra» (de fábrica): al llegar a cero esta oferta se cierra de verdad (cuenta como «No, gracias») y no se reinicia.
      // «reinicia»: solo recurso de venta, vuelve a empezar. El texto es de la tienda ({tiempo}).
      var este = embudo, paso = embudo.paso;
      var reinicia = p.contador_modo === 'reinicia';
      embudo.reloj = relojVenta(c.querySelector('[data-bmf-reloj]'), p.contador, p.contador_texto || (reinicia ? 'Precio especial por {tiempo}' : ''), !reinicia, function () {
        if (embudo === este && este.paso === paso && !este.fin && !este.ocupado) responderPaso(false);
      });
    }
  }
  function unidadesPaso(p) {
    // Varios productos: cada elegido con variantes lleva sus selectores bajo su nombre (es una unidad de ese producto).
    if (variosPaso(p)) return embudo.lineas.map(function (id, i) {
      var pr = prodU(i);
      return conVariantesDe(pr) ? '<div class="bmf-paso__u"><p class="bmf-paso__u-t">' + esc(pr.titulo) + '</p>' + selectoresUnidad(pr, id, i, 1, 'data-bmf-paso-unidad', 'bmf-pu') + '</div>' : '';
    }).join('');
    if (!conVariantesDe(p.producto)) return '';
    return embudo.lineas.map(function (id, i) { return selectoresUnidad(p.producto, id, i, embudo.lineas.length, 'data-bmf-paso-unidad', 'bmf-pu'); }).join('');
  }
  /* Cómo se elige cuánto: lista de productos (varios), botones con el precio de cada cantidad (escalones) o − 1 + (sin escalones). */
  function cantidadPaso(p) {
    var n = embudo.lineas.length, max = maxPaso(p);
    if (variosPaso(p)) {
      return '<fieldset class="bmf-paso__elige"><legend>Elige uno o varios</legend>' + todosPaso(p).map(function (pr, k) {
        var sel = embudo.kU.indexOf(k) >= 0, v = varianteDe(pr, embudo.idPorProd[k]) || refDe(pr), bruto = v ? v.precio : 0, foto = fotoDe(pr);
        // Precio de cada uno con el descuento que tendría el pedido si lo suma (o si ya está).
        var d = descuentoPaso(p, sel ? n : n + 1), neto = redondeo(bruto * (100 - d) / 100), antes = d > 0 ? bruto : v ? Math.max(v.antes || 0, bruto) : 0;
        return '<label class="bmf-elige' + (sel ? ' is-sel' : '') + '" for="bmf-el-' + k + '"><input type="checkbox" id="bmf-el-' + k + '" data-bmf-elige="' + k + '"' + (sel ? ' checked' : '') + '>' +
          (foto ? '<img src="' + esc(foto) + '" alt="" width="64" height="64" loading="lazy">' : '') +
          '<span class="bmf-elige__t">' + esc(pr.titulo) + '</span><span class="bmf-elige__p"><b>' + dinero(neto) + '</b>' + (antes > neto ? ' <s>' + dinero(antes) + '</s>' : '') + '</span></label>';
      }).join('') + notaEscalones(p) + '</fieldset>';
    }
    if (escalonesPaso(p)) {
      var cont = '';
      for (var k = 1; k <= max; k++) {
        var pc = precioCantidad(p, k), dk = descuentoPaso(p, k);
        cont += '<label class="bmf-escalon' + (k === n ? ' is-sel' : '') + '" for="bmf-esc-' + k + '"><input type="radio" name="bmf-escalon" id="bmf-esc-' + k + '" value="' + k + '" data-bmf-escalon="' + k + '"' + (k === n ? ' checked' : '') + '>' +
          '<span class="bmf-escalon__n"><b>' + k + '</b> por ' + dinero(pc.neto) + '</span>' + (dk ? '<span class="bmf-escalon__d">−' + dk + '\u00a0%</span>' : '') + '</label>';
      }
      return '<fieldset class="bmf-paso__escalones"><legend>¿Cuántos quieres?</legend><div class="bmf-paso__escalones-lista">' + cont + '</div></fieldset>';
    }
    return max > 1 ? '<div class="bmf-paso__cant"><span id="bmf-paso-cant">Cantidad</span><span class="bmf-cantidad__control" role="group" aria-labelledby="bmf-paso-cant">' +
      '<button type="button" data-bmf-cant="-1" aria-label="Una menos"' + (n <= 1 ? ' disabled' : '') + '>−</button><output data-bmf-cant-n aria-live="polite">' + n + '</output>' +
      '<button type="button" data-bmf-cant="1" aria-label="Una más"' + (n >= max ? ' disabled' : '') + '>+</button></span></div>' : '';
  }
  function notaEscalones(p) {
    var t = [];
    if ((p.descuento_2 || 0) > 0) t.push('llevando 2, −' + p.descuento_2 + '\u00a0%');
    if ((p.descuento_3 || 0) > 0) t.push('3 o más, −' + p.descuento_3 + '\u00a0%');
    return t.length ? '<p class="bmf-paso__escalon-nota">Más barato si llevas más: ' + t.join(' · ') + '</p>' : '';
  }
  function repintarCantidadPaso(p) {
    var c = dialogo.querySelector('[data-bmf-embudo]');
    c.querySelector('[data-bmf-paso-cant-zona]').innerHTML = cantidadPaso(p);
    if (VAR.modo !== 'primera') c.querySelector('[data-bmf-paso-unidades]').innerHTML = unidadesPaso(p);
    pintarPrecioPaso();
  }
  function cambiarCantidadPaso(d) {
    var p = CFG.embudo[embudo.paso - 1], n = Math.min(Math.max(1, embudo.lineas.length + d), maxPaso(p));
    if (variosPaso(p)) return;
    while (embudo.lineas.length < n) embudo.lineas.push(ELEGIR && conVariantesDe(p.producto) ? sinElegir(p.producto) : embudo.lineas[embudo.lineas.length - 1]);
    embudo.lineas.length = n;
    embudo.prods = embudo.lineas.map(function () { return p.producto; });
    limpiarParcial('bmf-pu', n);
    repintarCantidadPaso(p);
  }
  /* Poner o quitar un producto de la lista: cada elegido es una unidad, en el orden de la lista; conserva la variante que ya tenía. */
  function elegirProductoPaso(k, si) {
    var p = CFG.embudo[embudo.paso - 1], todos = todosPaso(p);
    var ks = embudo.kU.filter(function (x) { return x !== k; });
    if (si) ks.push(k);
    ks.sort(function (a, b) { return a - b; });
    embudo.kU = ks;
    embudo.prods = ks.map(function (x) { return todos[x]; });
    embudo.lineas = ks.map(function (x) { return embudo.idPorProd[x] !== undefined ? embudo.idPorProd[x] : (embudo.idPorProd[x] = sinElegir(todos[x])); });
    for (var c in PARCIAL) if (c.indexOf('bmf-pu') === 0) delete PARCIAL[c];
    repintarCantidadPaso(p);
  }
  /* Las cifras de la oferta, en la misma vista: ahora y antes, lo que ahorra en dinero y en %, y el total nuevo del pedido. */
  function pintarPrecioPaso() {
    var p = CFG.embudo[embudo.paso - 1], t = precioPaso(p), c = dialogo.querySelector('[data-bmf-embudo]');
    var pct = t.antes > t.neto ? Math.round((t.antes - t.neto) * 100 / t.antes) : 0, actual = embudo.base + embudo.sumado;
    // Una rebaja del mismo producto que acaba de rechazar dice el precio de hace un momento (el de la misma cantidad).
    var previo = p.rol === 'rebaja' && embudo.rechazo && String(embudo.rechazo.producto) === String(p.producto.id) && embudo.rechazo.unidad * embudo.lineas.length > t.neto
      ? embudo.rechazo.unidad * embudo.lineas.length : 0;
    c.querySelector('[data-bmf-paso-precio]').innerHTML =
      '<p class="bmf-paso__ahora"><span>' + (pct || previo ? 'Ahora' : 'Precio') + '</span><b>' + dinero(t.neto) + '</b>' + (pct ? '<s aria-label="Antes ' + dinero(t.antes) + '">' + dinero(t.antes) + '</s>' : '') + '</p>' +
      (pct ? '<p class="bmf-paso__ahorro">Ahorras ' + dinero(t.antes - t.neto) + ' (' + pct + '&nbsp;%)</p>' : '') +
      (previo ? '<p class="bmf-paso__previo">Hace un momento: ' + dinero(previo) + '</p>' : '') +
      (actual > 0 ? '<p class="bmf-paso__total"><span>Tu pedido: ' + dinero(actual) + '</span><span>Nuevo total: <b>' + dinero(actual + t.neto) + '</b></span></p>' : '') +
      '<p class="bmf-paso__nota">' + esc(conVariables(PC.nota || 'Se suma a tu pago al recibir, en el mismo envío.', valoresPaso(p))) + '</p>';
    var oculto = !embudo.girada;
    Array.prototype.forEach.call(c.querySelectorAll('[data-bmf-si-monto]'), function (si) {
      var txt = String((si.closest('.bmf-paso__cta') ? p.cta : p.si) || '');
      si.textContent = oculto || /\{(precio|total)\}/.test(txt) ? '' : ' · +' + dinero(t.neto);
    });
    // Encima de los botones fijos, el precio en una línea: siempre se sabe cuánto suma, en cualquier formato.
    var bp = c.querySelector('[data-bmf-barra-precio]');
    if (!embudo.lineas.length) Array.prototype.forEach.call(c.querySelectorAll('[data-bmf-si-monto]'), function (si) { si.textContent = ''; });
    if (bp) bp.innerHTML = !embudo.lineas.length ? 'Elige al menos un producto' : oculto ? 'Gira la ruleta para ver tu descuento'
      : '<span class="bmf-paso__barra-fila"><span class="bmf-paso__barra-ahora"><b>' + dinero(t.neto) + '</b>' + (pct ? '<s>' + dinero(t.antes) + '</s>' : '') + '</span>' +
        (pct ? '<span class="bmf-paso__barra-ahorro">Ahorras ' + dinero(t.antes - t.neto) + '</span>' : '') + '</span>' +
        (actual > 0 ? '<span class="bmf-paso__barra-total">Nuevo total de tu pedido: ' + dinero(actual + t.neto) + '</span>' : '');
    var d = oculto || !embudo.lineas.length ? 0 : descuentoPaso(p), sello = c.querySelector('[data-bmf-paso-sello]'), ultima = c.querySelector('[data-bmf-paso-ultima]');
    if (sello) { sello.hidden = !(d > 0); sello.innerHTML = d > 0 ? '<b>' + d + '&nbsp;%</b><small>menos</small>' : ''; }
    if (ultima) { ultima.hidden = !(d > 0); ultima.innerHTML = d > 0 ? '<b>Solo en este paso</b>' + (previo ? '<span>' + dinero(previo - t.neto) + ' menos que hace un momento</span>' : '') : ''; }
  }
  function responderPaso(acepta) {
    if (!embudo || embudo.ocupado) return;
    var c = dialogo.querySelector('[data-bmf-embudo]'), msg = c.querySelector('[data-bmf-paso-mensaje]'), p = CFG.embudo[embudo.paso - 1];
    if (acepta && !embudo.girada) return girarRuleta();
    if (acepta) {
      if (!embudo.lineas.length) { msg.textContent = 'Elige al menos un producto para agregarlo.'; msg.className = 'bmf__mensaje bmf__mensaje--error'; return; }
      var falta = unidadIncompleta(prodU, embudo.lineas, 'bmf-pu');
      if (falta && variosPaso(p)) falta.nombre = prodU(falta.i).titulo;
      if (falta) { marcarUnidad(c, 'bmf-pu', falta, embudo.lineas.length); msg.textContent = 'Elige ' + falta.texto + (falta.nombre ? ' de ' + falta.nombre : '') + ' para agregarlo.'; msg.className = 'bmf__mensaje bmf__mensaje--error'; return; }
    }
    embudo.ocupado = true;
    var pv = precioPaso(p);
    if (!acepta) {
      avisarPaso('rechazada').catch(function () {});
      embudo.rechazo = { producto: p.producto.id, unidad: Math.round(pv.neto / Math.max(1, embudo.lineas.length)) };
      return irAPaso(destinoPaso(embudo.paso, false));
    }
    var lineas = [];
    embudo.lineas.forEach(function (id) {
      var l = lineas.filter(function (x) { return x.variante_id === String(id); })[0];
      if (l) l.cantidad++; else lineas.push({ variante_id: String(id), cantidad: 1 });
    });
    // Todos los «Sí» (el fijo y los del contenido) y el «No» se apagan juntos mientras se agrega.
    var botones = function (on) {
      Array.prototype.forEach.call(c.querySelectorAll('[data-bmf-si], [data-bmf-no]'), function (x) { x.disabled = !on; if (x.hasAttribute('data-bmf-si')) { if (on) x.removeAttribute('aria-busy'); else x.setAttribute('aria-busy', 'true'); } });
    };
    botones(false);
    msg.textContent = 'Agregando a tu pedido…'; msg.className = 'bmf__mensaje bmf__mensaje--espera';
    var fallo = function (texto) {
      embudo.ocupado = false; botones(true);
      msg.textContent = texto; msg.className = 'bmf__mensaje bmf__mensaje--error';
    };
    avisarPaso('aceptada', lineas).then(function (r) {
      clearInterval(embudo.reloj);
      if (!(r.j && r.j.ok)) return fallo((r.j && r.j.mensaje) || 'No pudimos agregarlo. Tu pedido sigue registrado.');
      embudo.sumado += pv.neto;
      embudo.respuesta = { ok: true, dry: r.j.dry, gracias: embudo.respuesta.gracias, mensaje: r.j.mensaje, agregado: true, clave: embudo.clave };
      // Sigue a otra oferta solo si el servidor acepta más de una por pedido; si no, a gracias.
      var siguiente = r.j.sigue === true ? destinoPaso(embudo.paso, true) : 0;
      agregado(p, pv, siguiente);
    }).catch(function () { fallo('No tuvimos respuesta. Tu pedido sigue registrado; puedes intentar de nuevo.'); });
  }
  /* Confirmación breve con el total nuevo antes de pasar a la siguiente oferta o a gracias. */
  function agregado(p, pv, siguiente) {
    var c = dialogo.querySelector('[data-bmf-embudo]');
    c.classList.remove('bmf__embudo--fijos');
    c.innerHTML = '<div class="bmf-paso__listo" role="status"><p class="bmf__check" aria-hidden="true">✓</p><h3 id="bmf-paso-t">Lo agregamos a tu pedido</h3>' +
      '<p>' + esc(titulosPaso(p)) + (!variosPaso(p) && embudo.lineas.length > 1 ? ' × ' + embudo.lineas.length : '') + ' · +' + dinero(pv.neto) + '</p>' +
      (embudo.base > 0 ? '<p class="bmf-paso__total"><span>Nuevo total</span><b>' + dinero(embudo.base + embudo.sumado) + '</b></p>' : '') +
      '<p class="bmf-paso__nota">' + esc(conVariables(PC.nota || 'Se suma a tu pago al recibir, en el mismo envío.', valores())) + '</p></div>';
    c.focus();
    var este = embudo;
    setTimeout(function () { if (embudo === este && !este.fin) { if (siguiente) irAPaso(siguiente); else gracias(este.respuesta); } }, 1800);
  }

  /* ---------- vista previa: escenas ----------
     El editor de la app pinta esta sección en un iframe con BMF_VISTA y necesita llegar a cada pantalla sin clics ni datos de
     muestra: window.BMFVista.escena({tipo: 'formulario' | 'espera' | 'despues', pantalla: N}) abre esa escena sin enviar nada y
     avisa al padre con postMessage({bmVista: 'escena', ok, mensaje, tipo, pantalla, precios}). El padre también puede pedirla con
     postMessage({bmVistaPedir: 'escena', tipo, pantalla}) o pedir solo las cifras con {bmVistaPedir: 'precios'} (responde
     {bmVista: 'precios', precios}). `precios` trae, en centavos y en texto, el total del formulario y el del «¡Espera!». */
  function preciosVista() {
    if (!estado) return null;
    var sin = total(), antes = estado.downsell, con;
    estado.downsell = valorEspera(); con = total(); estado.downsell = antes;
    return { total: sin.neto, total_texto: dinero(sin.neto),
      espera: { activo: !!(CFG.downsell && CFG.downsell.activo), descuento: textoEspera(), total: con.neto, total_texto: dinero(con.neto),
        ahorro: Math.max(0, sin.neto - con.neto), ahorro_texto: dinero(Math.max(0, sin.neto - con.neto)) } };
  }
  function avisarVista(datos) { try { if (window.parent && window.parent !== window) window.parent.postMessage(datos, '*'); } catch (e) {} return datos; }
  function escenaVista(o) {
    o = o || {};
    var tipo = o.tipo || 'formulario', n = Number(o.pantalla) || 1, r = { bmVista: 'escena', ok: true, mensaje: '', tipo: tipo, pantalla: tipo === 'despues' ? n : null };
    try {
      abrir();
      if (tipo === 'espera') {
        if (!CFG.downsell) { r.ok = false; r.mensaje = 'Esta página no tiene «¡Espera!».'; }
        else { mostrarEspera(); if (!CFG.downsell.activo) r.mensaje = 'El «¡Espera!» está apagado: así se vería al encenderlo.'; }
      } else if (tipo === 'despues') {
        var lista = CFG.embudo || [];
        if (!lista[n - 1]) { r.ok = false; r.mensaje = lista.length ? 'No hay pantalla ' + n + ' después de comprar (hay ' + lista.length + ').' : 'No hay ofertas después de comprar con producto.'; }
        else {
          dialogo.querySelector('form').hidden = true;
          embudo = { clave: 'vista', respuesta: { ok: true, dry: true, clave: 'vista' }, paso: 0, vistas: n - 1, base: total().neto, sumado: 0, rechazo: null };
          // Una rebaja se ve como sale de verdad: después de decir «No, gracias» a la pantalla de antes.
          if (n > 1 && lista[n - 1].rol === 'rebaja') {
            irAPaso(n - 1);
            embudo.rechazo = { producto: lista[n - 2].producto.id, unidad: Math.round(precioPaso(lista[n - 2]).neto / Math.max(1, embudo.lineas.length)) };
            embudo.vistas = n - 1;
          }
          irAPaso(n);
        }
      } else if (tipo !== 'formulario') { r.ok = false; r.mensaje = 'Escena desconocida: ' + tipo; }
    } catch (e) { r.ok = false; r.mensaje = String(e && e.message || e); }
    r.precios = preciosVista();
    return avisarVista(r);
  }
  if (VISTA) {
    window.BMFVista = { escena: escenaVista, precios: function () { return avisarVista({ bmVista: 'precios', precios: (abrirSiHaceFalta(), preciosVista()) }); } };
    window.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.bmVistaPedir === 'escena') escenaVista(d);
      else if (d.bmVistaPedir === 'precios') window.BMFVista.precios();
    });
  }
  function abrirSiHaceFalta() { if (!estado) abrir(); }

  /* ---------- disparos ---------- */
  /* Releasit manda (titular, 2026-12-03): si la tienda lo tiene ENCENDIDO, sus botones abren Releasit y los nuestros (el adhesivo, el
     CTA del kit) también, aunque este formulario esté encendido. Se sabe por lo que Releasit mismo pone en la página
     (`_RSI_COD_FORM_SETTINGS` al cargar, luego `_rsi`), no por ver un botón: una descripción con botones de Releasit y la app apagada
     deja botones muertos, y ahí abre este formulario. Así la MISMA plantilla sirve con cualquiera de los dos. */
  function releasitActivo() { return !!(window._RSI_COD_FORM_SETTINGS || window._rsi || document.getElementById('_rsi-cod-form-modal')); }
  document.addEventListener('click', function (e) {
    if (cederReleasit) { cederReleasit = false; return; }
    if (apagado) return;
    var b = e.target.closest && e.target.closest(DISPAROS + ',' + RELEASIT + ',' + HEREDADOS);
    if (!b || (dialogo && dialogo.contains(b))) return;
    if (releasitActivo()) {
      if (b.matches(RELEASIT + ',' + HEREDADOS)) return;
      var rs = Array.prototype.slice.call(document.querySelectorAll(RELEASIT)).filter(function (x) { return x.offsetWidth * x.offsetHeight && !(dialogo && dialogo.contains(x)); })[0];
      if (rs) { e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation(); cederReleasit = true; rs.click(); }
      return;
    }
    e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
    abrir(b);
  }, true);

  /* ---------- ofertas en la página (como Releasit Pro) ----------
     Con `ofertas_lugar: pagina`, las ofertas (y las tallas y colores de cada unidad) salen en la página, justo antes del botón de
     compra; el formulario abre con eso ya elegido y solo muestra el resumen, con «Cambiar». El precio lo decide el servidor igual. */
  var pag = null, widget = null;
  /* Talla y color (y, sin ofertas, la cantidad) en la página aunque las ofertas estén en el formulario. Página y formulario siempre
     dicen lo mismo: abrir toma lo de la página y un cambio en el formulario vuelve a la página. */
  var CANT_PAGINA = !!(LIBRE && CFG.ofertas_estilo.pagina_cantidad);
  var SELECTOR_PAGINA = !EN_PAGINA && ((CFG.ofertas_estilo.pagina_variantes && multi) || CANT_PAGINA);
  function iniciarSelectorPagina() {
    var url = new URLSearchParams(location.search).get('variant'), ini = variante(url) ? String(url) : sinElegir();
    pag = { oferta: -1, lineas: [ini] };
    widget = document.createElement('div');
    widget.className = 'bmf-pagina bmf-pagina--selector';
    widget.setAttribute('data-bmf-pagina', '');
    widget.style.cssText = raiz.getAttribute('style') || '';
    widget.innerHTML = (CANT_PAGINA ? '<div data-bmp-cantidad></div>' : '') + '<div class="bmf__unidades" data-bmp-unidades></div>';
    widget.addEventListener('click', function (e) {
      var b = e.target.closest('[data-bmp-libre]');
      if (!b) return;
      var paso = Number(b.getAttribute('data-bmp-libre')), n = Math.max(1, Math.min(LIBRE, pag.lineas.length + paso));
      while (pag.lineas.length < n) pag.lineas.push(ELEGIR && multi ? null : pag.lineas[pag.lineas.length - 1] || ini);
      pag.lineas.length = n; limpiarParcial('bmp-u', n);
      pintarSelectorPagina();
      var otra = widget.querySelector('[data-bmp-libre="' + paso + '"]');
      (otra && !otra.disabled ? otra : widget.querySelector('[data-bmp-libre="' + -paso + '"]')).focus();
    });
    widget.addEventListener('change', function (e) {
      var u = e.target.getAttribute('data-bmp-unidad'), op = e.target.getAttribute('data-bmf-op');
      if (u === null) return;
      var iu = Number(u);
      pag.lineas[iu] = op !== null ? varianteTrasCambio(P, pag.lineas[iu], Number(op), e.target.value, 'bmp-u' + iu) : e.target.value;
      pag.tocado = true;
      conFoco(e.target, pintarSelectorPagina);
    });
    pintarSelectorPagina();
    colocarWidget(0);
  }
  function pintarSelectorPagina() {
    var c = widget.querySelector('[data-bmp-cantidad]'), unidades = widget.querySelector('[data-bmp-unidades]');
    if (c) c.innerHTML = htmlCantidad(pag.lineas.length, 'data-bmp-libre', 'bmp-cant-txt');
    unidades.hidden = !multi || VAR.modo === 'primera';
    unidades.innerHTML = unidades.hidden ? '' : pag.lineas.map(function (id, i) { return selectoresUnidad(P, id, i, pag.lineas.length, 'data-bmp-unidad', 'bmp-u'); }).join('');
  }
  /* Lo que cambió en el formulario vuelve a la página: sin ofertas, todas las unidades; con ofertas, la primera. */
  function aPagina() {
    if (!pag || EN_PAGINA || !widget || !estado) return;
    if (CANT_PAGINA) pag.lineas = estado.lineas.slice(); else pag.lineas[0] = estado.lineas[0];
    pintarSelectorPagina();
  }
  /* La variante que eligió en la página: nuestro selector; si no, el formulario de producto del tema (su «id»); si no, ?variant=. */
  /* Con «que la persona elija», solo cuenta lo que de verdad eligió: nuestro selector tocado, ?variant= en la dirección o el selector
     del tema movido de la variante de partida. Si no, la unidad abre sin elegir. */
  function varianteDePagina() {
    if (pag && !EN_PAGINA && (pag.lineas[0] || pag.tocado)) return pag.lineas[0] ? String(pag.lineas[0]) : null;
    var url = new URLSearchParams(location.search).get('variant');
    if (variante(url)) return String(url);
    var ids = document.querySelectorAll('form[action*="/cart/add"] [name="id"]');
    for (var i = 0; i < ids.length; i++) {
      if (dialogo && dialogo.contains(ids[i])) continue;
      if (variante(ids[i].value) && (!ELEGIR || String(ids[i].value) !== String(P.inicial))) return String(ids[i].value);
    }
    return sinElegir();
  }
  /* La oferta que sale elegida al abrir (2026-12-08): de fábrica la primera (normalmente «Lleva 1»): nada empuja a la más cara. La
     tienda puede pedir la recomendada, como antes. Un botón con data-oferta o data-quantity manda sobre esto. */
  function ofertaInicial() {
    var o = ofertas(), el = 0;
    if ((CFG.ofertas_estilo || {}).inicial === 'destacada') o.forEach(function (x, i) { if (!el && x.destacada) el = i; });
    return el;
  }
  function cantidadDePagina() {
    var q = document.querySelector('form[action*="/cart/add"] input[name="quantity"]');
    return Math.max(1, Math.floor(Number(q && q.value) || 1));
  }
  function iniciarPagina() {
    var o = ofertas();
    var url = new URLSearchParams(location.search).get('variant'), ini = variante(url) ? String(url) : sinElegir();
    pag = { oferta: ofertaInicial(), lineas: [] };
    while (pag.lineas.length < o[pag.oferta].cantidad) pag.lineas.push(pag.lineas.length && ELEGIR && multi ? null : ini);
    widget = document.createElement('div');
    widget.className = 'bmf-pagina';
    widget.setAttribute('data-bmf-pagina', '');
    widget.style.cssText = raiz.getAttribute('style') || '';
    widget.innerHTML = (CFG.ofertas_estilo.titulo ? '<p class="bmf-pagina__titulo" id="bmp-titulo">' + esc(CFG.ofertas_estilo.titulo) + '</p>' : '') + lineaOferta('arriba') +
      '<div class="bmf__ofertas' + (TARJETAS ? ' bmf__ofertas--tarjetas' : '') + '" role="radiogroup" aria-label="' + esc(CFG.ofertas_estilo.titulo || 'Elige tu oferta') + '" data-bmp-ofertas></div>' +
      '<p class="bmf__oferta-nota" data-bmp-oferta-nota aria-live="polite" hidden></p>' + lineaOferta('abajo') +
      '<div class="bmf__unidades" data-bmp-unidades></div>';
    widget.addEventListener('click', function (e) {
      var b = e.target.closest('[data-bmp-oferta]');
      if (!b) return;
      var i = Number(b.getAttribute('data-bmp-oferta')), n = o[i].cantidad;
      pag.oferta = i;
      while (pag.lineas.length < n) pag.lineas.push(ELEGIR && multi ? null : pag.lineas[pag.lineas.length - 1] || ini);
      pag.lineas.length = n; limpiarParcial('bmp-u', n);
      pintarPagina();
      var nb = widget.querySelector('[data-bmp-oferta="' + i + '"]'); if (nb) nb.focus();
    });
    widget.addEventListener('change', function (e) {
      var u = e.target.getAttribute('data-bmp-unidad'), op = e.target.getAttribute('data-bmf-op');
      if (u === null) return;
      var iu = Number(u);
      pag.lineas[iu] = op !== null ? varianteTrasCambio(P, pag.lineas[iu], Number(op), e.target.value, 'bmp-u' + iu) : e.target.value;
      pag.tocado = true;
      conFoco(e.target, pintarPagina);
    });
    pintarPagina();
    colocarWidget(0);
    verPrueba(widget);
  }
  function pintarPagina() {
    var cont = widget.querySelector('[data-bmp-ofertas]'), unidades = widget.querySelector('[data-bmp-unidades]');
    if (unidades.parentNode === cont) widget.appendChild(unidades);
    var vals = conMejor(pag.oferta, pag.lineas, { producto: P.titulo, cantidad: String(pag.lineas.length), nombre: '', oferta: (ofertas()[pag.oferta] || {}).titulo || '' });
    pintarNota(widget.querySelector('[data-bmp-oferta-nota]'), pag.oferta, vals); pintarLineas(widget, vals);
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
  /* ---------- botón adhesivo de la plantilla (titular, 2026-12-03; 2026-12-08) ----------
     Con el formulario instalado en toda la tienda, el botón adhesivo lo pone el cargador (bm-formulario-global.js). Una página cuya
     plantilla ya lleva esta sección pero NO ese cargador (las de los zapatos de Ailee, antes con botones en la descripción) lo
     pone aquí, con el mismo diseño, ícono y animación de la sección, y se apaga con «Botón fijo al bajar». Solo en el celular (menos de
     750 px). Misma regla que el cargador (titular, 2026-12-20): al entrar no se ve; sale cuando el primer botón de compra de la página
     ya pasó hacia arriba y se queda; toma el fondo y el texto de ese botón (si no se leen, los de la sección). */
  function crearAdhesivo() {
    var k = CFG.cta || {};
    if (!k.flotante || window.BMFormularioGlobal || releasitActivo() || document.querySelector('.bmfg-cta,[data-bm-adhesivo]')) return;
    if (!document.getElementById('bmf-adhesivo-estilos')) {
      var st = document.createElement('style'); st.id = 'bmf-adhesivo-estilos'; if (NONCE) st.setAttribute('nonce', NONCE);
      st.textContent = '.bmf-adhesivo,.bmf-adhesivo[hidden]{display:none}@media (max-width:749px){.bmf-adhesivo:not([hidden]){display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;' +
        'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:40;min-height:54px;padding:12px 16px;border:0;border-radius:12px;' +
        'font:inherit;font-size:17px;font-weight:700;text-align:center;cursor:pointer;box-sizing:border-box;box-shadow:0 6px 20px rgba(0,0,0,.25);' +
        'background:var(--bmf-adhesivo-fondo,#168405);color:var(--bmf-adhesivo-texto,#fff)}.bmf-adhesivo small{font-size:13px;font-weight:500;opacity:.92}' +
        '.bmf-adhesivo--arriba:not([hidden]){bottom:auto;top:12px}.bmf-adhesivo__linea{display:inline-flex;align-items:center;gap:8px}.bmf-adhesivo .bmf__icono{margin:0}' +
        '.bmf-adhesivo--pildora{border-radius:999px}.bmf-adhesivo--recto{border-radius:0}.bmf-adhesivo:focus-visible{outline:3px solid currentColor;outline-offset:2px}' +
        '.bmf-adhesivo--latido{animation:bmf-latido 1.6s ease-in-out infinite}.bmf-adhesivo--sacudida{animation:bmf-sacudida 3s ease-in-out infinite}' +
        'body.bmf-con-adhesivo{padding-bottom:84px}body.bmf-con-adhesivo.bmf-adhesivo-arriba{padding-bottom:0;padding-top:84px}}' +
        '@media (prefers-reduced-motion:reduce){.bmf-adhesivo--latido,.bmf-adhesivo--sacudida{animation:none}}';
      document.head.appendChild(st);
    }
    var b = document.createElement('button'), arriba = k.posicion === 'arriba';
    b.type = 'button'; b.setAttribute('data-bm-cta', 'adhesivo'); b.setAttribute('data-bm-adhesivo', ''); b.setAttribute('aria-haspopup', 'dialog');
    b.className = 'bmf-adhesivo' + (k.forma === 'pildora' || k.forma === 'recto' ? ' bmf-adhesivo--' + k.forma : '') +
      (k.animacion === 'latido' || k.animacion === 'sacudida' ? ' bmf-adhesivo--' + k.animacion : '') + (arriba ? ' bmf-adhesivo--arriba' : '');
    var fondo = k.color || raiz.style.getPropertyValue('--bmf-acento') || '#168405', texto = k.color_texto || raiz.style.getPropertyValue('--bmf-acento-texto') || '#ffffff';
    b.style.setProperty('--bmf-adhesivo-fondo', String(fondo).trim()); b.style.setProperty('--bmf-adhesivo-texto', String(texto).trim());
    b.innerHTML = '<span class="bmf-adhesivo__linea">' + icono(k.icono) + '<span>' + esc(k.texto || 'Pedir ahora · Pago contra entrega') + '</span></span>' + (k.subtexto ? '<small>' + esc(k.subtexto) + '</small>' : '');
    b.hidden = true;
    document.body.appendChild(b);
    vigilarAdhesivo(b, function (primero) {
      colorDelBoton(primero, b);
      document.body.classList.add('bmf-con-adhesivo');
      if (arriba) document.body.classList.add('bmf-adhesivo-arriba');
    });
  }
  /* Un botón que no se ve no es el «primer botón»: la página de venta deja oculta la ficha de compra de Shopify (visibility:hidden)
     con su botón dentro, y el adhesivo salía al primer desplazamiento con el color de ese botón invisible (2026-12-25). La
     opacidad no cuenta: las secciones con movimiento empiezan transparentes y sus botones sí son de la página. */
  function seVe(x) {
    if (!(x.offsetWidth * x.offsetHeight)) return false;
    var s = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(x) : null;
    return !s || (s.visibility !== 'hidden' && s.visibility !== 'collapse');
  }
  /* El primer botón de compra a la vista (el de más arriba en el documento), sin el adhesivo ni los del formulario abierto. */
  function primerBoton(b) {
    var mejor = null, alto = Infinity, y = window.pageYOffset || 0;
    Array.prototype.forEach.call(document.querySelectorAll(DISPAROS + ',' + RELEASIT), function (x) {
      if (x === b || x.hasAttribute('data-bm-adhesivo') || (dialogo && dialogo.contains(x)) || !seVe(x)) return;
      var t = x.getBoundingClientRect().top + y;
      if (t < alto) { alto = t; mejor = x; }
    });
    return mejor;
  }
  /* Fondo (o degradado) y texto calculados del botón de la página. Transparente o sin botón: quedan los de la sección. */
  function colorDelBoton(p, b) {
    if (!p || typeof window.getComputedStyle !== 'function') return;
    var s = window.getComputedStyle(p), f = s.backgroundColor || '', degradado = /gradient\(/.test(s.backgroundImage || '');
    var transparente = !f || f === 'transparent' || /^rgba\(.*,\s*0\)$/.test(f);
    if (transparente && !degradado) return;
    if (!transparente) b.style.setProperty('--bmf-adhesivo-fondo', f);
    if (degradado) b.style.backgroundImage = s.backgroundImage;
    if (s.color) b.style.setProperty('--bmf-adhesivo-texto', s.color);
  }
  /* Sale una sola vez y se queda: cuando el primer botón ya pasó hacia arriba (o, sin botones, al primer desplazamiento). Los botones
     pueden llegar después (el kit, la descripción, el selector) y el navegador puede volver a una posición ya bajada: se revisa unas
     veces más. Escondido no se enfoca. */
  function vigilarAdhesivo(b, alAparecer) {
    var fijo = false, pendiente = false, n = 0, t;
    var desplazado = function () { return (window.pageYOffset || document.documentElement.scrollTop || 0) > 0; };
    var mirar = function () {
      if (fijo) return;
      var p = primerBoton(b);
      if (p ? p.getBoundingClientRect().bottom > 0 : !desplazado()) return;
      fijo = true;
      window.removeEventListener('scroll', revisar); window.removeEventListener('resize', revisar); clearInterval(t);
      b.hidden = false;
      alAparecer(p);
    };
    function revisar() {
      if (fijo || pendiente) return;
      pendiente = true;
      (window.requestAnimationFrame || setTimeout)(function () { pendiente = false; mirar(); });
    }
    window.addEventListener('scroll', revisar, { passive: true });
    window.addEventListener('resize', revisar);
    mirar();
    if (!fijo) t = setInterval(function () { mirar(); if (++n > 8) clearInterval(t); }, 1000);
  }
  crearAdhesivo();

  if (EN_PAGINA) iniciarPagina();
  else if (SELECTOR_PAGINA) iniciarSelectorPagina();

  window.BMFormulario = { abrir: abrir, cerrar: cerrar, _celular: celular };
})();
