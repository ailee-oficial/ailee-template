/* Cargador del formulario de toda la tienda (snippets/bm-formulario-global.liquid). Fuente canónica: claude-skills/core/tema_landing.
   Pide a la app (su dirección pública con caché, G.publico, o el App Proxy /apps/bm/formulario) si el formulario está encendido y su configuración para esta página; con ella
   oculta los botones de compra de Shopify, pone el botón de compra del formulario y carga el formulario (bm-formulario.js).
   Apagado, sin respuesta en 4 s o con error: deja los botones de Shopify como estaban (nunca una tienda sin poder vender). */
(function () {
  'use strict';
  var G = window.BMFormularioGlobal;
  if (!G || window.BMFormularioCargador) return;
  window.BMFormularioCargador = true;
  var html = document.documentElement, listo = false;
  function soltar() { if (listo) return; listo = true; html.classList.remove('bmfg-espera'); }
  var tope = setTimeout(soltar, 4000);
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* «Encuentra tu talla aquí» del tema (2026-12-29). El producto tiene guía (G.guia, su dirección): abre ESA imagen. No la tiene,
     pero la página trae la guía del tema (bloque «Guía de tallas visual»: #guiaModal con su imagen o su tabla): no se toca nada.
     Ninguna de las dos: el enlace no se ve. Un cargador anterior no trae `guia` y aquí no se toca nada. Solo mira ese texto: la
     ayuda de tallas del sistema sigue como está. */
  function enlaceTalla(el) {
    var toca = 'a,button,summary,[role="button"]', x = el && el.closest ? el.closest(toca) || el : null;
    // Un texto suelto solo cuenta si es ese enlace y nada más: nunca el párrafo que lo contiene.
    if (x && !x.closest(toca) && (x.querySelectorAll(toca).length || !/^[^a-záéíóúñ]*encuentra tu talla/i.test(x.textContent || ''))) return null;
    var texto = x ? String(x.textContent || '').replace(/\s+/g, ' ').trim() : '';
    return x && texto.length <= 60 && /encuentra tu talla/i.test(texto) && !x.closest('[data-bm-bloque]') ? x : null;
  }
  /* Sin foto, el bloque del tema deja src="" o «?width=800»: eso no es una guía. */
  function guiaDelTema() {
    return Array.prototype.some.call(document.querySelectorAll('#guiaModal img,#guiaModal table,img[alt]'), function (el) {
      if (el.closest('[data-bm-bloque],#bmfg-guia')) return false;
      if (el.tagName === 'TABLE') return true;
      if (!el.closest('#guiaModal') && !/^(gu[ií]a|tabla) de tallas/i.test(el.getAttribute('alt') || '')) return false;
      return ['src', 'data-src', 'srcset'].some(function (a) { return !!String(el.getAttribute(a) || '').trim().split(/[?&\s]/)[0]; });
    });
  }
  /* Con el enlace se va su renglón si no tiene nada más (el tema le pone un 📏 al lado). */
  function renglon(x) {
    var p = x.parentElement;
    if (!p || p === document.body || p.querySelectorAll('a,button,summary,input,select,img').length > 1) return x;
    var resto = String(p.textContent || '').replace(String(x.textContent || ''), '');
    return /[a-z0-9áéíóúñ]/i.test(resto) ? x : p;
  }
  function verGuia() {
    var d = document.getElementById('bmfg-guia');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'bmfg-guia';
      d.setAttribute('aria-label', 'Guía de tallas');
      d.style.cssText = 'border:0;border-radius:14px;padding:12px;max-width:min(94vw,720px);max-height:92vh;overflow:auto;background:#fff;color:#111';
      d.innerHTML = '<img alt="Guía de tallas" style="display:block;width:100%;height:auto" src="' + esc(G.guia) + '">'
        + '<button type="button" style="position:sticky;bottom:0;display:block;width:100%;min-height:44px;margin-top:10px;border:0;border-radius:10px;background:#111;color:#fff;font:inherit;font-weight:600;cursor:pointer">Entendido, cerrar</button>';
      d.addEventListener('click', function (e) { if (e.target === d || (e.target.closest && e.target.closest('button'))) { if (d.close) d.close(); else d.removeAttribute('open'); } });
      document.body.appendChild(d);
    }
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  if (G.pagina === 'product' && G.guia) document.addEventListener('click', function (e) {
    if (!enlaceTalla(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    verGuia();
  }, true);
  if (G.pagina === 'product' && G.guia === null) {
    var quitarEnlaces = function () {
      if (guiaDelTema()) return;
      Array.prototype.forEach.call(document.querySelectorAll('a,button,summary,[role="button"],span,p'), function (el) {
        var x = el.children.length > 3 ? null : enlaceTalla(el);
        if (x) renglon(x).style.setProperty('display', 'none', 'important');
      });
    };
    quitarEnlaces();
    // El tema puede volver a pintar esa parte al cambiar de color o talla.
    var pendiente = null;
    if (window.MutationObserver) new MutationObserver(function () {
      if (!pendiente) pendiente = setTimeout(function () { pendiente = null; quitarEnlaces(); }, 200);
    }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });
  }

  var conSeccion = !!document.querySelector('[data-bm-formulario]');
  var q = new URLSearchParams({ pagina: G.pagina });
  if (G.producto) q.set('producto', String(G.producto));
  if (G.variante) q.set('variante', String(G.variante));
  if (conSeccion) q.set('seccion', '1');
  // Primero la dirección pública de la tienda (caché de la red de Vercel, sin cookies); si no está o falla, el App Proxy de siempre.
  function pedir(url, cred) {
    return fetch(url, { headers: { Accept: 'application/json' }, credentials: cred }).then(function (r) { return r.ok ? r.json() : null; });
  }
  var publico = typeof G.publico === 'string' && /^https:\/\/[^\s"'<>]+$/.test(G.publico) ? G.publico : null;
  var porProxy = function () { return pedir(G.proxy + '/formulario?' + q.toString(), 'same-origin'); };
  (publico ? pedir(publico + '?' + q.toString(), 'omit').catch(function () { return null; }).then(function (j) { return j || porProxy(); }) : porProxy())
    .then(function (j) { clearTimeout(tope); if (!listo && j && j.ok && j.modo && j.modo !== 'apagado') aplicar(j); soltar(); })
    .catch(function () { clearTimeout(tope); soltar(); });

  /* Botones y enlaces que dejó Releasit en la descripción (2026-12-25). Cuando el formulario ya cargó, los atrapa él
     (bm-formulario.js). Antes de eso, un toque llevaba a una página que no existe o no hacía nada: aquí se espera al formulario y
     se abre. Con Releasit encendido no se tocan. Si el formulario está apagado o no llega, la página baja al botón de compra. */
  var HEREDADOS = 'a[href*="rsi-btn-hook"],#_rsi-buy-now-button,._rsi-buy-now-button,._rsi-buy-now-button-product';
  function releasitActivo() { return !!(window._RSI_COD_FORM_SETTINGS || window._rsi || document.getElementById('_rsi-cod-form-modal')); }
  var esperando = false;
  if (G.pagina === 'product') document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest(HEREDADOS);
    if (!b || window.BMFormulario || releasitActivo()) return;
    e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
    if (esperando) return;
    esperando = true;
    var n = 0, t = setInterval(function () {
      if (window.BMFormulario && window.BMFormulario.abrir) { clearInterval(t); esperando = false; window.BMFormulario.abrir(b); }
      else if (++n >= 60) {
        clearInterval(t); esperando = false;
        var form = document.querySelector('main form[action*="/cart/add"], form[action*="/cart/add"]');
        if (form && form.scrollIntoView) form.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, 100);
  }, true);

  // Íconos del botón (los mismos que el formulario): dibujados aquí, sin fuentes ni archivos externos.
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
  function boton(cta, extra) {
    cta = cta || {};
    var b = document.createElement(extra && extra.href ? 'a' : 'button');
    if (extra && extra.href) b.href = extra.href; else { b.type = 'button'; b.setAttribute('data-bm-cta', ''); b.setAttribute('aria-haspopup', 'dialog'); }
    b.className = 'bmfg-cta bmfg-cta--' + (cta.forma === 'pildora' || cta.forma === 'recto' ? cta.forma : 'redondeado') +
      (cta.animacion === 'latido' || cta.animacion === 'sacudida' ? ' bmfg-cta--' + cta.animacion : '') + (extra && extra.clase ? ' ' + extra.clase : '');
    var ic = ICONOS[cta.icono] ? '<svg class="bmfg-cta__icono" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONOS[cta.icono] + '</svg>' : '';
    b.innerHTML = '<span class="bmfg-cta__linea">' + ic + '<span>' + esc((extra && extra.texto) || cta.texto || 'Pedir ahora · Pago contra entrega') + '</span></span>' + (cta.subtexto ? '<small>' + esc(cta.subtexto) + '</small>' : '');
    if (cta.color) b.style.setProperty('--bmfg-color', cta.color);
    if (cta.color_texto) b.style.setProperty('--bmfg-texto', cta.color_texto);
    return b;
  }
  function estilos() {
    if (document.getElementById('bmfg-estilos')) return;
    var s = document.createElement('style');
    s.id = 'bmfg-estilos';
    s.textContent = '.bmfg-cta{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;width:100%;min-height:54px;margin:12px 0;padding:12px 16px;' +
      'border:0;border-radius:12px;cursor:pointer;font:inherit;font-size:17px;font-weight:700;text-align:center;text-decoration:none;' +
      'background:var(--bmfg-color,#168405);color:var(--bmfg-texto,#fff);box-sizing:border-box}.bmfg-cta small{font-size:13px;font-weight:500;opacity:.92}' +
      '.bmfg-cta--pildora{border-radius:999px}.bmfg-cta--recto{border-radius:0}.bmfg-cta:focus-visible{outline:3px solid currentColor;outline-offset:2px}' +
      '.bmfg-cta--latido{animation:bmfg-latido 1.6s ease-in-out infinite}.bmfg-cta--sacudida{animation:bmfg-sacudida 3s ease-in-out infinite}' +
      '@keyframes bmfg-latido{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}' +
      '@keyframes bmfg-sacudida{0%,33%,100%{transform:translateX(0)}4%,12%,20%,28%{transform:translateX(-4px) rotate(-1deg)}8%,16%,24%{transform:translateX(4px) rotate(1deg)}}' +
      '.bmfg-cta__linea{display:inline-flex;align-items:center;gap:8px}.bmfg-cta__icono{flex:none}' +
      '.bmfg-cta[hidden],.bmfg-cta--flotante{display:none}' +
      '@media (max-width:749px){.bmfg-cta--flotante:not([hidden]){display:flex;position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));width:auto;margin:0;z-index:40;box-shadow:0 6px 20px rgba(0,0,0,.25)}body.bmfg-con-flotante{padding-bottom:84px}' +
      '.bmfg-cta--flotante.bmfg-cta--arriba:not([hidden]){bottom:auto;top:12px}body.bmfg-con-flotante.bmfg-arriba{padding-bottom:0;padding-top:84px}}' +
      '@media (prefers-reduced-motion:reduce){.bmfg-cta--latido,.bmfg-cta--sacudida{animation:none}}';
    document.head.appendChild(s);
  }
  /* Botón adhesivo (titular, 2026-12-20: «que apareciera luego de que salga el primer botón… y se mantuviera, nunca se quitara, y
     del mismo color del botón»). Una copia fija abajo (o arriba), solo en el celular (menos de 750 px). Al entrar no se ve; sale
     cuando el PRIMER botón de compra de la página (el de más arriba) ya pasó hacia arriba al bajar, y desde ahí se queda: no se
     esconde al ver otro botón ni al subir. Sin botón de compra en la página, sale al primer desplazamiento. Toma el fondo y el
     color del texto de ese primer botón (estilos calculados); si no se pueden leer, queda con los colores del formulario. El
     relleno de la página (para no tapar el pie) se pone solo cuando el adhesivo aparece. Escondido no se puede enfocar. */
  var DISPAROS_PAGINA = '.bmfg-cta:not(.bmfg-cta--flotante),[data-bm-cta]:not([data-bm-adhesivo]),.cod-open,[data-cod-open]';
  function adhesivo(cta) {
    if (document.querySelector('.bmfg-cta--flotante,[data-bm-adhesivo]')) return;
    var b = boton(cta, { clase: 'bmfg-cta--flotante' + (cta.posicion === 'arriba' ? ' bmfg-cta--arriba' : '') });
    b.setAttribute('data-bm-adhesivo', '');
    b.hidden = true;
    document.body.appendChild(b);
    vigilarAdhesivo(b, function () { return document.querySelectorAll(DISPAROS_PAGINA); }, function (primero) {
      colorDelBoton(primero, b, '--bmfg-color', '--bmfg-texto');
      document.body.classList.add('bmfg-con-flotante', 'bmfg-flotante-visible');
      if (cta.posicion === 'arriba') document.body.classList.add('bmfg-arriba');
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
  /* El primer botón de compra a la vista en la página: el de más arriba en el documento, sin contar el adhesivo ni los de un diálogo. */
  function primerBoton(b, lista) {
    var mejor = null, arriba = Infinity, y = window.pageYOffset || 0;
    Array.prototype.forEach.call(lista, function (x) {
      if (x === b || x.hasAttribute('data-bm-adhesivo') || (x.closest && x.closest('dialog')) || !seVe(x)) return;
      var t = x.getBoundingClientRect().top + y;
      if (t < arriba) { arriba = t; mejor = x; }
    });
    return mejor;
  }
  /* El color del adhesivo es el del botón de la página: fondo (o degradado) y texto calculados. Transparente o sin botón: no cambia. */
  function colorDelBoton(p, b, varFondo, varTexto) {
    if (!p || typeof window.getComputedStyle !== 'function') return;
    var s = window.getComputedStyle(p), f = s.backgroundColor || '', degradado = /gradient\(/.test(s.backgroundImage || '');
    var transparente = !f || f === 'transparent' || /^rgba\(.*,\s*0\)$/.test(f);
    if (transparente && !degradado) return;
    if (!transparente) b.style.setProperty(varFondo, f);
    if (degradado) b.style.backgroundImage = s.backgroundImage;
    if (s.color) b.style.setProperty(varTexto, s.color);
  }
  function vigilarAdhesivo(b, botones, alAparecer) {
    var fijo = false, pendiente = false, n = 0, t;
    var desplazado = function () { return (window.pageYOffset || document.documentElement.scrollTop || 0) > 0; };
    var mirar = function () {
      if (fijo) return;
      var p = primerBoton(b, botones());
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
    // La landing o el formulario pueden poner sus botones después (el cargador, el kit) y el navegador puede volver a una posición
    // ya bajada: se revisa unas veces más sin esperar a que la persona desplace.
    if (!fijo) t = setInterval(function () { mirar(); if (++n > 8) clearInterval(t); }, 1000);
  }
  /* Los botones que la app anterior pintaba dentro de la descripción (Releasit, 2027-01-01): en el HTML solo queda un enlace suelto que
     dice «Comprar» y su app lo convertía en botón. Sin ella, aquí sale el botón del formulario en su lugar. El enlace puede venir solo en
     su renglón; si comparte texto con otras palabras, solo se cambia el enlace. */
  function botonesHeredados(cta) {
    Array.prototype.forEach.call(document.querySelectorAll('a[href*="rsi-btn-hook"]'), function (a) {
      if (a.closest('dialog') || !a.parentNode) return;
      a.parentNode.replaceChild(boton(cta), a);
    });
  }
  function cargar(tag, attrs) {
    var n = document.createElement(tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    (tag === 'link' ? document.head : document.body).appendChild(n);
    return n;
  }
  function abrirAlLlegar() {
    if (new URLSearchParams(location.search).get('bm') !== 'pedir') return;
    var n = 0, t = setInterval(function () {
      if (window.BMFormulario && window.BMFormulario.abrir) { clearInterval(t); window.BMFormulario.abrir(document.querySelector('.bmfg-cta')); }
      else if (++n > 40) clearInterval(t);
    }, 150);
  }
  function conPedir(url) {
    try { var u = new URL(url, location.origin); u.searchParams.set('bm', 'pedir'); return u.pathname + u.search; } catch (e) { return url; }
  }

  function aplicar(j) {
    // Releasit manda (titular, 2026-12-03): con Releasit encendido en la tienda, este cargador no toca nada y quedan sus botones.
    if (releasitActivo()) return;
    estilos();
    var cta = j.cta || {};
    if (G.pagina === 'product') {
      html.classList.add('bmfg-oculta');
      if (!conSeccion && j.html) {
        cargar('link', { rel: 'stylesheet', href: G.css });
        var w = document.createElement('div');
        w.innerHTML = j.html;
        var raiz = w.querySelector('[data-bm-formulario]');
        if (raiz) document.body.appendChild(raiz);
      }
      // El botón de compra del formulario donde estaba «Agregar al carrito» (si la landing ya trae el suyo, también abre el formulario).
      var form = document.querySelector('main form[action*="/cart/add"], form[action*="/cart/add"]');
      if (form) form.parentNode.insertBefore(boton(cta), form.nextSibling);
      botonesHeredados(cta);
      if (cta.flotante) adhesivo(cta);
      if (!conSeccion && j.html) cargar('script', { src: G.js, defer: '' });
      abrirAlLlegar();
      return;
    }
    if (G.pagina === 'cart') {
      // El formulario pide un producto a la vez (como Releasit con «solo el producto actual»): desde el carrito, cada producto se pide
      // en su página con el formulario abierto.
      html.classList.add('bmfg-oculta-carrito');
      var lugar = document.querySelector('[name="checkout"]');
      var cont = document.createElement('div');
      cont.className = 'bmfg-carrito';
      (G.carrito || []).forEach(function (i) {
        cont.appendChild(boton(cta, { href: conPedir(i.url), texto: (G.carrito.length > 1 ? 'Pedir ' + i.titulo : cta.texto) }));
      });
      if (lugar && lugar.parentNode) lugar.parentNode.insertBefore(cont, lugar); else (document.querySelector('main') || document.body).appendChild(cont);
      return;
    }
    var usar = j.usar || {};
    if ((G.pagina === 'index' && usar.inicio) || (G.pagina === 'collection' && usar.colecciones)) {
      // Inicio y colecciones (si la tienda lo pide): «Agregar» de una tarjeta lleva a la página del producto con el formulario abierto,
      // en vez de sumar al carrito. Apagado, esas páginas quedan como las dejó el tema.
      document.addEventListener('submit', function (e) {
        var f = e.target;
        if (!f || !f.matches || !f.matches('form[action*="/cart/add"]')) return;
        var tarjeta = f.closest('li, .card-wrapper, .grid__item, .product-card, [class*="product"]');
        var a = tarjeta && tarjeta.querySelector('a[href*="/products/"]');
        if (!a) return;
        e.preventDefault();
        location.href = conPedir(a.getAttribute('href'));
      }, true);
    }
  }
})();
