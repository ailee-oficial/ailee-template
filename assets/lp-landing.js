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
    document.querySelectorAll('.lp-swatch[data-pos]').forEach(function (b) {
      var pos = b.dataset.pos, elegido = b.dataset.color ? true : LP.eleccion[pos] !== undefined;
      b.setAttribute('aria-pressed', String(elegido && b.dataset.valor === clave(v['option' + pos])));
    });
  });
  // ── Opciones elegidas por el cliente (posición → valor). El color viene preelegido; talla y demás, no. ──
  LP.eleccion = {};
  function posColor() {
    var s = document.querySelector('.lp-swatch[data-color][data-pos]');
    return s ? s.dataset.pos : '1';
  }
  LP.posColor = posColor;
  // Variante que cumple todo lo elegido (prefiere la disponible); si la combinación no existe, gana lo último tocado.
  LP.varianteCon = function (prod, eleccion, ultima) {
    function cumple(x, e) {
      return Object.keys(e).every(function (p) { return clave(x['option' + p]) === e[p]; });
    }
    var todos = prod.variants.filter(function (x) { return cumple(x, eleccion); });
    if (!todos.length && ultima) {
      var base = {}; base[ultima] = eleccion[ultima];
      var pc = posColor(); if (pc !== ultima && eleccion[pc] !== undefined) base[pc] = eleccion[pc];
      todos = prod.variants.filter(function (x) { return cumple(x, base); });
      if (!todos.length) { base = {}; base[ultima] = eleccion[ultima]; todos = prod.variants.filter(function (x) { return cumple(x, base); }); }
      // Lo elegido que ya no encaja se suelta: el cliente lo vuelve a elegir.
      Object.keys(eleccion).forEach(function (p) { if (!(p in base)) delete eleccion[p]; });
    }
    return todos.find(function (x) { return x.available; }) || todos[0];
  };
  // Opciones que faltan por elegir (grupos que lo exigen).
  LP.faltan = function () {
    return Array.prototype.filter.call(document.querySelectorAll('[data-lp-opcion]'), function (g) {
      return g.dataset.exigir !== 'false' && LP.eleccion[g.dataset.lpOpcion] === undefined;
    });
  };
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
  // Revisa cada opción de la variante (color, talla…), no solo el color.
  LP.muestraVariante = function (f, v) {
    if (!f || !v) return true;
    var texto = '-' + clave(f.innerText || f.textContent || '') + '-';
    return ['option1', 'option2', 'option3'].every(function (k) {
      if (!v[k]) return true;
      var val = clave(v[k]);
      // Formularios con menús (Releasit legacy): manda el valor elegido en el menú.
      var menus = Array.prototype.filter.call(f.querySelectorAll('select'), function (s) {
        return Array.prototype.some.call(s.options, function (o) { return clave(o.value || o.textContent) === val; });
      });
      // El primer menú es el del producto principal; los siguientes pueden ser unidades extra de una oferta (2x1).
      if (menus.length) return clave(menus[0].value) === val;
      // Formularios con resumen de pedido (Releasit nuevo, «NEGRO / 37»): el texto visible debe nombrar el valor entero.
      return texto.indexOf('-' + val + '-') !== -1;
    });
  };
  function muestraVariante(f) { return LP.muestraVariante(f, LP.variante); }
  function cerrarFormulario(f) {
    var x = f.querySelector('[aria-label*="lose" i], [aria-label*="errar" i], [class*="close" i], header button');
    if (x) x.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    else if (f.close) f.close();
  }
  function avisoFalla(b) {
    var msg = b.parentNode.querySelector('.lp-cta-falla');
    if (!msg) { msg = document.createElement('p'); msg.className = 'lp-cta-falla'; msg.setAttribute('role', 'status'); b.insertAdjacentElement('afterend', msg); }
    msg.textContent = 'No pudimos abrir el formulario. Toca el botón de nuevo en unos segundos.';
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
    // Sin talla (u otra opción) elegida no se abre: el formulario tomaría la primera disponible.
    var faltan = LP.faltan();
    if (faltan.length) {
      var g = faltan[0], msg = b.parentNode.querySelector('.lp-cta-falla');
      if (!msg) { msg = document.createElement('p'); msg.className = 'lp-cta-falla'; msg.setAttribute('role', 'status'); b.insertAdjacentElement('afterend', msg); }
      msg.textContent = 'Elige tu ' + (g.dataset.nombre || 'opción') + ' antes de continuar.';
      g.classList.add('lp-opciones--falta');
      g.scrollIntoView({ behavior: reducir ? 'auto' : 'smooth', block: 'center' });
      return;
    }
    esperando = true;
    abrirFormulario(b, b.innerHTML);
  });
  // ── Galería por color (texto alternativo de cada foto) ──
  function iniciarColores(raiz, prod) {
    if (!prod) return;
    var pista = (raiz.querySelector('.lp-galeria .lp-carrusel')) || document.querySelector('.lp-galeria .lp-carrusel');
    var pc = posColor();
    // Elige un valor (color, talla…) y fija la variante que cumple todo lo elegido.
    function elegir(pos, valor) {
      var e = {}; Object.keys(LP.eleccion).forEach(function (k) { e[k] = LP.eleccion[k]; });
      e[pos] = valor;
      var v = LP.varianteCon(prod, e, pos);
      if (!v) return;  // valor sin variante (p. ej. una foto de detalle en la galería)
      LP.eleccion = e;
      var g = document.querySelector('[data-lp-opcion="' + pos + '"]');
      if (g) g.classList.remove('lp-opciones--falta');
      if (!LP.faltan().length) { var m = document.querySelectorAll('.lp-cta-falla'); m.forEach(function (n) { n.remove(); }); }
      LP.fijarVariante(v);
    }
    raiz.querySelectorAll('.lp-swatch[data-pos]').forEach(function (b) {
      if (b.dataset.lpListo) return; b.dataset.lpListo = '1';
      b.addEventListener('click', function () {
        if (b.dataset.color) {
          var foto = pista && pista.querySelector('[data-color="' + b.dataset.color + '"]');
          if (foto) pista.scrollTo({ left: foto.offsetLeft, behavior: reducir ? 'auto' : 'smooth' });
        }
        elegir(b.dataset.pos, b.dataset.valor);
      });
    });
    if (!pista || pista.dataset.lpColores) return; pista.dataset.lpColores = '1';
    var t;
    pista.addEventListener('scroll', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var f = pista.children[Math.round(pista.scrollLeft / pista.clientWidth)], color = f && f.dataset.color;
        if (color && (!LP.variante || clave(LP.variante['option' + pc]) !== color)) elegir(pc, color);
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
      if (v && document.querySelector('.lp-swatch[data-color]')) LP.eleccion[posColor()] = clave(v['option' + posColor()]);
      LP.fijarVariante(v);
    }
  }
  document.addEventListener('DOMContentLoaded', function () { iniciar(); movimiento(); });
  document.addEventListener('shopify:section:load', function (e) { iniciar(e.target); });
  document.addEventListener('shopify:section:unload', function (e) {
    e.target.querySelectorAll('.lp-carrusel').forEach(function (c) { c.lpLimpiar && c.lpLimpiar(); });
  });
})();
