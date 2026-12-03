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

  // Íconos del botón (los mismos que el formulario): dibujados aquí, sin fuentes ni archivos externos.
  var ICONOS = {
    camion: '<path d="M3 6h11v9H3zM14 9h4l3 3v3h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
    carrito: '<path d="M3 4h2l2.4 11h10.2L20 8H6.2"/><circle cx="9" cy="19" r="1.6"/><circle cx="17" cy="19" r="1.6"/>',
    bolsa: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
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
      'background:var(--bmfg-color,#1d9e06);color:var(--bmfg-texto,#fff);box-sizing:border-box}.bmfg-cta small{font-size:13px;font-weight:500;opacity:.92}' +
      '.bmfg-cta--pildora{border-radius:999px}.bmfg-cta--recto{border-radius:0}.bmfg-cta:focus-visible{outline:3px solid currentColor;outline-offset:2px}' +
      '.bmfg-cta--latido{animation:bmfg-latido 1.6s ease-in-out infinite}.bmfg-cta--sacudida{animation:bmfg-sacudida 3s ease-in-out infinite}' +
      '@keyframes bmfg-latido{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}' +
      '@keyframes bmfg-sacudida{0%,84%,100%{transform:translateX(0)}87%{transform:translateX(-5px)}90%{transform:translateX(5px)}93%{transform:translateX(-4px)}96%{transform:translateX(3px)}}' +
      '.bmfg-cta__linea{display:inline-flex;align-items:center;gap:8px}.bmfg-cta__icono{flex:none}' +
      '@media (max-width:749px){.bmfg-cta--flotante{position:fixed;left:12px;right:12px;bottom:12px;width:auto;margin:0;z-index:40;box-shadow:0 6px 20px rgba(0,0,0,.25)}body.bmfg-con-flotante{padding-bottom:84px}' +
      '.bmfg-cta--arriba{bottom:auto;top:12px}body.bmfg-con-flotante.bmfg-arriba{padding-bottom:0;padding-top:84px}}' +
      '@media (prefers-reduced-motion:reduce){.bmfg-cta--latido,.bmfg-cta--sacudida{animation:none}}';
    document.head.appendChild(s);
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
    if (window._RSI_COD_FORM_SETTINGS || window._rsi || document.getElementById('_rsi-cod-form-modal')) return;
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
      if (form) {
        var b = boton(cta, { clase: cta.flotante ? 'bmfg-cta--flotante' + (cta.posicion === 'arriba' ? ' bmfg-cta--arriba' : '') : '' });
        form.parentNode.insertBefore(b, form.nextSibling);
        if (cta.flotante) { document.body.classList.add('bmfg-con-flotante'); if (cta.posicion === 'arriba') document.body.classList.add('bmfg-arriba'); }
      }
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
