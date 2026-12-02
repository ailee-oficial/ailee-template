/* Plantilla Dinámica del kit — motor común: variante, botón contra entrega, movimiento, carruseles y modal. Sin librerías. */
(function () {
  if (window.LPMotor) return;
  var reducir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var LP = window.LPMotor = { variante: null };

  function datosProducto() {
    var el = document.querySelector('script[data-lp-producto]');
    try { return el ? JSON.parse(el.textContent) : null; } catch (e) { return null; }
  }
  function clave(t) {
    return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  function dinero(c) {
    return '$' + Math.round(c / 100).toLocaleString('es-CO');
  }
  // ── Variante: escribe [name=id] y avisa a precio/existencias ──
  LP.fijarVariante = function (v) {
    if (!v) return;
    LP.variante = v;
    // El formulario contra entrega lee la variante del formulario y de la URL: se escriben las dos y se avisa del cambio.
    document.querySelectorAll('form[action*="/cart/add"] [name=id]').forEach(function (i) {
      i.value = v.id;
      i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new Event('change', { bubbles: true }));
    });
    try { var u = new URL(location.href); u.searchParams.set('variant', v.id); history.replaceState(history.state, '', u.toString()); } catch (e) {}
    document.dispatchEvent(new CustomEvent('lp:variante', { detail: { variante: v } }));
  };
  document.addEventListener('lp:variante', function (e) {
    var v = e.detail.variante;
    document.querySelectorAll('[data-lp-precio]').forEach(function (n) {
      var p = n.querySelector('[data-p]'), s = n.querySelector('[data-c]'), a = n.querySelector('[data-a]');
      if (p) p.textContent = (n.dataset.prefijo || '') + dinero(v.price);
      var hay = v.compare_at_price && v.compare_at_price > v.price;
      if (s) { s.textContent = hay ? dinero(v.compare_at_price) : ''; s.hidden = !hay; }
      if (a) { a.hidden = !hay; if (hay) a.textContent = 'Ahorras ' + dinero(v.compare_at_price - v.price); }
    });
    document.querySelectorAll('[data-lp-existencias]').forEach(function (n) {
      var u = parseInt(n.dataset.umbral || '10', 10);
      var ok = v.inventory_management === 'shopify' && v.inventory_quantity > 0 && v.inventory_quantity <= u;
      n.hidden = !ok; if (ok) n.textContent = '¡Quedan solo ' + v.inventory_quantity + ' unidades!';
    });
    document.querySelectorAll('.lp-swatch').forEach(function (b) {
      b.setAttribute('aria-pressed', String(!!b.dataset.color && b.dataset.color === clave(v.option1)));
    });
  });
  // ── Botón: nunca navega; pulsa el botón del formulario contra entrega ──
  var esperando = false;
  function botonApp() {
    var aj = document.querySelector('[data-lp-ajustes]');
    var sel = (aj && aj.dataset.codSelector) || '#rsi_buy_now_button, #_rsi-buy-now-button, ._rsi-buy-now-button, ._rsi-buy-now-button-product';
    var c = document.querySelectorAll(sel);
    for (var i = 0; i < c.length; i++) if (c[i].offsetWidth * c[i].offsetHeight > 0) return c[i];
    return c[0] || null;
  }
  function formularioAbierto() {
    var aj = document.querySelector('[data-lp-ajustes]');
    var sel = (aj && aj.dataset.codAbierto) || '#rsi_form_wrapper, ._rsi_main_form_element';
    return Array.prototype.some.call(document.querySelectorAll(sel), function (f) { return f.offsetWidth * f.offsetHeight > 0; });
  }
  // Pulsa el botón de la app y confirma que el formulario se abrió; la app puede tardar en estar lista tras cargar.
  function abrirFormulario(b, txt) {
    var t0 = Date.now();
    b.textContent = 'Cargando…';
    (function intento() {
      var a = botonApp();
      if (a) a.click();
      setTimeout(function () {
        if (formularioAbierto() || Date.now() - t0 > 30000) {
          esperando = false; b.innerHTML = txt;
          if (!formularioAbierto()) console.warn('[lp] El formulario contra entrega no se abrió (revisa «Selector del formulario» en LP · Ajustes).');
          return;
        }
        intento();
      }, a ? 1200 : 150);
    })();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.lp-cta');
    if (!b) return;
    e.preventDefault();
    if (esperando) return;
    esperando = true;
    abrirFormulario(b, b.innerHTML);
  });
  // ── Galería por color (texto alternativo de cada foto) ──
  function iniciarColores(raiz, prod) {
    if (!prod) return;
    var pista = (raiz.querySelector('.lp-galeria .lp-carrusel')) || document.querySelector('.lp-galeria .lp-carrusel');
    function varianteDe(color) {
      return prod.variants.find(function (x) { return clave(x.option1) === color && x.available; }) ||
             prod.variants.find(function (x) { return clave(x.option1) === color; });
    }
    raiz.querySelectorAll('.lp-swatch').forEach(function (b) {
      if (b.dataset.lpListo) return; b.dataset.lpListo = '1';
      b.addEventListener('click', function () {
        var color = b.dataset.color;
        var foto = pista && pista.querySelector('[data-color="' + color + '"]');
        if (foto) pista.scrollTo({ left: foto.offsetLeft, behavior: reducir ? 'auto' : 'smooth' });
        LP.fijarVariante(varianteDe(color));
      });
    });
    if (!pista || pista.dataset.lpColores) return; pista.dataset.lpColores = '1';
    var t;
    pista.addEventListener('scroll', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var f = pista.children[Math.round(pista.scrollLeft / pista.clientWidth)], color = f && f.dataset.color;
        if (color && (!LP.variante || clave(LP.variante.option1) !== color)) { var v = varianteDe(color); if (v) LP.fijarVariante(v); }
      }, 140);
    });
  }
  // ── Carruseles en bucle ──
  function iniciarCarrusel(c) {
    if (c.dataset.lpListo) return; c.dataset.lpListo = '1';
    var seg = parseFloat(c.dataset.segundos || '2'), pausa = false, visible = false, iv;
    var barra = c.parentElement.querySelector('.lp-progreso i');
    function prog() { if (barra) barra.style.width = (100 * (c.scrollLeft + c.clientWidth) / c.scrollWidth) + '%'; }
    c.addEventListener('scroll', prog, { passive: true }); prog();
    if (reducir || !seg) return;
    new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }, { threshold: 0.2 }).observe(c);
    ['mouseenter', 'focusin', 'pointerdown'].forEach(function (ev) { c.addEventListener(ev, function () { pausa = true; }); });
    c.addEventListener('mouseleave', function () { pausa = false; });
    c.addEventListener('focusout', function () { pausa = false; });
    c.addEventListener('pointerup', function () { setTimeout(function () { pausa = false; }, 5000); });
    iv = setInterval(function () {
      if (pausa || !visible || document.hidden || c.scrollWidth <= c.clientWidth + 4) return;
      var hijos = Array.prototype.slice.call(c.children), sig = hijos.find(function (h) { return h.offsetLeft > c.scrollLeft + 8; });
      var fin = c.scrollLeft + c.clientWidth >= c.scrollWidth - 8;
      c.scrollTo({ left: fin || !sig ? 0 : sig.offsetLeft, behavior: 'smooth' });
    }, seg * 1000);
    c.lpLimpiar = function () { clearInterval(iv); };
  }
  // ── Modal de fotos ──
  var modal;
  function abrirModal(img) {
    if (!modal) {
      modal = document.createElement('dialog'); modal.className = 'lp-modal';
      modal.innerHTML = '<button type="button" aria-label="Cerrar">×</button><img alt="">';
      modal.querySelector('button').onclick = function () { modal.close(); };
      modal.addEventListener('click', function (e) { if (e.target === modal) modal.close(); });
      document.body.appendChild(modal);
    }
    var m = modal.querySelector('img'); m.src = img.currentSrc || img.src; m.alt = img.alt || '';
    modal.showModal ? modal.showModal() : modal.setAttribute('open', '');
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.lp-ampliar');
    if (a) { e.preventDefault(); abrirModal(a.tagName === 'IMG' ? a : a.querySelector('img')); }
  });
  // ── Entradas al hacer scroll ──
  function movimiento() {
    var aj = document.querySelector('[data-lp-ajustes]');
    if (reducir || !aj || aj.dataset.movimientoPagina !== 'true' || !('IntersectionObserver' in window)) return;
    document.documentElement.classList.add('lp-dinamica-activa');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('lp-en-vista'); io.unobserve(x.target); } });
    }, { rootMargin: '0px 0px 80px 0px', threshold: 0.05 });
    document.querySelectorAll('.lp-sec:not(.lp-cinta-sec)').forEach(function (s) {
      if (s.getBoundingClientRect().top > window.innerHeight) { s.classList.add('lp-entrada'); io.observe(s); }
    });
  }
  function iniciar(raiz) {
    var prod = datosProducto();
    iniciarColores(raiz || document, prod);
    (raiz || document).querySelectorAll('.lp-carrusel').forEach(iniciarCarrusel);
    if (prod && !LP.variante) {
      var q = new URLSearchParams(location.search).get('variant');
      var v = prod.variants.find(function (x) { return String(x.id) === q; }) || prod.variants.find(function (x) { return x.available; }) || prod.variants[0];
      LP.fijarVariante(v);
    }
  }
  document.addEventListener('DOMContentLoaded', function () { iniciar(); movimiento(); });
  document.addEventListener('shopify:section:load', function (e) { iniciar(e.target); });
  document.addEventListener('shopify:section:unload', function (e) {
    e.target.querySelectorAll('.lp-carrusel').forEach(function (c) { c.lpLimpiar && c.lpLimpiar(); });
  });
})();
