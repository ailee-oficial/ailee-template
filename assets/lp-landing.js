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
    LP.cambio = Date.now();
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
  // Releasit tiene dos versiones: la nueva (#rsi_buy_now_button → <dialog id="rsi_form_wrapper">) y la vieja
  // (#_rsi-buy-now-button / ._rsi-buy-now-button → ventana ._rsi-modal). Se aceptan las dos y cualquier app que abra
  // una ventana o diálogo visible; los selectores se pueden cambiar en LP · Ajustes para otras apps.
  function formularioVisible() {
    var aj = document.querySelector('[data-lp-ajustes]');
    var sel = (aj && aj.dataset.codAbierto) || '#rsi_form_wrapper, ._rsi_main_form_element, ._rsi-cod-form-modal-open, #_rsi-cod-form-modal-form, [class*="rsi-modal"], [id*="rsi-modal"]';
    var visible = function (f) { return f.offsetWidth * f.offsetHeight > 20000 && getComputedStyle(f).visibility !== 'hidden'; };
    return Array.prototype.find.call(document.querySelectorAll(sel), visible) ||
      Array.prototype.find.call(document.querySelectorAll('dialog[open]:not(.lp-modal)'), visible) || null;
  }
  function formularioAbierto() { return !!formularioVisible(); }
  // ¿El formulario muestra la variante elegida? Algunas apps toman el cambio con retraso.
  function muestraVariante(f) {
    var v = LP.variante;
    if (!f || !v || !v.option1) return true;
    var color = clave(v.option1);
    // Formularios con menús (Releasit legacy): manda el valor elegido en el menú.
    var menus = Array.prototype.filter.call(f.querySelectorAll('select'), function (s) {
      return Array.prototype.some.call(s.options, function (o) { return clave(o.value || o.textContent) === color; });
    });
    // El primer menú es el del producto principal; los siguientes pueden ser unidades extra de una oferta (2x1).
    if (menus.length) return clave(menus[0].value) === color;
    // Formularios con resumen de pedido (Releasit nuevo): el texto visible debe nombrar el color.
    return clave(f.innerText || '').indexOf(color) !== -1;
  }
  function cerrarFormulario(f) {
    var x = f.querySelector('[aria-label*="lose" i], [aria-label*="errar" i], [class*="close" i], header button');
    if (x) x.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    else if (f.close) f.close();
  }
  function avisoFalla(b) {
    var aj = document.querySelector('[data-lp-ajustes]'), msg = b.parentNode.querySelector('.lp-cta-falla');
    if (!msg) { msg = document.createElement('p'); msg.className = 'lp-cta-falla'; msg.setAttribute('role', 'status'); b.insertAdjacentElement('afterend', msg); }
    var wa = aj && aj.dataset.whatsapp;
    msg.innerHTML = 'No pudimos abrir el formulario. Toca el botón de nuevo' +
      (wa ? ' o <a href="https://wa.me/' + wa.replace(/\D/g, '') + '?text=' + encodeURIComponent('Hola, quiero pedir: ' + document.title) + '" target="_blank" rel="noopener">pídelo por WhatsApp</a>' : '') + '.';
    console.warn('[lp] El formulario contra entrega no se abrió: revisa que la app esté activa (App embeds) y los selectores en LP · Ajustes.');
  }
  // Pulsa el botón de la app y confirma que el formulario se abrió; la app puede tardar en estar lista tras cargar.
  function abrirFormulario(b, txt) {
    var t0 = Date.now(), limite = 15000, reabiertos = 0;
    var previo = b.parentNode.querySelector('.lp-cta-falla'); if (previo) previo.remove();
    b.textContent = 'Cargando…';
    // La app toma la variante nueva con retraso: si el color se acaba de cambiar, se espera a que quede asentada.
    var aj = document.querySelector('[data-lp-ajustes]'), asentar = parseInt((aj && aj.dataset.codEspera) || '1200', 10);
    var falta = LP.cambio ? asentar - (Date.now() - LP.cambio) : 0;
    setTimeout(function intento() {
      var a = botonApp();
      if (a) a.click();
      setTimeout(function () {
        var f = formularioVisible(), ok = !!f;
        if (ok && !muestraVariante(f) && reabiertos < 4 && Date.now() - t0 < limite) {
          reabiertos++;
          cerrarFormulario(f);
          setTimeout(intento, 900);
          return;
        }
        if (ok || Date.now() - t0 > limite) {
          esperando = false; b.innerHTML = txt;
          if (!ok) avisoFalla(b);
          return;
        }
        intento();
      }, a ? 1200 : 150);
    }, Math.max(0, falta));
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
