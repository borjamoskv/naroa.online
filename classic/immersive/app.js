/* Naroa — the reviewed catalogue, shown one artwork at a time. */
(() => {
  'use strict';
  const catalogue = window.NAROA_CATALOG;
  if (!catalogue) return;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const gloveCursor = () => document.body.classList.contains('has-glove-cursor');
  // Cinemática con el reloj, no con los fotogramas: cada muelle avanza con la solución exacta del oscilador
  // amortiguado para el tiempo real transcurrido, así que a 60, 120 o 144 Hz recorre la misma curva. Se da por
  // su frecuencia propia (ω, rad/s) y su amortiguamiento (ζ; por debajo de 1 rebota un poco); los valores son
  // los de los muelles que se afinaron a 60 Hz. Las velocidades van en unidades por segundo.
  const SPRINGS = { touch: [36.9, 0.6], pan: [34.2, 0.51], panTilt: [33, 0.56] };
  const springOut = { x: 0, v: 0 };
  function spring(x, v, target, dt, [omega, zeta]) {
    const e = x - target, zw = zeta * omega, decay = Math.exp(-zw * dt);
    const wd = omega * Math.sqrt(1 - zeta * zeta), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
    springOut.x = target + decay * (e * c + (v + zw * e) / wd * s);
    springOut.v = decay * (v * c - (omega * omega * e + zw * v) / wd * s);
    return springOut;
  }
  // Seguimiento de primer orden: `rate` es la fracción del camino que recorría en un fotograma de 60 Hz.
  const follow = (x, target, rate, dt) => target + (x - target) * Math.pow(1 - rate, dt * 60);
  // Segundos desde el fotograma anterior (un tirón cuenta como mucho 0,1 s). El primero tras una pausa dura lo
  // que suelen durar los de esta pantalla: contarlo siempre como 1/60 adelantaba medio fotograma a 120 Hz.
  let frameInterval = 1 / 60;
  function frameDt(last, now) {
    if (!(last > 0)) return frameInterval;
    const dt = clamp((now - last) / 1000, 0, 0.1);
    if (dt > 0.002 && dt < 0.05) frameInterval += (dt - frameInterval) * 0.1;
    return dt;
  }
  // Responsive artwork variants — mirrors RESPONSIVE_WIDTHS in tools/build_immersive_site.py.
  // Every "-view.webp" (1800px, q88) has "-w{N}.webp|avif" siblings; the q88 view is kept for
  // the enlarged fit view. The choice is container size × DPR (≤ 2), cover-aware.
  const RESPONSIVE_WIDTHS = [640, 1024, 1280, 1600, 1800];
  const VIEW_RE = /-view\.webp$/;
  // The format is chosen once, after a probe, and then left alone. An optimistic AVIF
  // that later fails makes the browser download the same picture twice.
  let avifReady = false;
  let avifSettled = true;
  const jsdom = /jsdom/i.test(navigator.userAgent || '');
  if (catalogue.avif && !jsdom) {
    avifSettled = false;
    const probe = new Image();
    let decided = false;
    const finish = ok => {
      if (decided) return;
      decided = true;
      avifReady = !!(ok && probe.naturalWidth);
      avifSettled = true;
    };
    probe.onload = () => finish(true);
    probe.onerror = () => finish(false);
    probe.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKW1kYXQSAAoIGAAGiAhoNCAyExlHh4Yhh5555oAAAJBAyRxhQr4=';
    setTimeout(() => finish(false), 80);
  }
  const AVIF_RE = /-w\d+\.avif$/;
  function avifFallback(img) {
    const src = img?.getAttribute?.('src') || '';
    if (!AVIF_RE.test(src)) return false;
    avifReady = false; img.src = src.replace(/\.avif$/, '.webp'); return true;
  }
  document.addEventListener('error', e => { if (e.target instanceof HTMLImageElement) avifFallback(e.target); }, true);
  // box: CSS px of the element the picture fills; aspect: picture width / height (0 = unknown).
  function artSrc(url, box, aspect = 0, fit = 'cover') {
    if (!url || !VIEW_RE.test(url)) return url;
    const w = box?.width || innerWidth, h = box?.height || innerHeight;
    const drawn = !aspect ? Math.max(w, h) : fit === 'contain' ? Math.min(w, h * aspect) : Math.max(w, h * aspect);
    const mobile = innerWidth < 760;
    const need = drawn * Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2);
    const cap = mobile ? 1024 : RESPONSIVE_WIDTHS[RESPONSIVE_WIDTHS.length - 1];
    const width = RESPONSIVE_WIDTHS.find(c => c >= need * 0.9 && c <= cap) || cap;
    return url.replace(VIEW_RE, `-w${width}.${avifReady ? 'avif' : 'webp'}`);
  }
  function imgAspect(img) {
    const w = Number(img?.getAttribute('width')), h = Number(img?.getAttribute('height'));
    return w > 0 && h > 0 ? w / h : 0;
  }
  // Resolve a "-view" URL for an <img> that fills its parent (object-fit: cover by default).
  // Layout size, not getBoundingClientRect: camera zooms must not inflate the request.
  function fitSrc(url, img, fit = 'cover') {
    const box = img?.parentElement;
    return artSrc(url, box && box.offsetWidth ? { width: box.offsetWidth, height: box.offsetHeight } : null, imgAspect(img), fit);
  }
  // Assign a JS-chosen source. A server srcset would otherwise win over .src.
  function setArtSrc(img, url) {
    if (!img || !url) return;
    if (img.hasAttribute('srcset')) { img.removeAttribute('srcset'); img.removeAttribute('sizes'); }
    if (img.getAttribute('src') !== url) img.src = url;
  }
  function bindExternal(el, href) {
    if (!el) return;
    if (!href) {
      el.hidden = true;
      if (el.tagName === 'A') el.removeAttribute('href');
      return;
    }
    let link = el;
    if (el.tagName !== 'A') {
      link = document.createElement('a');
      link.className = el.className;
      for (const name of el.getAttributeNames()) {
        if (name !== 'hidden') link.setAttribute(name, el.getAttribute(name));
      }
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = el.textContent;
      el.replaceWith(link);
    }
    link.href = href;
    link.hidden = false;
  }
  // Hand an eager, server-srcset <img> over to JS control without re-downloading it.
  function adoptSrcset(img, fallback) {
    if (!img?.hasAttribute('srcset')) return;
    const chosen = img.currentSrc;
    img.removeAttribute('srcset'); img.removeAttribute('sizes');
    if (chosen) img.src = chosen; else if (fallback) img.src = fitSrc(fallback, img);
  }
  const soundscape = window.NAROA_SOUND;
  const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const galleryPage = !!$('[data-gallery]'), motionListeners = new Set();
  const effectsKey = 'naroa-effects';
  let effectsPreference = null;
  try { effectsPreference = localStorage.getItem(effectsKey); } catch {}
  // La galería y Encargos arrancan con efectos y comparten la preferencia del visitante.
  const effectsPage = galleryPage || !!$('[data-commission-horizontal]');
  const reduced = {
    get matches() { return effectsPage ? effectsPreference === 'off' : systemMotion.matches; },
    addEventListener(type, listener) { if (type === 'change') motionListeners.add(listener); }
  };
  function paintEffects() {
    const active = !reduced.matches;
    document.documentElement.classList.toggle('motion-opt-in', effectsPage && active);
    document.documentElement.classList.toggle('motion-explicit', galleryPage && effectsPreference === 'on');
    document.documentElement.classList.toggle('motion-off', galleryPage && !active);
    // El ojo solo se necesita si hay guiño, también al reactivar los efectos.
    const eye = active && $('[data-threshold-wink] img[data-src]');
    if (eye) { eye.src = eye.dataset.src; eye.removeAttribute('data-src'); }
    // Encargos sin efectos: el recorrido horizontal se conserva, en seco (ver .motion-calm en app.css).
    document.documentElement.classList.toggle('motion-calm', effectsPage && !galleryPage && !active);
    $$('[data-effects]').forEach(button => {
      button.setAttribute('aria-pressed', String(active));
      button.textContent = active ? 'Pausar efectos' : 'Activar efectos';
      button.title = active ? 'Mostrar las obras sin movimiento' : 'Activar el viaje de scroll en esta web';
    });
  }
  function motionChanged() {
    paintEffects();
    motionListeners.forEach(listener => listener({ matches: reduced.matches }));
  }
  $$('[data-effects]').forEach(button => button.addEventListener('click', () => {
    effectsPreference = reduced.matches ? 'on' : 'off';
    try { localStorage.setItem(effectsKey, effectsPreference); } catch {}
    motionChanged();
  }));
  systemMotion.addEventListener('change', motionChanged);
  paintEffects();
  // Toma del umbral (§7): cada sesión la cámara encuadra el retrato de otra manera (más cerca del monóculo, a un lado,
  // con el sombrero…), y la lente, el guiño y el asomo se colocan sobre la foto, no sobre la pantalla. La toma vive en
  // sessionStorage y no repite la de la sesión anterior; la 0 es la de siempre, la que pinta el CSS sin script. Si el
  // retrato ya estaba a la vista antes de este script, se queda en ella para no saltar.
  (() => {
    const threshold = $('[data-hero-threshold]'), portrait = threshold && $('.hero-threshold-portrait', threshold);
    if (!threshold || !portrait) return;
    // Medido sobre naroa-monoculo.jpg (2201 × 3468): centro del aro, pupila tras el cristal, ojo que guiña, diámetro del aro.
    const IW = 2201, IH = 3468, LENS = [0.468, 0.391], WINK = [0.605, 0.391], RING = 0.145;
    // [x, y] de la pantalla donde cae la lente y cuánto se acerca la cámara sobre el encuadre que cubre la pantalla.
    const TOMAS = [null, [0.5, 0.45, 1.6], [0.3, 0.41, 1.22], [0.64, 0.38, 1.26], [0.5, 0.56, 1.14], [0.42, 0.33, 1.38]];
    const painted = !document.documentElement.classList.contains('burst-pending')
      && (performance.getEntriesByName?.('first-contentful-paint') || []).length && portrait.complete && portrait.naturalWidth;
    let toma = 0;
    try {
      const kept = sessionStorage.getItem('naroa-toma');
      if (kept !== null && TOMAS[+kept] !== undefined) toma = +kept;
      else if (!painted) {
        const last = localStorage.getItem('naroa-toma-last');
        const options = TOMAS.map((_, i) => i).filter(i => String(i) !== last);
        toma = options[Math.floor(Math.random() * options.length)];
        sessionStorage.setItem('naroa-toma', String(toma));
        localStorage.setItem('naroa-toma-last', String(toma));
      }
    } catch { toma = 0; }
    if (painted && toma) toma = 0;
    threshold.dataset.toma = String(toma);
    const wink = $('.hero-threshold-wink', threshold), imgs = [portrait, wink].filter(Boolean);
    const defaultSizes = portrait.sizes;
    function frame() {
      const W = threshold.clientWidth || innerWidth, H = threshold.clientHeight || innerHeight;
      if (!W || !H) return;
      let dw, dh, left, top;
      if (W < 760) {
        // En vertical estrecho, cubrir recorta el nombre escrito a mano. La foto cabe entera.
        const c = Math.min(W / IW, H / IH);
        dw = IW * c; dh = IH * c; left = (W - dw) / 2;
        const spare = Math.max(0, (H - dh) / 2);
        top = spare - Math.min(64, Math.max(0, spare - 28));
      } else if (toma) {
        const [vx, vy, zoom] = TOMAS[toma], c = Math.max(W / IW, H / IH) * zoom;
        dw = IW * c; dh = IH * c;
        left = Math.min(0, Math.max(W - dw, vx * W - LENS[0] * dw));
        top = Math.min(0, Math.max(H - dh, vy * H - LENS[1] * dh));
      } else {
        // La toma de siempre: object-fit cover con object-position 50% 38% (app.css).
        const c = Math.max(W / IW, H / IH);
        dw = IW * c; dh = IH * c; left = (W - dw) * 0.5; top = (H - dh) * 0.38;
      }
      if (W < 760 || toma) {
        const box = {
          inset: 'auto', left: `${left.toFixed(1)}px`, top: `${top.toFixed(1)}px`,
          width: `${dw.toFixed(1)}px`, height: `${dh.toFixed(1)}px`, maxWidth: 'none', maxHeight: 'none',
          objectFit: 'fill', transform: W < 760 ? 'none' : ''
        };
        for (const img of imgs) Object.assign(img.style, box);
        portrait.sizes = `${Math.ceil(dw)}px`;
      } else if (portrait.style.width) {
        // Al volver de móvil a la toma 0, el retrato y su máscara recuperan juntos la caja del CSS.
        for (const img of imgs) Object.assign(img.style, { inset: '', left: '', top: '', width: '', height: '', maxWidth: '', maxHeight: '', objectFit: '', transform: '' });
        portrait.sizes = defaultSizes;
      }
      const at = ([x, y]) => [(left + x * dw) / W * 100, (top + y * dh) / H * 100];
      // La máscara del guiño se mide sobre la caja de la propia imagen: en la toma 0 es la pantalla; en las demás, la foto entera.
      const [lx, ly] = at(LENS), [wx, wy] = (W < 760 || toma) ? WINK.map(v => v * 100) : at(WINK);
      const set = (k, v) => threshold.style.setProperty(k, v);
      set('--lens-x', `${lx.toFixed(2)}%`); set('--lens-y', `${ly.toFixed(2)}%`);
      set('--wink-x', `${wx.toFixed(2)}%`); set('--wink-y', `${wy.toFixed(2)}%`);
      set('--wink-rx', `${(dw * 0.1225).toFixed(1)}px`); set('--wink-ry', `${(dh * 0.035).toFixed(1)}px`);
      set('--portal-size', `${Math.max(108, dw * RING * 0.61).toFixed(1)}px`);
    }
    frame();
    addEventListener('resize', frame, { passive: true });
  })();
  // Lo que ya se vio no vuelve a entrar (§7): con red o móvil lentos el navegador pinta el umbral antes de que llegue este
  // script, y la llegada de app.css borraba el retrato y lo traía de nuevo desenfocado. Si ya hubo pintura, el umbral se
  // salta el fundido y el encendido del monóculo (.is-seen); si además el retrato estaba cargado, toda la llegada (.is-arrived).
  const seenThreshold = $('[data-hero-threshold]');
  if (seenThreshold && (performance.getEntriesByName?.('first-contentful-paint') || []).length) {
    const seenPortrait = $('.hero-threshold-portrait', seenThreshold);
    seenThreshold.classList.add(seenPortrait?.complete && seenPortrait.naturalWidth ? 'is-arrived' : 'is-seen');
  }
  // Ráfaga de llegada (§7): una vez por sesión, antes del retrato, las fotos de obra salen del punto donde estará el
  // monóculo, aceleran hasta un torrente y se recogen de nuevo en él; entonces el retrato llega como siempre. Las fotos
  // vienen en hojas de miniaturas (catalogue.burst, tools/build_burst_atlas.py). El script en línea de la portada dejó
  // `burst-pending` en <html> para que el umbral no se pintara antes; si la ráfaga no puede empezar, se retira y listo.
  // Es solo imagen: ni sonido ni texto. Cualquier gesto la corta.
  const heroBurst = (() => {
    const root = document.documentElement, threshold = $('[data-hero-threshold]'), spec = catalogue.burst;
    const drop = () => root.classList.remove('burst-pending', 'burst-on');
    if (!root.classList.contains('burst-pending')) return null;
    if (!threshold || !spec?.sheets?.length || reduced.matches || scrollY > 2 || navigator.connection?.saveData
      || typeof createImageBitmap !== 'function' || typeof fetch !== 'function' || typeof AbortController !== 'function') { drop(); return null; }
    root.classList.add('burst-on');
    const canvas = document.createElement('canvas');
    canvas.className = 'hero-burst';
    canvas.setAttribute('aria-hidden', 'true');
    threshold.after(canvas);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) { canvas.remove(); drop(); return null; }
    const small = Math.min(innerWidth, innerHeight) < 760;
    const dpr = Math.min(devicePixelRatio || 1, small ? 1.5 : 2);
    const limited = small || (navigator.deviceMemory || 8) < 4;
    const downloads = new AbortController();
    const gestures = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    const [tw, th] = spec.tile, bitmaps = [], pool = [], queue = [], cards = [];
    const DENSITY = small ? 170 : 250, SPAWN_UNTIL = 2.05, REVEAL_AT = 2.72, LAST = 3.4, STEP = 1 / 120;
    const ease = x => x * x * (3 - 2 * x);
    // Velocidad del viaje, en vidas de tarjeta por segundo: arranque, torrente, frenada y recogida (negativa).
    const speed = t => t < 0.5 ? 0.25 + 1.5 * t
      : t < 2 ? 1 + 2.4 * ease((t - 0.5) / 1.5)
      : t < 2.4 ? 3.4 * (1 - ease((t - 2) / 0.4))
      : -7 * ease(Math.min(1, (t - 2.4) / 0.3));
    const tint = getComputedStyle(threshold).getPropertyValue('--hero-accent').trim(), accent = /^#[0-9a-f]{6}$/i.test(tint) ? tint : '#5fe3f2';
    let W = 0, H = 0, vx = 0, vy = 0, lens = 0, reach = 0, far = 0, started = 0, clock = 0, ended = 0, seen = 0, pace = 16.7, travel = 0, spawned = 0, raf = 0, state = 'wait';
    function measure() {
      W = canvas.clientWidth || innerWidth; H = canvas.clientHeight || innerHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const portal = $('[data-monocle-portal]', threshold)?.getBoundingClientRect();
      vx = portal?.width ? portal.left + portal.width / 2 : W * 0.46;
      vy = portal?.width ? portal.top + portal.height / 2 : H * 0.395;
      lens = portal?.width ? portal.width / 2 : Math.min(W, H) * 0.07;
      reach = Math.hypot(Math.max(vx, W - vx), Math.max(vy, H - vy)) * 1.1;
      // Muchas imágenes pequeñas, nunca un destello a pantalla completa: de cerca una tarjeta ocupa un 5 % de la pantalla.
      far = Math.sqrt(W * H) * 0.0125;
    }
    function shuffle(items) {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
      }
    }
    function next() {
      if (!queue.length) {
        queue.push(...pool);
        shuffle(queue);
      }
      return queue.pop();
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      // Reloj real: el viaje avanza a pasos fijos hasta la hora de este fotograma, así dura lo mismo a 30 que a 120 fps.
      const t = Math.min((now - started) / 1000, clock + 1);
      // Si el equipo no llega a pintar a tiempo, salen menos tarjetas en vez de ir a tirones.
      const gap = seen ? Math.min(120, now - seen) : 16.7;
      pace += (gap - pace) * 0.12;
      seen = now;
      const crowd = DENSITY * clamp(22 / pace, 0.3, 1);
      if (state === 'run') {
        for (; clock < t; clock += STEP) {
          travel += speed(clock) * STEP;
          while (clock < SPAWN_UNTIL && spawned < travel) {
            cards.push({ born: spawned, angle: Math.random() * Math.PI * 2, lane: 0.45 + Math.random() * 0.7, tilt: (Math.random() - 0.5) * 0.5, swirl: 1.5 + Math.random() * 0.5, tile: next() });
            spawned += 1 / crowd;
          }
        }
        while (cards.length && travel - cards[0].born > 1) cards.shift();
        while (cards.length && travel - cards[cards.length - 1].born < 0) cards.pop();
        if (t >= REVEAL_AT || (t > 2.4 && !cards.length)) reveal();
      }
      // Estela: cuanto más deprisa va el viaje, menos se borra el fotograma anterior, y cada tarjeta deja su barrido.
      const rush = state === 'run' ? Math.min(1, Math.abs(speed(t)) / 3.4) : 0.6;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      // Por tiempo y no por fotograma: la estela dura lo mismo (unos 50 ms a toda velocidad) a 30 que a 120 fps.
      const fade = rush < 0.02 ? 1 : 1 - Math.exp(-gap / (47 * rush));
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#0d0e0b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // Las más lejanas (recién nacidas) primero; las que ya llegan a quien mira, encima.
      for (let i = cards.length - 1; i >= 0; i--) {
        const card = cards[i], p = travel - card.born;
        if (p <= 0) continue;
        // Sale despacio del monóculo y se dispara al acercarse: de lejos mide un punto y de cerca, dieciséis veces más.
        const away = reach * card.lane * (0.3 * p + 0.7 * p ** 2.4);
        const w = far * (1 + 15 * p ** 1.8), h = w * th / tw, turn = card.tilt * p;
        const cos = Math.cos(turn) * dpr, sin = Math.sin(turn) * dpr;
        // Remolino: cerca del monóculo giran en torno a él y se enderezan al salir; al recogerse vuelven por la misma espiral.
        const bearing = card.angle + card.swirl * (1 - p) ** 2;
        // Las lejanas van en penumbra y se encienden al acercarse: da fondo al túnel y evita un muro de imágenes.
        ctx.globalAlpha = Math.min(1, 0.15 + p / 0.4, (1 - p) / 0.18);
        ctx.setTransform(cos, sin, -sin, cos, (vx + Math.cos(bearing) * away) * dpr, (vy + Math.sin(bearing) * away) * dpr);
        ctx.drawImage(card.tile.sheet, card.tile.x, card.tile.y, tw, th, -w / 2, -h / 2, w, h);
      }
      // La lente: un punto de luz antes de que salga la primera obra y un aro que se enciende cuando todas vuelven a él,
      // justo donde el monóculo del retrato se enciende después.
      const glow = Math.max(0.55 * (1 - Math.min(1, t / 0.7)), ease(clamp((t - 2.2) / 0.5, 0, 1)));
      if (glow > 0.01) {
        const x = vx * dpr, y = vy * dpr, radius = Math.min(lens * (0.9 + 2.2 * glow), Math.min(W, H) * 0.2) * dpr;
        const halo = ctx.createRadialGradient(x, y, 0, x, y, radius);
        halo.addColorStop(0, accent + 'cc'); halo.addColorStop(0.35, accent + '55'); halo.addColorStop(1, accent + '00');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'lighter';
        // La estela no borra del todo el fotograma anterior: el halo se suma solo en la parte que se borra, o se quemaría en blanco.
        ctx.globalAlpha = glow * 0.75 * fade;
        ctx.fillStyle = halo;
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
        ctx.strokeStyle = accent; ctx.lineWidth = 1.5 * dpr;
        ctx.beginPath(); ctx.arc(x, y, lens * dpr * (0.4 + 0.6 * glow), 0, Math.PI * 2); ctx.stroke();
      }
      if (t > LAST) finish();
    }
    function start() {
      if (state !== 'wait') return;
      state = 'run';
      try { sessionStorage.setItem('naroa-burst', '1'); } catch {}
      measure();
      started = performance.now();
      raf = requestAnimationFrame(frame);
      addEventListener('click', swallow, true);
      addEventListener('resize', measure, { passive: true });
    }
    // El toque que corta la ráfaga enseña el retrato; no cuenta además como «entrar en la galería».
    function swallow(event) {
      // Una entrada o pausa explícita responde incluso mientras se recoge la ráfaga.
      if (event.target.closest?.('[data-enter-gallery],[data-effects],[data-sound],[data-score-volume]')) { reveal(); finish(); return; }
      event.stopPropagation(); event.preventDefault();
    }
    // El retrato entra con su llegada de siempre mientras el lienzo de la ráfaga se funde encima.
    function reveal() {
      if (state === 'done') return;
      const waiting = state === 'wait';
      state = 'done';
      downloads.abort();
      gestures.forEach(type => removeEventListener(type, reveal, true));
      ended = performance.now();
      drop();
      // El retrato se abre desde la lente (iris); donde el navegador no sabe animarlo, el lienzo se funde.
      const iris = !waiting && window.CSS?.registerProperty && CSS.supports?.('mask-image', 'radial-gradient(#000, #0000)');
      if (iris) {
        canvas.style.setProperty('--bx', `${vx}px`);
        canvas.style.setProperty('--by', `${vy}px`);
        canvas.style.setProperty('--iris-end', `${Math.ceil(Math.hypot(Math.max(vx, W - vx), Math.max(vy, H - vy)) + Math.min(W, H) * 0.06)}px`);
      }
      // Por el iris se ve el retrato ya entero: se salta su fundido de entrada y conserva el acercamiento y el enfoque.
      if (iris) threshold.classList.add('is-from-burst');
      canvas.classList.add(iris ? 'is-opening' : 'is-leaving');
      if (waiting) finish(); else setTimeout(finish, iris ? 900 : 520);
    }
    function finish() {
      cancelAnimationFrame(raf);
      removeEventListener('resize', measure);
      removeEventListener('click', swallow, true);
      canvas.remove();
      bitmaps.splice(0).forEach(bitmap => bitmap.close?.());
      pool.length = queue.length = cards.length = 0;
    }
    async function loadSheet(sheet) {
      const response = await fetch(sheet.src, { signal: downloads.signal });
      if (!response.ok) return;
      const bitmap = await createImageBitmap(await response.blob());
      if (state === 'done') { bitmap.close?.(); return; }
      bitmaps.push(bitmap);
      for (let i = 0; i < sheet.count; i++) {
        const tile = { sheet: bitmap, x: (i % spec.cols) * tw, y: Math.floor(i / spec.cols) * th };
        pool.push(tile);
        queue.push(tile);
      }
      // Mezclar solo las pendientes con las nuevas, sin insertar cada tarjeta en mitad de la cola.
      shuffle(queue);
      start();
    }
    async function loadBurst() {
      // Mismo reloj que frame(): ni a la densidad máxima pueden salir más tarjetas.
      let distance = 0;
      for (let t = 0; t < SPAWN_UNTIL; t += STEP) distance += speed(t) * STEP;
      let needed = Math.ceil(distance * DENSITY);
      const [catalog, ...others] = spec.sheets;
      if (!limited) shuffle(others);
      // La primera hoja tiene todo el ancho de banda hasta que arranca la animación.
      for (const sheet of limited ? spec.sheets.slice(0, 2) : [catalog, ...others]) {
        if (downloads.signal.aborted || needed <= 0) break;
        const loading = loadSheet(sheet).catch(() => {});
        if (state === 'wait') {
          await loading;
          if (!pool.length) continue;
        }
        needed -= sheet.count;
      }
      if (state === 'wait') reveal();
    }
    gestures.forEach(type => addEventListener(type, reveal, { passive: true, capture: true }));
    loadBurst();
    // Si la primera hoja no está a tiempo, no se hace esperar a nadie delante de una pantalla negra.
    setTimeout(() => { if (state === 'wait') reveal(); }, 1200);
    // La interfaz no se retira a contemplar hasta que el retrato lleva a la vista lo que cualquier obra.
    return { get active() { return state !== 'done' || performance.now() - ended < 3200; } };
  })();
  // Enable enhancements only after JavaScript has successfully initialized.
  document.documentElement.classList.add('has-motion');
  // Versiones por idioma: /en/… comparte este script. BASE es el prefijo de la versión ('' en español)
  // y LANG su idioma; los enlaces que se construyen aquí lo llevan delante.
  const BASE = document.documentElement.dataset.base || '', LANG = document.documentElement.lang || 'es';
  const legacy = { '#/destacada': '/obra/', '#/about': '/sobre-mi/', '#/trayectoria': '/trayectoria/', '#/blog': '/cuaderno/', '#/contacto': '/contacto/' };
  if (location.pathname === '/' && legacy[location.hash]) { location.replace(legacy[location.hash]); return; }
  let gallery = null;
  function openDialog(selector) {
    const dialog = $(selector);
    if (!dialog || dialog.open) return;
    if (gallery) gallery.pause();
    dialog.showModal();
    // Decorative dialog images (data-dialog-src) are fetched on first open, not with the page.
    $$('img[data-dialog-src]', dialog).forEach(img => { img.src = img.dataset.dialogSrc; img.removeAttribute('data-dialog-src'); });
    if (selector === '#menu-dialog') refreshMenu();
    if (selector === '#index-dialog') obraIndex?.show();
  }
  $$('[data-close-dialog]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  $$('dialog').forEach(d => d.addEventListener('click', e => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  }));

  // Salpicadura táctil de pan de oro en pointerdown (tactilidad física de pincel)
  document.addEventListener('pointerdown', e => {
    // Con «reducir movimiento» la hoja quita la animación (app.css): sin animationend la salpicadura se quedaría fija.
    if (gloveCursor() || e.pointerType === 'touch' || systemMotion.matches && !document.documentElement.classList.contains('motion-opt-in')) return;
    const dab = document.createElement('div');
    dab.className = 'naroa-brush-touch';
    dab.style.left = `${e.clientX}px`;
    dab.style.top = `${e.clientY}px`;
    const size = Math.floor(Math.random() * 8 + 18);
    dab.style.width = `${size}px`;
    dab.style.height = `${size}px`;
    document.body.appendChild(dab);
    dab.addEventListener('animationend', () => dab.remove());
  }, { passive: true });

  // --- Story Remix Engine & Unified Social Sharing ---
  let currentRemixBlob = null;
  let currentRemixFile = null;
  let currentRemixDataUrl = null;
  let currentRemixSlug = null;
  let isGeneratingRemix = false;
  let currentRemixImg = null;
  let remixRun = 0;
  // Encuadres del macro de la Story (centro del recorte, en fracción de la foto). El primero es el de siempre;
  // «Otro detalle de esta obra» recorre el resto con el mismo aumento.
  const STORY_FOCI = [[0.5, 0.44], [0.3, 0.3], [0.7, 0.32], [0.34, 0.66], [0.68, 0.64]];
  let storyFocus = 0;
  const projects = catalogue.projects || [];
  const storyLoopState = {
    backend: 'canvas-capture-mediastream-v1',
    isRecording: false,
    lastRecordedSlug: null,
    framesRendered: 0,
    melodyName: null,
    melodyDay: null,
    notesScheduled: 0,
    mimeType: 'video/webm',
    durationMs: 6000
  };

  function getActiveArtwork() {
    const scene = $('.art-scene.is-current');
    if (scene && scene.dataset.work) {
      return (catalogue.projects || []).find(p => p.slug === scene.dataset.work) || null;
    }
    const match = location.pathname.match(/\/obra\/([^/]+)\//);
    if (match) {
      return (catalogue.projects || []).find(p => p.slug === match[1]) || null;
    }
    // Fuera de la galería y de /obra/<slug>/ no hay obra activa: lo que se comparte es la página.
    return galleryPage ? (catalogue.projects || [])[0] || null : null;
  }

  function loadImageAsync(src, patience = 8000) {
    return new Promise((resolve, reject) => {
      if (!src) return reject(new Error('Empty src'));
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => resolve(null), patience);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); reject(new Error('Failed to load: ' + src)); };
      img.src = src;
      if (img.complete && (img.naturalWidth || img.width)) {
        clearTimeout(timer);
        resolve(img);
      }
    });
  }

  function drawStoryRoundedRect(ctx, x, y, w, h, radius) {
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawStoryZoomedDetail(ctx, img, x, y, w, h, radius = 0, zoom = 2.45, cx = 0.5, cy = 0.44) {
    ctx.save();
    if (radius > 0) {
      drawStoryRoundedRect(ctx, x, y, w, h, radius);
      ctx.clip();
    }
    const nw = img.naturalWidth || img.width || 1;
    const nh = img.naturalHeight || img.height || 1;
    const boxRatio = w / h;
    const cropW = nw / zoom;
    const cropH = cropW / boxRatio;
    let sx = nw * cx - cropW / 2;
    let sy = nh * cy - cropH / 2;
    sx = Math.max(0, Math.min(nw - cropW, sx));
    sy = Math.max(0, Math.min(nh - cropH, sy));
    ctx.drawImage(img, sx, sy, cropW, cropH, x, y, w, h);
    ctx.restore();
  }

  // Silueta recortada a mano, como el papel de un collage: ni rectas ni esquinas de compás.
  // Es determinista (misma semilla, mismo corte) para que no tiemble entre fotogramas del loop.
  function storyCutPath(ctx, x, y, w, h, wobble, seed) {
    let state = seed >>> 0;
    const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
    const pts = [];
    const side = (ax, ay, bx, by) => {
      const length = Math.hypot(bx - ax, by - ay), steps = Math.max(2, Math.round(length / 70));
      const nx = -(by - ay) / length, ny = (bx - ax) / length;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, lean = (rnd() - 0.5) * 2 * wobble;
        pts.push([ax + (bx - ax) * t + nx * lean, ay + (by - ay) * t + ny * lean]);
      }
    };
    const nick = Array.from({ length: 8 }, () => wobble * (1.6 + rnd() * 2.6));
    side(x + nick[0], y, x + w - nick[1], y);
    side(x + w, y + nick[2], x + w, y + h - nick[3]);
    side(x + w - nick[4], y + h, x + nick[5], y + h);
    side(x, y + h - nick[6], x, y + nick[7]);
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const start = mid(pts[pts.length - 1], pts[0]);
    ctx.beginPath();
    ctx.moveTo(start[0], start[1]);
    pts.forEach((point, i) => {
      const next = mid(point, pts[(i + 1) % pts.length]);
      ctx.quadraticCurveTo(point[0], point[1], next[0], next[1]);
    });
    ctx.closePath();
  }

  // La pieza completa, sin recortar, como una copia en papel sujeta a una esquina: se ajusta
  // a la proporción de la obra dentro de (maxW × maxH) y se apoya en (x, bottom).
  function drawStoryMiniature(ctx, img, x, bottom, maxW, maxH, tilt = -2.4) {
    const nw = img.naturalWidth || img.width || 1;
    const nh = img.naturalHeight || img.height || 1;
    const fit = Math.min(maxW / nw, maxH / nh);
    const w = Math.round(nw * fit), h = Math.round(nh * fit), border = 14;
    const cardW = w + border * 2, cardH = h + border * 2, y = bottom - cardH;
    ctx.save();
    ctx.translate(x + cardW / 2, y + cardH / 2);
    ctx.rotate(tilt * Math.PI / 180);
    ctx.translate(-cardW / 2, -cardH / 2);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
    ctx.shadowBlur = 54;
    ctx.shadowOffsetY = 28;
    ctx.fillStyle = '#fffdf4';
    storyCutPath(ctx, 0, 0, cardW, cardH, 5, 7);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    storyCutPath(ctx, border, border, w, h, 3.5, 23);
    ctx.clip();
    ctx.drawImage(img, 0, 0, nw, nh, border, border, w, h);
    ctx.restore();
    return { x, y, w: cardW, h: cardH };
  }

  function wrapStoryText(ctx, text, maxWidth, maxLines) {
    const lines = [];
    let line = '';
    String(text || '').split(/\s+/).filter(Boolean).forEach(word => {
      const probe = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(probe).width > maxWidth) { lines.push(line); line = word; } else line = probe;
    });
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      lines.length = maxLines;
      lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S+$/, '') + '…';
    }
    return lines;
  }

  // Lo que en la web es letra de colegio en rosa (§7f) también lo es en la Story: la misma «Naroa Escolar»,
  // cuyo size-adjust respeta el lienzo. Sus astas y sus lazos suben y bajan más que los de Cormorant,
  // así que las líneas van más separadas (STORY_LEAD) y lo que no cabe a lo ancho encoge. Sobre la foto
  // va en su trazo más firme (400) y con una sombra corta y oscura que perfila el rosa sobre un detalle claro.
  const STORY_HAND = '"Naroa Escolar", "Playwrite ES", cursive', STORY_PINK = '#f7a8c8', STORY_LEAD = 1.2;
  const storyHand = size => `400 ${size}px ${STORY_HAND}`;
  function storyHandInk(ctx) {
    ctx.fillStyle = STORY_PINK;
    ctx.shadowColor = 'rgba(11, 11, 10, 0.85)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 2;
  }
  function fitStoryLine(ctx, text, size, maxWidth) {
    ctx.font = storyHand(size);
    const width = ctx.measureText(text).width;
    if (width > maxWidth) ctx.font = storyHand(Math.floor(size * maxWidth / width));
  }

  // El lienzo usa las tipografías de la web; sin esperarlas, la primera Story saldría en la de reserva.
  async function storyFontsReady() {
    if (!document.fonts?.load) return;
    const wanted = ['500 92px "Caveat"', storyHand(118), '400 28px "DM Sans"', '500 28px "DM Sans"'];
    await Promise.race([
      Promise.all(wanted.map(font => document.fonts.load(font).catch(() => {}))),
      new Promise(resolve => setTimeout(resolve, 1500))
    ]);
  }

  // Story 9:16 «Detail Obsession» (1080×1920). El macro ocupa todo el lienzo y la pieza completa
  // flota en una esquina. Todo el texto vive entre y=250 e y=1670: fuera queda el 14 % que
  // Instagram tapa arriba con su cabecera y abajo con su barra de respuesta.
  function renderStoryFrame(ctx, heroWork, heroImg, panProgress = 0) {
    const W = 1080, H = 1920, margin = 76, base = 1664;
    const paper = '#fffdf4', accent = '#f7d594';
    const spaced = value => { if ('letterSpacing' in ctx) ctx.letterSpacing = value; };
    ctx.fillStyle = '#0b0b0a';
    ctx.fillRect(0, 0, W, H);

    // 1. Macro a sangre: zoom 2,65–2,95 con deriva orbital cuando se graba el loop.
    const p = clamp(Number(panProgress) || 0, 0, 1);
    const zoom = p > 0 ? 2.65 + 0.30 * Math.sin(p * Math.PI) : 2.68;
    if (heroImg) {
      const focus = STORY_FOCI[storyFocus % STORY_FOCI.length];
      const cx = p > 0 ? 0.48 + 0.12 * Math.cos(p * Math.PI * 2) : focus[0];
      const cy = p > 0 ? 0.44 + 0.08 * Math.sin(p * Math.PI * 2) : focus[1];
      drawStoryZoomedDetail(ctx, heroImg, 0, 0, W, H, 0, zoom, cx, cy);
    }

    // 2. Dos velos, solo donde hay texto.
    const veilTop = ctx.createLinearGradient(0, 0, 0, 560);
    veilTop.addColorStop(0, 'rgba(11, 11, 10, 0.66)');
    veilTop.addColorStop(1, 'rgba(11, 11, 10, 0)');
    ctx.fillStyle = veilTop;
    ctx.fillRect(0, 0, W, 560);
    const veilBottom = ctx.createLinearGradient(0, 960, 0, H);
    veilBottom.addColorStop(0, 'rgba(11, 11, 10, 0)');
    veilBottom.addColorStop(0.5, 'rgba(11, 11, 10, 0.72)');
    veilBottom.addColorStop(1, 'rgba(11, 11, 10, 0.94)');
    ctx.fillStyle = veilBottom;
    ctx.fillRect(0, 960, W, H - 960);
    // El texto lleva además una sombra corta: hay obras muy claras justo donde cae la firma.
    const inked = on => { ctx.shadowColor = on ? 'rgba(0, 0, 0, 0.6)' : 'transparent'; ctx.shadowBlur = on ? 22 : 0; ctx.shadowOffsetY = on ? 2 : 0; };
    inked(true);

    // 3. Firma, como en la cabecera de la web, y el aumento real del detalle.
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = paper;
    ctx.font = '500 92px "Caveat", cursive';
    ctx.fillText('Naroa', margin, 322);
    const signature = ctx.measureText('Naroa').width;
    ctx.font = '500 22px "DM Sans", sans-serif';
    spaced('5px');
    ctx.fillText('GUTIÉRREZ GIL', margin + signature + 22, 318);
    ctx.textAlign = 'right';
    ctx.fillText(`DETALLE ×${zoom.toFixed(1).replace('.', ',')}`, W - margin, 318);
    spaced('0px');

    // 4. La pieza completa, en su esquina.
    ctx.textAlign = 'left';
    inked(false);
    const mini = heroImg ? drawStoryMiniature(ctx, heroImg, margin, base, 396, 430) : { x: margin, y: base - 300, w: 0, h: 300 };

    // 5. Ficha junto a la miniatura, apoyada en la misma línea.
    inked(true);
    const column = mini.w ? mini.x + mini.w + 46 : margin;
    const columnWidth = W - margin - column;
    let y = base - 8;
    ctx.fillStyle = 'rgba(255, 253, 244, 0.78)';
    ctx.font = '500 28px "DM Sans", sans-serif';
    ctx.fillText('naroagutierrezgil.com', column, y);
    y -= 62;
    ctx.fillStyle = 'rgba(255, 253, 244, 0.7)';
    ctx.font = '400 28px "DM Sans", sans-serif';
    const support = wrapStoryText(ctx, heroWork.support || heroWork.technique || '', columnWidth, 2);
    support.slice().reverse().forEach(line => { ctx.fillText(line, column, y); y -= 38; });
    if (support.length) y -= 10;
    ctx.fillStyle = accent;
    ctx.font = '500 22px "DM Sans", sans-serif';
    spaced('4px');
    wrapStoryText(ctx, (heroWork.label || heroWork.category || '').toUpperCase(), columnWidth, 2).reverse().forEach(line => { ctx.fillText(line, column, y); y -= 32; });
    spaced('0px');
    if (mini.w) {
      y -= 22;
      storyHandInk(ctx);
      fitStoryLine(ctx, '← la pieza completa', 40, columnWidth);
      ctx.fillText('← la pieza completa', column, y);
    }

    // 6. Título a todo el ancho, sobre la miniatura.
    storyHandInk(ctx);
    const title = heroWork.title || 'Obra';
    let size = 118;
    ctx.font = storyHand(size);
    if (wrapStoryText(ctx, title, W - margin * 2, 9).length > 2) { size = 92; ctx.font = storyHand(size); }
    const titleLines = wrapStoryText(ctx, title, W - margin * 2, 3);
    let titleY = Math.min(mini.y, y - 40) - 72;
    titleLines.slice().reverse().forEach(line => { ctx.fillText(line, margin - 4, titleY); titleY -= size * STORY_LEAD; });
    inked(false);
  }

  // Deja la Story lista en la vista previa, en «Guardar la imagen» y en el archivo que se comparte.
  function publishStory(canvas, heroWork) {
    const dialog = $('#story-remix-dialog');
    const previewImg = dialog && $('[data-story-remix-img]', dialog);
    const downloadBtn = dialog && $('[data-remix-download]', dialog);
    let dataUrl = '';
    try { dataUrl = canvas.toDataURL('image/jpeg', 0.94); } catch {}
    currentRemixDataUrl = dataUrl;
    if (previewImg && dataUrl) previewImg.src = dataUrl;
    if (downloadBtn && dataUrl) {
      downloadBtn.href = dataUrl;
      downloadBtn.download = heroWork.slug === 'mi-visita' ? 'naroa-mi-visita.jpg' : `naroa-detail-obsession-${heroWork.slug}.jpg`;
    }
    return new Promise(resolve => {
      if (!canvas.toBlob) { resolve(); return; }
      canvas.toBlob(blob => {
        currentRemixBlob = blob;
        try {
          currentRemixFile = new File([blob], `naroa-story-${heroWork.slug}.jpg`, { type: 'image/jpeg' });
        } catch {
          currentRemixFile = blob;
        }
        resolve();
      }, 'image/jpeg', 0.94);
    });
  }

  function setRemixStatus(text = '') {
    const status = $('#story-remix-dialog [data-remix-status]');
    if (status) status.textContent = text;
  }

  async function generateStoryRemix(preferredSlug = null, keepFocus = false) {
    const dialog = $('#story-remix-dialog');
    if (!dialog) return null;
    // Cada obra empieza por su encuadre de siempre; solo «Otro detalle» lo mueve.
    if (!keepFocus) storyFocus = 0;
    const spinner = $('[data-story-remix-spinner]', dialog);

    if (spinner) spinner.hidden = false;
    isGeneratingRemix = true;
    const run = ++remixRun;
    setRemixMode('work');

    try {
      // Enfoque DETAIL OBSESSION: Obra protagonista con zoom macro y miniatura completa
      const activeP = getActiveArtwork();
      const targetSlug = preferredSlug || activeP?.slug || null;
      let heroWork = targetSlug ? projects.find(w => w.slug === targetSlug) : null;
      if (!heroWork) {
        heroWork = projects[Math.floor(Math.random() * projects.length)] || projects[0];
      }
      if (!heroWork) throw new Error('No projects available');
      currentRemixSlug = heroWork.slug;
      currentRemixImg = null;
      const titleEl = $('[data-remix-title]', dialog), metaEl = $('[data-remix-meta]', dialog);
      if (titleEl) titleEl.textContent = heroWork.title;
      if (metaEl) metaEl.textContent = [heroWork.label, heroWork.support || heroWork.technique].filter(Boolean).join(' · ');
      setRemixStatus('');

      const photo = heroWork.photos?.[0];
      const src = photo?.src || heroWork.cover || heroWork.thumb;
      const [heroImg] = await Promise.all([loadImageAsync(src).catch(() => null), storyFontsReady()]);
      if (run !== remixRun) return null;

      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      let ctx = null;
      try { ctx = canvas.getContext('2d'); } catch {}
      if (!ctx) return null;

      currentRemixImg = heroImg;
      renderStoryFrame(ctx, heroWork, heroImg, 0);
      await publishStory(canvas, heroWork);

      // Segunda pasada con la fotografía original: a 2,7 aumentos la versión de 1800 px se queda
      // corta y el detalle saldría blando. Se omite con ahorro de datos o conexiones lentas.
      const link = navigator.connection;
      const frugal = !!link && (link.saveData || /(^|-)2g$|^3g$/.test(link.effectiveType || ''));
      if (photo?.original && !frugal && Math.max(photo.width || 0, photo.height || 0) > 1800) {
        loadImageAsync(photo.original, 25000).then(sharp => {
          if (!sharp || run !== remixRun || storyLoopState.isRecording) return null;
          currentRemixImg = sharp;
          renderStoryFrame(ctx, heroWork, sharp, 0);
          return publishStory(canvas, heroWork);
        }).catch(() => {});
      }

      return { dataUrl: currentRemixDataUrl, blob: currentRemixBlob, file: currentRemixFile };
    } catch (err) {
      console.warn('Error generating story detail obsession:', err);
      return null;
    } finally {
      if (run === remixRun) {
        if (spinner) spinner.hidden = true;
        isGeneratingRemix = false;
      }
    }
  }

  // --- El retrato de tu visita ---
  // Cuánto se ha mirado cada obra, medido solo mientras está quieta en pantalla. Vive en memoria:
  // no se guarda ni se envía, y se pierde al cerrar la pestaña. Con ello se compone una Story con
  // los recortes reales de las obras donde más se detuvo la visita.
  const visit = { seconds: Object.create(null), focus: Object.create(null), last: performance.now() };
  const VISIT_MIN_SECONDS = 4, VISIT_MIN_WORKS = 3, VISIT_MAX_WORKS = 4, VISIT_MIN_LENS = 1.5;
  function visitTick() {
    const now = performance.now(), dt = Math.min(1, (now - visit.last) / 1000);
    visit.last = now;
    if (document.hidden || document.querySelector('dialog[open]')) return;
    const scene = $('.art-scene.is-current'), slug = scene?.dataset.work;
    const phase = scene?.closest('[data-gallery]')?.dataset.transition;
    // Cuenta la obra quieta o explorada: ni el cruce entre dos ni el retrato del umbral.
    if (!slug || (phase && phase !== 'hold' && phase !== 'explore' && phase !== 'still')) return;
    if (slug === projects[0]?.slug && window.scrollY < 40) return;
    visit.seconds[slug] = (visit.seconds[slug] || 0) + dt;
    // Con la lupa a la vista, el tiempo se apunta además a la zona de la obra (rejilla de 4×4) que tiene debajo.
    const spot = visit.focus[slug], lens = $('.art-lens');
    if (spot && lens && !lens.hidden) {
      const key = `${Math.min(3, Math.floor(spot.x * 4))}-${Math.min(3, Math.floor(spot.y * 4))}`;
      const cell = spot.cells[key] || (spot.cells[key] = { t: 0, x: 0, y: 0 });
      cell.t += dt; cell.x += spot.x * dt; cell.y += spot.y * dt;
    }
    if (!visit.ready && visitReady()) { visit.ready = true; visitSync(); }
  }
  if (galleryPage) setInterval(visitTick, 500);
  // La lupa dice dónde se miró dentro de la obra: el recorte de la Story se centra en la zona donde
  // más tiempo estuvo, no en el último punto por el que pasó al retirarla.
  function visitFocus(slug, x, y) {
    if (!slug) return;
    const spot = visit.focus[slug] || (visit.focus[slug] = { x: 0.5, y: 0.42, cells: Object.create(null) });
    spot.x = clamp(x, 0, 1); spot.y = clamp(y, 0, 1);
  }
  function visitFocusOf(slug) {
    const spot = visit.focus[slug], cells = Object.values(spot?.cells || {}).sort((a, b) => b.t - a.t);
    const best = cells[0], used = cells.reduce((sum, cell) => sum + cell.t, 0);
    // Un solo muestreo puede sumar hasta un segundo: hacen falta al menos dos para que cuente.
    if (best && best.t >= VISIT_MIN_LENS) return { x: best.x / best.t, y: best.y / best.t };
    // Sin detenerse en ningún sitio: si aun así la usó un rato, vale el último punto; un roce no cuenta.
    return used >= VISIT_MIN_LENS ? { x: spot.x, y: spot.y } : { x: 0.5, y: 0.42 };
  }
  // Las dos entradas de la galería (en «Más» y junto a «Compartir recorrido») aparecen cuando ya hay retrato.
  function visitSync() {
    const ready = visitReady(), finale = $('[data-finale-share]'), atEnd = !!finale && !finale.hidden;
    document.querySelectorAll('[data-visit-portrait]').forEach(el => { el.hidden = !ready || (atEnd && el.hasAttribute('data-visit-more')); });
  }
  function visitLooked() {
    return Object.entries(visit.seconds)
      .filter(entry => entry[1] >= VISIT_MIN_SECONDS)
      .sort((a, b) => b[1] - a[1])
      .map(([slug, seconds]) => ({ work: projects.find(w => w.slug === slug), seconds }))
      .filter(entry => entry.work);
  }
  const visitReady = () => visitLooked().length >= VISIT_MIN_WORKS;
  const visitClock = seconds => { const s = Math.round(seconds), m = Math.floor(s / 60); return m ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`; };

  // Story 9:16 del paseo (1080×1920): una franja por obra, recortada a mano, y tanto más alta
  // cuanto más se miró. Cada franja es un detalle real con la pieza completa prendida al lado.
  // El texto respeta la misma zona segura que la Story de una obra (y=250…1670).
  function renderVisitFrame(ctx, looked, images, summary) {
    const W = 1080, H = 1920, margin = 76, paper = '#fffdf4', accent = '#f7d594';
    const spaced = value => { if ('letterSpacing' in ctx) ctx.letterSpacing = value; };
    const focusOf = i => visitFocusOf(looked[i].work.slug);
    ctx.fillStyle = '#0b0b0a';
    ctx.fillRect(0, 0, W, H);
    // Fondo: la obra más mirada, muy de cerca y en penumbra.
    if (images[0]) {
      drawStoryZoomedDetail(ctx, images[0], 0, 0, W, H, 0, 3.1, focusOf(0).x, focusOf(0).y);
      ctx.fillStyle = 'rgba(11, 11, 10, 0.8)';
      ctx.fillRect(0, 0, W, H);
    }
    const inked = on => { ctx.shadowColor = on ? 'rgba(0, 0, 0, 0.6)' : 'transparent'; ctx.shadowBlur = on ? 22 : 0; ctx.shadowOffsetY = on ? 2 : 0; };
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    inked(true);
    ctx.fillStyle = paper;
    ctx.font = '500 92px "Caveat", cursive';
    ctx.fillText('Naroa', margin, 322);
    const signature = ctx.measureText('Naroa').width;
    ctx.font = '500 22px "DM Sans", sans-serif';
    spaced('5px');
    ctx.fillText('GUTIÉRREZ GIL', margin + signature + 22, 318);
    spaced('0px');
    storyHandInk(ctx);
    fitStoryLine(ctx, 'El retrato de mi visita', 78, W - margin * 2);
    ctx.fillText('El retrato de mi visita', margin - 4, 432);
    inked(false);

    // Reparto del alto: proporcional al tiempo, con un mínimo para que quepa el rótulo.
    const top = 486, bottom = 1528, gap = 18, x = margin - 34, bandW = W - x * 2;
    const room = bottom - top - gap * (looked.length - 1), floor = room * 0.17;
    const total = looked.reduce((sum, entry) => sum + entry.seconds, 0) || 1;
    let heights = looked.map(entry => entry.seconds / total * room);
    for (let pass = 0; pass < 4; pass++) {
      const small = heights.map(h => h <= floor);
      const free = room - floor * small.filter(Boolean).length;
      const rest = heights.reduce((sum, h, i) => sum + (small[i] ? 0 : h), 0) || 1;
      heights = heights.map((h, i) => small[i] ? floor : h / rest * free);
    }
    let y = top;
    looked.forEach((entry, i) => {
      const h = Math.round(heights[i]), img = images[i], focus = focusOf(i), pad = 34;
      // La pieza completa va a la derecha de su franja; su ancho decide cuánto queda para el título.
      const maxH = Math.max(70, Math.min(230, h - 74)), maxW = 200;
      const nw = img ? img.naturalWidth || img.width || 1 : 1, nh = img ? img.naturalHeight || img.height || 1 : 1;
      const cardW = img ? Math.round(nw * Math.min(maxW / nw, maxH / nh)) + 28 : 0;
      const textW = bandW - pad * 2 - (cardW ? cardW + pad : 0) - 16;
      // El título va entero: hasta tres líneas si la franja da para ello y, si aun así no cabe, encoge la letra.
      const title = String(entry.work.title || '').split(/\s+/).filter(Boolean).join(' ');
      let size = Math.round(clamp(h * 0.25, 46, 78)), lines = [];
      for (;;) {
        ctx.font = storyHand(size);
        lines = wrapStoryText(ctx, title, textW, clamp(Math.floor((h - 72) / (size * STORY_LEAD)), 1, 3));
        if (lines.join(' ') === title || size <= 38) break;
        size -= 4;
      }
      const labelY = y + h - 30 - lines.length * size * STORY_LEAD + size * 0.08 - 10;
      const label = `${String(i + 1).padStart(2, '0')} · ${visitClock(entry.seconds)}`.toUpperCase();
      ctx.save();
      storyCutPath(ctx, x, y, bandW, h, 4.5, 11 + i * 17);
      ctx.clip();
      ctx.fillStyle = '#161512';
      ctx.fillRect(x - 8, y - 8, bandW + 16, h + 16);
      if (img) drawStoryZoomedDetail(ctx, img, x - 8, y - 8, bandW + 16, h + 16, 0, 1.75, focus.x, focus.y);
      const veil = ctx.createLinearGradient(0, y + h * 0.3, 0, y + h);
      veil.addColorStop(0, 'rgba(11, 11, 10, 0)');
      veil.addColorStop(1, 'rgba(11, 11, 10, 0.82)');
      ctx.fillStyle = veil;
      ctx.fillRect(x - 8, y, bandW + 16, h + 8);
      // El rótulo cae a veces sobre un detalle claro, donde el velo aún no ha oscurecido:
      // una sombra ovalada solo detrás de él lo deja legible sin apagar la franja.
      ctx.font = '500 22px "DM Sans", sans-serif';
      spaced('4px');
      const labelW = ctx.measureText(label).width, reach = labelW / 2 + 110;
      spaced('0px');
      ctx.translate(x + pad + labelW / 2, labelY - 8);
      ctx.scale(1, 0.34);
      const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
      shade.addColorStop(0, 'rgba(11, 11, 10, 0.74)');
      shade.addColorStop(0.55, 'rgba(11, 11, 10, 0.5)');
      shade.addColorStop(1, 'rgba(11, 11, 10, 0)');
      ctx.fillStyle = shade;
      ctx.fillRect(-reach, -reach, reach * 2, reach * 2);
      ctx.restore();
      if (img) drawStoryMiniature(ctx, img, x + bandW - pad - cardW, y + h - 22, maxW, maxH, i % 2 ? 2.1 : -2.4);
      // Rótulo: lo que duró la mirada y el título, apoyados en el borde inferior.
      inked(true);
      ctx.font = storyHand(size);
      let ty = y + h - 30;
      storyHandInk(ctx);
      lines.slice().reverse().forEach(line => { ctx.fillText(line, x + pad - 3, ty); ty -= size * STORY_LEAD; });
      inked(true);
      ctx.fillStyle = accent;
      ctx.font = '500 22px "DM Sans", sans-serif';
      spaced('4px');
      ctx.fillText(label, x + pad, labelY);
      spaced('0px');
      inked(false);
      y += h + gap;
    });

    inked(true);
    ctx.fillStyle = accent;
    ctx.font = '500 22px "DM Sans", sans-serif';
    spaced('4px');
    ctx.fillText(summary.toUpperCase(), margin, 1598);
    spaced('0px');
    ctx.fillStyle = 'rgba(255, 253, 244, 0.78)';
    ctx.font = '500 28px "DM Sans", sans-serif';
    ctx.fillText('naroagutierrezgil.com', margin, 1656);
    inked(false);
  }

  // El diálogo de Story sirve a las dos: la de una obra y la del paseo.
  let remixHeading = null, remixShuffle = null, remixAlt = null;
  function setRemixMode(mode) {
    const dialog = $('#story-remix-dialog');
    if (!dialog) return;
    const heading = $('#story-remix-heading', dialog), loop = $('[data-remix-video-loop]', dialog), visitBtn = $('[data-remix-visit]', dialog);
    if (heading) {
      if (remixHeading === null) remixHeading = heading.textContent;
      heading.textContent = mode === 'visit' ? 'Modo Story · El retrato de tu visita' : remixHeading;
    }
    if (loop) loop.hidden = mode === 'visit';
    const detail = $('[data-remix-detail]', dialog);
    if (detail) detail.hidden = mode === 'visit';
    if (visitBtn) visitBtn.hidden = mode === 'visit' || !visitReady();
    // Desde el retrato del paseo, el tercer botón no baraja nada: vuelve a la Story de una obra, y lo dice.
    const shuffle = $('[data-remix-shuffle] span', dialog);
    if (shuffle) {
      if (remixShuffle === null) remixShuffle = shuffle.textContent;
      shuffle.textContent = mode === 'visit' ? 'La Story de una sola obra' : remixShuffle;
    }
    // La vista previa se describe según lo que enseña: la del paseo nombra sus obras al terminar de componerse.
    const preview = $('[data-story-remix-img]', dialog);
    if (preview) {
      if (remixAlt === null) remixAlt = preview.alt;
      if (mode !== 'visit') preview.alt = remixAlt;
    }
    dialog.dataset.remixMode = mode;
  }

  async function generateVisitStory() {
    const dialog = $('#story-remix-dialog');
    const all = visitLooked();
    if (!dialog || all.length < VISIT_MIN_WORKS) return null;
    const looked = all.slice(0, VISIT_MAX_WORKS);
    const spinner = $('[data-story-remix-spinner]', dialog);
    if (spinner) spinner.hidden = false;
    isGeneratingRemix = true;
    const run = ++remixRun;
    try {
      setRemixMode('visit');
      currentRemixSlug = null;
      currentRemixImg = null;
      const total = all.reduce((sum, entry) => sum + entry.seconds, 0);
      const summary = `${all.length} obras · ${visitClock(total)} de mirada`;
      const titleEl = $('[data-remix-title]', dialog), metaEl = $('[data-remix-meta]', dialog);
      if (titleEl) titleEl.textContent = 'El retrato de tu visita';
      if (metaEl) metaEl.textContent = summary;
      setRemixStatus('');
      const [images] = await Promise.all([
        Promise.all(looked.map(entry => loadImageAsync(entry.work.photos?.[0]?.src || entry.work.cover || entry.work.thumb).catch(() => null))),
        storyFontsReady()
      ]);
      if (run !== remixRun) return null;
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      let ctx = null;
      try { ctx = canvas.getContext('2d'); } catch {}
      if (!ctx) return null;
      renderVisitFrame(ctx, looked, images, summary);
      await publishStory(canvas, { slug: 'mi-visita' });
      const preview = $('[data-story-remix-img]', dialog), names = looked.map(entry => entry.work.title).join(', ');
      if (preview && run === remixRun) preview.alt = `El retrato de tu visita: ${names}`;
      return { dataUrl: currentRemixDataUrl, blob: currentRemixBlob, file: currentRemixFile, works: looked.map(entry => entry.work.slug) };
    } catch (err) {
      console.warn('Error generating visit story:', err);
      return null;
    } finally {
      if (run === remixRun) {
        if (spinner) spinner.hidden = true;
        isGeneratingRemix = false;
      }
    }
  }
  document.addEventListener('click', e => {
    if (!e.target.closest?.('[data-visit-portrait]')) return;
    openDialog('#story-remix-dialog');
    generateVisitStory();
  });

  async function recordStoryVideoLoop(preferredSlug = null, durationMs = 6000) {
    if (storyLoopState.isRecording) return null;
    const dialog = $('#story-remix-dialog');
    const videoBtn = dialog ? $('[data-remix-video-loop]', dialog) : null;
    const videoLabel = videoBtn ? $('[data-remix-label]', videoBtn) : null;
    const previewImg = dialog ? $('[data-story-remix-img]', dialog) : null;
    const activeP = getActiveArtwork();
    const targetSlug = preferredSlug || currentRemixSlug || activeP?.slug || null;
    let heroWork = targetSlug ? projects.find(w => w.slug === targetSlug) : null;
    if (!heroWork) heroWork = projects[0] || null;
    if (!heroWork) return null;

    storyLoopState.isRecording = true;
    storyLoopState.lastRecordedSlug = heroWork.slug;
    storyLoopState.durationMs = Number(durationMs) || 6000;
    storyLoopState.framesRendered = 0;

    if (videoBtn) {
      videoBtn.classList.add('is-recording');
      videoBtn.disabled = true;
      (videoLabel || videoBtn).textContent = 'Grabando el loop…';
      setRemixStatus('Seis segundos de detalle en movimiento, con música.');
    }

    try {
      const src = heroWork.photos?.[0]?.src || heroWork.cover || heroWork.thumb;
      // Si la Story en pantalla ya tiene su fotografía (quizá la original), el loop usa esa misma.
      const heroImg = (heroWork.slug === currentRemixSlug && currentRemixImg) || await loadImageAsync(src).catch(() => null);
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      let ctx = null;
      try { ctx = canvas.getContext('2d'); } catch {}

      const durSec = Math.max(0.5, storyLoopState.durationMs / 1000);
      // Si el audio no arranca (el navegador lo retiene sin gesto), el loop se graba sin música
      // en vez de dejar el control bloqueado en «Grabando».
      const audioLoop = window.NAROA_SOUND?.createStoryLoopStream
        ? await Promise.race([window.NAROA_SOUND.createStoryLoopStream(durSec), new Promise(resolve => setTimeout(() => resolve(null), 2500))])
        : null;

      if (audioLoop) {
        storyLoopState.melodyName = audioLoop.melodyName || null;
        storyLoopState.melodyDay = audioLoop.melodyDay || null;
        storyLoopState.notesScheduled = Number(audioLoop.notesScheduled) || 0;
      }

      const canCapture = ctx && typeof canvas.captureStream === 'function' && typeof window.MediaRecorder === 'function';
      if (!canCapture) {
        // Entorno headless / JSDOM o sin MediaRecorder: renderizar keyframes orbitales sincrónicamente
        const sampleSteps = 12;
        for (let i = 0; i <= sampleSteps; i++) {
          if (ctx) renderStoryFrame(ctx, heroWork, heroImg, i / sampleSteps);
          storyLoopState.framesRendered++;
        }
        if (audioLoop && typeof audioLoop.stop === 'function') audioLoop.stop();
        return { ...storyLoopState };
      }

      const canvasStream = canvas.captureStream(30);
      const combinedTracks = [...canvasStream.getVideoTracks()];
      if (audioLoop?.stream && typeof audioLoop.stream.getAudioTracks === 'function') {
        combinedTracks.push(...audioLoop.stream.getAudioTracks());
      }
      const combinedStream = new MediaStream(combinedTracks);
      const mimeTypes = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm'
      ];
      let chosenMime = 'video/webm';
      for (const m of mimeTypes) {
        if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)) {
          chosenMime = m;
          break;
        }
      }
      storyLoopState.mimeType = chosenMime;

      const chunks = [];
      const recorder = new MediaRecorder(combinedStream, { mimeType: chosenMime, videoBitsPerSecond: 6500000 });
      recorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const startTs = performance.now();
      let animId = 0;
      const tick = now => {
        const elapsed = now - startTs;
        const p = clamp(elapsed / storyLoopState.durationMs, 0, 1);
        renderStoryFrame(ctx, heroWork, heroImg, p);
        storyLoopState.framesRendered++;
        if (previewImg && storyLoopState.framesRendered % 6 === 0) {
          try { previewImg.src = canvas.toDataURL('image/jpeg', 0.85); } catch {}
        }
        if (elapsed < storyLoopState.durationMs && storyLoopState.isRecording) {
          animId = requestAnimationFrame(tick);
        }
      };

      const recordedBlob = await new Promise(resolve => {
        recorder.onstop = () => {
          cancelAnimationFrame(animId);
          if (audioLoop && typeof audioLoop.stop === 'function') audioLoop.stop();
          const blob = new Blob(chunks, { type: chosenMime });
          resolve(blob);
        };
        recorder.start(200);
        animId = requestAnimationFrame(tick);
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, storyLoopState.durationMs);
      });

      const ext = chosenMime.includes('mp4') ? 'mp4' : 'webm';
      const url = URL.createObjectURL(recordedBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `naroa-vinyl-loop-${heroWork.slug}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      setRemixStatus('Loop guardado en tus descargas.');

      return { ...storyLoopState, blob: recordedBlob };
    } catch (err) {
      console.warn('Error recording story video loop:', err);
      return null;
    } finally {
      storyLoopState.isRecording = false;
      if (videoBtn) {
        videoBtn.classList.remove('is-recording');
        videoBtn.disabled = false;
        (videoLabel || videoBtn).textContent = 'Grabar un loop de 6 s con música';
      }
      // La vista previa vuelve a la imagen fija que se comparte.
      if (previewImg && currentRemixDataUrl && heroWork.slug === currentRemixSlug) previewImg.src = currentRemixDataUrl;
    }
  }

  window.NAROA_STORY_LOOP = {
    record: recordStoryVideoLoop,
    getState: () => ({ ...storyLoopState })
  };

  // Lo que enseña la Story: la obra, o la portada si es el retrato de la visita.
  const storyShareWork = () => projects.find(w => w.slug === currentRemixSlug) || null;
  const storyShareLink = () => {
    const w = storyShareWork();
    return w ? `${location.origin}${BASE}/obra/${w.slug}/` : `${location.origin}${BASE}/`;
  };

  async function shareStoryToInstagram() {
    const dialog = $('#story-remix-dialog');
    if (!currentRemixFile && !currentRemixDataUrl) {
      // Se regenera la misma obra que ya estaba en curso, no otra al azar.
      await generateStoryRemix(currentRemixSlug);
    }
    // Con la imagen van el título limpio de la obra y su enlace directo (§6.2): Instagram los ignora,
    // pero WhatsApp o Mensajes los ponen de pie de foto.
    const title = storyShareWork()?.title || 'Naroa Gutiérrez Gil';
    const text = `${title} · ${storyShareLink()}`;

    if (currentRemixFile && navigator.canShare && navigator.canShare({ files: [currentRemixFile] })) {
      try {
        await navigator.share({
          files: [currentRemixFile],
          title,
          text
        });
        return;
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.warn('Share file failed:', err);
        } else {
          return;
        }
      }
    }

    const downloadBtn = $('[data-remix-download]', dialog);
    if (downloadBtn) downloadBtn.click();

    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if (isMobile) {
      // La imagen ya está guardada: se abre la cámara de Instagram y la visita se queda donde estaba.
      setRemixStatus('Imagen guardada. Súbela a tus Stories y menciona a @naroa_art.');
      window.location.href = 'instagram://camera';
    } else {
      window.open('https://www.instagram.com/naroa_art/', '_blank');
      setRemixStatus('Imagen guardada. Súbela a tus Stories y menciona a @naroa_art.');
    }
  }

  // Unified global handler for social sharing & Instagram Story Remix
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-share-network]');
    if (!btn) return;
    e.preventDefault();
    const network = btn.dataset.shareNetwork;
    const p = getActiveArtwork();
    const customUrl = btn.dataset.shareUrl;
    const customTitle = btn.dataset.shareTitle;
    // Con una obra en pantalla se comparte esa obra (el botón de la ficha nace con la URL de la obra
    // inicial y no se reescribe al cambiar de escena). Sin obra, la página; y desde la 404, la portada.
    const lost = document.body.classList.contains('page-404');
    const shareOrigin = customUrl ? new URL(customUrl, location.href).origin : location.origin;
    const url = p ? `${shareOrigin}${BASE}/obra/${p.slug}/` : (customUrl || location.origin + (lost ? '/' : location.pathname));
    // Una obra se comparte con su título limpio; una página conserva el nombre de la artista
    // (un «Sobre mí» a secas, publicado por quien visita, se leería como suyo).
    const rawTitle = p ? p.title : (customTitle || (lost ? 'Naroa Gutiérrez Gil' : $('meta[property="og:title"]')?.content || document.title));
    const title = (p || customTitle) ? rawTitle.replace(/\s*·\s*Naroa Gutiérrez Gil.*$/i, '').trim() : rawTitle.trim();
    const text = title;
    const encodedUrl = encodeURIComponent(url);
    const encodedText = encodeURIComponent(text);

    if (network === 'facebook') {
      window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}`, '_blank', 'noopener,noreferrer,width=640,height=560');
    } else if (network === 'x') {
      window.open(`https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedText}`, '_blank', 'noopener,noreferrer,width=640,height=560');
    } else if (network === 'instagram') {
      openDialog('#story-remix-dialog');
      // En la página de la artista la Story nace de su autorretrato, no de una obra al azar.
      generateStoryRemix(p?.slug || ($('[data-eye-portrait]') ? 'rara-avis' : null));
    } else if (network === 'tiktok') {
      if (navigator.share) {
        navigator.share({ title, text, url }).catch(() => {});
      } else if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(() => {
          window.alert('¡Enlace copiado al portapapeles listo para compartir en TikTok!');
        });
      }
    }
  });

  const remixDialog = $('#story-remix-dialog');
  if (remixDialog) {
    const shuffleBtn = $('[data-remix-shuffle]', remixDialog);
    const shareBtn = $('[data-remix-share]', remixDialog);
    const videoLoopBtn = $('[data-remix-video-loop]', remixDialog);
    if (shuffleBtn) {
      shuffleBtn.addEventListener('click', () => {
        if (isGeneratingRemix || storyLoopState.isRecording) return;
        // Otra de verdad: en la galería, «null» volvía a elegir la obra que está en pantalla.
        const others = projects.filter(w => w.slug !== currentRemixSlug);
        generateStoryRemix((others[Math.floor(Math.random() * others.length)] || projects[0])?.slug || null);
      });
    }
    if (shareBtn) {
      shareBtn.addEventListener('click', () => {
        shareStoryToInstagram();
      });
    }
    if (videoLoopBtn) {
      videoLoopBtn.addEventListener('click', () => {
        recordStoryVideoLoop(currentRemixSlug || null, 6000);
      });
    }
    // Otro encuadre de la misma obra: quien comparte elige qué trozo de la pieza enseña.
    $('[data-remix-detail]', remixDialog)?.addEventListener('click', () => {
      if (isGeneratingRemix || storyLoopState.isRecording || !currentRemixSlug) return;
      storyFocus = (storyFocus + 1) % STORY_FOCI.length;
      generateStoryRemix(currentRemixSlug, true);
    });
    // Una Story no lleva enlace propio: se copia el de la obra, solo cuando lo piden, para el sticker de enlace.
    const linkBtn = $('[data-remix-link]', remixDialog);
    linkBtn?.addEventListener('click', async () => {
      if (await copyText(storyShareLink())) setRemixStatus(linkBtn.dataset.say || '');
    });
    $('[data-remix-visit]', remixDialog)?.addEventListener('click', () => {
      // No espera a que termine la Story de la obra: en un móvil lento tarda segundos y el toque se perdía.
      // Esa composición se descarta sola al empezar esta (remixRun).
      if (storyLoopState.isRecording) return;
      generateVisitStory();
    });
  }
  const menu = $('#menu-dialog'), menuLinks = $$('[data-menu-item]', menu), menuImages = $$('[data-menu-image]', menu);
  const menuPicture = $('[data-menu-picture]', menu), menuReel = $('[data-menu-reel]', menu);
  const menuQuote = $('[data-menu-quote]', menu), menuMeta = $('[data-menu-preview-meta]', menu), menuLoupe = $('[data-menu-loupe]', menu);
  const menuAiNote = $('.menu-ai-note', menu);
  const menuOpenWorkBtn = $('[data-menu-open-work]', menu);
  const menuSoundCreditsBtn = $('[data-menu-sound-credits]', menu), menuSoundDrawer = $('[data-menu-sound-drawer]', menu), menuMelodyToday = $('[data-menu-melody-today]', menu);
  const menuButtons = $$('[data-open-menu]');
  let menuRequest = 0, menuImageIndex = -1, reelTimer = 0, activeReel = null, activeReelIndex = 0, activeReelLabel = '', activeMenuLink = null, activePreviewHref = BASE + '/obra/';
  function setPreviewHref(href) {
    activePreviewHref = href || activeMenuLink?.getAttribute('href') || BASE + '/obra/';
    if (menuPicture) menuPicture.dataset.previewHref = activePreviewHref;
    if (menuOpenWorkBtn) menuOpenWorkBtn.setAttribute('href', activePreviewHref);
  }
  function clearReelTimer() {
    if (reelTimer) { clearTimeout(reelTimer); reelTimer = 0; }
  }
  function currentMenuLink() {
    const path = location.pathname;
    // Una sección también es la actual en sus rutas hijas (Vaivenes dentro de Obras, Trayectoria dentro de Naroa).
    return path === BASE + '/' ? menuLinks[0] : menuLinks.find(link => path.startsWith(new URL(link.href).pathname) || (link.dataset.menuAlso && path.startsWith(link.dataset.menuAlso)));
  }
  function labelMenu(title, label, quoteText, metaText, href) {
    $('[data-menu-preview-title]', menu).textContent = title;
    $('[data-menu-preview-label]', menu).textContent = label;
    if (menuQuote && quoteText) menuQuote.textContent = quoteText;
    if (menuMeta && metaText) menuMeta.textContent = metaText;
    if (href) {
      setPreviewHref(href);
      const portrait = href.endsWith('/sobre-mi/') || href.endsWith('/contacto/');
      if (menuPicture) menuPicture.dataset.portraitMode = String(portrait);
      // El aviso de IA del guiño (§7) llega con el retrato y su rótulo, no antes: con red lenta asomaba junto a «Obras».
      if (menuAiNote) menuAiNote.hidden = !portrait;
    }
  }
  async function showMenuFrame(source, title, label, quoteText, metaText, href) {
    if (!source || !menu.open) return;
    if (menuLoupe) menuLoupe.style.backgroundImage = `url("${source}")`;
    const request = ++menuRequest;
    if (menuImages.some(image => image.classList.contains('is-visible') && image.getAttribute('src') === source)) {
      labelMenu(title, label, quoteText, metaText, href);
      return;
    }
    const picture = new Image(); picture.src = source;
    try {
      if (picture.decode) await picture.decode();
      else if (!picture.complete) await new Promise((resolve, reject) => { picture.onload = resolve; picture.onerror = reject; });
    } catch { return; }
    if (request !== menuRequest || !menu.open) return;
    menuImageIndex = (menuImageIndex + 1) % menuImages.length;
    const image = menuImages[menuImageIndex];
    image.src = source; image.alt = title;
    menuImages.forEach(item => item.classList.toggle('is-visible', item === image));
    labelMenu(title, label, quoteText, metaText, href);
  }
  function syncReelButtons() {
    if (!menuReel) return;
    $$('[data-reel-index]', menuReel).forEach((btn, idx) => btn.classList.toggle('is-active', idx === activeReelIndex));
  }
  function scheduleReelStep() {
    clearReelTimer();
    if (!menu.open || !activeReel || activeReel.length < 2) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches && !document.documentElement.classList.contains('motion-opt-in')) return;
    reelTimer = setTimeout(() => {
      if (!menu.open || !activeReel) return;
      activeReelIndex = (activeReelIndex + 1) % activeReel.length;
      const frame = activeReel[activeReelIndex];
      syncReelButtons();
      showMenuFrame(frame.src, frame.title, activeReelLabel, null, frame.meta, frame.href);
      scheduleReelStep();
    }, 1800);
  }
  function renderReel(link) {
    clearReelTimer();
    if (!menuReel) return;
    const raw = link.dataset.previewReel;
    if (!raw) {
      activeReel = null;
      menuReel.hidden = true;
      menuReel.replaceChildren();
      return;
    }
    try { activeReel = JSON.parse(raw); } catch { activeReel = null; }
    if (!activeReel || !activeReel.length) {
      menuReel.hidden = true;
      menuReel.replaceChildren();
      return;
    }
    activeReelIndex = 0;
    activeReelLabel = link.dataset.previewLabel;
    menuReel.hidden = false;
    menuReel.replaceChildren(...activeReel.map((frame, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-reel-frame' + (idx === 0 ? ' is-active' : '');
      btn.dataset.reelIndex = String(idx);
      btn.dataset.reelTitle = frame.title;
      if (frame.href) btn.dataset.reelHref = frame.href;
      btn.tabIndex = -1;
      btn.setAttribute('aria-label', frame.title);
      btn.style.backgroundImage = `url("${frame.src}")`;
      const selectFrame = e => {
        e.stopPropagation();
        activeReelIndex = idx;
        syncReelButtons();
        showMenuFrame(frame.src, frame.title, activeReelLabel, null, frame.meta, frame.href);
        scheduleReelStep();
      };
      btn.addEventListener('pointerenter', selectFrame);
      btn.addEventListener('click', selectFrame);
      btn.addEventListener('dblclick', e => {
        e.stopPropagation();
        if (frame.href) location.href = frame.href;
      });
      return btn;
    }));
    scheduleReelStep();
  }
  async function previewMenu(link, playSound = false) {
    if (!link || !menu.open) return;
    activeMenuLink = link;
    const href = link.getAttribute('href') || BASE + '/obra/';
    setPreviewHref(href);
    if (link.dataset.previewGlow) {
      menu.style.setProperty('--menu-glow', link.dataset.previewGlow);
    }
    const isWink = link.dataset.previewWink === 'true';
    // El modo retrato (y con él el guiño y su aviso de IA) llega con la imagen, en labelMenu: nunca sobre la obra anterior.
    if (menuPicture) menuPicture.classList.toggle('is-winking', isWink);
    if (playSound) {
      window.NAROA_SOUND?.menuNote?.(Number(link.dataset.menuIndex) || 0);
      if (isWink) window.NAROA_SOUND?.portraitWink?.();
    }
    renderReel(link);
    await showMenuFrame(link.dataset.previewSrc, link.dataset.previewTitle, link.dataset.previewLabel, link.dataset.previewQuote, link.dataset.previewMeta, href);
  }
  function updateMenuLiveTelemetry() {
    const obrasLink = menuLinks[0];
    if (!obrasLink) return;
    const detailEl = $('[data-menu-item-detail]', obrasLink) || $('small', obrasLink);
    if (!detailEl) return;
    const activeP = getActiveArtwork();
    const idx = activeP ? projects.findIndex(p => p.slug === activeP.slug) : -1;
    if (galleryPage && idx >= 0 && (idx > 0 || window.scrollY > 40)) {
      detailEl.textContent = `${projects.length} retratos · En #${String(idx + 1).padStart(2, '0')} «${activeP.title}»`;
    } else {
      detailEl.textContent = `${projects.length} retratos · Un viaje`;
    }
    if (menuMelodyToday) {
      const info = window.NAROA_SOUND?.getActiveMelodyInfo?.();
      if (info && info.name) {
        menuMelodyToday.textContent = `${info.day || 'Hoy'} · «${info.name}»`;
      } else {
        menuMelodyToday.textContent = 'Banda sonora del mes';
      }
    }
  }
  // La navegación visible dice en qué página se está (el menú lo marca aparte, en su diálogo).
  $$('.site-nav nav>a').forEach(link => { if (link.getAttribute('href') === location.pathname) link.setAttribute('aria-current', 'page'); });
  function refreshMenu() {
    const current = currentMenuLink();
    menuLinks.forEach(link => { if (link === current) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current'); });
    menuButtons.forEach(button => button.setAttribute('aria-expanded', 'true'));
    updateMenuLiveTelemetry();
    previewMenu(current || menuLinks[0], false);
  }
  menuLinks.forEach(link => {
    link.addEventListener('pointerenter', () => previewMenu(link, true));
    link.addEventListener('focus', () => previewMenu(link, false));
  });
  if (menuPicture) {
    menuPicture.addEventListener('click', e => {
      if (e.target.closest('[data-menu-reel]')) return;
      if (activePreviewHref) location.href = activePreviewHref;
    });
    menuPicture.addEventListener('pointermove', e => {
      const r = menuPicture.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
      const y = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
      menuPicture.style.setProperty('--loupe-x', `${x.toFixed(1)}%`);
      menuPicture.style.setProperty('--loupe-y', `${y.toFixed(1)}%`);
      menuPicture.classList.add('is-loupe-active');
      if (menuPicture.dataset.portraitMode === 'true') menuPicture.classList.add('is-winking');
    });
    menuPicture.addEventListener('pointerleave', () => {
      menuPicture.classList.remove('is-loupe-active');
      if (activeMenuLink?.dataset.previewWink !== 'true') menuPicture.classList.remove('is-winking');
    });
  }
  if (menuSoundCreditsBtn && menuSoundDrawer) {
    menuSoundCreditsBtn.addEventListener('click', e => {
      e.preventDefault();
      const isOpen = !menuSoundDrawer.hidden;
      menuSoundDrawer.hidden = isOpen;
      menuSoundCreditsBtn.setAttribute('aria-expanded', String(!isOpen));
      if (!isOpen) $('[data-score-volume] input:not(:disabled)', menuSoundDrawer)?.focus();
    });
    $('[data-close-sound-drawer]', menuSoundDrawer)?.addEventListener('click', () => {
      menuSoundDrawer.hidden = true;
      menuSoundCreditsBtn.setAttribute('aria-expanded', 'false');
      menuSoundCreditsBtn.focus();
    });
  }
  $('[data-menu-open-index]', menu)?.addEventListener('click', () => {
    menu.close();
    openDialog('#index-dialog');
  });
  menu.addEventListener('keydown', e => {
    if (!menu.open || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('[data-score-volume]')) return;
    if (e.key >= '1' && e.key <= String(menuLinks.length)) {
      const idx = Number(e.key) - 1;
      const target = menuLinks[idx];
      if (target) {
        e.preventDefault();
        target.classList.add('is-key-flash');
        setTimeout(() => target.classList.remove('is-key-flash'), 260);
        target.focus();
        previewMenu(target, true);
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const currentIdx = Math.max(0, menuLinks.indexOf(activeMenuLink || currentMenuLink() || menuLinks[0]));
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = menuLinks[(currentIdx + step + menuLinks.length) % menuLinks.length];
      if (next) {
        next.focus();
        previewMenu(next, true);
      }
    } else if (e.key === '/' || e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      menu.close();
      openDialog('#index-dialog');
    }
  });
  menu.addEventListener('close', () => {
    clearReelTimer();
    activeReel = null;
    if (menuPicture) menuPicture.classList.remove('is-loupe-active', 'is-winking');
    if (menuSoundDrawer) menuSoundDrawer.hidden = true;
    if (menuSoundCreditsBtn) menuSoundCreditsBtn.setAttribute('aria-expanded', 'false');
    window.NAROA_SOUND?.resolveCadence?.();
    menuRequest++;
    menuButtons.forEach(button => button.setAttribute('aria-expanded', 'false'));
  });
  menuButtons.forEach(button => button.addEventListener('click', () => openDialog('#menu-dialog')));
  $$('[data-open-index]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); openDialog('#index-dialog'); }));
  const indexDialogEl = $('#index-dialog');
  // ── Índice de obra (§15 de AGENTS.md) ─────────────────────────────────────────────────────────────────
  // Cuatro maneras de ver las obras: un rostro hecho con trozos de obras distintas, la pared de miradas,
  // la hoja de contactos y esa misma hoja barajada. Los datos de cada obra viajan en su enlace (.ix-w)
  // y los textos, en el HTML ya traducido (§9): aquí no hay ninguna frase.
  const obraIndex = (dialog => {
    if (!dialog) return null;
    const wall = $('[data-ix-wall]', dialog), stage = $('[data-ix-stage]', dialog), list = $('[data-ix-list]', dialog), dealLine = $('[data-ix-deal-line]', dialog);
    const plate = $('[data-ix-plate]', dialog), plateTitle = $('[data-ix-plate-title]', dialog), plateMeta = $('[data-ix-plate-meta]', dialog), plateOpen = $('[data-ix-plate-open]', dialog);
    const obra = $('[data-ix-obra]', dialog), veil = $('.ix-veil', obra), big = obra.appendChild(Object.assign(document.createElement('img'), { alt: '', decoding: 'async' }));
    const viewButtons = $$('[data-ix-view]', dialog), capas = $$('.ix-capa', dialog);
    const nums = s => s.split(',').map(Number);
    const safe = s => s.replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
    const still = () => systemMotion.matches && !document.documentElement.classList.contains('motion-opt-in');
    const works = $$('.ix-w', list).map((a, i) => {
      const d = a.dataset;
      a.dataset.i = i;
      return {
        i, a, slug: d.work, ar: +d.ar, thumb: d.thumb, tile: d.tile, cover: d.cover, nat: nums(d.nat), box: nums(d.box),
        ey: parseFloat(a.style.getPropertyValue('--ey')) || .5, face: d.face || '', coef: d.coef ? nums(d.coef) : null, fit: +d.fit || 0,
        title: $('strong', a).textContent, meta: $$('em span', a).map(s => s.textContent).filter(Boolean).join(' · ')
      };
    });
    // Trozos del rostro: los corta el build (data-ix-tiles) sobre una cara común; aquí pasan a % de su caja,
    // con una rendija de papel entre ellos.
    const tiles = JSON.parse(dialog.dataset.ixTiles || '[]'), [X0, X1, Y0, Y1] = nums(dialog.dataset.ixBox || '0,1,0,1'), DPX = +dialog.dataset.ixDpx || 1;
    const cuts = tiles.map(t => {
      const pts = t.p.map(([x, y]) => [(x - X0) / (X1 - X0) * 100, (y - Y0) / (Y1 - Y0) * 100]);
      const cx = pts.reduce((s, p) => s + p[0], 0) / 4, cy = pts.reduce((s, p) => s + p[1], 0) / 4;
      const inset = pts.map(([x, y]) => { const d = Math.hypot(x - cx, y - cy) || 1; return (x - (x - cx) / d * .34).toFixed(3) + '% ' + (y - (y - cy) / d * .24).toFixed(3) + '%'; });
      return { clip: 'polygon(' + inset.join(', ') + ')', cx, cy };
    });
    const cands = tiles.map((t, k) => works.filter(w => w.face && (w.fit >> k & 1)).map(w => w.i));
    const seen = new Map();
    let view = 'rostro', picked = null, opened = null, lastPointer = 'mouse', shuffled = works, ready = false, loop = 0, faces = [];

    const pickLeast = pool => {          // de las candidatas, una de las que menos han salido
      const least = Math.min(...pool.map(i => seen.get(i) || 0));
      const few = pool.filter(i => (seen.get(i) || 0) === least), i = few[Math.floor(Math.random() * few.length)];
      seen.set(i, (seen.get(i) || 0) + 1);
      return i;
    };
    function compose(n) {                // n rostros sin repetir obra
      const taken = new Set(), order = tiles.map((t, k) => k).sort((a, b) => cands[a].length - cands[b].length);
      return Array.from({ length: n }, () => order.filter(k => cands[k].length).map(k => {
        const free = cands[k].filter(i => !taken.has(i)), i = pickLeast(free.length ? free : cands[k]);
        taken.add(i);
        return [k, i];
      }).sort((a, b) => a[0] - b[0]));
    }
    // Cada trozo queda puesto «a mano»: un giro y un desplazamiento mínimos, siempre los mismos para su sitio y su rostro.
    const hand = (f, k, n) => { const v = Math.sin((f * 17 + k * 7 + n * 13 + 1) * 12.9898) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
    const DEPTH = { 'ojo-izq': 14, 'ojo-der': 14, nariz: 10, boca: 9, entrecejo: 8, mejilla: 5, frente: 4, menton: 4, sien: 3 };
    const pieceHTML = ([k, i], fresh, delay, f) => `<a class="ix-p${fresh ? ' is-new' : ''}" href="${works[i].a.getAttribute('href')}" data-i="${i}" data-k="${k}" data-depth="${DEPTH[tiles[k].k] || 4}" aria-label="${safe(works[i].title)}" style="clip-path:${cuts[k].clip};--ox:${cuts[k].cx.toFixed(1)}%;--oy:${cuts[k].cy.toFixed(1)}%;--d:${delay};--jr:${(hand(f, k, 1) * .9).toFixed(2)}deg;--jx:${(hand(f, k, 2) * 2.2).toFixed(1)}px;--jy:${(hand(f, k, 3) * 2.2).toFixed(1)}px"><img src="${works[i].face}" alt="" decoding="async"></a>`;
    const facesHTML = fresh => faces.map((face, f) => `<div class="ix-face">${face.map((p, n) => pieceHTML(p, fresh, f * 5 + n, f)).join('')}</div>`).join('');
    const tileHTML = (w, width, height) => `<a class="ix-t" href="${w.a.getAttribute('href')}" data-i="${w.i}" aria-label="${safe(w.title)}" style="width:${width.toFixed(1)}px;height:${height.toFixed(1)}px"><img src="${w.thumb}" srcset="${w.thumb} 480w, ${w.tile} 960w" sizes="${Math.ceil(width)}px" alt="" loading="lazy" decoding="async"></a>`;
    function rows(items, width, target, gap) {      // filas justificadas: cada obra entera, a la misma altura que sus vecinas
      const out = [];
      let row = [], sum = 0;
      for (const w of items) {
        row.push(w); sum += w.ar;
        if (sum * target + gap * (row.length - 1) >= width) { out.push([row, (width - gap * (row.length - 1)) / sum]); row = []; sum = 0; }
      }
      if (row.length) out.push([row, Math.min(target * 1.12, (width - gap * (row.length - 1)) / sum)]);
      return out.map(([r, h]) => `<div class="ix-row" style="--gap:${gap}px">${r.map(w => tileHTML(w, h * w.ar, h)).join('')}</div>`).join('');
    }
    const facesFor = width => width >= 900 ? 3 : width >= 560 ? 2 : 1;
    function render(fresh) {
      scheduleDrift();
      const width = wall.clientWidth || 340, phone = width < 560;
      dialog.dataset.ixView = view;
      viewButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ixView === view)));
      dealLine.hidden = view !== 'rostro'; list.hidden = view !== 'mirada'; stage.hidden = view === 'mirada';
      if (view === 'rostro') {
        const n = facesFor(width);
        if (fresh || faces.length !== n) faces = compose(n);
        stage.innerHTML = `<div class="ix-faces" style="--n:${n}">${facesHTML(fresh)}</div>`;
      } else if (view === 'mirada') {
        stage.innerHTML = '';
        list.style.setProperty('--cols', width >= 1100 ? 5 : width >= 800 ? 4 : width >= 560 ? 3 : 2);
      } else stage.innerHTML = rows(view === 'azar' ? shuffled : works, width, phone ? 92 : 172, phone ? 5 : 8);
    }
    function setView(next) {
      if (!viewButtons.some(b => b.dataset.ixView === next)) return view;
      const again = next === view;
      if (again && next !== 'azar') return view;
      view = next;
      if (view === 'azar') shuffled = works.map(w => [Math.random(), w]).sort((a, b) => a[0] - b[0]).map(p => p[1]);   // cada toque vuelve a barajar
      pick(null); label(null); render(false);
      dialog.scrollTop = Math.min(dialog.scrollTop, wall.offsetTop);
      return view;
    }
    const tileOf = i => i == null ? null : view === 'mirada' ? works[i].a : $(`[data-i="${i}"]`, stage);
    function label(i, link) {            // la cartela: título y soporte; con enlace cuando la obra está elegida
      if (i == null) { plate.classList.remove('is-on', 'is-link'); return; }
      const w = works[i];
      plateTitle.textContent = w.title; plateMeta.textContent = w.meta;
      plateOpen.hidden = !link; plateOpen.setAttribute('href', w.a.getAttribute('href'));
      plate.hidden = false; plate.classList.add('is-on'); plate.classList.toggle('is-link', Boolean(link));
    }
    function pick(i) {
      $$('.is-on', wall).forEach(el => el.classList.remove('is-on'));
      picked = i;
      tileOf(i)?.classList.add('is-on');
    }
    const decoded = src => { const im = new Image(); im.src = src; return im.decode ? im.decode().then(() => im, () => im) : Promise.resolve(im); };
    async function deal() {              // barajar: otras obras para cada trozo
      const n = faces.length || 1;
      faces = compose(n);
      await Promise.race([Promise.all(faces.flat().map(([, i]) => decoded(works[i].face))), new Promise(r => setTimeout(r, 2500))]);
      if (view !== 'rostro') return;
      pick(null); label(null);
      stage.innerHTML = `<div class="ix-faces" style="--n:${n}">${facesHTML(true)}</div>`;
    }
    // Intercambiar un trozo: el mismo sitio de la cara, tomado de otra obra que no esté ya en pantalla.
    // El trozo queda elegido y la cartela, fija, deja abrir la obra de la que sale.
    const relay = new WeakMap();
    function prepare(a) {              // al acercarse a un trozo se elige ya su relevo y se va descodificando
      if (relay.has(a)) return relay.get(a);
      const pieces = $$('.ix-p', stage), busy = new Set(pieces.map(p => +p.dataset.i));
      pieces.forEach(p => { if (relay.has(p)) busy.add(relay.get(p).i); });
      const pool = cands[+a.dataset.k].filter(i => !busy.has(i));
      if (!pool.length) return null;
      const i = pickLeast(pool), next = { i, ready: decoded(works[i].face) };
      relay.set(a, next);
      return next;
    }
    async function swapPiece(a) {
      const k = +a.dataset.k, next = prepare(a);
      if (!next) return;
      relay.delete(a);
      const i = next.i, w = works[i];
      await next.ready;
      if (!a.isConnected) return;
      const face = faces[$$('.ix-face', stage).indexOf(a.parentElement)], slot = face && face.find(p => p[0] === k);
      if (slot) slot[1] = i;
      a.dataset.i = i; a.setAttribute('href', w.a.getAttribute('href')); a.setAttribute('aria-label', w.title); $('img', a).src = w.face;
      a.classList.remove('is-new'); void a.offsetWidth; a.style.setProperty('--d', 0); a.classList.add('is-new');
      pick(i); label(i, true);
      if (lastPointer === 'mouse') prepare(a);
    }

    // De la mirada, del trozo o de la miniatura a la obra entera: la foto completa arranca justo encima,
    // escalada (y girada, en el rostro) y recortada con la misma forma, y la cámara se aleja.
    function fit(w) {
      const k = Math.min(innerWidth / w.nat[0], innerHeight / w.nat[1]);
      big.style.width = w.nat[0] * k + 'px'; big.style.height = w.nat[1] * k + 'px';
    }
    const pct = v => (v * 100).toFixed(3) + '%';
    const whole = { transform: 'matrix(1, 0, 0, 1, 0, 0)', clipPath: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)' };
    function gazeFrames(w, el, wide) {
      const S = $('.ix-eye', el).getBoundingClientRect(), F = big.getBoundingClientRect(), [l, t, cw, ch] = w.box;
      const s = S.width / (cw * F.width), tx = S.left - F.left - s * l * F.width, ty = S.top - F.top - s * t * F.height;
      const top = wide ? t : t + (w.ey - .25) * ch, bottom = wide ? t + ch : t + (w.ey + .25) * ch;
      return [{ transform: `matrix(${s.toFixed(5)}, 0, 0, ${s.toFixed(5)}, ${tx.toFixed(2)}, ${ty.toFixed(2)})`, clipPath: `polygon(${pct(l)} ${pct(top)}, ${pct(l + cw)} ${pct(top)}, ${pct(l + cw)} ${pct(bottom)}, ${pct(l)} ${pct(bottom)})` }, whole];
    }
    function pieceFrames(w, el) {        // deshace la alineación de la cara: del lienzo común a la foto va `coef` (afín)
      const B = el.parentElement.getBoundingClientRect(), F = big.getBoundingClientRect(), [ax, bx, cx, ay, by, cy] = w.coef, k = +el.dataset.k;
      const q = B.width / ((X1 - X0) * DPX), sF = F.width / w.nat[0], det = ax * by - bx * ay;
      const inv = [[by / det, -bx / det], [-ay / det, ax / det]], m = inv.map(row => row.map(v => v * q / sF));
      const tx = B.left - F.left - q * (inv[0][0] * cx + inv[0][1] * cy), ty = B.top - F.top - q * (inv[1][0] * cx + inv[1][1] * cy);
      const poly = tiles[k].p.map(([x, y]) => { const u = (x - X0) * DPX, v = (y - Y0) * DPX; return pct((ax * u + bx * v + cx) / w.nat[0]) + ' ' + pct((ay * u + by * v + cy) / w.nat[1]); });
      return [{ transform: `matrix(${m[0][0].toFixed(6)}, ${m[1][0].toFixed(6)}, ${m[0][1].toFixed(6)}, ${m[1][1].toFixed(6)}, ${tx.toFixed(2)}, ${ty.toFixed(2)})`, clipPath: `polygon(${poly.join(', ')})` }, whole];
    }
    function tileFrames(w, el) {
      const S = el.getBoundingClientRect(), F = big.getBoundingClientRect(), s = S.width / F.width;
      return [{ transform: `matrix(${s.toFixed(5)}, 0, 0, ${(S.height / F.height).toFixed(5)}, ${(S.left - F.left).toFixed(2)}, ${(S.top - F.top).toFixed(2)})`, clipPath: whole.clipPath }, whole];
    }
    let leaving = false;
    function resetObra() {
      if (obra.parentNode !== dialog) dialog.appendChild(obra);
      obra.hidden = true; opened = null; leaving = false;
      scheduleDrift();
      [big, veil, obra].forEach(el => el.getAnimations && el.getAnimations().forEach(a => a.cancel()));
      $$('.is-out', wall).forEach(el => el.classList.remove('is-out'));
    }
    // La obra ya está entera: entra en la galería (o en su página). La galería no cambia de obra con un diálogo
    // abierto, así que la foto sale del índice, este se cierra y ella se funde sobre la escena ya colocada.
    function enter(w) {
      if (!gallery || !gallery.has(w.slug)) { location.href = w.a.href; return; }
      const shown = !obra.hidden && !still() && Boolean(obra.animate);
      leaving = shown;
      if (shown) document.body.appendChild(obra);
      dialog.close();
      gallery.select(w.slug);
      if (shown) obra.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 460, delay: 140, easing: 'ease-in', fill: 'both' }).finished.then(resetObra, resetObra);
    }
    async function open(i) {
      if (opened != null) return;
      const w = works[i], el = tileOf(i);
      if (el?.classList.contains('ix-t') && gallery?.has(w.slug)) {
        opened = i;
        return openFromIndex(el, w.slug, reduced.matches || systemMotion.matches);
      }
      opened = i;
      if (still() || !el || !big.animate) return enter(w);
      const wide = el.matches(':hover') || el.classList.contains('is-on');
      const photo = await decoded(w.cover);
      if (opened !== i) return;
      label(null);
      big.src = photo.src; big.alt = w.title; fit(w);
      obra.hidden = false;
      const frames = el.classList.contains('ix-p') ? pieceFrames(w, el) : el.classList.contains('ix-w') ? gazeFrames(w, el, wide) : tileFrames(w, el);
      veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 650, easing: 'ease-out', fill: 'both' });
      el.classList.add('is-out');
      await big.animate(frames, { duration: 1000, easing: 'cubic-bezier(.32, .72, .08, 1)', fill: 'both' }).finished.catch(() => {});
      if (opened !== i) return;
      setTimeout(() => { if (opened === i) enter(w); }, 220);
    }

    const hit = e => e.target.closest ? e.target.closest('.ix-w, .ix-t, .ix-p') : null;
    dialog.addEventListener('pointerdown', e => { lastPointer = e.pointerType || 'mouse'; const el = hit(e); if (el && el.classList.contains('ix-p')) prepare(el); }, true);
    let warmTimer = 0;
    wall.addEventListener('pointerdown', e => {
      const tile = e.target.closest?.('.ix-t');
      if (tile) gallery?.warm?.(works[+tile.dataset.i].slug);
    }, { passive: true });
    wall.addEventListener('pointerover', e => {
      const tile = e.target.closest?.('.ix-t');
      if (tile) warmTimer = setTimeout(() => gallery?.warm?.(works[+tile.dataset.i].slug), 180);
      const el = e.pointerType === 'mouse' && hit(e);
      if (!el) return;
      const i = +el.dataset.i;
      label(i, view === 'rostro' && picked === i);
      if (el.classList.contains('ix-p')) prepare(el);
      else if (el.classList.contains('ix-t') && !el.dataset.sharp) {     // al quedarse encima, la miniatura grande sustituye a la pequeña ya descodificada
        el.dataset.sharp = '1';
        decoded(works[i].tile).then(im => { const img = $('img', el); if (img) { img.removeAttribute('srcset'); img.removeAttribute('sizes'); img.src = im.src; } });
      } else if (!el.dataset.sharp) { el.dataset.sharp = '1'; new Image().src = works[i].cover; }
    });
    wall.addEventListener('pointerout', e => {
      clearTimeout(warmTimer);
      if (e.pointerType !== 'mouse' || !hit(e)) return;
      if (picked != null && view === 'rostro') label(picked, true); else label(null);      // con un trozo elegido, la cartela se queda
    });
    wall.addEventListener('focusin', e => { const el = hit(e); if (el) label(+el.dataset.i, view === 'rostro' && picked === +el.dataset.i); });
    wall.addEventListener('animationend', e => { if (e.target.classList) e.target.classList.remove('is-new'); });
    dialog.addEventListener('click', e => {
      if (e.target.closest('[data-ix-deal]')) { e.preventDefault(); deal(); return; }
      if (e.target.closest('[data-ix-plate-open]')) { e.preventDefault(); if (picked != null) open(picked); return; }
      const el = hit(e);
      if (!el) { if (picked != null && !e.target.closest('[data-ix-plate]')) { pick(null); label(null); } return; }
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      const i = +el.dataset.i;
      if (el.classList.contains('ix-p')) { swapPiece(el); return; }                          // en el rostro, tocar un trozo lo intercambia
      if (lastPointer !== 'mouse' && picked !== i) { pick(i); label(i, true); return; }       // al tacto: primero se elige, después se abre
      open(i);
    });
    dialog.addEventListener('keydown', e => {
      const el = (e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-ix-deal]');
      if (el) { e.preventDefault(); deal(); }
    });
    viewButtons.forEach(b => b.addEventListener('click', () => setView(b.dataset.ixView)));
    dialog.addEventListener('cancel', e => { if (opened != null) { e.preventDefault(); resetObra(); } });
    dialog.addEventListener('close', () => { if (!leaving) resetObra(); pick(null); label(null); });
    dialog.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { gx = e.clientX / innerWidth - .5; gy = e.clientY / innerHeight - .5; scheduleDrift(); } }, { passive: true });
    dialog.addEventListener('scroll', scheduleDrift, { passive: true });
    let resizeTimer = 0;
    addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (dialog.open && opened == null) render(false); }, 140); });
    // Profundidad: los recortes del fondo se mueven menos cuanto más lejos están; los rostros, un poco en sentido contrario.
    let mx = 0, my = 0, gx = 0, gy = 0, driftLast = 0;
    function scheduleDrift() {
      if (!loop && dialog.open && !still()) loop = requestAnimationFrame(drift);
    }
    function drift(now = performance.now()) {
      loop = 0;
      if (!dialog.open || still()) { driftLast = 0; return; }
      const dt = frameDt(driftLast, now);
      mx = follow(mx, gx, .07, dt);
      my = follow(my, gy, .07, dt);
      if (Math.max(Math.abs(gx - mx), Math.abs(gy - my)) < .0001) {
        mx = gx; my = gy; driftLast = 0;
      } else {
        driftLast = now;
        scheduleDrift();
      }
      const y = dialog.scrollTop;
      capas.forEach(c => { c.style.transform = `translate3d(${(-mx * c.dataset.depth).toFixed(2)}px, ${(-my * c.dataset.depth - y * c.dataset.scroll).toFixed(2)}px, 0)`; });
      if (view === 'rostro' && opened == null) {
        $$('.ix-face', stage).forEach((f, n) => { f.style.transform = `translate3d(${(mx * (10 + n * 7)).toFixed(2)}px, ${(my * (8 + n * 5)).toFixed(2)}px, 0)`; });
        $$('.ix-p', stage).forEach(piece => { piece.style.translate = `${(mx * piece.dataset.depth).toFixed(2)}px ${(my * piece.dataset.depth).toFixed(2)}px`; });   // los ojos, lo más cerca
      }
    }
    return {
      show() {                           // lo llama openDialog: el índice se monta la primera vez que se abre
        if (!ready) { ready = true; render(!still()); }
        scheduleDrift();
      },
      setView, deal, swap: swapPiece, open,
      state: () => ({ view, picked, opened, works: works.length, faces: faces.map(face => face.map(([k, i]) => [k, works[i].slug])), candidates: cands.map(c => c.length) })
    };
  })(indexDialogEl);
  window.NAROA_INDEX = obraIndex;
  // Del índice a la ficha (AGENTS.md §7g): la tarjeta, tal como se ve, crece hasta ser la primera foto
  // de la obra y la ficha aparece encima. Sin View Transitions, sin efectos o con la miniatura sin
  // cargar, se abre como siempre.
  function openFromIndex(a, slug, quiet) {
    const open = () => { $('#index-dialog').close(); (gallery.inspect || gallery.select)(slug); };
    const thumb = $('img', a);
    if (!document.startViewTransition || quiet || !gallery.inspect || !thumb?.complete || !thumb.naturalWidth) { open(); return; }
    const root = document.documentElement, named = [];
    const name = (el, n) => { if (el) { el.style.viewTransitionName = n; named.push(el); } };
    // La tarjeta entera, con su número y su rótulo: si solo creciera la foto, se irían de golpe.
    name(a, 'index-plate');
    root.classList.add('is-index-morph');
    const transition = document.startViewTransition(async () => {
      a.style.viewTransitionName = '';
      open();
      const wg = $('#work-gallery-dialog[open]');
      const plate = wg && $('.work-gallery-figure[data-plate-index="0"] .work-gallery-image img', wg);
      if (!plate) return;
      name(plate, 'index-plate');
      // La ficha va encima de la foto: con nombre propio se pinta sobre ella mientras crece.
      name($('.work-gallery-header', wg), 'index-plate-head');
      name($('.work-gallery-intro', wg), 'index-plate-intro');
      name($('.work-dissection-deck', wg), 'index-plate-deck');
      name($('.work-dissection-tools', wg), 'index-plate-tools');
      // Si gallery.warm ya la trajo, no se espera: la tarjeta ampliada queda debajo los fotogramas que
      // tarde en pintarse (esperar a decode() costaba más de 200 ms, a la vez que las fotos de la galería).
      // Si no, la pantalla se queda en el índice mientras llega: como mucho 150 ms.
      let ready = plate.complete && plate.naturalWidth > 0;
      if (!ready) await Promise.race([plate.decode().then(() => { ready = true; }, () => {}), new Promise(resolve => setTimeout(resolve, 150))]);
      // Si la foto ya está, llega desde la tarjeta y su entrada desde la penumbra (plate-open) sobra;
      // si no, esa entrada cubre la espera como siempre.
      if (ready) plate.style.animation = 'none';
    });
    const done = () => { root.classList.remove('is-index-morph'); named.forEach(el => { el.style.viewTransitionName = ''; }); };
    transition.finished.then(done, done);
  }

  const HERO_POOL_SLUGS = [
    'marilyn-rocks',
    'amy-rocks',
    'rara-avis',
    'amor-en-conserva',
    'entre-tantas-flores-de-dia',
    'johnny-rocks',
    'rockagipsy',
    'cantinflowers',
    'out-por-los-pelos',
    'lauralore',
    'dar-la-lata',
    'julio-iglesias-como-un-reloj-suizo',
    'hugo-box',
    'el-hombre-que-susurraba-a-las-estrellas'
  ];

  const focals = { 'marilyn-rocks': '50.4% 51.7%', 'amy-rocks': '51.2% 42.4%', 'rara-avis': '56% 42%', 'amor-en-conserva': '50% 54%', 'entre-tantas-flores-de-dia': '50% 0%', 'johnny-rocks': '50% 42%', 'rockagipsy': '50% 43%', 'cantinflowers': '50% 48%', 'out-por-los-pelos': '52% 44%', 'hugo-box': '47.8% 42.7%', 'el-hombre-que-susurraba-a-las-estrellas': '65.2% 57.4%', 'i-got-you-babe': '38% 46%', 'jose-manuel-ezquerra': '62% 42%', 'dar-la-lata': '54% 44%', 'lauralore': '46% 44%', 'izei': '48% 42%', 'the-love-boat': '50% 44%', 'marian-de-miranda': '66% 36%', 'la-famiglia': '50% 40%', 'smile-and-the-world-smiles-back': '50% 50%', 'luis-and-sis': '50% 45%', 'de-color': '50% 45%', 'el-reencuentro': '50% 45%', 'papitxulo': '50% 40%', 'starchild': '50% 40%', 'las-rosalias': '50% 50%', 'baroque-farrokh': '50% 45%', 'el-gran-dakari': '50% 42%', 'into-the-wild': '50% 29%', 'audrey-hepburn': '50% 36%', 'geisha': '50% 38%', 'lagrimas-de-oro': '50% 48%', 'the-golden-couple': '50% 40%', 'pink-and-sparkles': '50% 45%', 'love': '50% 44%', 'julio-iglesias-como-un-reloj-suizo': '50% 50%' };
  const mobileFocals = { 'marilyn-rocks': '50.4% 51.7%', 'amy-rocks': '51.2% 42.4%', 'rara-avis': '61% 40%', 'amor-en-conserva': '48% 54%', 'entre-tantas-flores-de-dia': '50% 0%', 'cantinflowers': '50% 48%', 'out-por-los-pelos': '52% 44%', 'denbora-nora-zoaz': '18% 45%', 'el-hombre-que-susurraba-a-las-estrellas': '65.2% 57.4%', 'i-got-you-babe': '38% 46%', 'jose-manuel-ezquerra': '62% 42%', 'dar-la-lata': '56% 44%', 'lauralore': '48% 44%', 'izei': '48% 42%', 'the-love-boat': '50% 44%', 'marian-de-miranda': '66% 36%', 'la-famiglia': '50% 40%', 'smile-and-the-world-smiles-back': '50% 50%', 'luis-and-sis': '50% 45%', 'de-color': '50% 45%', 'el-reencuentro': '50% 45%', 'papitxulo': '50% 40%', 'starchild': '50% 40%', 'las-rosalias': '50% 50%', 'baroque-farrokh': '50% 45%', 'el-gran-dakari': '50% 42%', 'into-the-wild': '50% 29%', 'audrey-hepburn': '50% 36%', 'geisha': '50% 38%', 'lagrimas-de-oro': '50% 48%', 'the-golden-couple': '50% 40%', 'pink-and-sparkles': '50% 45%', 'love': '50% 44%', 'julio-iglesias-como-un-reloj-suizo': '50% 50%' };

  function getSessionHeroSlug(works) {
    if (typeof window === 'undefined') return works[0]?.slug || 'marilyn-rocks';
    if (window.__IS_JSDOM__ || (typeof navigator !== 'undefined' && navigator.userAgent && navigator.userAgent.includes('jsdom'))) {
      return works[0]?.slug || 'marilyn-rocks';
    }
    try {
      const sessionKey = 'naroa_session_hero';
      const lastKey = 'naroa_last_hero';
      const existing = sessionStorage.getItem(sessionKey);
      if (existing && works.some(w => w.slug === existing)) {
        return existing;
      }
      const pool = HERO_POOL_SLUGS.filter(slug => works.some(w => w.slug === slug));
      if (!pool.length) return works[0]?.slug || 'marilyn-rocks';
      const lastHero = localStorage.getItem(lastKey);
      const candidates = pool.length > 1 && lastHero ? pool.filter(slug => slug !== lastHero) : pool;
      const chosen = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
      sessionStorage.setItem(sessionKey, chosen);
      localStorage.setItem(lastKey, chosen);
      return chosen;
    } catch {
      return works[0]?.slug || 'marilyn-rocks';
    }
  }

  const stage = $('[data-gallery]');
  if (stage) {
    stage.classList.add('is-resting');
    let works = catalogue.projects.filter(p => stage.dataset.subset !== 'Vaivenes' || p.series === 'Vaivenes');
    if (stage.dataset.subset === 'opening') {
      const order = $$('.art-scene', stage).map(scene => scene.dataset.work);
      const bySlug = new Map(works.map(work => [work.slug, work]));
      const curated = order.map(slug => bySlug.get(slug)).filter(Boolean);
      if (curated.length === order.length) works = curated;
    }
    const heroThresholdEl = $('[data-hero-threshold]', stage);
    if (heroThresholdEl && (!stage.dataset.initial || stage.dataset.initial === '0') && (!stage.dataset.subset || stage.dataset.subset === 'all' || stage.dataset.subset === 'opening')) {
      const sessionHeroSlug = getSessionHeroSlug(works);
      if (sessionHeroSlug && sessionHeroSlug !== works[0].slug) {
        const heroIdx = works.findIndex(w => w.slug === sessionHeroSlug);
        if (heroIdx > 0) {
          const [heroWork] = works.splice(heroIdx, 1);
          works.unshift(heroWork);
          // Los números del recorrido llegan del HTML en el orden del catálogo: su nombre («Ver …», ya traducido) sigue a la obra que abren.
          const selectButtons = $$('[data-select]', stage), selectLabels = selectButtons.map(b => b.getAttribute('aria-label'));
          selectButtons.forEach((b, i) => { if (i <= heroIdx) b.setAttribute('aria-label', selectLabels[i === 0 ? heroIdx : i - 1]); });
          const artLayers = $('.art-layers', stage);
          const heroSceneEl = stage.querySelector(`.art-scene[data-work="${sessionHeroSlug}"]`);
          if (artLayers && heroSceneEl) {
            artLayers.insertBefore(heroSceneEl, artLayers.firstElementChild);
            $$('.art-scene', stage).forEach((s, i) => {
              s.classList.toggle('is-current', i === 0);
              s.setAttribute('aria-hidden', String(i !== 0));
              s.dataset.scene = String(i);
            });
          }
        }
      }
      // The server renders the threshold scene without a source: load the chosen hero
      // (swapped or not) and point the monocle lens at a 640px variant of it.
      const heroWork = works[0];
      const heroScene = stage.querySelector(`.art-scene[data-work="${heroWork.slug}"]`);
      const heroImg = heroScene && $('img', heroScene);
      if (heroImg) {
        if (!heroImg.getAttribute('src') && heroImg.dataset.src) heroImg.src = fitSrc(heroImg.dataset.src, heroImg);
        heroImg.setAttribute('fetchpriority', 'high');
      }
      reflectWork(heroWork);
    }
    function reflectWork(work) {
      const focal = (innerWidth < 760 ? mobileFocals[work.slug] : focals[work.slug]) || '50% 50%';
      const lensSrc = work.cover || work.photos[0].src;
      const src = VIEW_RE.test(lensSrc) ? lensSrc.replace(VIEW_RE, '-w640.webp') : lensSrc;
      heroThresholdEl.style.setProperty('--monocle-preview', `url("${src}")`);
      heroThresholdEl.style.setProperty('--hero-focal', focal);
      const previewEl = $('.hero-monocle-marilyn', heroThresholdEl);
      if (previewEl) {
        previewEl.style.setProperty('background-position', focal);
        previewEl.style.setProperty('transform-origin', focal);
      }
      return src;
    }
    let reachedFinale = false;
    const scenes = $$('.art-scene', stage), images = scenes.map(s => $('img', s));
    // Fibra del rasgado (§7c): la capa va fuera de la escena porque `clip-path` recorta también el `filter`
    // del propio elemento. Antes en el DOM que las escenas y con su mismo z-index: la obra que entra queda
    // encima y la que se va, debajo. Se crea después de que el héroe de sesión se haya colocado el primero.
    const tearFiber = document.createElement('div');
    tearFiber.className = 'art-tear'; tearFiber.setAttribute('aria-hidden', 'true');
    tearFiber.append(document.createElement('i'));
    $('.art-layers', stage)?.prepend(tearFiber);
    images.forEach((img, i) => adoptSrcset(img, works[i]?.cover));
    // Scenes cover the stage (.art-pan is inset -10px); measured on the stage so fit mode
    // and camera transforms never skew the choice.
    const coverSrc = (url, img) => artSrc(url, { width: stage.offsetWidth + 20, height: stage.offsetHeight + 20 }, imgAspect(img));
    scenes.forEach((s, i) => {
      if (works[i]) {
        s.dataset.work = works[i].slug;
        s.dataset.materialCat = works[i].category || 'collage';
      }
    });
    let portalRing = stage.querySelector('[data-portal-ring]');
    if (!portalRing) {
      portalRing = document.createElement('div');
      portalRing.className = 'art-portal-ring';
      portalRing.setAttribute('data-portal-ring', '');
      portalRing.setAttribute('aria-hidden', 'true');
      portalRing.setAttribute('hidden', '');
      stage.appendChild(portalRing);
    }
    let armigoVisited = false, armigoSpinTimer = null;
    function fireArmigoSpin(sceneEl) {
      if (!sceneEl) return;
      sceneEl.classList.remove('is-armigo-spinning');
      void sceneEl.offsetWidth;
      sceneEl.classList.add('is-armigo-spinning');
      clearTimeout(armigoSpinTimer);
      armigoSpinTimer = setTimeout(() => {
        sceneEl.classList.remove('is-armigo-spinning');
      }, 1300);
    }
    // V1: Relieve Litográfico BRDF y Especularidad de Mica / Pan de Oro + V2: Fonógrafo de Pizarra
    const reliefState = {
      backend: 'micro-facet-brdf-v1',
      x: 50,
      y: 42,
      angle: 135,
      alpha: 0,
      dx: 0,
      dy: 0,
      normalZ: 0.92,
      roughness: 0.38,
      micaGlint: 0,
      goldBrdf: 0
    };
    const phonographState = {
      backend: 'slate-phonograph-dsp-v1',
      activeSlug: works[0]?.slug || null,
      category: works[0]?.category || 'pizarra',
      normX: 0.5,
      normY: 0.5,
      roughness: 0.42,
      luminance: 0.48,
      sampleCount: 0,
      lastFreq: 0
    };
    function computeSpatialMicroTopography(slug, nx, ny, cat) {
      const str = `${slug || 'naroa'}:${cat || 'pizarra'}`;
      let hash = 2166136261;
      for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      const seed = (hash >>> 0) / 4294967295;
      const wave1 = Math.sin((nx * 19.7 + seed * 6.28) * Math.PI) * Math.cos((ny * 17.3 - seed * 3.14) * Math.PI);
      const wave2 = Math.sin((nx * 43.1 - ny * 37.9 + seed * 12.56) * Math.PI);
      const catBias = /pizarra|rock/i.test(cat) ? 0.68 : /kintsugi|divin/i.test(cat) ? 0.56 : 0.44;
      const roughness = clamp(catBias + 0.24 * Math.abs(wave1) + 0.14 * Math.abs(wave2), 0.08, 0.98);
      const luminance = clamp(0.46 + 0.28 * wave1 - 0.16 * wave2, 0.06, 0.96);
      return { roughness: Number(roughness.toFixed(4)), luminance: Number(luminance.toFixed(4)) };
    }
    function samplePhonographAt(normX, normY, customCategory = null) {
      const nx = clamp(Number(normX) || 0.5, 0, 1);
      const ny = clamp(Number(normY) || 0.5, 0, 1);
      const currentScene = $('.art-scene.is-current', stage) || scenes[0];
      const slug = currentScene?.dataset?.work || works[0]?.slug || 'naroa';
      const cat = customCategory || currentScene?.dataset?.materialCat || works[0]?.category || 'pizarra';
      const topo = computeSpatialMicroTopography(slug, nx, ny, cat);
      phonographState.activeSlug = slug;
      phonographState.category = cat;
      phonographState.normX = Number(nx.toFixed(3));
      phonographState.normY = Number(ny.toFixed(3));
      phonographState.roughness = topo.roughness;
      phonographState.luminance = topo.luminance;
      phonographState.sampleCount++;
      window.NAROA_SOUND?.phonographGrain?.(topo.roughness, topo.luminance, cat);
      if (window.NAROA_SOUND?.lastPhonographFreq) {
        phonographState.lastFreq = window.NAROA_SOUND.lastPhonographFreq;
      }
      return { ...phonographState };
    }
    function updateTactileRelief(normX, normY, activeAlpha = 0.88) {
      if (reduced.matches) return;
      const nx = clamp(Number(normX) || 0, 0, 1);
      const ny = clamp(Number(normY) || 0, 0, 1);
      reliefState.x = clamp(nx * 100, 0, 100);
      reliefState.y = clamp(ny * 100, 0, 100);
      const vx = nx - 0.5;
      const vy = ny - 0.42;
      reliefState.angle = Math.round((Math.atan2(vy, vx) * 180 / Math.PI) + 180);
      reliefState.alpha = activeAlpha;
      reliefState.dx = Number((-vx * 16).toFixed(2));
      reliefState.dy = Number((-vy * 16).toFixed(2));

      // Micro-Facet BRDF (Cook-Torrance / Blinn-Phong half-vector specular glint)
      const currentScene = $('.art-scene.is-current', stage) || scenes[0];
      const slug = currentScene?.dataset?.work || works[0]?.slug || 'naroa';
      const cat = currentScene?.dataset?.materialCat || works[0]?.category || 'pizarra';
      const topo = computeSpatialMicroTopography(slug, nx, ny, cat);
      const r2 = vx * vx + vy * vy;
      const nz = Math.sqrt(Math.max(0.12, 1 - Math.min(0.88, r2 * 1.8)));
      const ndoth = clamp(nz * (0.82 + 0.18 * (1 - topo.roughness)), 0, 1);
      const shininess = /kintsugi|divin/i.test(cat) ? 28 : /pizarra|rock/i.test(cat) ? 18 : 12;
      const brdfPeak = Math.pow(ndoth, shininess) * activeAlpha;
      reliefState.normalZ = Number(nz.toFixed(3));
      reliefState.roughness = topo.roughness;
      reliefState.micaGlint = Number(clamp(brdfPeak * (0.65 + topo.roughness * 0.6), 0, 1).toFixed(3));
      reliefState.goldBrdf = Number(clamp(brdfPeak * (0.55 + topo.luminance * 0.7), 0, 1).toFixed(3));

      stage.style.setProperty('--specular-x', `${reliefState.x.toFixed(1)}%`);
      stage.style.setProperty('--specular-y', `${reliefState.y.toFixed(1)}%`);
      stage.style.setProperty('--specular-angle', `${reliefState.angle}deg`);
      stage.style.setProperty('--specular-alpha', reliefState.alpha.toFixed(3));
      stage.style.setProperty('--relief-dx', `${reliefState.dx}px`);
      stage.style.setProperty('--relief-dy', `${reliefState.dy}px`);
      stage.style.setProperty('--mica-glint', String(reliefState.micaGlint));
      stage.style.setProperty('--gold-brdf', String(reliefState.goldBrdf));
    }
    stage.addEventListener('pointermove', e => {
      const w = geometry.width || innerWidth || 1;
      const h = geometry.height || innerHeight || 1;
      const nx = e.clientX / w;
      const ny = e.clientY / h;
      updateTactileRelief(nx, ny, 0.88);
      samplePhonographAt(nx, ny);
    }, { passive: true });
    stage.addEventListener('pointerleave', () => {
      reliefState.alpha = 0;
      reliefState.micaGlint = 0;
      reliefState.goldBrdf = 0;
      stage.style.setProperty('--specular-alpha', '0');
      stage.style.setProperty('--relief-dx', '0px');
      stage.style.setProperty('--relief-dy', '0px');
      stage.style.setProperty('--mica-glint', '0');
      stage.style.setProperty('--gold-brdf', '0');
    }, { passive: true });
    window.addEventListener('deviceorientation', e => {
      if (e.gamma === null || e.beta === null) return;
      updateTactileRelief(clamp(0.5 + e.gamma / 60, 0, 1), clamp(0.42 + (e.beta - 35) / 60, 0, 1), 0.78);
    }, { passive: true });
    window.NAROA_RELIEF = {
      update: updateTactileRelief,
      getState: () => ({ ...reliefState })
    };
    window.NAROA_PHONOGRAPH = {
      sampleAt: samplePhonographAt,
      getState: () => ({ ...phonographState })
    };
    const kineticTitle = $('[data-kinetic-title]', stage), caption = $('[data-art-copy]', stage);
    const state = { index: Number(stage.dataset.initial) || 0, fit: false, quiet: false, photo: 0 };
    const fitHeader = $('header.site-nav'), fitFooter = $('.art-bottom', stage);
    function measureFitMargins() {
      if (!state.fit) return;
      const stageBox = stage.getBoundingClientRect();
      const head = fitHeader?.getBoundingClientRect().bottom || stageBox.top;
      const notice = fitHeader?.querySelector('.season-nav')?.getBoundingClientRect().bottom || head;
      stage.style.setProperty('--fit-top', `${Math.ceil(Math.max(head, notice) - stageBox.top + 12)}px`);
      stage.style.setProperty('--fit-bottom', `${Math.ceil(stageBox.bottom - fitFooter.getBoundingClientRect().top + 14)}px`);
    }
    if (typeof ResizeObserver === 'function') {
      const fitObserver = new ResizeObserver(measureFitMargins);
      [stage, fitHeader, fitFooter].filter(Boolean).forEach(element => fitObserver.observe(element));
    }
    // La pista del puzzle la escribe el script (y no app.css) para que la capa de idiomas la traduzca (§9).
    $('[data-art-material]', stage)?.setAttribute('data-puzzle-hint', 'Desliza para mezclar y volver a encajar');
    // El héroe de la sesión ocupa el sitio del inicial y hereda su pausa (§1, hold 45): con la de 25 el retrato,
    // que se disuelve a 0,36, tapaba toda su pausa y el toque de entrada (0,38) lo dejaba a media transición.
    const opening = catalogue.journey.scenes[0];
    const score = heroThresholdEl && works[0].slug !== opening.slug
      ? { ...catalogue.journey, scenes: catalogue.journey.scenes.map(s => s.slug === works[0].slug ? { ...s, hold: opening.hold } : s) }
      : catalogue.journey;
    const journey = window.NAROA_JOURNEY.create(works, score);
    const initialDistance = journey.at(state.index);
    const motion = {
      pose: journey.read(initialDistance),
      position: state.index,
      desired: state.index,
      current: initialDistance,
      target: initialDistance,
      velocity: 0,
      lastTime: 0,
      frame: null,
      request: 0,
      navigation: null,
      lateral: null
    };
    const track = stage.closest('.art-scroll'), geometry = { top: 0, unit: 1, width: 0, height: 0 };
    track.style.setProperty('--journey-length', `${journey.total * 100}svh`);
    document.documentElement.classList.add('gallery-scroll');
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const pan = { x: 0, y: 0, rx: 0, ry: 0, vx: 0, vy: 0, vrx: 0, vry: 0, tx: 0, ty: 0, trx: 0, try: 0, last: 0, frame: null };
    let cameraRestTimer = null, lastScrollPixels = 0;
    // Aviso de temporada en la cabecera: acompaña la llegada y el umbral, no el recorrido.
    const seasonNav = document.querySelector('.season-nav');
    let seasonHome = null;
    function stepPan(now = performance.now()) {
      pan.frame = null;
      if (reduced.matches || state.fit) { resetPan(); return; }
      // Con la cámara en marcha la obra no salta a su sitio: vuelve con el mismo muelle (antes, de golpe en un
      // fotograma, hasta 6,5 px y 1,7° al empezar el scroll con el puntero lejos del centro).
      if (!stage.classList.contains('is-resting')) pan.tx = pan.ty = pan.trx = pan.try = 0;
      const dt = frameDt(pan.last, now);
      pan.last = now;
      let s = spring(pan.x, pan.vx, pan.tx, dt, SPRINGS.pan); pan.x = s.x; pan.vx = s.v;
      s = spring(pan.y, pan.vy, pan.ty, dt, SPRINGS.pan); pan.y = s.x; pan.vy = s.v;
      s = spring(pan.rx, pan.vrx, pan.trx, dt, SPRINGS.panTilt); pan.rx = s.x; pan.vrx = s.v;
      s = spring(pan.ry, pan.vry, pan.try, dt, SPRINGS.panTilt); pan.ry = s.x; pan.vry = s.v;
      if (
        Math.abs(pan.tx - pan.x) < 0.06 && Math.abs(pan.ty - pan.y) < 0.06 &&
        Math.abs(pan.trx - pan.rx) < 0.025 && Math.abs(pan.try - pan.ry) < 0.025 &&
        Math.abs(pan.vx) < 1.8 && Math.abs(pan.vy) < 1.8 &&
        Math.abs(pan.vrx) < 0.9 && Math.abs(pan.vry) < 0.9
      ) {
        pan.x = pan.tx;
        pan.y = pan.ty;
        pan.rx = pan.trx;
        pan.ry = pan.try;
        pan.vx = pan.vy = pan.vrx = pan.vry = 0;
        pan.last = 0;
      } else {
        pan.frame = requestAnimationFrame(stepPan);
      }
      stage.style.setProperty('--pan-x', `${pan.x.toFixed(2)}px`);
      stage.style.setProperty('--pan-y', `${pan.y.toFixed(2)}px`);
      stage.style.setProperty('--pan-rx', `${pan.rx.toFixed(2)}deg`);
      stage.style.setProperty('--pan-ry', `${pan.ry.toFixed(2)}deg`);
      // Las velocidades se publican, como antes, por fotograma de 60 Hz.
      stage.style.setProperty('--pan-vx', (pan.vx / 60).toFixed(3));
      stage.style.setProperty('--pan-vy', (pan.vy / 60).toFixed(3));
      stage.style.setProperty('--pan-vrx', (pan.vrx / 60).toFixed(3));
      stage.style.setProperty('--pan-vry', (pan.vry / 60).toFixed(3));
    }
    // La cámara echa a andar: el paneo vuelve a cero con su muelle. `resetPan` lo pone a cero de golpe, para los
    // saltos de obra, el modo sin efectos y «Ver imagen completa».
    function releasePan() {
      if (!pan.tx && !pan.ty && !pan.trx && !pan.try && !pan.x && !pan.y && !pan.rx && !pan.ry) return;
      pan.tx = pan.ty = pan.trx = pan.try = 0;
      if (pan.frame === null) pan.frame = requestAnimationFrame(stepPan);
    }
    function schedulePan(tx, ty) {
      if (reduced.matches || state.fit || !stage.classList.contains('is-resting')) return;
      pan.tx = clamp(tx, -6.5, 6.5);
      pan.ty = clamp(ty, -6.5, 6.5);
      pan.trx = clamp((ty / 6.5) * 1.45, -1.5, 1.5);
      pan.try = clamp((-tx / 6.5) * 1.65, -1.7, 1.7);
      if (pan.frame === null) pan.frame = requestAnimationFrame(stepPan);
    }
    function restCamera() {
      clearTimeout(cameraRestTimer);
      cameraRestTimer = null;
      stage.classList.remove('is-camera-moving');
      stage.style.setProperty('--velocity-skew', '0deg');
      stage.style.setProperty('--velocity-depth', '0px');
      stage.style.setProperty('--velocity-tilt-x', '0deg');
      stage.style.setProperty('--scroll-velocity', '0');
      stage.style.setProperty('--camera-tension', '0');
    }
    function travelCamera() {
      if (reduced.matches || state.fit) { restCamera(); return; }
      stage.classList.add('is-camera-moving', 'has-travelled');
      clearTimeout(cameraRestTimer);
      cameraRestTimer = setTimeout(restCamera, 180);
    }
    const pendingImages = new Map();
    const puzzles = new Map();
    const svgNode = (name, attrs = {}) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
      return node;
    };
    // Saio Puzzle. El marco y el paño de la fotografía no se mueven: solo salen las 25 piezas reales,
    // recortadas con el mismo troquel (5 × 5, pestañas alternas) y dentro de su hueco de esquinas redondas.
    // Medidas sobre la fotografía, en milésimas de su lado.
    const PUZZLE_TRAYS = { 'saio-puzzle': { left: 104.5, top: 114.3, right: 892.6, bottom: 899.9, corner: 30 } };
    const PUZZLE_KNOB = [[.18, 0, .40, -.02, .42, .04], [.44, .10, .36, .14, .34, .21], [.32, .30, .42, .34, .50, .34], [.58, .34, .68, .30, .66, .21], [.64, .14, .56, .10, .58, .04], [.60, -.02, .82, 0, 1, 0]];
    const PUZZLE_OUT = .24, PUZZLE_STAGGER = .22, PUZZLE_RETURN = .52, PUZZLE_THICK = 3.6;
    function puzzleScene(index) {
      if (puzzles.has(index)) return puzzles.get(index);
      const tray = PUZZLE_TRAYS[works[index].slug] || { left: 0, top: 0, right: 1000, bottom: 1000, corner: 0 };
      const { left, top, right, bottom, corner: r } = tray, cw = (right - left) / 5, ch = (bottom - top) / 5;
      const svg = svgNode('svg', { viewBox: '-120 -120 1240 1240', 'aria-hidden': 'true', focusable: 'false', class: 'puzzle-camera' });
      const defs = svgNode('defs'), picture = svgNode('image', { id: `puzzle-photo-${index}`, width: 1000, height: 1000, preserveAspectRatio: 'none', href: works[index].cover });
      defs.append(picture);
      const shade = (id, x2, y2) => {
        const gradient = svgNode('linearGradient', { id: `puzzle-${id}-${index}`, x1: 0, y1: 0, x2, y2 });
        gradient.append(svgNode('stop', { offset: 0, 'stop-color': '#1a120c', 'stop-opacity': .5 }), svgNode('stop', { offset: 1, 'stop-color': '#1a120c', 'stop-opacity': 0 }));
        defs.append(gradient); return `url(#puzzle-${id}-${index})`;
      };
      // El hueco de la bandeja: cartón a la vista, con la sombra del borde arriba y a la izquierda.
      // Solo asoma por el asiento de las piezas que faltan: la máscara suma un asiento por pieza suelta.
      const open = svgNode('mask', { id: `puzzle-open-${index}`, maskUnits: 'userSpaceOnUse', x: left - 4, y: top - 4, width: right - left + 8, height: bottom - top + 8 });
      defs.append(open);
      const well = svgNode('g', { class: 'puzzle-well', mask: `url(#puzzle-open-${index})` }), hollow = { x: left, y: top, width: right - left, height: bottom - top, rx: r };
      well.append(svgNode('rect', { ...hollow, class: 'puzzle-well-board' }),
        svgNode('rect', { ...hollow, height: ch * .5, fill: shade('shade-top', 0, 1) }),
        svgNode('rect', { ...hollow, width: cw * .4, fill: shade('shade-left', 1, 0) }),
        svgNode('rect', { ...hollow, class: 'puzzle-well-rim' }));
      const seated = svgNode('g', { class: 'puzzle-seated' }), loose = svgNode('g', { class: 'puzzle-loose' });
      svg.append(defs, svgNode('use', { href: `#puzzle-photo-${index}`, class: 'puzzle-tray' }), well, seated, loose);
      const pieces = [], at = (x, y) => `${x.toFixed(2)},${y.toFixed(2)}`;
      // Los cantos vecinos comparten curva: es simétrica y cada pieza la recorre en sentido contrario.
      const edge = (x, y, dx, dy, tab) => {
        const point = (t, n) => at(x + dx * t - dy * n * tab, y + dy * t + dx * n * tab);
        return PUZZLE_KNOB.map(([a, b, c, d, e, f]) => `C${point(a, b)} ${point(c, d)} ${point(e, f)}`).join('');
      };
      const border = [];
      for (let c = 0; c < 5; c++) border.push(c);
      for (let q = 1; q < 5; q++) border.push(q * 5 + 4);
      for (let c = 3; c >= 0; c--) border.push(20 + c);
      for (let q = 3; q >= 1; q--) border.push(q * 5);
      // Se vuelve a montar como lo haría cualquiera: primero el borde, en orden, y después el interior.
      const assembly = border.concat(Array.from({ length: 25 }, (_, n) => n).filter(n => !border.includes(n)));
      for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) {
        const n = row * 5 + col, x0 = left + col * cw, y0 = top + row * ch, x1 = x0 + cw, y1 = y0 + ch;
        const h = q => q === 0 || q === 5 ? 0 : (q + col) % 2 ? 1 : -1;
        const v = c => c === 0 || c === 5 ? 0 : (row + c) % 2 ? 1 : -1;
        const tl = r && !row && !col, tr = r && !row && col === 4, br = r && row === 4 && col === 4, bl = r && row === 4 && !col;
        const path = (tl ? `M${at(x0, y0 + r)}Q${at(x0, y0)} ${at(x0 + r, y0)}` : `M${at(x0, y0)}`)
          + (h(row) ? edge(x0, y0, cw, 0, h(row)) : tr ? `L${at(x1 - r, y0)}Q${at(x1, y0)} ${at(x1, y0 + r)}` : `L${at(x1, y0)}`)
          + (v(col + 1) ? edge(x1, y0, 0, ch, v(col + 1)) : br ? `L${at(x1, y1 - r)}Q${at(x1, y1)} ${at(x1 - r, y1)}` : `L${at(x1, y1)}`)
          + (h(row + 1) ? edge(x1, y1, -cw, 0, -h(row + 1)) : bl ? `L${at(x0 + r, y1)}Q${at(x0, y1)} ${at(x0, y1 - r)}` : `L${at(x0, y1)}`)
          + (v(col) ? edge(x0, y1, 0, -ch, -v(col)) : '') + 'Z';
        const clip = svgNode('clipPath', { id: `puzzle-cut-${index}-${n}`, clipPathUnits: 'userSpaceOnUse' });
        clip.append(svgNode('path', { d: path })); defs.append(clip);
        const group = svgNode('g', { 'data-puzzle-piece': n });
        // Bajo la imagen, el canto del cartón: se ve por abajo cuando la pieza está suelta.
        const side = svgNode('path', { d: path, class: 'puzzle-piece-side' });
        group.append(side, svgNode('use', { href: `#puzzle-photo-${index}`, 'clip-path': `url(#puzzle-cut-${index}-${n})` }), svgNode('path', { d: path, class: 'puzzle-piece-edge', fill: 'none' }));
        seated.append(group);
        // El trazo solapa los asientos vecinos: entre dos huecos seguidos no queda una rendija de la foto.
        const seat = svgNode('path', { d: path, fill: '#fff', stroke: '#fff', 'stroke-width': 1.5, display: 'none' });
        open.append(seat);
        pieces.push({
          group, side, seat, n, cx: x0 + cw / 2, cy: y0 + ch / 2, loose: false, x: 0, y: 0,
          leave: .02 + ((n * 11 + 3) % 25) / 24 * PUZZLE_STAGGER,
          back: PUZZLE_RETURN + assembly.indexOf(n) / 24 * PUZZLE_STAGGER,
          turn: ((n * 37) % 11 - 5) * 13 + (n % 2 ? 8 : -8),
          bend: (n % 2 ? 1 : -1) * (.07 + ((n * 5) % 7) * .012)
        });
      }
      const puzzle = { svg, picture, pieces, well, seated, loose, table: '', stack: '', size: Math.max(cw, ch), cx: (left + right) / 2, cy: (top + bottom) / 2 };
      $('.art-pan', scenes[index]).append(svg); scenes[index].classList.add('is-puzzle');
      puzzles.set(index, puzzle); return puzzle;
    }
    // La mesa: dónde cae cada pieza. Se reparte por lo que se ve de la pantalla, así que no se amontonan
    // ni se salen del encuadre, en horizontal y en vertical, y dejan libre el título.
    function layPuzzleTable(puzzle) {
      const vw = geometry.width || innerWidth, vh = geometry.height || innerHeight, key = `${vw}x${vh}`;
      if (puzzle.table === key) return;
      puzzle.table = key;
      const pan = puzzle.svg.parentNode, laidOut = pan.clientWidth > 0 && pan.clientHeight > 0;
      const panW = laidOut ? pan.clientWidth : vw, panH = laidOut ? pan.clientHeight : vh;
      const matrix = /matrix\(([^)]+)\)/.exec(getComputedStyle(puzzle.svg).transform || '');
      const values = matrix ? matrix[1].split(',').map(Number) : [];
      const zoom = values[0] > 0 ? values[0] : .94, shift = Number.isFinite(values[5]) ? values[5] : -vh * .03;
      const unit = Math.min(panW, panH) / 1240 * zoom;
      const centreX = (laidOut ? pan.offsetLeft : 0) + panW / 2, centreY = (laidOut ? pan.offsetTop : 0) + panH / 2 + shift;
      const narrow = vw < 760, reach = puzzle.size * .62;
      const x0 = 500 + (vw * .03 - centreX) / unit + reach, x1 = 500 + (vw * .97 - centreX) / unit - reach;
      const y0 = 500 + (Math.max(58, vh * (narrow ? .13 : .09)) - centreY) / unit + reach, y1 = 500 + (vh * (narrow ? .7 : .9) - centreY) / unit - reach;
      const width = Math.max(x1 - x0, puzzle.size), height = Math.max(y1 - y0, puzzle.size);
      let cols = 5, rows = 5, best = 0;
      for (let c = 3; c <= 9; c++) {
        const q = Math.ceil(25 / c), room = Math.min(width / c, height / q);
        if (room > best) { best = room; cols = c; rows = q; }
      }
      const titleX = 500 + (vw * .38 - centreX) / unit, titleY = 500 + (vh * .64 - centreY) / unit;
      const slots = [];
      for (let q = 0; q < rows; q++) for (let c = 0; c < cols; c++) {
        const k = q * cols + c, x = x0 + (c + .5) * width / cols, y = y0 + (q + .5) * height / rows;
        slots.push({ k, x: x + Math.sin(k * 2.4) * width / cols * .14, y: y + Math.cos(k * 1.9) * height / rows * .12,
          spare: (!narrow && x < titleX && y > titleY ? 1e6 : 0) - Math.hypot(x - puzzle.cx, y - puzzle.cy) });
      }
      // Sobran huecos: se quedan vacíos los que caen bajo el título y los del centro, para que se vea la bandeja.
      const kept = slots.slice().sort((a, b) => b.spare - a.spare).slice(slots.length - 25).sort((a, b) => a.k - b.k);
      puzzle.pieces.forEach(piece => {
        const slot = kept[(piece.n * 7 + 9) % 25];
        piece.x = slot.x - piece.cx; piece.y = slot.y - piece.cy;
      });
    }
    function drawPuzzle(index, fraction, still) {
      const puzzle = puzzleScene(index);
      if (puzzle.picture.getAttribute('href') !== works[index].cover) puzzle.picture.setAttribute('href', works[index].cover);
      // Hasta .78 del paso: salen de una en una, quedan todas sobre la mesa a la mitad y vuelven a su sitio.
      const phase = still ? 0 : clamp(fraction / .78, 0, 1);
      puzzle.svg.style.visibility = still ? 'hidden' : 'inherit';
      scenes[index].classList.toggle('puzzle-still', still);
      if (phase > 0) layPuzzleTable(puzzle);
      const fixed = value => (Math.abs(value) < 5e-4 ? 0 : value).toFixed(3);
      let total = 0, changed = false;
      puzzle.pieces.forEach(piece => {
        const out = smooth((phase - piece.leave) / PUZZLE_OUT), home = smooth((phase - piece.back) / PUZZLE_OUT);
        const away = out - home, air = Math.sin(Math.PI * (home > 0 ? home : out)), isLoose = away > 0;
        const x = piece.x * away - piece.y * piece.bend * air, y = piece.y * away + piece.x * piece.bend * air;
        const scale = 1 + .075 * air;
        total += away;
        piece.group.setAttribute('transform', `translate(${fixed(x)} ${fixed(y)}) rotate(${fixed(piece.turn * away)} ${piece.cx.toFixed(2)} ${piece.cy.toFixed(2)}) translate(${fixed(piece.cx * (1 - scale))} ${fixed(piece.cy * (1 - scale))}) scale(${scale.toFixed(4)})`);
        if (isLoose || piece.loose) {
          // La luz viene siempre de arriba: sombra y canto caen hacia abajo en pantalla, gire lo que gire la pieza.
          const lift = isLoose ? .3 * away + .7 * air : 0, angle = piece.turn * away * Math.PI / 180;
          const sin = Math.sin(angle) / scale, cos = Math.cos(angle) / scale, drop = 3 + lift * 24;
          piece.group.style.setProperty('--piece-lift', lift.toFixed(3));
          piece.group.style.setProperty('--piece-shadow-x', fixed(drop * sin));
          piece.group.style.setProperty('--piece-shadow-y', fixed(drop * cos));
          piece.side.setAttribute('transform', `translate(${fixed(PUZZLE_THICK * sin)} ${fixed(PUZZLE_THICK * cos)})`);
        }
        if (isLoose !== piece.loose) {
          piece.loose = isLoose; piece.group.classList.toggle('is-loose', isLoose); changed = true;
          if (isLoose) piece.seat.removeAttribute('display'); else piece.seat.setAttribute('display', 'none');
        }
      });
      // El montón tiene orden: la última en caer queda encima y la primera en volver sale de arriba.
      // Depende solo de la posición del scroll, así que subir y bajar dibujan lo mismo.
      const stack = phase < .51 ? 'leave' : 'back';
      if (changed || stack !== puzzle.stack) {
        puzzle.stack = stack;
        puzzle.seated.append(...puzzle.pieces.filter(piece => !piece.loose).map(piece => piece.group));
        puzzle.loose.append(...puzzle.pieces.filter(piece => piece.loose).sort((a, b) => stack === 'leave' ? a.leave - b.leave : b.back - a.back).map(piece => piece.group));
      }
      const amount = total / puzzle.pieces.length;
      puzzle.svg.dataset.scatter = amount.toFixed(4);
      puzzle.svg.style.setProperty('--puzzle-lift', amount.toFixed(3));
      return puzzle;
    }
    const paintedScenes = new Set(scenes.map((_, index) => index));
    const photosDialog = $('#photos-dialog');
    const createGalleryElement = (tag, className, text) => {
      const element = document.createElement(tag);
      if (className) element.className = className;
      if (text !== undefined) element.textContent = text;
      return element;
    };
    const galleryTrigger = createGalleryElement('button', 'art-gallery-trigger');
    galleryTrigger.type = 'button';
    galleryTrigger.tabIndex = -1;
    galleryTrigger.setAttribute('aria-haspopup', 'dialog');
    galleryTrigger.setAttribute('aria-controls', 'work-gallery-dialog');
    $('.art-layers', stage).after(galleryTrigger);
    let tieReveal = null;
    // Sobre el retrato de bienvenida el botón de escena entra en la galería: su nombre accesible lo dice.
    function nameTrigger() {
      const entering = !!heroThresholdEl && !state.fit && motion.pose.distance < 0.36;
      document.body.classList.toggle('has-glove-cursor', !entering);
      const label = entering ? 'Entrar en la galería' : galleryTrigger.dataset.label || '';
      if (galleryTrigger.getAttribute('aria-label') === label) return;
      galleryTrigger.setAttribute('aria-label', label);
      if (entering) galleryTrigger.removeAttribute('aria-haspopup'); else galleryTrigger.setAttribute('aria-haspopup', 'dialog');
    }
    const workGallery = createGalleryElement('dialog', 'work-gallery-dialog');
    workGallery.id = 'work-gallery-dialog';
    workGallery.dataset.loupeActive = 'true';
    workGallery.dataset.xrayActive = 'false';
    workGallery.setAttribute('aria-labelledby', 'work-gallery-title');
    workGallery.setAttribute('aria-describedby', 'work-gallery-meta');
    const galleryBackdrop = createGalleryElement('div', 'work-gallery-backdrop');
    galleryBackdrop.setAttribute('aria-hidden', 'true');
    const galleryHeader = createGalleryElement('div', 'work-gallery-header');
    const galleryClose = createGalleryElement('button', '', 'Cerrar ×');
    galleryClose.type = 'button'; galleryClose.autofocus = true;
    galleryHeader.append(createGalleryElement('p', 'eyebrow', 'El Estudio · La obra, de cerca'), galleryClose);
    const galleryIntro = createGalleryElement('div', 'work-gallery-intro');
    const gallerySerial = createGalleryElement('span', 'work-gallery-serial');
    gallerySerial.dataset.workGallerySerial = '';
    const galleryTitle = createGalleryElement('h2', '', $('[data-art-title]', stage)?.textContent || 'Fotografías de la obra'); galleryTitle.id = 'work-gallery-title';
    const galleryMeta = createGalleryElement('p');
    galleryMeta.id = 'work-gallery-meta'; galleryMeta.dataset.workGalleryMeta = '';
    const dissectionDeck = createGalleryElement('div', 'work-dissection-deck');
    dissectionDeck.dataset.workDissection = '';
    const dissectionStory = createGalleryElement('blockquote', 'work-dissection-story');
    dissectionStory.dataset.workStoryExcerpt = '';
    const dissectionPills = createGalleryElement('div', 'work-dissection-pills');
    dissectionPills.dataset.workPills = '';
    const dissectionTools = createGalleryElement('div', 'work-dissection-tools');
    const loupeToggleBtn = createGalleryElement('button', 'dissection-tool-btn is-active', 'Lupa matérica');
    loupeToggleBtn.type = 'button';
    loupeToggleBtn.dataset.galleryLoupeToggle = '';
    loupeToggleBtn.setAttribute('aria-pressed', 'true');
    const xrayToggleBtn = createGalleryElement('button', 'dissection-tool-btn', 'Luz rasante');
    xrayToggleBtn.type = 'button';
    xrayToggleBtn.dataset.galleryXrayToggle = '';
    xrayToggleBtn.setAttribute('aria-pressed', 'false');
    const storyOpenBtn = createGalleryElement('button', 'dissection-tool-btn', 'Historia de la obra +');
    storyOpenBtn.type = 'button';
    storyOpenBtn.dataset.galleryStoryOpen = '';
    const prevWorkBtn = createGalleryElement('button', 'dissection-tool-btn', '← Anterior');
    prevWorkBtn.type = 'button';
    prevWorkBtn.dataset.galleryPrevWork = '';
    const nextWorkBtn = createGalleryElement('button', 'dissection-tool-btn', 'Siguiente →');
    nextWorkBtn.type = 'button';
    nextWorkBtn.dataset.galleryNextWork = '';
    // En el móvil el muelle solo enseña las flechas; la palabra queda para pantallas anchas.
    prevWorkBtn.replaceChildren('← ', createGalleryElement('span', 'dock-word', 'Anterior'));
    prevWorkBtn.setAttribute('aria-label', 'Obra anterior');
    nextWorkBtn.replaceChildren(createGalleryElement('span', 'dock-word', 'Siguiente'), ' →');
    nextWorkBtn.setAttribute('aria-label', 'Obra siguiente');
    dissectionTools.append(loupeToggleBtn, xrayToggleBtn, storyOpenBtn, prevWorkBtn, nextWorkBtn);
    dissectionDeck.append(dissectionPills, dissectionTools, dissectionStory);
    galleryIntro.append(gallerySerial, galleryTitle, galleryMeta, dissectionDeck);
    const galleryGrid = createGalleryElement('div', 'work-gallery-grid');
    // El final de la sábana no es un pie: es la obra siguiente, a sangre, y se entra tocándola.
    const onwardPoster = createGalleryElement('button', 'work-gallery-onward');
    onwardPoster.type = 'button';
    onwardPoster.dataset.galleryOnward = '';
    const onwardTitle = createGalleryElement('strong');
    onwardPoster.append(createGalleryElement('small', '', 'Sigue mirando'), onwardTitle);
    onwardPoster.addEventListener('click', () => nextWorkBtn.click());
    workGallery.append(galleryBackdrop, galleryHeader, galleryIntro, galleryGrid, onwardPoster,
      createGalleryElement('p', 'work-gallery-footer', 'Acerca la lupa sobre el lienzo para sentir el trazo · Pulsa cualquier vista para abrirla a pantalla completa'));
    document.body.append(workGallery);
    loupeToggleBtn.addEventListener('click', () => {
      const nextState = workGallery.dataset.loupeActive !== 'true';
      workGallery.dataset.loupeActive = String(nextState);
      loupeToggleBtn.classList.toggle('is-active', nextState);
      loupeToggleBtn.setAttribute('aria-pressed', String(nextState));
    });
    xrayToggleBtn.addEventListener('click', () => {
      const nextState = workGallery.dataset.xrayActive !== 'true';
      workGallery.dataset.xrayActive = String(nextState);
      xrayToggleBtn.classList.toggle('is-active', nextState);
      xrayToggleBtn.setAttribute('aria-pressed', String(nextState));
      window.NAROA_SOUND?.stencilRollerWipe?.('Pizarra');
    });
    storyOpenBtn.addEventListener('click', () => {
      const isExpanded = dissectionStory.dataset.expanded === 'true';
      const nextExpanded = !isExpanded;
      dissectionStory.dataset.expanded = String(nextExpanded);
      dissectionStory.hidden = !nextExpanded;
      storyOpenBtn.setAttribute('aria-expanded', String(nextExpanded));
      storyOpenBtn.textContent = nextExpanded ? 'Ocultar historia −' : 'Historia de la obra +';
      storyOpenBtn.classList.toggle('is-active', nextExpanded);
    });
    prevWorkBtn.addEventListener('click', () => {
      const prevIdx = (state.index - 1 + works.length) % works.length;
      workGallery.close();
      inspect(works[prevIdx].slug);
    });
    nextWorkBtn.addEventListener('click', () => {
      const nextIdx = (state.index + 1) % works.length;
      workGallery.close();
      inspect(works[nextIdx].slug);
    });
    let galleryReturnFocus = null, photoReturnFocus = null;
    galleryClose.addEventListener('click', () => workGallery.close());
    workGallery.addEventListener('click', event => {
      if (event.target !== workGallery) return;
      const bounds = workGallery.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) workGallery.close();
    });
    workGallery.addEventListener('close', () => {
      if (photosDialog.open) photosDialog.close();
      if (!document.querySelector('dialog[open]') && galleryReturnFocus?.isConnected) galleryReturnFocus.focus({ preventScroll: true });
      galleryReturnFocus = null;
      scheduleScroll();
    });
    // Pupil centres measured on the unaltered cover photographs, in source-image coordinates.
    // `reach`: hasta dónde entra la cámara en ese ojo (diámetro del iris en pantalla, en lados cortos de la
    // ventana); sin él vale EYE_REACH. Más adentro la foto (1800 px de lado mayor) se deshace en un borrón y
    // el corte deja de leerse como dos ojos. Una trama gruesa, como la de RockaGipsy, aguanta menos.
    const EYE_REACH = .55;
    const eyes = {
      'marilyn-rocks': { x: .635, y: .392, iris: .030 },
      'rara-avis': { x: .683, y: .417, iris: .025 },
      'johnny-rocks': { x: .583, y: .459, iris: .028 },
      'rockagipsy': { x: .459, y: .347, iris: .014, reach: .2 },
      'infusion-de-berto': { x: .469, y: .463, iris: .020 },
      'buena-fuente': { x: .678, y: .439, iris: .025 },
      'la-llorona': { x: .2985, y: .4192, iris: .022 },
      'pablo': { x: .426, y: .383, iris: .030 }
    };
    const smooth = value => { const t = clamp(value, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
    function eyeGeometry(index) {
      const eye = eyes[works[index].slug], img = images[index];
      const width = geometry.width + 20, height = geometry.height + 20;
      const naturalWidth = img.naturalWidth || 1000, naturalHeight = img.naturalHeight || 1000;
      const cover = Math.max(width / naturalWidth, height / naturalHeight);
      const pictureWidth = naturalWidth * cover, pictureHeight = naturalHeight * cover;
      const focus = scenes[index].style.getPropertyValue('--position').split(' ').map(v => parseFloat(v) / 100);
      return { width, height, x: (width - pictureWidth) * focus[0] + eye.x * pictureWidth, y: (height - pictureHeight) * focus[1] + eye.y * pictureHeight, iris: eye.iris * pictureWidth };
    }
    // El corte de ojos solo vale si la pupila está dentro de lo que se ve de la foto: en un móvil en vertical,
    // el recorte de una foto apaisada puede dejarla fuera (La Llorona) y la cámara acabaría en negro.
    function eyeInFrame(index) {
      if (!eyes[works[index]?.slug]) return false;
      const point = eyeGeometry(index), radius = point.iris / 2;
      return point.x - radius >= 0 && point.x + radius <= point.width && point.y - radius >= 0 && point.y + radius <= point.height;
    }
    function eyePose(index, diameter, focus, offset = 0) {
      const point = eyeGeometry(index), zoom = diameter / point.iris, img = images[index];
      let tx = -(zoom - 1) * point.width / 2 * (1 - focus) + (geometry.width * .5 + 10 - point.x * zoom) * focus;
      let ty = -(zoom - 1) * point.height / 2 * (1 - focus) + (geometry.height * .42 + 10 - point.y * zoom) * focus + offset * (1 - focus);
      // La foto no deja ver el fondo: con el zoom aún corto, un ojo cercano al borde del recorte se acerca
      // al eje solo hasta donde la foto sigue cubriendo la pantalla (Marilyn en móvil).
      if (zoom >= 1 && scenes[index]?.dataset?.eyeSculptural !== 'true') {
        tx = clamp(tx, point.width * (1 - zoom), 0); ty = clamp(ty, point.height * (1 - zoom), 0);
      }
      img.style.transformOrigin = '0px 0px';
      img.style.transform = `translate3d(${tx.toFixed(3)}px,${ty.toFixed(3)}px,0) scale(${zoom.toFixed(5)})`;
    }
    // Escala con que una obra entra en su reposo (atStart) o lo deja al acabar la exploración: la que pintan
    // las ramas de reposo de render(). Las transiciones salen y llegan ahí, así la cámara no salta.
    // Si cambia una escala de reposo en render(), hay que cambiarla también aquí.
    function restZoom(index, atStart = false) {
      const slug = works[index]?.slug, explore = atStart || !journey.entries[index]?.explore ? 0 : 1;
      if (slug === 'el-hombre-que-susurraba-a-las-estrellas') return 1.25 + explore * .50;
      if (index === 0) return 1.08 + explore * .40;
      if (slug === 'entre-tantas-flores-de-dia') return innerWidth < 760 ? 1.35 : 1.04;
      if (slug === 'roisin') return 1.08 + explore * .16;
      if (slug === 'hugo-box') return 1.08 + explore * .45;
      return 1.08;
    }
    let dustinVisited = false, dustinEpilogueTimer = null;
    let puzzleVisited = false, puzzleReassembled = false, clockVisited = false, wineVisited = false, deltoyaVisited = false;
    let ajenjoVisited = false;
    let cameraFlashTimer = null;
    function fireAjenjoFlash() {
      soundscape?.flash?.();
      stage.classList.remove('has-flash-burst');
      void stage.offsetWidth;
      stage.classList.add('has-flash-burst');
      clearTimeout(cameraFlashTimer);
      cameraFlashTimer = setTimeout(() => {
        stage.classList.remove('has-flash-burst');
      }, 420);
    }
    function firePuzzleSnap() {
      soundscape?.puzzleSnap?.();
    }
    function fireSwissClock() {
      soundscape?.swissClock?.();
    }
    let julioRaf = null, julioPointerOffset = 0, julioTargetOffset = 0, julioPullImpulse = 0;
    function ensureJulioPuppetRig(scene) {
      let rig = scene.querySelector('.julio-puppet-rig');
      if (rig) return rig;
      rig = svgNode('svg', {
        viewBox: '0 0 1700 2048',
        preserveAspectRatio: state.fit ? 'xMidYMid meet' : 'xMidYMid slice',
        'aria-hidden': 'true',
        focusable: 'false',
        class: 'julio-puppet-rig',
        'data-julio-rig': ''
      });
      rig.style.position = 'absolute';
      rig.style.inset = '0';
      rig.style.width = '100%';
      rig.style.height = '100%';
      rig.style.pointerEvents = 'none';
      rig.style.zIndex = '2';
      rig.style.willChange = 'transform';

      const bgPatch = svgNode('image', {
        'data-julio-bg-patch': '',
        x: 930,
        y: 960,
        width: 410,
        height: 550,
        preserveAspectRatio: 'none',
        href: '/images/catalogo/julio-iglesias-bg-patch.webp'
      });
      const threadPath = svgNode('path', {
        'data-julio-thread': '',
        d: 'M980,1320 L995,1490',
        stroke: 'rgba(218, 218, 218, 0.85)',
        'stroke-width': '2.2',
        'stroke-linecap': 'round',
        fill: 'none'
      });
      const shadowGroup = svgNode('g', {
        'data-julio-arm-shadow': '',
        opacity: '0.26'
      });
      const shadowImg = svgNode('image', {
        x: 965,
        y: 1039,
        width: 280,
        height: 335,
        preserveAspectRatio: 'none',
        href: '/images/catalogo/julio-iglesias-arm-mic.webp'
      });
      shadowImg.style.filter = 'brightness(0.08) blur(4px)';
      shadowGroup.append(shadowImg);

      const armGroup = svgNode('g', {
        'data-julio-arm': ''
      });
      const armImg = svgNode('image', {
        x: 960,
        y: 1030,
        width: 280,
        height: 335,
        preserveAspectRatio: 'none',
        href: '/images/catalogo/julio-iglesias-arm-mic.webp'
      });
      armGroup.append(armImg);

      const cordPath = svgNode('path', {
        'data-julio-cord': '',
        d: 'M1204,1244 C1218,1292 1265,1328 1324,1350',
        stroke: '#8e2226',
        'stroke-width': '5.2',
        'stroke-linecap': 'round',
        fill: 'none'
      });

      rig.append(bgPatch, threadPath, shadowGroup, armGroup, cordPath);
      const pan = $('.art-pan', scene) || scene;
      pan.appendChild(rig);
      return rig;
    }
    function applyJulioArmAngle(rig, angleDeg) {
      if (!rig) return;
      const clamped = clamp(angleDeg, -16, 6);
      rig.dataset.armAngle = clamped.toFixed(2);
      const armGroup = rig.querySelector('[data-julio-arm]');
      const shadowGroup = rig.querySelector('[data-julio-arm-shadow]');
      const cordPath = rig.querySelector('[data-julio-cord]');
      const threadPath = rig.querySelector('[data-julio-thread]');
      if (armGroup) armGroup.setAttribute('transform', `rotate(${clamped.toFixed(2)} 1022 1317)`);
      if (shadowGroup) shadowGroup.setAttribute('transform', `rotate(${clamped.toFixed(2)} 1027 1326)`);
      const rad = (clamped * Math.PI) / 180;
      const cosA = Math.cos(rad), sinA = Math.sin(rad);
      if (cordPath) {
        const dx = 1204 - 1022, dy = 1244 - 1317;
        const mx = 1022 + dx * cosA - dy * sinA;
        const my = 1317 + dx * sinA + dy * cosA;
        cordPath.setAttribute('d', `M${mx.toFixed(1)},${my.toFixed(1)} C${(mx + 14).toFixed(1)},${(my + 48).toFixed(1)} 1265,1328 1324,1350`);
      }
      if (threadPath) {
        const tdx = 980 - 1022, tdy = 1320 - 1317;
        const tx = 1022 + tdx * cosA - tdy * sinA;
        const ty = 1317 + tdx * sinA + tdy * cosA;
        threadPath.setAttribute('d', `M${tx.toFixed(1)},${ty.toFixed(1)} L995,1490`);
      }
    }
    let cantinLastProgress = null, cantinDirection = 0, cantinPuffCount = 1;
    function ensureCantinflowersSmokeRig(scene) {
      let rig = scene.querySelector('.cantinflowers-smoke-rig');
      if (rig) return rig;
      rig = svgNode('svg', {
        viewBox: '0 0 3656 2456',
        preserveAspectRatio: state.fit ? 'xMidYMid meet' : 'xMidYMid slice',
        'aria-hidden': 'true',
        focusable: 'false',
        class: 'cantinflowers-smoke-rig',
        'data-cantinflowers-rig': ''
      });
      const defs = svgNode('defs');
      const emberGrad = svgNode('radialGradient', { id: 'cantin-ember-grad', cx: '50%', cy: '50%', r: '50%' });
      emberGrad.append(
        svgNode('stop', { offset: '0%', 'stop-color': '#fff6c2', 'stop-opacity': '1' }),
        svgNode('stop', { offset: '34%', 'stop-color': '#ff6a00', 'stop-opacity': '0.95' }),
        svgNode('stop', { offset: '68%', 'stop-color': '#e01e00', 'stop-opacity': '0.62' }),
        svgNode('stop', { offset: '100%', 'stop-color': '#ff2a00', 'stop-opacity': '0' })
      );
      const smokeGrad = svgNode('radialGradient', { id: 'cantin-smoke-grad', cx: '50%', cy: '50%', r: '50%' });
      smokeGrad.append(
        svgNode('stop', { offset: '0%', 'stop-color': '#f4f6f8', 'stop-opacity': '0.68' }),
        svgNode('stop', { offset: '52%', 'stop-color': '#d8dee6', 'stop-opacity': '0.36' }),
        svgNode('stop', { offset: '100%', 'stop-color': '#bac4d0', 'stop-opacity': '0' })
      );
      defs.append(emberGrad, smokeGrad);
      rig.append(defs);

      const emberGroup = svgNode('g', { 'data-cantin-ember': '' });
      const emberHalo = svgNode('circle', {
        'data-cantin-ember-halo': '',
        cx: '2126',
        cy: '1695',
        r: '86',
        fill: 'url(#cantin-ember-grad)',
        opacity: '0'
      });
      const emberCore = svgNode('ellipse', {
        'data-cantin-ember-core': '',
        cx: '2126',
        cy: '1695',
        rx: '19',
        ry: '15',
        transform: 'rotate(-36 2126 1695)',
        fill: '#ff7b1a',
        opacity: '0'
      });
      const emberHotspot = svgNode('circle', {
        'data-cantin-ember-hotspot': '',
        cx: '2127',
        cy: '1696',
        r: '8',
        fill: '#fff5ba',
        opacity: '0'
      });
      emberGroup.append(emberHalo, emberCore, emberHotspot);

      const cigSmokeGroup = svgNode('g', { 'data-cantin-cig-smoke': '', fill: 'none', 'stroke-linecap': 'round' });
      for (let i = 0; i < 3; i++) {
        cigSmokeGroup.append(svgNode('path', {
          'data-cantin-wisp': String(i),
          d: 'M2126,1688 C2145,1560 2085,1420 2135,1260',
          stroke: i === 0 ? 'rgba(244, 247, 250, 0.62)' : i === 1 ? 'rgba(222, 230, 238, 0.46)' : 'rgba(255, 248, 238, 0.38)',
          'stroke-width': String(18 + i * 11),
          opacity: '0'
        }));
      }

      const mouthSmokeGroup = svgNode('g', { 'data-cantin-mouth-smoke': '' });
      for (let i = 0; i < 5; i++) {
        const puffGroup = svgNode('g', { 'data-cantin-puff': String(i), opacity: '0' });
        puffGroup.append(
          svgNode('ellipse', {
            cx: '0',
            cy: '0',
            rx: String(95 + i * 28),
            ry: String(58 + i * 18),
            fill: 'url(#cantin-smoke-grad)'
          }),
          svgNode('path', {
            d: 'M-55,10 C-15,-42 48,-36 85,8 C42,38 -18,36 -55,10 Z',
            fill: 'rgba(245, 247, 250, 0.28)'
          })
        );
        mouthSmokeGroup.append(puffGroup);
      }

      rig.append(emberGroup, cigSmokeGroup, mouthSmokeGroup);
      const pan = $('.art-pan', scene) || scene;
      pan.appendChild(rig);
      return rig;
    }
    function applyCantinflowersDrag(rig, rawProgress, puffCount = 1) {
      if (!rig) return;
      const p = clamp(rawProgress, 0, 1);
      const mult = clamp(puffCount, 1, 8);
      // Inhale peaks in the first half of the scroll pass; exhale billows out right after.
      const inhale = Math.pow(Math.sin(clamp(p / 0.68, 0, 1) * Math.PI), 0.85);
      const emberPulse = clamp(inhale * (0.85 + Math.min(0.35, (mult - 1) * 0.06)) + Math.sin(p * Math.PI * 5) * 0.12 * inhale, 0, 1);
      const exhale = smooth(clamp((p - 0.14) / 0.82, 0, 1));
      const smokeAlive = Math.sin(p * Math.PI);

      rig.dataset.dragProgress = p.toFixed(3);
      rig.dataset.puffCount = String(mult);
      rig.dataset.emberGlow = emberPulse.toFixed(3);

      const halo = rig.querySelector('[data-cantin-ember-halo]');
      const core = rig.querySelector('[data-cantin-ember-core]');
      const hotspot = rig.querySelector('[data-cantin-ember-hotspot]');
      if (halo) {
        halo.setAttribute('r', (64 + emberPulse * 88).toFixed(1));
        halo.setAttribute('opacity', (0.18 + emberPulse * 0.82).toFixed(3));
      }
      if (core) {
        core.setAttribute('rx', (17 + emberPulse * 9).toFixed(1));
        core.setAttribute('ry', (13 + emberPulse * 7).toFixed(1));
        core.setAttribute('opacity', (0.28 + emberPulse * 0.72).toFixed(3));
      }
      if (hotspot) {
        hotspot.setAttribute('r', (5 + emberPulse * 8.5).toFixed(1));
        hotspot.setAttribute('opacity', (0.15 + emberPulse * 0.85).toFixed(3));
      }

      const wisps = rig.querySelectorAll('[data-cantin-wisp]');
      wisps.forEach((wisp, idx) => {
        const wProg = clamp((p - idx * 0.08) / 0.84, 0, 1);
        const rise = wProg * (390 + idx * 95);
        const sway1 = Math.sin(p * 6.2 + idx * 1.7) * (42 + idx * 16);
        const sway2 = Math.cos(p * 5.4 + idx * 2.1) * (68 + idx * 22);
        const x0 = 2126 + (idx - 1) * 8;
        const y0 = 1686;
        const d = `M${x0},${y0} C${(x0 + sway1).toFixed(1)},${(y0 - rise * 0.36).toFixed(1)} ${(x0 - sway2).toFixed(1)},${(y0 - rise * 0.72).toFixed(1)} ${(x0 + sway2 * 0.65).toFixed(1)},${(y0 - rise).toFixed(1)}`;
        wisp.setAttribute('d', d);
        wisp.setAttribute('opacity', (smokeAlive * (0.58 - idx * 0.11) * Math.min(1.25, 0.85 + mult * 0.08)).toFixed(3));
      });

      const puffs = rig.querySelectorAll('[data-cantin-puff]');
      puffs.forEach((puff, idx) => {
        const stagger = idx * 0.11;
        const localT = clamp((exhale - stagger) / Math.max(0.22, 1 - stagger), 0, 1);
        if (localT <= 0.005) {
          puff.setAttribute('opacity', '0');
          return;
        }
        // Start at Cantinflas's parted lips (1345, 1344) and curl outward/upward toward the cigarette & plates
        const startX = 1358;
        const startY = 1346;
        const driftX = localT * (280 + idx * 78) + Math.sin(localT * Math.PI * 2 + idx) * 34;
        const driftY = -localT * (195 + idx * 64) - Math.pow(localT, 1.5) * 90;
        const scale = 0.28 + localT * (1.15 + idx * 0.22) * Math.min(1.35, 0.92 + mult * 0.07);
        const rot = -14 + localT * (28 + idx * 9) * (idx % 2 === 0 ? 1 : -1);
        const op = Math.sin(localT * Math.PI) * (0.76 - idx * 0.09) * Math.min(1.2, 0.85 + mult * 0.08);
        puff.setAttribute('transform', `translate(${(startX + driftX).toFixed(1)} ${(startY + driftY).toFixed(1)}) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)})`);
        puff.setAttribute('opacity', clamp(op, 0, 0.92).toFixed(3));
      });
    }
    function stepJulioClockwork() {
      julioRaf = null;
      const isTestEnv = typeof window !== 'undefined' && (window.location.hostname === 'portfolio.test' || reduced.matches);
      const baseSlug = works[motion.pose.entry.index]?.slug;
      const incSlug = works[Math.min(motion.pose.entry.index + 1, works.length - 1)]?.slug;
      const julioActive = baseSlug === 'julio-iglesias-como-un-reloj-suizo' || incSlug === 'julio-iglesias-como-un-reloj-suizo';
      if (!julioActive || isTestEnv) return;
      julioPointerOffset += (julioTargetOffset - julioPointerOffset) * 0.14;
      julioPullImpulse *= 0.90;
      const now = performance.now();
      const t = now * 0.0021;
      const clockWave = Math.sin(t) * 8.2 + Math.sin(t * 2.0) * 1.6 - 4.2;
      const scrollDrive = (motion.pose.phase === 'transition' ? motion.pose.progress : motion.pose.explore) * -5.5;
      const angle = clockWave + scrollDrive + julioPointerOffset + julioPullImpulse;
      const julioIdx = works.findIndex(w => w.slug === 'julio-iglesias-como-un-reloj-suizo');
      if (julioIdx >= 0 && scenes[julioIdx]) {
        const rig = ensureJulioPuppetRig(scenes[julioIdx]);
        applyJulioArmAngle(rig, angle);
      }
      julioRaf = requestAnimationFrame(stepJulioClockwork);
    }
    stage.addEventListener('pointermove', e => {
      if (works[state.index]?.slug !== 'julio-iglesias-como-un-reloj-suizo') return;
      const h = geometry.height || innerHeight || 1;
      julioTargetOffset = ((e.clientY / h) - 0.5) * 14;
    }, { passive: true });
    stage.addEventListener('pointerdown', () => {
      if (works[state.index]?.slug !== 'julio-iglesias-como-un-reloj-suizo') return;
      julioPullImpulse = -10.5;
      fireSwissClock();
    }, { passive: true });
    function fireWineClink() {
      soundscape?.wineClink?.();
    }
    function fireDeltoya() {
      soundscape?.deltoya?.();
    }
    let gameOverVisited = false, bboyTimer = null, bboyRewindTimer = null, isBreakdancing = false;
    function fireGameOver8Bit() {
      soundscape?.gameOver?.();
      if (!soundscape?.gameOver) {
        window.NAROA_SOUND?.gameOver?.();
      }
      const isTestEnv = typeof window !== 'undefined' && (window.location.hostname === 'portfolio.test' || reduced.matches);
      if (isTestEnv || isBreakdancing) return;

      clearTimeout(bboyTimer);
      clearTimeout(bboyRewindTimer);
      bboyTimer = setTimeout(() => {
        if (works[state.index]?.slug === 'game-over') {
          isBreakdancing = true;
          stage.classList.add('is-breakdance-stage');
          stickman.removeAttribute('hidden');
          stickman.classList.add('is-breakdancing');
          stickman.style.transform = '';
          stickRunner.style.transform = '';

          // A los 2.8s (a mitad de las vueltas del breakdance), el scroll vuelve a toda velocidad hacia arriba
          // Quien está usando el final («Más» abierto, foco de teclado en el pie o puntero sobre sus botones) no pierde lo
          // que tocaba: el rebobinado espera. Si entretanto sale de Game Over, no se le arrastra al origen: se apaga el baile.
          const endDance = () => {
            stage.classList.remove('is-breakdance-stage', 'is-breakdancing', 'is-supersonic-rewind');
            stickman.setAttribute('hidden', '');
            stickman.classList.remove('is-breakdancing');
            isBreakdancing = false;
          };
          const rewind = () => {
            if (works[state.index]?.slug !== 'game-over') { endDance(); return; }
            if (stage.classList.contains('is-more-open') || stage.querySelector('.art-view-actions:hover, .art-bottom :focus-visible')) { bboyRewindTimer = setTimeout(rewind, 1000); return; }
            stage.classList.add('is-supersonic-rewind');
            change(0);
            setTimeout(endDance, 1800);
          };
          bboyRewindTimer = setTimeout(rewind, 2800);
        }
      }, 1600);
    }
    // Huevo de Game Over: tres Enter seguidos (o tres toques al título) echan la moneda y aparece
    // «CONTINUE?» con cuenta atrás de recreativa. Es solo imagen: no toca el sonido, que en esta
    // obra es silencio. El enlace se crea aquí; no está en el HTML compilado.
    const CONTINUE_URL = 'https://github.com/borjamoskv';
    let coinCount = 0, coinAt = -Infinity, continueLink = null, continueTimer = null;
    function dismissContinue() {
      coinCount = 0;
      clearTimeout(continueTimer); continueTimer = null;
      if (!continueLink) return;
      continueLink.remove(); continueLink = null;
      delete stage.dataset.continue;
    }
    function insertCoin() {
      if (continueLink || state.quiet || works[state.index]?.slug !== 'game-over' || stage.classList.contains('is-supersonic-rewind')) return;
      const now = performance.now();
      coinCount = now - coinAt < 1600 ? coinCount + 1 : 1;
      coinAt = now;
      if (coinCount < 3) return;
      // La moneda detiene el rebobinado automático: quien la echa decide cuándo vuelve al origen.
      clearTimeout(bboyTimer); clearTimeout(bboyRewindTimer);
      if (isBreakdancing) {
        stage.classList.remove('is-breakdance-stage', 'is-breakdancing');
        stickman.setAttribute('hidden', '');
        stickman.classList.remove('is-breakdancing');
        isBreakdancing = false;
      }
      const link = continueLink = document.createElement('a');
      link.className = 'game-over-continue';
      link.href = CONTINUE_URL; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', 'Continue? Quién programó esta web: borjamoskv en GitHub (se abre en otra pestaña)');
      link.innerHTML = '<span>CONTINUE?</span><b data-continue-count aria-hidden="true"></b><i aria-hidden="true">↗</i>';
      // Va en la línea de interfaz, encima de «INSERT COIN»: nunca sobre la obra.
      const copy = $('[data-art-copy]', stage);
      if (copy) copy.before(link); else stage.append(link);
      stage.dataset.continue = 'on';
      // Sin efectos de movimiento no hay cuenta atrás ni vuelta forzada: se queda hasta que el visitante se va.
      if (reduced.matches) return;
      let left = 9;
      const count = link.querySelector('[data-continue-count]');
      const tick = () => {
        if (continueLink !== link) return;
        // Con el puntero o el foco encima, o en «Solo obra», la cuenta espera.
        if (left < 9 && (state.quiet || link.matches(':hover,:focus-visible'))) { continueTimer = setTimeout(tick, 1000); return; }
        if (left < 0) { dismissContinue(); change(0); return; }
        count.textContent = String(left--);
        continueTimer = setTimeout(tick, 1000);
      };
      tick();
    }
    let lauraVisited = false, lauraTimer = null, isLauraZooming = false, lauraPauseDistance = 0;
    let lauraLastProgress = null, lauraDirection = 0, lauraVaivenCount = 1;
    function fireLauraLorePause() {
      const isTestEnv = typeof window !== 'undefined' && (window.location.hostname === 'portfolio.test' || reduced.matches);
      if (isBreakdancing) return;
      isLauraZooming = false;
      lauraPauseDistance = motion.current;
      const lauraScene = stage.querySelector('.art-scene[data-work="lauralore"]');
      const lauraImg = images[state.index] || (lauraScene && lauraScene.querySelector('img'));
      if (lauraScene && lauraImg) {
        stage.classList.add('is-eguzkilore-stage');
        lauraScene.classList.add('is-eguzkilore-active');
        lauraImg.style.transformOrigin = '38% 34%';
        if (!isTestEnv) soundscape?.eguzkilore?.();
      }
      if (isTestEnv) return;
      clearTimeout(lauraTimer);
      lauraTimer = setTimeout(() => {
        if (lauraScene && lauraVaivenCount <= 1) {
          stage.classList.remove('is-eguzkilore-stage');
          lauraScene.classList.remove('is-eguzkilore-active');
        }
      }, 3600);
    }
    let ezquerraVisited = false, ezquerraDazedTimer = null, punchVisited = false, canPeelVisited = false;
    function fireEzquerraDazed() {
      const isTestEnv = typeof window !== 'undefined' && (window.location.hostname === 'portfolio.test' || reduced.matches);
      if (isTestEnv) return;
      const ezquerraImg = images[state.index] || stage.querySelector('.art-scene[data-work="jose-manuel-ezquerra"] img');
      if (!ezquerraImg) return;
      stage.classList.add('is-ezquerra-dazed');
      ezquerraImg.classList.remove('is-dazed');
      void ezquerraImg.offsetWidth;
      ezquerraImg.classList.add('is-dazed');
      clearTimeout(ezquerraDazedTimer);
      ezquerraDazedTimer = setTimeout(() => {
        stage.classList.remove('is-ezquerra-dazed');
        ezquerraImg.classList.remove('is-dazed');
      }, 3000);
    }
    let candyTimer = null, candyStep = 0;
    const candyFrames = [
      '/images/catalogo/can-dy-queen-01.jpg',
      '/images/catalogo/can-dy-queen-02.jpg',
      '/images/catalogo/can-dy-queen-03.jpg',
      '/images/catalogo/can-dy-queen-04.jpg',
      '/images/catalogo/can-dy-queen-03.jpg',
      '/images/catalogo/can-dy-queen-02.jpg'
    ];
    function startCandySlowMo() {
      if (candyTimer) return;
      candyTimer = setInterval(() => {
        if (works[state.index]?.slug !== 'can-dy-queen') {
          clearInterval(candyTimer);
          candyTimer = null;
          return;
        }
        candyStep = (candyStep + 1) % candyFrames.length;
        if (images[state.index]) {
          images[state.index].src = candyFrames[candyStep];
        }
      }, 500);
    }
    // Miradas por permanencia: el slow-motion de Can-dy Queen, generalizado. Si el scroll lleva
    // DWELL_MS parado sobre una obra con varias fotos, la escena funde a la siguiente y sigue
    // rotando. En cuanto la cámara se mueve vuelve la foto principal, así que toda la
    // coreografía del recorrido trabaja siempre sobre la misma imagen.
    const DWELL_MS = 2500, DWELL_LEAD_MS = 1500, DWELL_FADE_MS = 900;
    const dwell = { index: -1, photo: 0, timer: null, token: 0, ghost: null, ghostTimer: null, alt: '' };
    const dwellTicks = document.createElement('span');
    dwellTicks.className = 'art-dwell-ticks'; dwellTicks.setAttribute('aria-hidden', 'true'); dwellTicks.hidden = true;
    $('[data-counter]', stage)?.after(dwellTicks);
    function dwellPhotos(i) {
      const p = works[i];
      // El retrato inaugural queda limpio; el puzzle, Can-dy Queen y el brazo de Julio Iglesias ya mueven su propia imagen;
      // Mario conserva la corbata a la vista para el revelado; Game Over es una pantalla en negro.
      if (!p || p.photos.length < 2 || (i === 0 && heroThresholdEl) || p.interaction === 'puzzle' || p.slug === 'can-dy-queen' || p.slug === 'julio-iglesias-como-un-reloj-suizo' || p.slug === 'mario-moreno' || p.slug === 'game-over') return null;
      const first = Math.max(0, p.photos.findIndex(photo => photo.src === p.cover));
      return p.photos.map((_, k) => p.photos[(first + k) % p.photos.length]);
    }
    function dwellBlocked() {
      return reduced.matches || state.fit || state.quiet || document.hidden || !!document.querySelector('dialog[open]') || document.body.classList.contains('is-lens');
    }
    function paintDwell() {
      const list = reduced.matches ? null : dwellPhotos(state.index);
      dwellTicks.hidden = !list;
      if (!list) return;
      if (dwellTicks.childElementCount !== list.length) dwellTicks.replaceChildren(...list.map(() => document.createElement('i')));
      const shown = dwell.index === state.index ? dwell.photo : 0;
      Array.from(dwellTicks.children).forEach((tick, k) => tick.classList.toggle('is-on', k === shown));
    }
    function dropDwellGhost() {
      clearTimeout(dwell.ghostTimer); dwell.ghostTimer = null;
      dwell.ghost?.remove(); dwell.ghost = null;
    }
    // La foto saliente se copia a un lienzo que se desvanece sobre la entrante: un fundido real
    // sin un segundo <img>, para no pasar de tres imágenes cargadas en escena.
    function dwellGhost(img, fade) {
      dropDwellGhost();
      if (!fade || !img.complete || !img.naturalWidth) return null;
      const canvas = document.createElement('canvas');
      let context = null;
      try { context = canvas.getContext('2d'); } catch {}
      if (!context) return null;
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      try { context.drawImage(img, 0, 0); } catch { return null; }
      const painted = getComputedStyle(img);
      canvas.className = 'art-dwell-ghost'; canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, { objectPosition: painted.objectPosition, transform: painted.transform, transformOrigin: painted.transformOrigin, filter: painted.filter, transitionDuration: `${fade}ms` });
      img.after(canvas);
      dwell.ghost = canvas;
      // El lienzo aguanta hasta que la foto entrante está decodificada; solo entonces se va.
      return () => requestAnimationFrame(() => {
        if (dwell.ghost !== canvas) return;
        // Sin un estilo ya calculado a opacidad 1 no habría transición: el lienzo se iría de golpe.
        void getComputedStyle(canvas).opacity;
        canvas.style.opacity = '0';
        dwell.ghostTimer = setTimeout(dropDwellGhost, fade + 80);
      });
    }
    function settleDwell(img, release) {
      if (release) (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(release);
    }
    function haltDwell() { clearTimeout(dwell.timer); dwell.timer = null; dwell.token++; }
    function showDwell(i, step, url) {
      const img = images[i], list = dwellPhotos(i);
      if (!img || !list) return;
      const release = dwellGhost(img, DWELL_FADE_MS);
      if (dwell.index !== i) { dwell.index = i; dwell.alt = img.alt; }
      dwell.photo = step;
      img.src = url;
      img.alt = step ? `${works[i].title} — ${list[step].caption}` : dwell.alt;
      img.style.objectPosition = step ? '50% 50%' : '';
      // Las otras miradas se enseñan con encuadre neutro; la principal recupera su cámara.
      if (step) { img.style.transformOrigin = '50% 50%'; img.style.transform = 'scale(1.08000)'; } else render();
      paintDwell();
      settleDwell(img, release);
      armDwell(DWELL_MS + DWELL_FADE_MS);
    }
    function resetDwell(fade = 320) {
      haltDwell();
      if (dwell.index < 0) return;
      const i = dwell.index, img = images[i], showing = dwell.photo;
      dwell.index = -1; dwell.photo = 0;
      if (img) {
        if (showing && img.hasAttribute('src')) {
          const release = dwellGhost(img, fade);
          img.src = coverSrc(works[i].cover, img);
          settleDwell(img, release);
        }
        img.alt = dwell.alt; img.style.objectPosition = '';
      }
      paintDwell();
    }
    function armDwell(wait = DWELL_MS) {
      haltDwell();
      const token = dwell.token, i = state.index;
      const travelling = motion.pose.phase === 'transition' && motion.pose.progress > 0;
      if (dwellBlocked() || travelling || !dwellPhotos(i)) return;
      dwell.timer = setTimeout(() => {
        dwell.timer = null;
        if (token !== dwell.token || dwellBlocked()) return;
        const img = images[i], list = dwellPhotos(i);
        const busy = isLauraZooming || isBreakdancing || stage.classList.contains('is-ezquerra-dazed') || stage.classList.contains('is-eguzkilore-stage');
        if (busy || !img?.complete || !img.naturalWidth) { armDwell(); return; }
        // Solo se pide la foto siguiente, y solo cuando el visitante ya se ha quedado un rato.
        const step = ((dwell.index === i ? dwell.photo : 0) + 1) % list.length;
        const url = step
          ? artSrc(list[step].src, { width: stage.offsetWidth + 20, height: stage.offsetHeight + 20 }, list[step].width / list[step].height)
          : coverSrc(works[i].cover, img);
        const loader = new Image();
        loader.src = url;
        let loaded = loader.complete && !!loader.naturalWidth;
        const ready = loaded ? null : (loader.decode ? loader.decode() : new Promise((resolve, reject) => {
          loader.addEventListener('load', resolve, { once: true }); loader.addEventListener('error', reject, { once: true });
        })).then(() => { loaded = true; });
        ready?.catch(() => {});
        const turn = () => { if (token === dwell.token && !dwellBlocked()) showDwell(i, step, url); };
        dwell.timer = setTimeout(() => {
          dwell.timer = null;
          // Si la foto aún no ha llegado se espera a que llegue; si falla, la obra se queda como está.
          if (loaded) turn(); else ready.then(turn, () => {});
        }, DWELL_LEAD_MS);
      }, Math.max(0, wait - DWELL_LEAD_MS));
    }
    $$('dialog').forEach(dialog => dialog.addEventListener('close', () => armDwell()));
    document.addEventListener('visibilitychange', () => { if (document.hidden) haltDwell(); else armDwell(); });
    // Sin efectos no hay cambios automáticos: «Pausar efectos» es también la pausa de las miradas.
    reduced.addEventListener('change', () => { resetDwell(0); paintDwell(); armDwell(); });
    let stickman = stage.querySelector('[data-stickman]');
    if (!stickman) {
      stickman = document.createElement('div');
      stickman.className = 'art-stickman';
      stickman.setAttribute('data-stickman', '');
      stickman.setAttribute('aria-hidden', 'true');
      stickman.setAttribute('hidden', '');
      stickman.innerHTML = `<div class="stickman-runner" data-stick-runner><svg viewBox="0 0 110 120" class="stickman-svg" aria-hidden="true">
        <ellipse data-stick-shadow cx="50" cy="103" rx="18" ry="2.6" fill="rgba(247,213,148,0.28)" />
        <path data-stick-scarf-gold d="M52,34 Q30,24 10,38" stroke="#f7d594" stroke-width="1.8" stroke-linecap="round" fill="none" opacity="0.78" />
        <path data-stick-scarf d="M54,32 Q34,28 16,36" stroke="#fffdf4" stroke-width="2.6" stroke-linecap="round" fill="none" opacity="0.92" />
        <polyline data-stick-hair points="49,10 54,3 57,10 63,4 62,12" stroke="#fffdf4" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none" />
        <circle data-stick-head cx="58" cy="20" r="9.5" stroke="#fffdf4" stroke-width="3.2" fill="#070706" />
        <circle data-stick-eye cx="62" cy="18.5" r="1.8" fill="#fffdf4" />
        <line data-stick-torso x1="56" y1="29" x2="50" y2="62" stroke="#fffdf4" stroke-width="3.8" stroke-linecap="round" />
        <polyline data-stick-arm-l points="55,36 39,48 29,39" stroke="#fffdf4" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none" />
        <polyline data-stick-arm-r points="55,36 69,46 81,34" stroke="#fffdf4" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none" />
        <polyline data-stick-leg-l points="50,62 34,82 22,102" stroke="#fffdf4" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" fill="none" />
        <polyline data-stick-leg-r points="50,62 68,80 80,100" stroke="#fffdf4" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" fill="none" />
        <line data-stick-dust-1 x1="26" y1="98" x2="6" y2="98" stroke="rgba(255,253,244,0.82)" stroke-width="2.6" stroke-linecap="round" />
        <line data-stick-dust-2 x1="32" y1="105" x2="12" y2="105" stroke="rgba(255,253,244,0.55)" stroke-width="2.2" stroke-linecap="round" />
        <circle data-stick-spark cx="18" cy="93" r="2.2" fill="rgba(255,253,244,0.85)" />
        <circle data-stick-spark-2 cx="10" cy="88" r="1.7" fill="rgba(247,213,148,0.9)" />
        <circle data-stick-spark-3 cx="24" cy="97" r="1.4" fill="rgba(237,188,164,0.85)" />
      </svg></div>`;
      stage.appendChild(stickman);
    }
    const stickSvg = stickman.querySelector('svg');
    if (stickSvg && !stickSvg.querySelector('[data-stick-scarf-gold]')) {
      const ns = 'http://www.w3.org/2000/svg';
      const shadow = document.createElementNS(ns, 'ellipse');
      shadow.setAttribute('data-stick-shadow', '');
      shadow.setAttribute('cx', '50'); shadow.setAttribute('cy', '103');
      shadow.setAttribute('rx', '18'); shadow.setAttribute('ry', '2.6');
      shadow.setAttribute('fill', 'rgba(247,213,148,0.28)');
      const scarfGold = document.createElementNS(ns, 'path');
      scarfGold.setAttribute('data-stick-scarf-gold', '');
      scarfGold.setAttribute('d', 'M52,34 Q30,24 10,38');
      scarfGold.setAttribute('stroke', '#f7d594');
      scarfGold.setAttribute('stroke-width', '1.8');
      scarfGold.setAttribute('stroke-linecap', 'round');
      scarfGold.setAttribute('fill', 'none');
      scarfGold.setAttribute('opacity', '0.78');
      const sp2 = document.createElementNS(ns, 'circle');
      sp2.setAttribute('data-stick-spark-2', '');
      sp2.setAttribute('cx', '10'); sp2.setAttribute('cy', '88'); sp2.setAttribute('r', '1.7');
      sp2.setAttribute('fill', 'rgba(247,213,148,0.9)');
      const sp3 = document.createElementNS(ns, 'circle');
      sp3.setAttribute('data-stick-spark-3', '');
      sp3.setAttribute('cx', '24'); sp3.setAttribute('cy', '97'); sp3.setAttribute('r', '1.4');
      sp3.setAttribute('fill', 'rgba(237,188,164,0.85)');
      stickSvg.prepend(shadow, scarfGold);
      stickSvg.append(sp2, sp3);
    }
    let stickKutxa = stickman.querySelector('[data-stick-kutxa]');
    if (!stickKutxa) {
      stickKutxa = document.createElement('div');
      stickKutxa.className = 'stickman-kutxa-box';
      stickKutxa.setAttribute('data-stick-kutxa', '');
      stickKutxa.setAttribute('aria-hidden', 'true');
      stickKutxa.setAttribute('hidden', '');
      stickKutxa.innerHTML = `<svg viewBox="0 0 128 120" class="kutxa-box-svg" aria-hidden="true">
        <ellipse data-kutxa-shadow cx="66" cy="105" rx="34" ry="4" fill="rgba(247,213,148,0.34)" />
        <polygon points="36,68 94,68 88,103 42,103" fill="#0d3b3e" stroke="#2dd4bf" stroke-width="1.5" opacity="0.88" />
        <g data-kutxa-peek opacity="0">
          <polyline points="52,68 57,54 63,68 70,53 75,68" fill="#070706" stroke="#fffdf4" stroke-width="2.2" stroke-linejoin="round" />
          <circle cx="59" cy="63" r="1.6" fill="#f7d594" />
          <circle cx="69" cy="63" r="1.6" fill="#f7d594" />
        </g>
        <rect x="36" y="68" width="58" height="35" rx="2.5" fill="#1e140f" stroke="#f7d594" stroke-width="2.6" />
        <line x1="39" y1="76" x2="91" y2="76" stroke="#ec4899" stroke-width="2" opacity="0.85" />
        <line x1="39" y1="95" x2="91" y2="95" stroke="#2dd4bf" stroke-width="1.8" opacity="0.82" />
        <circle cx="65" cy="86" r="3.2" fill="#f7d594" opacity="0.85" />
        <circle cx="60" cy="81" r="1.4" fill="#f7d594" opacity="0.85" />
        <circle cx="65" cy="79.5" r="1.4" fill="#f7d594" opacity="0.85" />
        <circle cx="70" cy="81" r="1.4" fill="#f7d594" opacity="0.85" />
        <g data-kutxa-lid transform="rotate(46 94 68)">
          <rect x="34" y="61" width="62" height="7" rx="2" fill="#291a12" stroke="#fffdf4" stroke-width="2.4" />
          <line x1="38" y1="64.5" x2="92" y2="64.5" stroke="#f7d594" stroke-width="1.6" />
        </g>
      </svg>`;
      stickman.appendChild(stickKutxa);
    }
    const kutxaLid = stickKutxa.querySelector('[data-kutxa-lid]');
    const kutxaPeek = stickKutxa.querySelector('[data-kutxa-peek]');
    let kutxaSoundFired = false;
    const stickRunner = stickman.querySelector('[data-stick-runner]') || stickman;
    const stickShadow = stickman.querySelector('[data-stick-shadow]');
    const stickHead = stickman.querySelector('[data-stick-head]');
    const stickEye = stickman.querySelector('[data-stick-eye]');
    const stickHair = stickman.querySelector('[data-stick-hair]');
    const stickTorso = stickman.querySelector('[data-stick-torso]');
    const stickScarf = stickman.querySelector('[data-stick-scarf]');
    const stickScarfGold = stickman.querySelector('[data-stick-scarf-gold]');
    const stickArmL = stickman.querySelector('[data-stick-arm-l]');
    const stickArmR = stickman.querySelector('[data-stick-arm-r]');
    const stickLegL = stickman.querySelector('[data-stick-leg-l]');
    const stickLegR = stickman.querySelector('[data-stick-leg-r]');
    const stickDust1 = stickman.querySelector('[data-stick-dust-1]');
    const stickDust2 = stickman.querySelector('[data-stick-dust-2]');
    const stickSpark = stickman.querySelector('[data-stick-spark]');
    const stickSpark2 = stickman.querySelector('[data-stick-spark-2]');
    const stickSpark3 = stickman.querySelector('[data-stick-spark-3]');
    let lastStickFraction = 0;
    let stickDirection = 1;

    const MAX_KISS_CUTOUTS = 12;
    const pensadoraLipsUrl = '/images/catalogo/la-pensadora-lips.webp';
    let kissStage = stage.querySelector('[data-kiss-stage]');
    if (!kissStage) {
      kissStage = document.createElement('div');
      kissStage.className = 'art-kiss-stage';
      kissStage.setAttribute('data-kiss-stage', '');
      kissStage.setAttribute('aria-hidden', 'true');
      kissStage.setAttribute('hidden', '');
      for (let k = 0; k < MAX_KISS_CUTOUTS; k++) {
        const cutout = document.createElement('div');
        cutout.className = 'pensadora-kiss-cutout';
        cutout.setAttribute('data-kiss-cutout', String(k));
        const lips = document.createElement('div');
        lips.className = 'pensadora-kiss-lips';
        lips.style.backgroundImage = `url("${pensadoraLipsUrl}")`;
        cutout.appendChild(lips);
        kissStage.appendChild(cutout);
      }
      stage.appendChild(kissStage);
    }
    const kissCutouts = Array.from(kissStage.querySelectorAll('[data-kiss-cutout]'));
    // Dispersión orgánica por mejillas, frente, cuello y sien de Freddie (evitando tapar ojos/nariz y sin solaparse)
    const KISS_LANDING_OFFSETS = [
      { dx: -0.095, dy: 0.055, arc: -0.14, rot: -14, scale: 0.72, stagger: 0.00 }, // mejilla izquierda
      { dx: 0.125, dy: -0.135, arc: -0.22, rot: 12, scale: 0.64, stagger: 0.05 },  // frente derecha
      { dx: -0.155, dy: -0.085, arc: -0.18, rot: -21, scale: 0.60, stagger: 0.09 }, // sien izquierda
      { dx: 0.140, dy: 0.085, arc: -0.12, rot: 16, scale: 0.62, stagger: 0.13 },   // mejilla/mandíbula derecha
      { dx: -0.045, dy: -0.165, arc: -0.25, rot: -7, scale: 0.66, stagger: 0.16 },  // frente central-izquierda
      { dx: -0.115, dy: 0.155, arc: -0.11, rot: 19, scale: 0.58, stagger: 0.19 },  // cuello izquierdo
      { dx: 0.195, dy: -0.035, arc: -0.20, rot: -15, scale: 0.56, stagger: 0.22 },  // pómulo exterior derecho
      { dx: 0.035, dy: 0.175, arc: -0.13, rot: 9, scale: 0.60, stagger: 0.25 },    // barbilla/cuello
      { dx: -0.195, dy: 0.015, arc: -0.17, rot: -12, scale: 0.54, stagger: 0.28 },  // pómulo exterior izquierdo
      { dx: 0.065, dy: -0.210, arc: -0.27, rot: 14, scale: 0.55, stagger: 0.31 },  // flequillo/frente alta
      { dx: 0.175, dy: 0.165, arc: -0.15, rot: -16, scale: 0.52, stagger: 0.34 },  // mano/muñeca derecha
      { dx: -0.150, dy: -0.185, arc: -0.24, rot: 8, scale: 0.52, stagger: 0.37 }    // sien alta izquierda
    ];
    let lastKissFraction = 0, kissDirection = 0, kissVolleyCount = 1, kissInSector = false;

    const pippiMonkeyUrl = '/images/catalogo/pippi-monkey-cutout.webp';
    const ROSETTA_STRING_COLORS = ['#ff2a55', '#ff8a1e', '#ffd628', '#38e54d', '#2bc4ff', '#9c4dff'];
    let monkeyStage = stage.querySelector('[data-monkey-stage]');
    if (!monkeyStage) {
      monkeyStage = document.createElement('div');
      monkeyStage.className = 'art-monkey-stage';
      monkeyStage.setAttribute('data-monkey-stage', '');
      monkeyStage.setAttribute('aria-hidden', 'true');
      monkeyStage.setAttribute('hidden', '');
      const stringsMarkup = ROSETTA_STRING_COLORS.map((col, idx) =>
        `<path class="rosetta-rainbow-string" data-guitar-string="${idx}" stroke="${col}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`
      ).join('');
      monkeyStage.innerHTML = `
        <svg class="rosetta-guitar-strings-svg" data-rosetta-strings viewBox="0 0 1000 1000" preserveAspectRatio="none">
          ${stringsMarkup}
        </svg>
        <div class="rosetta-guitar-shockwave" data-guitar-shockwave></div>
        <div class="pippi-monkey-cutout" data-pippi-monkey style="background-image:url(&quot;${pippiMonkeyUrl}&quot;)"></div>
      `;
      stage.appendChild(monkeyStage);
    }
    const pippiMonkeyEl = monkeyStage.querySelector('[data-pippi-monkey]');
    const guitarShockwaveEl = monkeyStage.querySelector('[data-guitar-shockwave]');
    const guitarStringEls = Array.from(monkeyStage.querySelectorAll('[data-guitar-string]'));
    let lastMonkeyFraction = 0, monkeyDirection = 0, monkeyStrumCount = 1, monkeyInSector = false, monkeyStrumFired = false;

    const INTERWORK_PAIRS = {
      'el-hombre-que-susurraba-a-las-estrellas->olinga-a-la-naranja': 'bowiestar'
    };
    const interworkState = {};
    Object.values(INTERWORK_PAIRS).forEach(k => {
      interworkState[k] = { count: 1, lastFrac: 0, dir: 0, inSector: false, fired: false };
    });

    let interworkStage = stage.querySelector('[data-interwork-stage]');
    if (!interworkStage) {
      interworkStage = document.createElement('div');
      interworkStage.className = 'art-interwork-stage';
      interworkStage.setAttribute('data-interwork-stage', '');
      interworkStage.setAttribute('aria-hidden', 'true');
      interworkStage.setAttribute('hidden', '');

      interworkStage.innerHTML = `
        <div class="iw-rig" data-fx="bowiestar" hidden>
          <div class="iw-bowie-star" data-bowie-star><i></i></div>
        </div>
      `;
      stage.appendChild(interworkStage);
    }
    const interworkRigs = {};
    Array.from(interworkStage.querySelectorAll('[data-fx]')).forEach(el => {
      interworkRigs[el.getAttribute('data-fx')] = el;
    });
    // El bindi de Olinga: la estrella de Bowie ya posada en su entrecejo. Vive dentro de su escena para ir con
    // la foto en reposo y al marcharse; solo aparece después de haberla visto llegar.
    const bindiIndex = works.findIndex(work => work.slug === 'olinga-a-la-naranja');
    let bindiEl = null, bindiLanded = false;
    if (bindiIndex >= 0) {
      bindiEl = document.createElement('div');
      bindiEl.className = 'iw-bindi';
      bindiEl.setAttribute('aria-hidden', 'true');
      bindiEl.append(Object.assign(document.createElement('div'), { className: 'iw-bowie-star' }));
      bindiEl.firstChild.append(document.createElement('i'));
      ($('.art-pan', scenes[bindiIndex]) || scenes[bindiIndex]).append(bindiEl);
    }

    function updateStickmanPose(phase, leapArc = 0, portalStyle = 0) {
      const isFlip = portalStyle === 1 && leapArc > 0.05;
      const isGlide = portalStyle === 2;
      const bob = isGlide ? Math.sin(phase * 1.4) * 1.2 : Math.sin(phase * 2) * 2.4;
      const forwardLean = isGlide ? 3.2 : (1.8 + leapArc * 3.5);
      const headX = 58 + forwardLean + Math.cos(phase) * 1.5;
      const headY = 20 + bob - leapArc * 4;
      const shX = 55 + forwardLean * 0.75 + Math.cos(phase) * 1.1;
      const shY = 35 + bob - leapArc * 3;
      const hipX = 49, hipY = 62 + bob * 0.6 - leapArc * 2;

      if (stickShadow) {
        const shadowRx = Math.max(6, 18 * (1 - leapArc * 0.62) + Math.sin(phase * 2) * 2);
        const shadowOp = Math.max(0.08, 0.32 * (1 - leapArc * 0.7));
        stickShadow.setAttribute('rx', shadowRx.toFixed(1));
        stickShadow.setAttribute('opacity', shadowOp.toFixed(2));
      }
      if (stickHead) {
        stickHead.setAttribute('cx', headX.toFixed(1));
        stickHead.setAttribute('cy', headY.toFixed(1));
      }
      if (stickEye) {
        stickEye.setAttribute('cx', (headX + 4.2).toFixed(1));
        stickEye.setAttribute('cy', (headY - 1.5 - leapArc * 0.8).toFixed(1));
      }
      if (stickHair) {
        const hw = Math.sin(phase * 1.6) * 2.8 - leapArc * 2.2;
        stickHair.setAttribute('points', `${(headX - 9).toFixed(1)},${(headY - 9).toFixed(1)} ${(headX - 4 + hw).toFixed(1)},${(headY - 17.5).toFixed(1)} ${(headX - 1).toFixed(1)},${(headY - 10).toFixed(1)} ${(headX + 5 + hw).toFixed(1)},${(headY - 16.5).toFixed(1)} ${(headX + 4).toFixed(1)},${(headY - 8).toFixed(1)}`);
      }
      if (stickTorso) {
        stickTorso.setAttribute('x1', (headX - 2).toFixed(1));
        stickTorso.setAttribute('y1', (headY + 9).toFixed(1));
        stickTorso.setAttribute('x2', hipX.toFixed(1));
        stickTorso.setAttribute('y2', hipY.toFixed(1));
      }
      if (stickScarf) {
        const wave1 = Math.sin(phase * 1.9) * 6.5 - leapArc * 5;
        const wave2 = Math.cos(phase * 1.9) * 9 + leapArc * 7;
        stickScarf.setAttribute('d', `M${(shX - 1).toFixed(1)},${(shY - 2).toFixed(1)} C${(shX - 15).toFixed(1)},${(shY - 8 + wave1).toFixed(1)} ${(shX - 28).toFixed(1)},${(shY + 4 - wave1).toFixed(1)} ${(shX - 42).toFixed(1)},${(shY + 1 + wave2).toFixed(1)}`);
      }
      if (stickScarfGold) {
        const gWave1 = Math.cos(phase * 2.1) * 7.5 - leapArc * 4;
        const gWave2 = Math.sin(phase * 2.1) * 10 + leapArc * 8;
        stickScarfGold.setAttribute('d', `M${(shX - 2).toFixed(1)},${(shY).toFixed(1)} C${(shX - 18).toFixed(1)},${(shY - 4 + gWave1).toFixed(1)} ${(shX - 32).toFixed(1)},${(shY + 8 - gWave1).toFixed(1)} ${(shX - 47).toFixed(1)},${(shY + 3 + gWave2).toFixed(1)}`);
      }

      const strideAmp = isGlide ? 0.68 : 0.92;
      const thighL = isFlip
        ? 0.95 + leapArc * 0.45
        : Math.sin(phase) * strideAmp + 0.24 + leapArc * 0.65;
      const kneeLX = hipX + Math.sin(thighL) * 20;
      const kneeLY = hipY + Math.cos(thighL) * 20;
      const calfL = isFlip
        ? thighL - 1.35 * leapArc
        : thighL - Math.max(0.08, (Math.sin(phase - 0.65) + 0.45) * 0.95 + leapArc * 0.55);
      const footLX = kneeLX + Math.sin(calfL) * 20;
      const footLY = kneeLY + Math.cos(calfL) * 20;
      const toeLX = footLX + Math.cos(calfL) * 6.5;
      const toeLY = footLY - Math.sin(calfL) * 4.2;

      const thighR = isFlip
        ? 0.75 + leapArc * 0.5
        : Math.sin(phase + Math.PI) * strideAmp + 0.24 - leapArc * 0.45;
      const kneeRX = hipX + Math.sin(thighR) * 20;
      const kneeRY = hipY + Math.cos(thighR) * 20;
      const calfR = isFlip
        ? thighR - 1.35 * leapArc
        : thighR - Math.max(0.08, (Math.sin(phase + Math.PI - 0.65) + 0.45) * 0.95 + leapArc * 0.35);
      const footRX = kneeRX + Math.sin(calfR) * 20;
      const footRY = kneeRY + Math.cos(calfR) * 20;
      const toeRX = footRX + Math.cos(calfR) * 6.5;
      const toeRY = footRY - Math.sin(calfR) * 4.2;

      const armL = -Math.sin(phase) * 0.98 + leapArc * 0.85;
      const elbLX = shX + Math.sin(armL) * 15;
      const elbLY = shY + Math.cos(armL) * 15;
      const handLX = elbLX + Math.sin(armL + 0.95 + leapArc * 0.4) * 15;
      const handLY = elbLY + Math.cos(armL + 0.95 + leapArc * 0.4) * 15;

      const armR = -Math.sin(phase + Math.PI) * 0.98 + leapArc * 1.05;
      const elbRX = shX + Math.sin(armR) * 15;
      const elbRY = shY + Math.cos(armR) * 15;
      const handRX = elbRX + Math.sin(armR + 0.95 + leapArc * 0.5) * 15;
      const handRY = elbRY + Math.cos(armR + 0.95 + leapArc * 0.5) * 15;

      if (stickLegL) stickLegL.setAttribute('points', `${hipX.toFixed(1)},${hipY.toFixed(1)} ${kneeLX.toFixed(1)},${kneeLY.toFixed(1)} ${footLX.toFixed(1)},${footLY.toFixed(1)} ${toeLX.toFixed(1)},${toeLY.toFixed(1)}`);
      if (stickLegR) stickLegR.setAttribute('points', `${hipX.toFixed(1)},${hipY.toFixed(1)} ${kneeRX.toFixed(1)},${kneeRY.toFixed(1)} ${footRX.toFixed(1)},${footRY.toFixed(1)} ${toeRX.toFixed(1)},${toeRY.toFixed(1)}`);
      if (stickArmL) stickArmL.setAttribute('points', `${shX.toFixed(1)},${shY.toFixed(1)} ${elbLX.toFixed(1)},${elbLY.toFixed(1)} ${handLX.toFixed(1)},${handLY.toFixed(1)}`);
      if (stickArmR) stickArmR.setAttribute('points', `${shX.toFixed(1)},${shY.toFixed(1)} ${elbRX.toFixed(1)},${elbRY.toFixed(1)} ${handRX.toFixed(1)},${handRY.toFixed(1)}`);
      const groundContact = Math.max(0, 1 - leapArc * 1.4);
      if (stickDust1) stickDust1.style.opacity = ((0.25 + Math.abs(Math.sin(phase)) * 0.72) * groundContact).toFixed(2);
      if (stickDust2) stickDust2.style.opacity = ((0.2 + Math.abs(Math.cos(phase)) * 0.65) * groundContact).toFixed(2);
      if (stickSpark) {
        stickSpark.setAttribute('cx', (10 + (phase * 8) % 20).toFixed(1));
        stickSpark.setAttribute('cy', (96 - Math.abs(Math.sin(phase * 1.5)) * 14 - leapArc * 10).toFixed(1));
      }
      if (stickSpark2) {
        stickSpark2.setAttribute('cx', (6 + ((phase * 11 + 7) % 24)).toFixed(1));
        stickSpark2.setAttribute('cy', (88 - Math.abs(Math.cos(phase * 1.8)) * 18 - leapArc * 14).toFixed(1));
      }
      if (stickSpark3) {
        stickSpark3.setAttribute('cx', (16 + ((phase * 9 + 3) % 18)).toFixed(1));
        stickSpark3.setAttribute('cy', (99 - Math.abs(Math.sin(phase * 2.2)) * 10 - leapArc * 8).toFixed(1));
      }
    }
    let lastQuartile = 0;
    function checkMilestone(ratio) {
      const q = Math.floor(ratio * 4) / 4;
      if (q > 0 && q !== lastQuartile && ratio >= q) {
        lastQuartile = q;
        if (typeof navigator !== 'undefined' && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) {
          try { navigator.vibrate(q >= 1 ? [20, 40, 30] : [15]); } catch {}
        }
      }
    }
    function focusPictures() { works.forEach((p, i) => scenes[i].style.setProperty('--position', (innerWidth < 760 && mobileFocals[p.slug]) || focals[p.slug] || '50% 44%')); }
    focusPictures();
    function ensureImage(i) {
      if (!images[i]) return Promise.resolve();
      const img = images[i];
      if (!avifSettled) return new Promise(resolve => {
        const wait = () => { if (avifSettled) resolve(ensureImage(i)); else setTimeout(wait, 16); };
        wait();
      });
      if (!img.getAttribute('src')) img.src = coverSrc(works[i].cover, img);
      if (img.complete && img.naturalWidth) return Promise.resolve();
      if (pendingImages.has(i)) return pendingImages.get(i);
      const asked = img.getAttribute('src');
      const ready = (img.decode ? img.decode() : new Promise(resolve => { img.addEventListener('load', resolve, { once: true }); img.addEventListener('error', resolve, { once: true }); })).catch(() => {
        // Si la fuente cambió mientras se decodificaba (vista completa, otra mirada…), no es un fallo de la imagen.
        if (img.getAttribute('src') !== asked) return;
        if (avifFallback(img)) return;
        if (Math.abs(i - state.index) > 1 && Math.abs(i - motion.desired) > 1) return;
        if (img.src !== new URL(works[i].photos[0].original, location.origin).href) img.src = works[i].photos[0].original;
      });
      pendingImages.set(i, ready); return ready;
    }
    // Neighbours are hidden until the visitor moves, so they wait for the first intent
    // (or 4 s after the current work has loaded). The motion loop still requests the
    // image it travels towards, so the first transition never waits on this.
    let neighboursArmed = false;
    function armNeighbours() {
      if (neighboursArmed) return;
      neighboursArmed = true;
      ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach(type => removeEventListener(type, armNeighbours, true));
      preloadNeighbours();
    }
    ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach(type => addEventListener(type, armNeighbours, { passive: true, capture: true }));
    function preloadNeighbours() {
      images.forEach((img, i) => {
        if (Math.abs(i - state.index) > 1 && img.hasAttribute('src')) {
          img.removeAttribute('src'); pendingImages.delete(i);
          puzzles.get(i)?.picture.removeAttribute('href');
        }
      });
      const reach = neighboursArmed ? 1 : 0;
      for (let i = state.index - reach; i <= state.index + reach; i++) ensureImage(i);
      if (!neighboursArmed) Promise.resolve(ensureImage(state.index)).then(() => setTimeout(armNeighbours, 4000));
    }
    function metadata() {
      const p = works[state.index], begin = clamp(state.index - 2, 0, Math.max(0, works.length - 5));
      $('[data-art-title]', stage).textContent = p.title; $('[data-art-material]', stage).textContent = p.label;
      $('[data-counter]', stage).textContent = `${String(state.index + 1).padStart(2, '0')} / ${String(works.length).padStart(2, '0')}`;
      $$('[data-select]', stage).forEach(b => { const i = Number(b.dataset.select); b.hidden = i < begin || i >= begin + 5; b.setAttribute('aria-pressed', String(i === state.index)); });
      const prevBtn = $('[data-prev]', stage), nextBtn = $('[data-next]', stage);
      const atStart = state.index === 0, atEnd = state.index === works.length - 1;
      // Una flecha que se desactiva con el foco puesto lo suelta: antes de desactivarla, el foco pasa a la otra.
      if (atStart !== atEnd && document.activeElement === (atStart ? prevBtn : nextBtn)) {
        const other = atStart ? nextBtn : prevBtn;
        other.disabled = false; other.focus({ preventScroll: true });
      }
      if (atEnd) reachedFinale = true;
      prevBtn.disabled = atStart; nextBtn.disabled = atEnd;
      const ouroboros = $('[data-ouroboros]', stage);
      if (ouroboros) ouroboros.hidden = (state.index !== works.length - 1);
      const finaleShare = $('[data-finale-share]', stage);
      if (finaleShare) finaleShare.hidden = (state.index !== works.length - 1);
      visitSync();
      const kintsugiBtn = $('[data-kintsugi-toggle]', stage);
      if (kintsugiBtn) {
        const isKintsugiPair = (p.slug === 'cantinflowers' || p.slug === 'mario-moreno');
        kintsugiBtn.hidden = !isKintsugiPair;
        if (!isKintsugiPair && typeof closeKintsugi === 'function') {
          closeKintsugi();
        }
      }
      stage.style.setProperty('--count', works.length);
      stage.classList.toggle('is-fit', state.fit); document.body.classList.toggle('is-quiet', state.quiet);
      $('[data-restore]', stage).hidden = !state.quiet;
      const fit = $('[data-fit]', stage); fit.setAttribute('aria-pressed', String(state.fit)); fit.textContent = state.fit ? 'Volver a la inmersión ↙' : 'Ver imagen completa ↗';
      $('[data-open-photos]', stage).textContent = `Ver ${p.photos.length} ${p.photos.length === 1 ? 'fotografía' : 'fotografías'} ↗`;
      galleryTrigger.dataset.label = p.photos.length === 1 ? `Ver la fotografía de ${p.title}` : `Ver las ${p.photos.length} fotografías de ${p.title}`;
      nameTrigger();
      galleryTrigger.dataset.work = p.slug;
      $$('.site-nav,.art-index,.art-bottom').forEach(el => { el.inert = state.quiet; });
      $('#story-title').textContent = p.title; $('[data-story-category]').textContent = p.label; $('[data-story]').textContent = p.story;
      const facts = $('[data-facts]'); facts.replaceChildren();
      [['Técnica', p.technique], ['Soporte', p.support], ['Medidas', p.dimensions], ['Materiales', p.materials], ['Serie', p.series], ['Año', p.year]].forEach(([label, value]) => {
        if (!value) return;
        const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = value; row.append(dt, dd); facts.append(row);
      });
      // Solo las fichas llevan una copia accesible fuera del diálogo y una consulta por obra.
      const intro = $('[data-work-intro]');
      if (intro) {
        $('p', intro).textContent = p.story;
        $('dl', intro).replaceChildren(...Array.from(facts.children, row => row.cloneNode(true)));
      }
      const contact = $('[data-art-contact]');
      if (contact) contact.href = BASE + '/contacto/?motivo=obra&titulo=' + encodeURIComponent(p.title);
      const credit = $('[data-credit]'); credit.textContent = p.credit || ''; credit.hidden = !p.credit;
      $('[data-art-email]').href = 'mailto:naroa@naroagutierrezgil.com?subject=' + encodeURIComponent('Consulta sobre ' + p.title);
      const waLink = $('[data-art-whatsapp]');
      if (waLink) waLink.href = 'https://wa.me/34636060609?text=' + encodeURIComponent('Hola Naroa, me gustaría consultar sobre la obra ' + p.title);
      bindExternal($('[data-art-source]'), p.source);
      bindExternal($('[data-art-video]'), p.video);
      // Credenciales C2PA de la foto en escena (§12): el enlace solo existe si el build firmó.
      const credentials = $('[data-art-credentials]');
      if (credentials) credentials.href = 'https://verify.contentauthenticity.org/?source=' + encodeURIComponent('https://naroagutierrezgil.com' + p.photos[0].original);
      scenes.forEach((s, i) => { s.setAttribute('aria-hidden', String(i !== state.index)); s.classList.toggle('is-current', i === state.index); });
      preloadNeighbours();
      paintDwell();
      if (dwell.timer === null && stage.classList.contains('is-resting')) armDwell();
    }
    function saveRoute() {
      if (stage.dataset.subset === 'Vaivenes') return;
      const p = works[state.index], path = '/obra/' + p.slug + '/', url = BASE + path;
      history.replaceState({ artwork: p.slug }, '', url);
      // La cabecera, el menú y la sugerencia de idioma siguen la misma obra que la URL.
      const localizedPath = lang => lang === 'es' || lang === 'x-default' ? path : '/' + lang + path;
      $$('a[data-lang]').forEach(link => { link.href = localizedPath(link.dataset.lang); });
      $$('link[rel="alternate"][hreflang]').forEach(link => {
        link.href = 'https://naroagutierrezgil.com' + localizedPath(link.hreflang);
      });
      document.title = p.title + ' · Naroa Gutiérrez Gil';
      $('link[rel="canonical"]').href = 'https://naroagutierrezgil.com' + url;
      $('meta[name="description"]').content = p.story;
      $('meta[property="og:title"]').content = document.title; $('meta[property="og:description"]').content = p.story; $('meta[property="og:url"]').content = 'https://naroagutierrezgil.com' + url;
      $('meta[property="og:image"]').content = 'https://naroagutierrezgil.com' + p.photos[0].original;
      const twImg = $('meta[name="twitter:image"]');
      if (twImg) twImg.content = 'https://naroagutierrezgil.com' + p.photos[0].original;
      const twTitle = $('meta[name="twitter:title"]');
      if (twTitle) twTitle.content = document.title;
      const twDesc = $('meta[name="twitter:description"]');
      if (twDesc) twDesc.content = p.story;
      $('#page-schema').textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'VisualArtwork', name: p.title, url: 'https://naroagutierrezgil.com' + url, description: p.story, image: p.photos.map(ph => 'https://naroagutierrezgil.com' + ph.original), creator: { '@type': 'Person', name: 'Naroa Gutiérrez Gil' } });
    }
    const SCENE_ACCENTS = ['#edbca4', '#f7d594', '#ff69b4', '#93c572', '#6897ff', '#f4d06f', '#e07a5f'];
    const heroPointer = { x: 0, y: 0, tx: 0, ty: 0, last: 0, raf: null };

    function initMonocleAnamorphicShader(container) {
      if (!container || typeof window === 'undefined') return null;
      const canvas = container.querySelector('[data-monocle-canvas]');
      if (!canvas || !canvas.getContext) return null;
      let gl = null;
      try {
        gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false, depth: false }) ||
             canvas.getContext('experimental-webgl');
      } catch {}
      if (!gl) return null;

      const vsSource = `
        attribute vec2 aPosition;
        varying vec2 vUv;
        void main() {
          vUv = aPosition * 0.5 + 0.5;
          gl_Position = vec4(aPosition, 0.0, 1.0);
        }
      `;

      const fsSource = `
        precision mediump float;
        varying vec2 vUv;
        uniform sampler2D uTexture;
        uniform vec2 uMouse;
        uniform float uTime;
        uniform float uHasTexture;

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          vec2 pAnamorphic = vec2(p.x * 1.25, p.y);
          float r = length(pAnamorphic);
          if (r > 1.0) {
            gl_FragColor = vec4(0.0);
            return;
          }
          float z = sqrt(max(0.0, 1.0 - r * r));
          vec3 N = normalize(vec3(pAnamorphic.x, pAnamorphic.y, z * 1.85));
          vec3 I = normalize(vec3(uMouse * 0.45, -1.0));

          float iorR = 1.0 / 1.488;
          float iorG = 1.0 / 1.522;
          float iorB = 1.0 / 1.558;

          vec3 refrR = refract(I, N, iorR);
          vec3 refrG = refract(I, N, iorG);
          vec3 refrB = refract(I, N, iorB);

          // La textura sube con la fila de arriba primero: se lee con la y invertida, o la obra sale boca abajo.
          vec2 uvTex = vec2(vUv.x, 1.0 - vUv.y);
          vec2 uvR = clamp(uvTex + vec2(refrR.x, -refrR.y) * 0.28, 0.001, 0.999);
          vec2 uvG = clamp(uvTex + vec2(refrG.x, -refrG.y) * 0.28, 0.001, 0.999);
          vec2 uvB = clamp(uvTex + vec2(refrB.x, -refrB.y) * 0.28, 0.001, 0.999);

          vec3 texCol = vec3(0.0);
          if (uHasTexture > 0.5) {
            float rCol = texture2D(uTexture, uvR).r;
            float gCol = texture2D(uTexture, uvG).g;
            float bCol = texture2D(uTexture, uvB).b;
            texCol = vec3(rCol, gCol, bCol);
          } else {
            texCol = vec3(0.92, 0.74, 0.58) * (0.8 + 0.2 * sin(uTime + r * 6.0));
          }

          // Cristal, no joya: solo un reflejo blanco y tenue en el borde, sin aros ni ondas doradas.
          float fresnel = pow(1.0 - clamp(dot(-I, N), 0.0, 1.0), 2.8);
          vec3 rimHighlight = vec3(1.0, 0.99, 0.96) * pow(fresnel, 3.0) * 0.45;

          float edgeAlpha = smoothstep(1.0, 0.95, r);
          vec3 finalColor = texCol * 1.04 + rimHighlight;

          gl_FragColor = vec4(finalColor * edgeAlpha, edgeAlpha * 0.96);
        }
      `;

      function compileShader(type, src) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      }

      const vs = compileShader(gl.VERTEX_SHADER, vsSource);
      const fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
      if (!vs || !fs) return null;

      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        return null;
      }
      gl.useProgram(program);

      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        -1, -1,
         1, -1,
        -1,  1,
        -1,  1,
         1, -1,
         1,  1
      ]), gl.STATIC_DRAW);

      const aPosition = gl.getAttribLocation(program, 'aPosition');
      gl.enableVertexAttribArray(aPosition);
      gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0);

      const uMouse = gl.getUniformLocation(program, 'uMouse');
      const uTime = gl.getUniformLocation(program, 'uTime');
      const uHasTexture = gl.getUniformLocation(program, 'uHasTexture');
      const uTexture = gl.getUniformLocation(program, 'uTexture');

      gl.uniform1i(uTexture, 0);
      gl.uniform1f(uHasTexture, 0.0);

      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([247, 213, 148, 255]));

      let textureLoaded = false, textureRequest = 0;
      function loadTexture(url) {
        if (!url || !gl) return;
        const request = ++textureRequest;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (request !== textureRequest) return;
          try {
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            textureLoaded = true;
            render(0, 0, 0);
          } catch {}
        };
        img.src = url;
      }
      const previewAttr = container.style.getPropertyValue('--monocle-preview') || '';
      const previewUrl = previewAttr.replace(/^url\(["']?|["']?\)$/g, '').trim() || (works && works[0] && works[0].cover);
      if (previewUrl) {
        loadTexture(previewUrl);
      }

      function render(mx, my, time) {
        if (!gl || gl.isContextLost?.()) return;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(program);
        gl.uniform2f(uMouse, mx || 0, my || 0);
        gl.uniform1f(uTime, time || 0);
        gl.uniform1f(uHasTexture, textureLoaded ? 1.0 : 0.0);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      render(0, 0, 0);

      return {
        render,
        canvas,
        loadTexture
      };
    }

    const monocleShader = initMonocleAnamorphicShader(heroThresholdEl);
    // Dónde cae la lente en la pantalla según la toma de la sesión (fracciones); por defecto, la de siempre.
    const heroLens = () => {
      const s = heroThresholdEl?.style, x = parseFloat(s?.getPropertyValue('--lens-x')), y = parseFloat(s?.getPropertyValue('--lens-y'));
      return [Number.isFinite(x) ? x / 100 : 0.46, Number.isFinite(y) ? y / 100 : 0.395];
    };

    function stepHeroPointer(now = performance.now()) {
      heroPointer.raf = null;
      if (!heroThresholdEl || reduced.matches || state.fit || motion.pose.distance >= 0.36) { heroPointer.last = 0; return; }
      const dx = heroPointer.tx - heroPointer.x;
      const dy = heroPointer.ty - heroPointer.y;
      const dt = frameDt(heroPointer.last, now);
      heroPointer.last = now;
      heroPointer.x = follow(heroPointer.x, heroPointer.tx, 0.14, dt);
      heroPointer.y = follow(heroPointer.y, heroPointer.ty, 0.14, dt);
      const damp = clamp(1 - motion.pose.distance / 0.36, 0, 1);
      const mx = heroPointer.x * damp;
      const my = heroPointer.y * damp;
      heroThresholdEl.style.setProperty('--hero-mx', mx.toFixed(4));
      heroThresholdEl.style.setProperty('--hero-my', my.toFixed(4));
      heroThresholdEl.style.setProperty('--hero-rx', `${(-my * 6.5).toFixed(3)}deg`);
      heroThresholdEl.style.setProperty('--hero-ry', `${(mx * 8.5).toFixed(3)}deg`);
      const lens = heroLens();
      heroThresholdEl.style.setProperty('--spot-x', `${(lens[0] * 100 + mx * 34).toFixed(1)}%`);
      heroThresholdEl.style.setProperty('--spot-y', `${(lens[1] * 100 + my * 34).toFixed(1)}%`);
      if (monocleShader) monocleShader.render(mx, my, performance.now() * 0.001);
      if (Math.abs(dx) > 0.0008 || Math.abs(dy) > 0.0008) {
        heroPointer.raf = requestAnimationFrame(stepHeroPointer);
      } else heroPointer.last = 0;
    }
    if (heroThresholdEl) {
      stage.addEventListener('pointermove', e => {
        if (reduced.matches || state.fit || motion.pose.distance >= 0.36) return;
        const w = geometry.width || innerWidth || 1;
        const h = geometry.height || innerHeight || 1;
        const lens = heroLens();
        heroPointer.tx = clamp((e.clientX / w) - lens[0], -0.5, 0.5) * 2;
        heroPointer.ty = clamp((e.clientY / h) - lens[1], -0.5, 0.5) * 2;
        if (heroPointer.raf === null) heroPointer.raf = requestAnimationFrame(stepHeroPointer);
      }, { passive: true });
      stage.addEventListener('pointerleave', () => {
        heroPointer.tx = 0;
        heroPointer.ty = 0;
        if (heroPointer.raf === null) heroPointer.raf = requestAnimationFrame(stepHeroPointer);
      }, { passive: true });
      window.addEventListener('deviceorientation', e => {
        if (reduced.matches || state.fit || motion.pose.distance >= 0.36 || e.gamma === null || e.beta === null) return;
        heroPointer.tx = clamp(e.gamma / 30, -1, 1);
        heroPointer.ty = clamp((e.beta - 35) / 30, -1, 1);
        if (heroPointer.raf === null) heroPointer.raf = requestAnimationFrame(stepHeroPointer);
      }, { passive: true });
    }
    // INV_MATERIAL_TRANSITION: el borde con que llega la obra siguiente sale de su propia materia.
    // Solo actúa en el desplazamiento genérico (H/V); las transiciones a medida de cada par no se tocan.
    const edgeJag = new Map();
    function jaggedEdge(slug) {
      if (!edgeJag.has(slug)) {
        let h = 2166136261; for (const c of slug) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
        edgeJag.set(slug, Array.from({ length: 33 }, () => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; return (h % 1000) / 1000; }));
      }
      return edgeJag.get(slug);
    }
    function materialOf(work) {
      if (work?.mineralFinish) return 'mica';
      const text = `${work?.technique || ''} ${work?.support || ''}`.toLowerCase();
      if (/mica|brillantina|dorad|kintsugi/.test(text)) return 'mica';
      return ({ pizarra: 'chalk', caracterizacion: 'smear', objetos: 'object', collage: 'paper' })[work?.category] || '';
    }
    // Una sola capa para los trazos del corte. El scroll gobierna también la vuelta atrás.
    const seam = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    seam.setAttribute('class', 'art-material-seam');
    seam.setAttribute('aria-hidden', 'true');
    seam.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none;visibility:hidden';
    $('.art-layers', stage)?.prepend(seam);
    // Reutilizar la textura y los nodos de cada puntada durante el gesto.
    function texture(src) {
      const node = document.createElementNS(seam.namespaceURI, 'image');
      node.setAttribute('preserveAspectRatio', 'none');
      node.setAttribute('href', src);
      return node;
    }
    const sewing = document.createElementNS(seam.namespaceURI, 'g');
    const ringLayer = document.createElementNS(seam.namespaceURI, 'g');
    let plank, rings;
    const cutPolygon = pts => 'polygon(' + pts.map(([x, y]) => x.toFixed(2) + 'px ' + y.toFixed(2) + 'px').join(',') + ')';
    function drawSeam(alpha, layer, image = null) {
      if (alpha < .001) return;
      // En el zoom el trazo comparte el paneo, la perspectiva y el origen de la foto.
      const parent = image ? image.parentElement : tearFiber.parentElement;
      if (parent && seam.parentElement !== parent) {
        if (image) parent.append(seam);
        else parent.prepend(seam);
      }
      seam.style.transform = image ? image.style.transform : '';
      seam.style.transformOrigin = image ? image.style.transformOrigin : '';
      seam.style.visibility = 'visible';
      seam.style.opacity = alpha.toFixed(3);
      if (seam.firstChild !== layer) {
        seam.replaceChildren(layer);
        seam.dataset.relief = layer === sewing ? 'thread' : layer === ringLayer ? 'rings' : 'wood';
      }
    }
    // El paso se mide a lo largo del borde. Las dos puntas de la hebra están al
    // 6 y al 94 % del ancho de la foto, y al 70 % de su altura.
    function stitches(pts, progress, image = null, closed = true) {
      const pitch = image ? 32 : geometry.width < 600 ? 35 : 43;
      // Apoyar las dos puntas en el contorno incluso cuando atraviesan un pico.
      let remaining = pitch*.10, step = 0, start = null;
      for (let i = 1; i < pts.length + Number(closed); i++) {
        const [x,y] = pts[i-1], [u,v] = pts[i % pts.length];
        const len = Math.hypot(u-x, v-y);
        if (!len) continue;
        while (remaining <= len) {
          const px = x + remaining*(u-x)/len, py = y + remaining*(v-y)/len;
          if (!start) {
            start = [px,py];
            remaining += pitch*.8;
            continue;
          }
          const [sx,sy] = start;
          start = null;
          remaining += pitch*.2;
          const size = Math.hypot(px-sx,py-sy)/.88;
          if (size < 4) continue;
          let node = sewing.children[step];
          if (!node) {
            node = texture('/assets/puntada-v1.webp');
            node.setAttribute('x', '-.5');
            node.setAttribute('y', '-.7');
            node.setAttribute('width', '1');
            node.setAttribute('height', '1');
            sewing.append(node);
          }
          const angle = Math.atan2(py-sy,px-sx)*180/Math.PI + 10 + Math.sin(step*1.7)*4;
          const height = pitch*(.82+.045*Math.cos(step*2.7));
          node.style.display = '';
          node.setAttribute('transform', 'translate('+(sx+px)/2+' '+(sy+py)/2+') rotate('+angle+') scale('+size+' '+height+')');
          step++;
        }
        remaining -= len;
      }
      for (let i=step; i<sewing.children.length; i++) sewing.children[i].style.display = 'none';
      if (step) drawSeam(Math.sin(Math.PI*progress), sewing, image);
    }
    function growthRings(x, y, r, progress) {
      const band = Math.min(r*.32, 38);
      // Enmascarar solo la madera. El SVG exterior proyecta también el borde interior.
      if (!rings) {
        rings = texture('/assets/anillos-v1.webp');
        ringLayer.append(rings);
      }
      rings.setAttribute('width', r*2);
      rings.setAttribute('height', r*2);
      rings.setAttribute('x', x-r);
      rings.setAttribute('y', y-r);
      ringLayer.style.maskImage = `radial-gradient(circle at center, transparent ${r-band}px, black ${r-band*.86}px ${r-2}px, transparent ${r}px)`;
      drawSeam(Math.sin(progress*Math.PI), ringLayer);
    }
    function woodEdge(scene, mode, direction, fraction, slug) {
      const vertical = mode === 'V', w = geometry.width, h = geometry.height;
      const size = vertical ? h : w, span = vertical ? w : h, sign = vertical ? 1 : direction;
      const p = smooth(fraction), edge = size*(sign > 0 ? 1-p : p);
      const point = (t,d) => vertical ? [t*span,d] : [d,t*span];
      const end = sign > 0 ? size : 0;
      scene.style.clipPath = cutPolygon([point(0,edge),point(1,edge),point(1,end),point(0,end)]);
      // El tercio central contiene el canto de pino con sus dos bordes astillados.
      const breadth = Math.min(94,Math.max(58,span*.115));
      const len = span*1.06, offset = (span-len)/2;
      const flip = jaggedEdge(slug)[2] > .5;
      plank ??= texture('/assets/veta-v1.webp');
      plank.setAttribute('width', len);
      plank.setAttribute('height', breadth*4);
      plank.setAttribute('transform', (vertical ? '' : 'matrix(0 1 1 0 0 0) ')+
        'translate('+(offset+(flip ? len : 0))+' '+(edge-breadth*2)+') scale('+(flip ? -1 : 1)+' 1)');
      drawSeam(Math.sin(Math.PI*p), plank);
    }
    // Centro del tronco cada 48 px en rama-kintsugi-v1.webp (1536 × 1024).
    // El corte queda dentro de la corteza incluso en las horquillas.
    const spine = [805,801,798,804,810,814,804,787,770,759,742,731,725,729,738,726,708,
      695,697,709,727,740,752,768,777,776,780,801,805,782,752,742,750];
    const boughs = seam.cloneNode(false);
    boughs.setAttribute('class', 'art-boughs');
    const limbs = [-1,1].map(() => {
      const limb = document.createElementNS(seam.namespaceURI, 'image');
      limb.setAttribute('width', '1536');
      limb.setAttribute('height', '1024');
      boughs.append(limb);
      return limb;
    });
    seam.before(boughs);
    function prepareBoughs() {
      if (limbs[0].hasAttribute('href')) return;
      limbs.forEach(limb => limb.setAttribute('href', '/assets/rama-kintsugi-v1.webp'));
    }
    function goldSplit(scene, fraction) {
      prepareBoughs();
      const w = geometry.width, h = geometry.height;
      const p = smooth((fraction - .10) / .86);
      const tilt = Math.min(h*.14,w*.18);
      const open = smooth(p/.10);
      const edges = limbs.map((limb, i) => {
        const sign = i ? 1 : -1;
        const span = Math.max(w,Math.min(h*.84,w*1.78)) * (i ? 1.18 : 1.04);
        const sx = -sign*span/1536, sy = -sign*Math.min(span/1536,h/1470);
        const left = (w-span)*(i ? .68 : .34), x = i ? left+span : left;
        const y = h*(.5+sign*p*(i ? .78 : .84)) + tilt*(.5-x/w) - sy*755;
        const skew = -tilt*sx/w;
        limb.setAttribute('transform', 'matrix('+[sx,skew,0,sy,x,y].join(' ')+')');
        return spine.map((v,k) => {
          const X = x+sx*k*48, center = h*.5 + tilt*(.5-X/w);
          return [X, center+open*(y+skew*k*48+sy*v-center)];
        });
      });
      // Los dos troncos se solapan al principio. Abrir la foto solo al separarse.
      scene.style.clipPath = !p ? 'inset(50%)' : cutPolygon(edges[0].concat(edges[1]));
      boughs.style.visibility = 'visible';
      boughs.style.opacity = (smooth(fraction/.13)*(1-smooth((fraction-.64)/.30))).toFixed(3);
    }
    // La foto de pulpa cruza el pliegue sin reiniciar su textura en cada vértice.
    // Una sola orientación local: x recorre el canto, y apunta al interior del papel.
    let pulp;
    function paperEdge(side, jag, amp, fiber, thin, fraction) {
      const w = geometry.width, h = geometry.height, top = side === 'top';
      const span = top ? w : h, depth = top ? h : w, n = jag.length-1;
      const svg = name => document.createElementNS(seam.namespaceURI, name);
      if (!pulp) {
        const root = svg('svg'), layer = svg('g');
        root.setAttribute('width','100%');
        root.setAttribute('height','100%');
        root.style.cssText = 'position:absolute;inset:0;overflow:visible';
        root.append(layer);
        // Ocho tramos consecutivos recorren el ancho de la fotografía de 2172 px.
        const pieces = Array.from({length:n}, (_,i) => {
          const slice = svg('svg'), photo = texture('/assets/fibra-papel-v1.webp');
          photo.setAttribute('width',2172);
          photo.setAttribute('height',724);
          slice.setAttribute('viewBox', (i%8)*271.5+' 0 271.5 724');
          slice.setAttribute('preserveAspectRatio','none');
          slice.setAttribute('width',1);
          slice.setAttribute('height',1);
          slice.append(photo);
          layer.append(slice);
          return slice;
        });
        // Las hebras también proyectan sombra sobre la propia pulpa blanca.
        const loose = svg('g');
        loose.setAttribute('class', 'art-tear-strands');
        layer.append(loose);
        const strands = ['#fffcf4','#fff6e3','#eee3d7'].map((color,i) => {
          const path = svg('path');
          path.setAttribute('fill',color);
          path.setAttribute('opacity',[.87,.70,.58][i]);
          loose.append(path);
          return path;
        });
        tearFiber.append(root);
        pulp = {layer,pieces,strands};
      }
      pulp.layer.setAttribute('transform',top ? 'translate(0 0)' :
        side === 'left' ? 'matrix(0 1 1 0 0 0)' : 'matrix(0 1 -1 0 '+w+' 0)');
      const step = span/n, paths = ['','',''];
      const rim = jag.map((v,i) => v*amp*depth/100+fiber[i]);
      const pt = (x,y) => x.toFixed(2)+' '+y.toFixed(2);
      for (let i=0; i<n; i++) {
        const delta = rim[i+1]-rim[i], x = step*i;
        const height = Math.min(98,Math.max(66,step*2.35))*thin;
        // La escena tapa la parte recta de la tira, dejando solo el borde de algodón.
        pulp.pieces[i].setAttribute('transform','matrix('+[step+.45,delta,0,height,x,rim[i]-height*.675].join(' ')+')');
        // Al ceder el haz, las puntas se abren y se retraen a ritmos distintos.
        // Siempre nacen en la pulpa, incluso al invertir el desplazamiento.
        for (let j=0; j<2; j++) {
          const seed = jag[(i*7+j*11)%jag.length], u = (j+.1+seed*.8)/2;
          const phase = (fraction*3.4 + seed + i*.027)%1;
          const tension = smooth(phase/.63), split = smooth((phase-.5)/.18);
          const anchor = x+step*u, y = rim[i]+delta*u-8*thin;
          const lean = (jag[(i+9*j+2)%jag.length]-.5)*36;
          for (let strand=0; strand<3; strand++) {
            const variation = jag[(i+strand*5+j*3)%jag.length];
            const recoil = smooth((phase-.63-variation*.10)/.24);
            const pull = tension*(1-recoil)*thin;
            if (pull < .03) continue;
            const length = (20+seed*21+variation*8)*pull;
            const dx = (lean+(strand-1)*(1+split*10))*pull;
            const bow = (variation-.5)*(10+recoil*22)*pull;
            const r = (.64-.12*strand)*pull;
            const at = (t,d=0) => pt(anchor+dx*t+d,y-length*t);
            // Dos curvas que comparten la punta forman un filamento ahusado.
            paths[strand] += 'M'+at(0,-r)+'C'+at(.32,bow-r)+' '+at(.85,-bow*.7)+' '+at(1)+
              'C'+at(.85,-bow*.7+.25*r)+' '+at(.32,bow+r)+' '+at(0,r)+'Z';
          }
        }
      }
      pulp.strands.forEach((path,i) => path.setAttribute('d',paths[i]));
    }
    // El borrador descubre la piedra. El avance del gesto es también el reloj
    // del polvo: al invertir el scroll cada grano vuelve a su punto de partida.
    // Una sola sombra para las motas grandes. La distancia al fondo crece
    // al soltarse y vuelve a cero al caer. La nube proyecta su propia penumbra.
    function powderLayers(svg) {
      const mist = document.createElementNS(seam.namespaceURI,'g');
      const shadow = document.createElementNS(seam.namespaceURI,'path');
      shadow.setAttribute('class','grain-shadow');
      svg.append(mist,shadow);
      return { mist, shadow };
    }
    function grainShadow(x,y,age,mass,scale) {
      const lift = scale*(1+Math.sin(age*Math.PI)*(3+mass*6));
      return 'M'+(x+lift*.48).toFixed(1)+' '+(y+lift).toFixed(1)+'l.4 '+(mass*1.6).toFixed(1);
    }
    const chalk = document.createElement('div');
    chalk.className = 'art-chalk';
    chalk.setAttribute('aria-hidden','true');
    const slate = document.createElement('div'), dust = document.createElementNS(seam.namespaceURI,'svg');
    chalk.append(slate,dust);
    seam.before(chalk);
    const chalkDepth = powderLayers(dust);
    let clouds, grains;
    function prepareChalk() {
      if (clouds) return;
      slate.style.backgroundImage = 'url("/assets/pizarra-v1.webp")';
      clouds = Array.from({length: 16}, () => {
        const puff = texture('/assets/polvo-tiza-v1.webp');
        puff.setAttribute('width',1);
        puff.setAttribute('height',1);
        puff.setAttribute('x',-.5);
        puff.setAttribute('y',-.5);
        chalkDepth.mist.append(puff);
        return puff;
      });
      grains = [.65,1.1,1.85].map((width,i) => {
        const path = document.createElementNS(seam.namespaceURI,'path');
        path.setAttribute('stroke','#fffdf5');
        path.setAttribute('stroke-linecap','round');
        path.setAttribute('stroke-width',width);
        path.setAttribute('opacity',.56+i*.16);
        dust.append(path);
        return path;
      });
    }
    function eraseChalk(work, mode, direction, fraction) {
      const zoom = mode === 'Z', horizontal = mode === 'H';
      const p = zoom ? smooth((fraction-.30)/.42) : smooth(fraction);
      if (p <= .001 || p >= .999) return;
      prepareChalk();
      const w = geometry.width, h = geometry.height, cx = w*.5, cy = h*.46;
      const scale = Math.min(1.25,Math.max(.66,Math.min(w,h)/720));
      const size = zoom ? Math.hypot(cx,h-cy)/.78 : horizontal ? w : h;
      const extent = size*(zoom ? p*.96 : 1-p);
      const band = scale*118, dir = !horizontal ? 'to bottom' : direction>0 ? 'to right' : 'to left';
      const mask = zoom ? `radial-gradient(circle at ${cx}px ${cy}px` : `linear-gradient(${dir}`;
      slate.style.maskImage = `${mask},transparent ${extent-band}px,#000 ${extent-band*.22}px,#000 ${extent+band*.22}px,transparent ${extent+band}px)`;
      chalk.style.opacity = (smooth(p/.25)*smooth((1-p)/.31)).toFixed(3);
      chalk.style.visibility = 'visible';
      const seed = jaggedEdge(work.slug);
      const paths = ['','',''];
      const count = w<600 ? 220 : 380;
      let cast = '';
      for (let i=0; i<count; i++) {
        const puff = i<clouds.length;
        const u = (i*.618034+seed[1])%1, a = u*2*Math.PI;
        const mass = seed[i%33], drift = seed[(i*7+5)%33]-.5;
        const age = (p*(3.3+mass)+seed[(i*5+4)%33]+i*.173)%1;
        const fade = Math.sin(Math.PI*age);
        // Las motas salen del frente de borrado y caen con aceleración.
        const lag = age*scale*(22+mass*58);
        const d = extent+(zoom ? -lag : lag)+drift*scale*53;
        let x = zoom ? cx+Math.cos(a)*d : horizontal ? (direction>0 ? d : w-d) : u*w;
        let y = zoom ? cy+Math.sin(a)*d : horizontal ? u*h : d;
        x += scale*age*(drift*78+9*Math.sin(a+age*4));
        y += scale*(age*age*(puff ? 34 : 24+mass*95)-age*31);
        if (puff) {
          const radius = scale*(96+mass*122)*(1+age*.64);
          clouds[i].setAttribute('transform',`translate(${x} ${y}) rotate(${drift*130+age*25}) scale(${radius})`);
          clouds[i].setAttribute('opacity',(.56*fade).toFixed(3));
        } else if (fade>.08) {
          if (mass>.52) cast += grainShadow(x,y,age,mass,scale);
          const group = mass>.87 ? 2 : mass>.52 ? 1 : 0;
          paths[group] += 'M'+x.toFixed(1)+' '+y.toFixed(1)+'l'+(drift*fade).toFixed(1)+' '+(fade*mass*1.6).toFixed(1);
        }
      }
      chalkDepth.shadow.setAttribute('d',cast);
      grains.forEach((path,i) => path.setAttribute('d',paths[i]));
    }
    const makeup = document.createElement('div');
    makeup.className = 'art-makeup';
    makeup.setAttribute('aria-hidden','true');
    const brush = document.createElement('div');
    const pigment = document.createElementNS(seam.namespaceURI,'svg');
    makeup.append(brush,pigment);
    seam.before(makeup);
    const blushDepth = powderLayers(pigment);
    let powder, flecks;
    function prepareBrush() {
      if (powder) return;
      brush.style.backgroundImage = 'url("/assets/brocha-v1.webp")';
      powder = Array.from({length: 8}, () => {
        const puff = texture('/assets/polvo-tiza-v1.webp');
        for (const axis of ['x','y']) puff.setAttribute(axis,-.5);
        for (const axis of ['width','height']) puff.setAttribute(axis,1);
        blushDepth.mist.append(puff);
        return puff;
      });
      flecks = ['#ffc594','#df7756','#fff0d6'].map((color,i) => {
        const path = document.createElementNS(seam.namespaceURI,'path');
        path.setAttribute('stroke',color);
        path.setAttribute('stroke-linecap','round');
        path.setAttribute('stroke-width',1+i*.48);
        pigment.append(path);
        return path;
      });
    }
    function sweepBrush(work,mode,direction,fraction) {
      const zoom = mode === 'Z', vertical = mode === 'V';
      const p = zoom ? smooth((fraction-.27)/.49) : smooth(fraction);
      if (p<=0 || p>=1) return;
      const w = geometry.width, h = geometry.height;
      const size = Math.min(w*.62,h*.54,540);
      const dir = vertical || zoom ? 1 : direction;
      const pressure = Math.sin(Math.PI*p);
      const x = w*(dir>0 ? 1-p : p);
      const y = h*(vertical ? 1-p : .61-.21*pressure);
      const tilt = dir*(13+17*pressure);
      makeup.style.visibility = 'visible';
      makeup.style.opacity = (smooth(p/.14)*smooth((1-p)/.18)).toFixed(3);
      // La sombra se recoge contra los pelos al presionar.
      const lift = (1.3+6*(1-pressure))*Math.min(1.2,size/340);
      brush.style.setProperty('--lift',lift.toFixed(2)+'px');
      brush.style.width = size+'px';
      brush.style.transform = `translate(${x}px,${y}px) translateX(-50%) rotate(${-tilt}deg) scale(${.92+.16*pressure},${1-.14*pressure})`;
      // Cada mota nace en el arco de las cerdas. La deriva sigue el sentido de la pasada.
      const seed = jaggedEdge(work.slug), paths = ['','',''];
      const angle = tilt*Math.PI/180;
      let cast = '';
      for (let i=0; i<(w<600 ? 155 : 280); i++) {
        const puff = i<powder.length;
        const u = (i*.618034+seed[2])%1-.5;
        const mass = seed[i%33], drift = seed[(7*i+3)%33]-.5;
        const age = (p*(puff ? 1.65 : 3+mass)+i*.371+seed[8])%1;
        const opacity = Math.sin(Math.PI*age);
        const dx = u*.91, dy = .035+u*u*.82;
        const px = x+size*(dx*Math.cos(angle)+dy*Math.sin(angle)+age*(dir*.31+drift*.85));
        const py = y+size*(dy*Math.cos(angle)-dx*Math.sin(angle)-age*(.28+mass*.53)+age*age*(puff ? .05 : mass*.59));
        if (puff) {
          powder[i].setAttribute('transform',`translate(${px} ${py}) rotate(${u*270}) scale(${size*(.35+.68*age)})`);
          powder[i].setAttribute('opacity',(.72*opacity).toFixed(3));
        } else if (opacity>.12) {
          if (mass>.52) cast += grainShadow(px,py,age,mass,Math.min(1.25,size/350));
          paths[mass>.84 ? 2 : mass>.52 ? 1 : 0] += 'M'+px.toFixed(1)+' '+py.toFixed(1)+'l'+(drift*opacity).toFixed(1)+' '+(mass*opacity).toFixed(1);
        }
      }
      blushDepth.shadow.setAttribute('d',cast);
      flecks.forEach((path,i) => path.setAttribute('d',paths[i]));
    }
    // Escamas deterministas en coordenadas de pantalla. El mismo scroll devuelve
    // cada faceta a su inclinación anterior, incluso al invertir la pasada.
    const mica = document.createElement('canvas');
    mica.className = 'art-mica';
    mica.setAttribute('aria-hidden','true');
    seam.before(mica);
    let mineral, flakes, mineralKey;
    function scatterMica(work,mode,direction,fraction) {
      const zoom = mode === 'Z', horizontal = mode === 'H';
      const p = zoom ? smooth((fraction-.27)/.49) : smooth(fraction);
      if (p<=0 || p>=1) return;
      const w = geometry.width, h = geometry.height;
      if (!w || !h) return;
      const ratio = Math.min(window.devicePixelRatio || 1,2,Math.sqrt(3600000/(w*h)));
      const width = Math.round(w*ratio), height = Math.round(h*ratio);
      if (mica.width!==width || mica.height!==height) {
        mica.width = width;
        mica.height = height;
      }
      mineral ||= mica.getContext('2d');
      if (!mineral) return;
      const ctx = mineral, key = work.slug+':'+(w<600);
      if (mineralKey!==key) {
        mineralKey = key;
        const seed = jaggedEdge(work.slug);
        let state = 1+Math.floor(seed[0]*1e6+seed[1]*1e8);
        const random = () => ((state = (Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
        const text = work.mineralFinish?.join(' ') || work.technique || '';
        const silver = /platead/i.test(text), glitter = /brillantina/i.test(text);
        flakes = Array.from({length:w<600 ? 210 : 410}, () => {
          const cut = glitter && random()<.72;
          const size = .65+Math.pow(random(),3)*(cut ? 3.1 : 7.5);
          const shape = new Path2D(), sides = cut ? 6 : 5+Math.floor(random()*4);
          for (let j=0;j<sides;j++) {
            const a = j*2*Math.PI/sides, r = cut ? 1 : .65+random()*.48;
            shape.lineTo(r*Math.cos(a),r*Math.sin(a));
          }
          shape.closePath();
          return {shape,size,cut,u:random(),birth:random(),speed:1.6+random()*1.7,
            drift:random()-.5,spin:random()*6.28,tilt:random()*6.28,
            cool:silver ? random()<.84 : !/dorad/i.test(text) && random()<.35};
        });
      }
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.clearRect(0,0,w,h);
      const scale = Math.min(1.25,Math.max(.7,Math.min(w,h)/720));
      const radius = Math.hypot(w*.5,h*.54)*p, sign = direction>0 ? 1 : -1;
      mica.style.visibility = 'visible';
      mica.style.opacity = (smooth(p/.2)*smooth((1-p)/.25)).toFixed(3);
      // Primero las sombras, para que ninguna tape otra escama en vuelo.
      for (const f of flakes) {
        const age = (p*f.speed+f.birth)%1, lift = Math.sin(Math.PI*age);
        const a = f.u*2*Math.PI, d = (f.drift*42-age*(60+f.speed*47))*scale;
        f.x = zoom ? w*.5+Math.cos(a)*(radius+d) : horizontal ? w*(sign>0 ? 1-p : p)-sign*d : w*f.u;
        f.y = zoom ? h*.46+Math.sin(a)*(radius+d) : horizontal ? h*f.u : h*(1-p)-d;
        f.x += scale*age*(f.drift*216+17*Math.sin(a+age*5));
        f.y += scale*age*(age*(66+f.size*14)-68);
        f.alpha = Math.min(1,lift*2.7);
        f.r = f.size*scale;
        f.angle = f.spin+age*(f.drift*8+2);
        f.face = Math.cos(f.tilt+age*(5+f.speed));
        f.depth = Math.max(.09,Math.abs(f.face))*(f.cut ? 1 : .74);
        const offset = scale*(1+lift*(4+f.size*1.35));
        ctx.save();
        ctx.translate(f.x+offset*.52,f.y+offset);
        ctx.rotate(f.angle);
        ctx.scale(f.r+.6,f.r*f.depth+.6);
        ctx.globalAlpha = f.alpha*(.55-.28*lift);
        ctx.fillStyle = '#21150e';
        if (f.size>2) {
          const penumbra = ctx.createRadialGradient(0,0,.24,0,0,1.48);
          penumbra.addColorStop(0,'#21150e');
          penumbra.addColorStop(1,'#21150e00');
          ctx.fillStyle = penumbra;
          ctx.fillRect(-1.5,-1.5,3,3);
        } else ctx.fill(f.shape);
        ctx.restore();
      }
      for (const f of flakes) {
        // La cara refleja la luz rasante en un intervalo corto del giro.
        const light = Math.pow(Math.abs(f.face),18);
        ctx.save();
        ctx.translate(f.x,f.y);
        ctx.rotate(f.angle);
        ctx.globalAlpha = f.alpha;
        if (light>.56 && f.size>2) {
          const r = f.r*4.5;
          const glow = ctx.createRadialGradient(0,0,0,0,0,r);
          glow.addColorStop(0,'#fffef9');
          glow.addColorStop(.28,f.cool ? '#dff6ffad' : '#ffdd86bd');
          glow.addColorStop(1,'#ffecaf00');
          ctx.globalAlpha *= (light-.56)/.44;
          ctx.fillStyle = glow;
          ctx.fillRect(-r,-r,2*r,2*r);
          ctx.fillStyle = '#fffdf1';
          ctx.fillRect(-r*.8,-.4,r*1.6,.8);
          ctx.globalAlpha = f.alpha;
        }
        ctx.scale(f.r,f.r*f.depth);
        const shade = Math.round(30+26*Math.abs(f.face)+43*light);
        ctx.fillStyle = f.cool ? `hsl(205,24%,${shade}%)` : `hsl(40,81%,${shade}%)`;
        if (f.size>2.5) {
          const metal = ctx.createLinearGradient(-.7,-.8,.7,.8);
          metal.addColorStop(0,ctx.fillStyle);
          metal.addColorStop(.38,f.cool ? '#f6ffff' : '#fff1b7');
          metal.addColorStop(.5,ctx.fillStyle);
          metal.addColorStop(1,f.cool ? '#3d4857' : '#75471d');
          ctx.fillStyle = metal;
        }
        ctx.fill(f.shape);
        if (f.size>1.6) {
          ctx.clip(f.shape);
          ctx.fillStyle = f.face>0 ? '#fffbe38a' : '#38211169';
          ctx.fillRect(-1.2,-1.2,2.4,.94);
          ctx.strokeStyle = '#fff9dfcf';
          ctx.lineWidth = .85/f.r;
          ctx.stroke(f.shape);
          if (!f.cut) ctx.fillRect(-1,.21,2,.09);
        }
        ctx.restore();
      }
    }
    function materialEdge(scene, image, work, mode, direction, fraction, outgoingScene) {
      const kind = materialOf(work); if (!kind) return;
      const k = 1 - smooth(fraction), pulse = Math.sin(fraction * Math.PI);
      if (k < 0.002) return;
      const side = mode === 'V' ? 'top' : direction > 0 ? 'left' : 'right';
      if (kind === 'paper') {
        const jag = jaggedEdge(work.slug), amp = 7 * k, n = jag.length - 1;
        // La película de papel bajo la textura también se estrecha al llegar.
        const thin = Math.min(1, k / .18), fiber = jag.map((_, i) => (1.5 + 4.5 * jag[(i * 7 + 11) % jag.length]) * thin);
        if (outgoingScene) {
          // `.art-scene` corta en 0%: la obra saliente aguanta detrás al menos la amplitud del rasgado para no abrir hueco.
          const size = mode === 'V' ? geometry.height : geometry.width;
          const shift = -Math.max(0, (1 - k) * size - (amp / 100 * size + 8 * thin));
          outgoingScene.style.transform = `translate3d(${(mode === 'H' ? shift * direction : 0).toFixed(3)}px,${(mode === 'V' ? shift : 0).toFixed(3)}px,0)`;
        }
        // Punto u del rasgado (u fraccionario cae sobre el tramo recto), metido `inset` px hacia dentro de la obra que entra.
        const at = (u, inset) => {
          const a = Math.floor(u), b = Math.min(n, a + 1), d = (jag[a] + (jag[b] - jag[a]) * (u - a)) * amp;
          const t = (u / n * 100).toFixed(2), e = inset.toFixed(2);
          return side === 'top' ? `${t}% calc(${d.toFixed(2)}% + ${e}px)` : side === 'left' ? `calc(${d.toFixed(2)}% + ${e}px) ${t}%` : `calc(${(100 - d).toFixed(2)}% - ${e}px) ${t}%`;
        };
        const tail = side === 'top' ? ['100% 100%', '0% 100%'] : side === 'left' ? ['100% 100%', '100% 0%'] : ['0% 100%', '0% 0%'];
        scene.style.clipPath = `polygon(${[...jag.map((_, i) => at(i, fiber[i])), ...tail].join(',')})`;
        // Borde de fuera deshilachado: tres puntos por tramo que asoman hasta 2 px más allá del rasgado. El de dentro
        // queda 2 px bajo la obra, para que no quede rendija entre papel y fibra.
        const fray = Array.from({ length: n * 3 + 1 }, (_, s) => at(s / 3, -2 * thin * jag[(s * 5 + 3) % jag.length]));
        tearFiber.firstChild.style.clipPath = `polygon(${[...fray, ...jag.map((_, i) => at(n - i, fiber[n - i] + 2))].join(',')})`;
        paperEdge(side, jag, amp, fiber, thin, fraction);
        // La sombra se recoge hacia el canto antes de retirar la fibra.
        const dx = side === 'top' ? 1.5 : side === 'left' ? -1 : 1;
        const dy = side === 'top' ? -1 : 1.5;
        const cast = distance => {
          const d = distance*thin;
          return side === 'top' ? `${dx*thin}px ${dy*d}px` : `${dx*d}px ${dy*thin}px`;
        };
        tearFiber.style.opacity = String(thin);
        tearFiber.style.filter = `drop-shadow(${cast(1.3)} ${.85*thin}px #24170db8) drop-shadow(${cast(4.5)} ${3.5*thin}px #341c0f80)`;
        tearFiber.style.transform = scene.style.transform;
        tearFiber.style.visibility = 'visible';
        if (work.edgeMaterial === 'thread') {
          const w = geometry.width, h = geometry.height;
          stitches(jag.map((v, i) => {
            const d = v * amp / 100 + k, inset = fiber[i] + 12;
            return side === 'top' ? [w*i/n, h*d + inset] : [side === 'left' ? w*d + inset : w*(1-d) - inset, h*i/n];
          }), fraction, null, false);
        }
      } else if (kind === 'chalk') {
        const dir = side === 'top' ? 'to bottom' : side === 'left' ? 'to right' : 'to left';
        scene.style.maskImage = scene.style.webkitMaskImage = `linear-gradient(${dir},transparent 0,#000 ${(26 * k).toFixed(2)}%)`;
        image.style.filter = `contrast(${(1 + 0.16 * pulse).toFixed(3)}) brightness(${(1 + 0.08 * pulse).toFixed(3)})`;
      } else if (kind === 'object') {
        const o = (16 * pulse).toFixed(1), v = side === 'top' ? `0 -${o}px` : side === 'left' ? `-${o}px 0` : `${o}px 0`;
        scene.style.filter = `drop-shadow(${v} ${(34 * pulse).toFixed(1)}px rgba(0,0,0,.58))`;
      } else if (kind === 'mica') {
        image.style.filter = `brightness(${(1 + 0.09 * pulse).toFixed(3)}) saturate(${(1 + 0.13 * pulse).toFixed(3)})`;
        scene.style.filter = `drop-shadow(0 0 ${(14 * pulse).toFixed(1)}px rgba(247,213,148,.75))`;
      } else if (kind === 'smear') {
        image.style.filter = `blur(${(3.4 * k).toFixed(2)}px) contrast(${(1 + 0.1 * pulse).toFixed(3)})`;
      }
    }
    // Dónde cae en pantalla el punto (u, v) de la portada de una obra, con la foto a `scale` desde su centro
    // (bx, by: el mismo punto dentro de la caja de la foto, sin escala).
    function coverPoint(index, u, v, scale = 1) {
      const img = images[index], width = geometry.width + 20, height = geometry.height + 20;
      const nw = img.naturalWidth || 2048, nh = img.naturalHeight || 1536;
      const fit = Math.max(width / nw, height / nh), pw = nw * fit, ph = nh * fit;
      const focus = (scenes[index].style.getPropertyValue('--position') || '50% 44%').split(' ').map(n => parseFloat(n) / 100);
      const bx = (width - pw) * focus[0] + u * pw, by = (height - ph) * focus[1] + v * ph;
      return { x: width / 2 + (bx - width / 2) * scale - 10, y: height / 2 + (by - height / 2) * scale - 10, bx, by, pw };
    }
    // La estrella del susurro (Bowie → Olinga): nace en los labios de «El hombre que susurraba a las estrellas»,
    // sube hacia su cielo y baja a posarse, pequeña, en el entrecejo de Olinga, como un bindi; allí se queda.
    // El recorte (bowie-star-cutout.webp, 139 × 141) sale al píxel de la portada de Bowie: mide 139/2048 de
    // su ancho. `.iw-bowie-star` mide 100 px de ancho y gira sobre el centro de masa de la estrella.
    const STAR_ORIGIN = { x: 53.23, y: 53.14 };
    const BINDI = { u: .461, v: .336, size: .023, turn: 739 }; // entrecejo en la portada de Olinga; ancho en anchos de foto; giro final (punta arriba)
    const BINDI_LAND = .92;
    const bindiScale = (index, f) => restZoom(index, true) * (1 + .12 * (1 - smooth((f - .3) / .7)));
    function bowieStarPose(base, incoming, f) {
      const w = geometry.width, h = geometry.height;
      // Los labios de Bowie son el foco de su encuadre (65,2 % 57,4 %): no se mueven por mucho que se acerque.
      const lips = { x: .652 * (w + 20) - 10, y: .574 * (h + 20) - 10 };
      const scale = bindiScale(incoming, f), spot = coverPoint(incoming, BINDI.u, BINDI.v, scale);
      const painted = 139 / 2048 * coverPoint(base, 0, 0).pw * restZoom(base), bindi = BINDI.size * spot.pw * scale;
      const t = smooth((f - .06) / .74), s = 1 - t;
      const ctrl = { x: (lips.x + spot.x) / 2 - w * .26, y: Math.min(lips.y, spot.y) - h * .4 };
      const flight = painted * smooth((f - .03) / .15) * (1 + .45 * Math.sin(Math.PI * clamp((f - .12) / .5, 0, 1)));
      const settle = smooth((f - .52) / .32), press = f > .84 && f < BINDI_LAND ? 1 - .14 * Math.sin(Math.PI * (f - .84) / (BINDI_LAND - .84)) : 1;
      const lift = smooth((f - .04) / .24) * (1 - smooth((f - .6) / .26)), rot = BINDI.turn * smooth((f - .04) / .84);
      return {
        x: s * s * lips.x + 2 * s * t * ctrl.x + t * t * spot.x,
        y: s * s * lips.y + 2 * s * t * ctrl.y + t * t * spot.y,
        size: (flight * (1 - settle) + bindi * settle) * press, rot, lift,
        glint: 1 + .3 * lift * Math.max(0, Math.sin(rot * Math.PI / 90 + .6)), spot, scale
      };
    }
    // Zoom genérico: la obra siguiente no se funde sobre la que se va (se veían dos caras a la vez). Asoma por
    // un hueco recortado a mano, distinto en cada obra (hash del slug), que crece desde el centro hasta ocupar
    // la pantalla; en pizarra el hueco es un borrado de tiza, de borde difuso.
    // «Entre tantas flores de día» es alta: la cámara la recorre de arriba (p = 0) abajo (p = 1). La foto va en
    // cover, recortada a la caja del <img>, así que el recorrido mueve la foto dentro de la caja (object-position)
    // y solo traslada lo que la escala agranda la caja. Antes se trasladaba la caja entera lo que sobraba de foto,
    // y en escritorio salía de la pantalla: la obra no se veía al marcharse.
    function floresPose(image, index, p) {
      const scale = restZoom(index);
      if (!(dwell.index === index && dwell.photo)) image.style.objectPosition = `50% ${(p * 100).toFixed(2)}%`;
      image.style.transformOrigin = '50% 0%';
      image.style.transform = `translate3d(0,${(-p * (geometry.height + 20) * (scale - 1)).toFixed(3)}px,0) scale(${scale.toFixed(5)})`;
    }
    function zoomCut(scene, image, work, fraction, at = null) {
      const open = smooth((fraction - .30) / .42);
      if (open <= 0) { scene.style.opacity = '0'; return; }
      if (open >= 1) return;
      const w = geometry.width, h = geometry.height, cx = at ? at.x : w * .5, cy = at ? at.y : h * .46;
      const reach = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) / .78 * open;
      if (materialOf(work) === 'chalk') {
        scene.style.maskImage = scene.style.webkitMaskImage = `radial-gradient(circle at ${cx.toFixed(1)}px ${cy.toFixed(1)}px,#000 ${(reach * .8).toFixed(1)}px,transparent ${(reach * 1.12).toFixed(1)}px)`;
        return;
      }
      if (!at && work.edgeMaterial === 'wood') {
        scene.style.clipPath = `circle(${reach}px at ${cx}px ${cy}px)`;
        growthRings(cx, cy, reach, open);
        return;
      }
      const jag = jaggedEdge(work.slug), turn = jag[32] * Math.PI * 2;
      const pts = Array.from({ length: 32 }, (_, i) => {
        const a = turn + i / 32 * Math.PI * 2, r = reach * (.8 + .2 * jag[i]);
        return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
      });
      scene.style.clipPath = cutPolygon(pts);
      if (!at && work.edgeMaterial === 'thread') stitches(pts, open);
    }
    function render() {
      // La fibra del rasgado solo existe mientras dura su paso: cada fotograma empieza sin ella.
      if (tearFiber.style.visibility !== 'hidden') tearFiber.style.visibility = 'hidden';
      if (seam.style.visibility !== 'hidden') seam.style.visibility = 'hidden';
      if (boughs.style.visibility !== 'hidden') boughs.style.visibility = 'hidden';
      const munsterSlugs = ['lily-munster', 'herman-munster', 'eddie-munster', 'abuelo-munster'];
      const pose = motion.pose, { entry, phase, progress: fraction } = pose;
      const base = entry.index, incoming = Math.min(base + 1, works.length - 1);
      const still = state.fit || reduced.matches;
      const travelling = !still && phase === 'transition' && fraction > 0;
      const lateral = travelling && motion.lateral === base;
      const transition = travelling && !lateral;
      if (!still && works[base]?.slug === 'geisha') prepareBoughs();
      // Sin las dos pupilas a la vista no hay corte de ojos: ese paso se hace con el zoom genérico.
      const mode = lateral ? 'H' : entry.mode === 'E' && !(eyeInFrame(base) && eyeInFrame(incoming)) ? 'Z' : entry.mode;
      if (mica.style.visibility !== 'hidden') mica.style.visibility = 'hidden';
      if (transition && incoming !== base && ['H','V','Z'].includes(mode) &&
          materialOf(works[incoming]) === 'mica' && works[incoming].slug !== 'lagrimas-de-oro') {
        scatterMica(works[incoming],mode,entry.direction,fraction);
      }
      if (makeup.style.visibility !== 'hidden') makeup.style.visibility = 'hidden';
      if (!still && incoming !== base && ['H','V','Z'].includes(mode) && materialOf(works[incoming]) === 'smear') {
        prepareBrush();
        if (transition) sweepBrush(works[incoming], mode, entry.direction, fraction);
      }
      if (chalk.style.visibility !== 'hidden') chalk.style.visibility = 'hidden';
      if (!still && incoming !== base && ['H','V','Z'].includes(mode) && materialOf(works[incoming]) === 'chalk') {
        prepareChalk();
        if (transition) eraseChalk(works[incoming], mode, entry.direction, fraction);
      }
      const progress = smooth(fraction), eyeMatch = transition && mode === 'E';
      stage.dataset.transition = still ? 'still' : phase === 'explore' ? 'explore' : !travelling ? 'hold' : ({ E: 'eyes', H: 'horizontal', V: 'vertical', Z: 'zoom', P: 'puzzle' })[mode];
      stage.dataset.journeyPhase = phase;
      const isDustinToGameOver = transition && works[base]?.slug === 'dustin' && works[incoming]?.slug === 'game-over';
      const heroThreshold = $('[data-hero-threshold]', stage);
      const visible = new Set(still ? [state.index] : travelling ? [base, incoming] : [base]);
      paintedScenes.forEach(index => {
        if (visible.has(index)) return;
        scenes[index].style.visibility = 'hidden'; scenes[index].style.willChange = images[index].style.willChange = 'auto';
        if (puzzles.has(index)) puzzles.get(index).svg.style.visibility = '';
      });
      paintedScenes.clear();
      let depth = 0, diameter = 0, focus = 0;
      if (eyeMatch) {
        const from = eyeGeometry(base).iris * restZoom(base), to = eyeGeometry(incoming).iris * restZoom(incoming, true);
        // El iris crece hasta `reach` lados cortos de la ventana y ahí se cruza con el de la obra siguiente.
        const reach = Math.min(eyes[works[base].slug].reach || EYE_REACH, eyes[works[incoming].slug].reach || EYE_REACH);
        const deep = Math.max(Math.min(geometry.width, geometry.height) * reach, from * 1.5, to * 1.5);
        const approach = smooth(fraction / .64), reveal = smooth((fraction - .64) / .36);
        diameter = Math.exp(fraction <= .64 ? Math.log(from) + Math.log(deep / from) * approach : Math.log(deep) + Math.log(to / deep) * reveal);
        focus = smooth(fraction / .34) * (1 - reveal); depth = approach * (1 - reveal);
      } else if (transition && mode === 'Z') depth = smooth(fraction / .55) * (1 - smooth((fraction - .55) / .45));
      visible.forEach(index => {
        const scene = scenes[index], image = images[index], outgoing = index === base;
        const isRockaToHugo = transition && works[base]?.slug === 'rockagipsy' && works[incoming]?.slug === 'hugo-box';
        const isAjenjoToBeatriz = transition && works[base]?.slug === 'ajenjo-cam' && works[incoming]?.slug === 'beatriz-de-pandora';
        const isRaraToAmor = transition && works[base]?.slug === 'rara-avis' && works[incoming]?.slug === 'amor-en-conserva';
        const isAmorToAmy = transition && works[base]?.slug === 'amor-en-conserva' && works[incoming]?.slug === 'amy-rocks';
        const isTinCanPeel = isAmorToAmy || (transition && (works[base]?.slug === 'dar-la-lata' || works[base]?.slug === 'enlatadas'));
        const isJamesToMario = transition && works[base]?.slug === 'james-rocks' && works[incoming]?.slug === 'mario-moreno';
        const isJaioTo13n = transition && works[base]?.slug === 'custom-jaio' && works[incoming]?.slug === '13n';
        const isBowieToOlinga = transition && works[base]?.slug === 'el-hombre-que-susurraba-a-las-estrellas' && works[incoming]?.slug === 'olinga-a-la-naranja';
        const isDustinToGameOver = transition && works[base]?.slug === 'dustin' && works[incoming]?.slug === 'game-over';
        const isSistaToMulti = transition && works[base]?.slug === 'sistashark' && works[incoming]?.slug === 'multi-dimensional-love';
        const isMunsterFamily = transition && munsterSlugs.includes(works[base]?.slug) && munsterSlugs.includes(works[incoming]?.slug);
        const isMurrayToEzquerra = transition && works[base]?.slug === 'i-got-you-babe' && works[incoming]?.slug === 'jose-manuel-ezquerra';
        paintedScenes.add(index);
        const isTopOutgoing = isRockaToHugo || isTinCanPeel || isJamesToMario || isJaioTo13n || isRaraToAmor || isDustinToGameOver || isSistaToMulti || isMurrayToEzquerra;
        scene.style.visibility = 'visible'; scene.style.zIndex = isTopOutgoing ? (outgoing ? '2' : '1') : (outgoing ? '1' : '2');
        scene.style.willChange = travelling ? 'opacity,transform' : 'auto'; image.style.willChange = still ? 'auto' : 'transform';
        scene.style.clipPath = 'inset(0)'; scene.style.opacity = '1'; scene.style.transform = 'translate3d(0px,0px,0)';
        scene.style.maskImage = scene.style.webkitMaskImage = 'none';
        image.style.filter = 'none'; scene.style.filter = 'none';
        image.style.transformOrigin = works[index].slug === 'el-hombre-que-susurraba-a-las-estrellas' ? '65.2% 57.4%'
          : works[index].slug === 'i-got-you-babe' ? '38% 46%'
          : works[index].slug === 'jose-manuel-ezquerra' ? '62% 42%'
          : works[index].slug === 'roisin' ? '61.1% 58.6%'
          : works[index].slug === 'hugo-box' ? '47.8% 42.7%'
          : works[index].slug === 'entre-tantas-flores-de-dia' ? '50% 0%'
          : '50% 50%';
        if (works[index].interaction === 'puzzle' && (!still || puzzles.has(index))) drawPuzzle(index, outgoing && transition ? fraction : 0, still);
        if (works[index].slug === 'custom-jaio' && !state.fit && !(dwell.index === index && dwell.photo)) {
          const step = outgoing && transition ? (fraction < .34 ? 0 : fraction < .67 ? 1 : 2) : 0;
          const nextSrc = coverSrc(works[index].photos[step]?.src || works[index].cover, image);
          if (image.getAttribute('src') !== nextSrc) image.src = nextSrc;
        }
        if (still) {
          image.style.transform = '';
          if (works[index].slug === 'entre-tantas-flores-de-dia' && !(dwell.index === index && dwell.photo)) image.style.objectPosition = '';
          return;
        }
        if (lateral) {
          const displacement = outgoing ? -progress : 1 - progress;
          const x = Math.round(displacement * geometry.width);
          const drift = -displacement * 2.4;
          const zoom = 1.08 + Math.sin(Math.PI * progress) * 0.045;
          scene.style.transform = `translate3d(${x}px,0,0)`;
          image.style.transform = `translateX(${drift.toFixed(3)}%) scale(${zoom.toFixed(4)})`;
        } else if (!transition) {
          const isBowie = works[index].slug === 'el-hombre-que-susurraba-a-las-estrellas';
          const isHero = index === 0;
          if (isBowie) {
            image.style.transformOrigin = '65.2% 57.4%';
            const holdZoom = 1.25 + smooth(pose.explore) * 0.50;
            image.style.transform = `scale(${holdZoom.toFixed(5)})`;
          } else if (isHero) {
            const heroFocal = (innerWidth < 760 ? mobileFocals[works[0].slug] : focals[works[0].slug]) || '50.4% 51.7%';
            image.style.transformOrigin = heroFocal;
            if (!still && heroThreshold && pose.distance < 0.36) {
              const tRaw = clamp(pose.distance / 0.36, 0, 1);
              const t = smooth(tRaw);
              const enterScale = Math.exp(Math.log(3.8) * (1 - t) + Math.log(1.08) * t);
              image.style.transform = `scale(${enterScale.toFixed(5)})`;
              if (monocleShader) {
                const damp = clamp(1 - pose.distance / 0.36, 0, 1);
                monocleShader.render(heroPointer.x * damp, heroPointer.y * damp, performance.now() * 0.001);
              }
            } else {
              const lipsZoom = 1.08 + smooth(pose.explore) * 0.40;
              image.style.transform = `scale(${lipsZoom.toFixed(5)})`;
            }
          } else if (works[index].slug === 'entre-tantas-flores-de-dia') {
            floresPose(image, index, smooth(pose.explore));
          } else if (works[index].slug === 'roisin') {
            image.style.transformOrigin = '61.1% 58.6%';
            const roisinZoom = 1.08 + smooth(pose.explore) * 0.16;
            image.style.transform = `scale(${roisinZoom.toFixed(5)})`;
          } else if (works[index].slug === 'hugo-box') {
            image.style.transformOrigin = '47.8% 42.7%';
            const hugoZoom = 1.08 + smooth(pose.explore) * 0.45;
            image.style.transform = `scale(${hugoZoom.toFixed(5)})`;
          } else if (works[index].slug === 'el-armigo-atomico') {
            image.style.transformOrigin = '50% 50%';
            const spinDeg = smooth(pose.explore) * 720;
            image.style.transform = `translate3d(0,${(-smooth(pose.explore) * 3).toFixed(3)}%,0) scale(1.08000) rotate(${spinDeg.toFixed(2)}deg)`;
          } else if (works[index].slug === 'jose-manuel-ezquerra' && image.classList.contains('is-dazed')) {
            // Animación CSS aturdido de 3 segundos en hardware puro
          } else {
            image.style.transform = `translate3d(0,${(-smooth(pose.explore) * 3).toFixed(3)}%,0) scale(1.08000)`;
          }
        } else if (mode === 'E') {
          eyePose(index, diameter, focus, outgoing && entry.explore && index !== 0 ? -(geometry.height + 20) * .03 : 0);
          if (!outgoing) scene.style.opacity = smooth((fraction - .42) / .16).toFixed(4);
        } else if (isRockaToHugo) {
          if (outgoing) {
            scene.style.transformOrigin = 'bottom left';
            const fallRot = -smooth(fraction) * 36;
            const fallX = -smooth(fraction) * geometry.width * 1.15;
            const fallY = fraction * fraction * geometry.height * 0.95;
            scene.style.transform = `translate3d(${fallX.toFixed(3)}px,${fallY.toFixed(3)}px,0) rotate(${fallRot.toFixed(3)}deg)`;
            scene.style.opacity = fraction >= 0.70 ? smooth((1 - fraction) / 0.30).toFixed(4) : '1';
            image.style.transform = 'scale(1.08000)';
          } else {
            scene.style.transform = 'translate3d(0px,0px,0)';
            scene.style.opacity = '1';
            const revealScale = 0.94 + 0.14 * smooth(fraction);
            image.style.transform = `scale(${revealScale.toFixed(5)})`;
          }
        } else if (isAjenjoToBeatriz) {
          if (outgoing) {
            const shutterPress = smooth(fraction / 0.24);
            const shutterDip = Math.sin(clamp((fraction - 0.12) / 0.12, 0, 1) * Math.PI) * 6;
            const camScale = 1.08 + shutterPress * 0.14;
            scene.style.transform = `translate3d(0px,${shutterDip.toFixed(3)}px,0)`;
            scene.style.opacity = fraction >= 0.20 ? smooth((0.32 - fraction) / 0.12).toFixed(4) : '1';
            image.style.transform = `scale(${camScale.toFixed(5)})`;
          } else {
            const eject = smooth((fraction - 0.18) / 0.44);
            const slideY = (1 - eject) * -geometry.height * 0.06;
            scene.style.transform = `translate3d(0px,${slideY.toFixed(3)}px,0)`;
            scene.style.opacity = smooth((fraction - 0.16) / 0.10).toFixed(4);
            const printScale = 0.94 + 0.14 * smooth((fraction - 0.18) / 0.82);
            image.style.transform = `scale(${printScale.toFixed(5)})`;
            const develop = smooth((fraction - 0.22) / 0.74);
            if (develop < 0.999) {
              const br = (1 + (1 - develop) * 1.85).toFixed(3);
              const ct = (0.38 + develop * 0.62).toFixed(3);
              const sat = (0.04 + Math.pow(develop, 1.35) * 0.96).toFixed(3);
              const hue = ((1 - develop) * -32).toFixed(1);
              const sep = ((1 - develop) * 0.34).toFixed(3);
              const bl = ((1 - smooth((fraction - 0.22) / 0.46)) * 5.8).toFixed(2);
              image.style.filter = `brightness(${br}) contrast(${ct}) saturate(${sat}) hue-rotate(${hue}deg) sepia(${sep}) blur(${bl}px)`;
            }
          }
        } else if (isMurrayToEzquerra) {
          if (outgoing) {
            // Bill Murray (52): Entra DE FRENTE a toda velocidad con las manos hacia el monitor: PUMBA!
            image.style.transformOrigin = '38% 46%'; // Manos y mirada de Bill Murray
            if (fraction < 0.38) {
              const rush = Math.pow(smooth(fraction / 0.38), 1.9);
              const forwardScale = 1.08 + rush * 2.38; // Se abalanza de frente de 1.08 a 3.46x
              const forwardY = -rush * (geometry.height * 0.04);
              image.style.transform = `scale(${forwardScale.toFixed(5)}) translate3d(0,${forwardY.toFixed(2)}px,0)`;
              scene.style.transform = 'translate3d(0px,0px,0)';
              scene.style.opacity = '1';
              image.style.filter = 'none';
            } else {
              // Impacto PUMBA directo contra el cristal del monitor
              const impactProg = smooth(clamp((fraction - 0.38) / 0.10, 0, 1));
              const recoilScale = 3.46 - impactProg * 0.28;
              const fadeOut = smooth(clamp((fraction - 0.40) / 0.26, 0, 1));
              image.style.transform = `scale(${recoilScale.toFixed(5)})`;
              scene.style.transform = 'translate3d(0px,0px,0)';
              scene.style.opacity = (1 - fadeOut).toFixed(4);
              const glassFlash = Math.sin(impactProg * Math.PI) * 0.55;
              image.style.filter = glassFlash > 0.02 ? `brightness(${(1 + glassFlash).toFixed(3)}) contrast(1.2)` : 'none';
            }
          } else {
            // Jose Manuel Ezquerra (53): Detrás del impacto en el monitor
            // La sacudida del PUMBA en el cristal lo alcanza con onda expansiva
            if (fraction < 0.30) {
              scene.style.opacity = '0';
              scene.style.transform = 'translate3d(0px,0px,0)';
            } else {
              const enterProg = smooth(clamp((fraction - 0.30) / 0.70, 0, 1));
              scene.style.opacity = smooth(clamp((fraction - 0.30) / 0.15, 0, 1)).toFixed(4);
              
              // Conmoción y sacudida por el impacto en el monitor
              const impactT = clamp((fraction - 0.38) / 0.24, 0, 1);
              const impactHit = Math.sin(impactT * Math.PI);
              const shakeX = (1 - impactT) * Math.sin((fraction - 0.38) * 36) * 24;
              const shakeY = (1 - impactT) * Math.cos((fraction - 0.38) * 28) * 14;
              const tilt = (1 - impactT) * Math.sin((fraction - 0.38) * 24) * -6.8;
              const rgbDist = impactHit * 24;
              
              const ezScale = 1.08 + (1 - enterProg) * 0.18;
              scene.style.transform = `translate3d(${shakeX.toFixed(2)}px,${shakeY.toFixed(2)}px,0)`;
              image.style.transformOrigin = '62% 42%';
              image.style.transform = `scale(${ezScale.toFixed(5)}) rotate(${tilt.toFixed(2)}deg)`;
              image.style.filter = rgbDist > 0.8
                ? `drop-shadow(${rgbDist.toFixed(1)}px 0 0 rgba(255,40,90,0.92)) drop-shadow(-${rgbDist.toFixed(1)}px 0 0 rgba(0,240,255,0.92)) brightness(${(1 + impactHit * 0.35).toFixed(3)})`
                : 'none';
            }
          }
        } else if (mode === 'H' || mode === 'V') {
          const displacement = outgoing ? -progress : 1 - progress;
          const x = mode === 'H' ? displacement * geometry.width * entry.direction : 0;
          const y = mode === 'V' ? displacement * geometry.height : 0;
          scene.style.transform = `translate3d(${x.toFixed(3)}px,${y.toFixed(3)}px,0)`;
          // Subtle interior parallax (max 2%) and lens scale between 1.08 and 1.12.
          const parallax = displacement * 2;
          const lens = restZoom(index, !outgoing) + .04 * (outgoing ? progress : 1 - progress);
          if (works[index].slug === 'entre-tantas-flores-de-dia') {
            floresPose(image, index, outgoing ? 1 : 0);
          } else if (isRaraToAmor) {
            if (outgoing) {
              const tarnish = smooth(fraction);
              const br = (1 + Math.sin(fraction * Math.PI) * 0.55).toFixed(3);
              const ct = (1 - tarnish * 0.40).toFixed(3);
              const sep = (tarnish * 0.35).toFixed(3);
              const bl = (Math.sin(fraction * Math.PI) * 4.2).toFixed(2);
              image.style.filter = `brightness(${br}) contrast(${ct}) sepia(${sep}) blur(${bl}px)`;
              scene.style.opacity = smooth(1 - fraction * 0.95).toFixed(4);
            } else {
              scene.style.opacity = smooth((fraction - 0.15) / 0.45).toFixed(4);
            }
            image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)})`;
          } else if (isTinCanPeel) {
            // La lata se pela en su sitio, de abajo arriba, y descubre la obra siguiente, que ya espera debajo:
            // si además subiera, entre la tapa y la obra que llega quedaría un hueco negro del tamaño del pelado.
            scene.style.transform = 'translate3d(0px,0px,0)';
            if (outgoing) {
              const peel = smooth(fraction);
              const peelPct = (peel * 100).toFixed(2);
              const curlRadius = (Math.sin(fraction * Math.PI) * 48).toFixed(1);
              scene.style.clipPath = `inset(0 0 ${peelPct}% 0 round 0 0 ${curlRadius}px ${curlRadius}px)`;
              image.style.filter = `brightness(${(1 + Math.sin(fraction * Math.PI) * 0.34).toFixed(3)}) contrast(${(1 + peel * 0.14).toFixed(3)})`;
            }
            image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)})`;
          } else if (isJamesToMario) {
            if (outgoing) {
              const crack = smooth(fraction);
              image.style.filter = `brightness(${(1 + Math.sin(fraction * Math.PI) * 0.38).toFixed(3)}) contrast(${(1 + crack * 0.18).toFixed(3)})`;
            }
            image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)})`;
          } else if (isJaioTo13n) {
            if (outgoing) {
              const unseam = smooth(fraction);
              image.style.filter = `contrast(${(1 + unseam * 0.22).toFixed(3)})`;
            }
            image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)})`;
          } else if (isMunsterFamily) {
            const vignette = Math.sin(fraction * Math.PI) * 0.22;
            const sep = (0.06 + vignette * 0.24).toFixed(3);
            const ct = (1.04 + vignette * 0.18).toFixed(3);
            image.style.filter = `contrast(${ct}) sepia(${sep})`;
            image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)})`;
          } else if (works[incoming]?.slug === 'el-armigo-atomico' || works[base]?.slug === 'el-armigo-atomico') {
            if (!outgoing && works[incoming]?.slug === 'el-armigo-atomico') {
              const spin720 = smooth(fraction) * 720;
              image.style.transformOrigin = '50% 50%';
              image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)}) rotate(${spin720.toFixed(2)}deg)`;
            } else if (outgoing && works[base]?.slug === 'el-armigo-atomico') {
              const spinExit = smooth(fraction) * 720;
              image.style.transformOrigin = '50% 50%';
              image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)}) rotate(${spinExit.toFixed(2)}deg)`;
            } else {
              image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)})`;
            }
          } else {
            image.style.transform = `translate3d(${mode === 'H' ? parallax.toFixed(3) : '0'}%,${mode === 'V' ? parallax.toFixed(3) : '0'}%,0) scale(${lens.toFixed(5)})`;
            if (works[base].slug === 'geisha' && works[incoming].slug === 'lagrimas-de-oro') {
              scene.style.transform = 'none';
              if (!outgoing) goldSplit(scene, fraction);
            } else if (works[incoming].edgeMaterial === 'wood') {
              scene.style.transform = 'none';
              if (!outgoing) woodEdge(scene, mode, entry.direction, fraction, works[index].slug);
            } else if (!outgoing) materialEdge(scene, image, works[index], mode, entry.direction, fraction, scenes[base]);
          }
        } else if (mode === 'Z') {
          const close = outgoing ? smooth(fraction / .65) : 1 - smooth((fraction - .35) / .65);
          const isBowie = works[index].slug === 'el-hombre-que-susurraba-a-las-estrellas';
          const isHugoToJames = (works[base]?.slug === 'hugo-box' && works[incoming]?.slug === 'james-rocks');
          let maxScale = 1.65;
          if (isHugoToJames) {
            maxScale = outgoing ? 48.0 : 2.10;
          } else if (isBowie) {
            maxScale = 2.45;
          }
          if (isBowieToOlinga) {
            // La cámara se acerca a los labios mientras la estrella sale; Olinga asoma por un rasgado que se abre
            // en su entrecejo, donde va a posarse (bowieStarPose).
            if (outgoing) {
              image.style.transformOrigin = '65.2% 57.4%';
              image.style.transform = `scale(${(restZoom(index) * Math.exp(Math.log(1.6) * smooth(fraction / .8))).toFixed(5)})`;
              image.style.filter = `brightness(${(1 - .12 * smooth((fraction - .2) / .5)).toFixed(3)})`;
            } else {
              const olingaScale = bindiScale(index, fraction);
              image.style.transform = `scale(${olingaScale.toFixed(5)})`;
              // El rasgado se abre una décima más tarde que el genérico (0,40–0,82): antes vuela la estrella.
              zoomCut(scene, image, works[index], fraction - .1, coverPoint(index, BINDI.u, BINDI.v, olingaScale));
            }
          } else if (isDustinToGameOver) {
            stage.classList.add('is-glitching');
            if (outgoing) {
              const glitchJitterX = (Math.sin(fraction * 65.0) * (8.0 + fraction * 22.0)).toFixed(2);
              const glitchJitterY = (Math.cos(fraction * 45.0) * (3.0 + fraction * 10.0)).toFixed(2);
              const rgbDist = (fraction * 20.0).toFixed(2);
              const dustinScale = 1.08 + fraction * 0.35;
              scene.style.transform = `translate3d(${glitchJitterX}px,${glitchJitterY}px,0)`;
              image.style.transform = `scale(${dustinScale.toFixed(5)})`;
              image.style.filter = `drop-shadow(${rgbDist}px 0 0 #ff0055) drop-shadow(-${rgbDist}px 0 0 #00f0ff) brightness(${(1 + Math.sin(fraction * 30.0) * 0.45).toFixed(3)}) contrast(${(1 + fraction * 0.6).toFixed(3)})`;
              scene.style.opacity = fraction >= 0.75 ? smooth((1 - fraction) / 0.25).toFixed(4) : '1';
            } else {
              const inGlitchX = (Math.sin((1 - fraction) * 50.0) * ((1 - fraction) * 16.0)).toFixed(2);
              const inRgb = ((1 - fraction) * 14.0).toFixed(2);
              const gameScale = 0.94 + 0.14 * smooth((fraction - 0.25) / 0.75);
              scene.style.transform = `translate3d(${inGlitchX}px,0,0)`;
              scene.style.opacity = fraction < 0.25 ? '0' : smooth((fraction - 0.25) / 0.35).toFixed(4);
              image.style.transform = `scale(${gameScale.toFixed(5)})`;
              image.style.filter = `drop-shadow(${inRgb}px 0 0 #ff0055) drop-shadow(-${inRgb}px 0 0 #00f0ff) brightness(${(1 + (1 - fraction) * 0.35).toFixed(3)})`;
            }
          } else if (isSistaToMulti) {
            if (outgoing) {
              const diveZoom = 1.0 + Math.pow(smooth(fraction), 2.2) * 16.0;
              image.style.transformOrigin = '49.2% 57.0%';
              image.style.transform = `scale(${diveZoom.toFixed(5)})`;
              scene.style.opacity = fraction >= 0.72 ? smooth((1 - fraction) / 0.28).toFixed(4) : '1';
              const tint = smooth(fraction);
              image.style.filter = `hue-rotate(${(tint * 35).toFixed(1)}deg) saturate(${(1 + tint * 0.7).toFixed(3)}) brightness(${(1 - tint * 0.2).toFixed(3)})`;
            } else {
              image.style.transformOrigin = '57.5% 65.5%';
              const exitZoom = 16.0 - smooth((fraction - 0.20) / 0.80) * 15.0;
              image.style.transform = `scale(${Math.max(1, exitZoom).toFixed(5)})`;
              scene.style.transform = 'translate3d(0,0,0)';
              scene.style.opacity = fraction < 0.20 ? '0' : smooth((fraction - 0.20) / 0.35).toFixed(4);
              const redFlare = Math.sin(fraction * Math.PI);
              image.style.filter = fraction < 0.65 ? `drop-shadow(0 0 40px rgba(255, 0, 50, ${redFlare.toFixed(3)})) contrast(1.15)` : 'none';
            }
          } else {
            const rest = restZoom(index, !outgoing);
            image.style.transform = `scale(${Math.exp(Math.log(rest) + Math.log(maxScale / rest) * close).toFixed(5)})`;
            if (!outgoing && isHugoToJames) scene.style.opacity = smooth((fraction - .40) / .20).toFixed(4);
            else if (!outgoing) zoomCut(scene, image, works[index], fraction);
            if (outgoing && isHugoToJames) {
              scene.style.opacity = fraction >= 0.50 ? smooth((0.75 - fraction) / 0.25).toFixed(4) : '1';
            } else if (outgoing) {
              scene.style.opacity = fraction >= 0.65 ? smooth((0.90 - fraction) / 0.25).toFixed(4) : '1';
            }
          }
        } else if (mode === 'P') {
          const exit = smooth((fraction - .80) / .20);
          if (!outgoing) scene.style.opacity = exit.toFixed(4);
          scene.style.transform = `translate3d(0,${(outgoing ? -exit * geometry.height : (1 - exit) * geometry.height).toFixed(3)}px,0)`;
          image.style.transform = 'scale(1.08000)';
        }
        if (works[index].slug === 'roisin') {
          let roisinOverlay = scene.querySelector('.roisin-bw-layer');
          if (!roisinOverlay) {
            roisinOverlay = document.createElement('div');
            roisinOverlay.className = 'roisin-bw-layer';
            roisinOverlay.setAttribute('aria-hidden', 'true');
            const bwSrc = works[index].photos[1]?.src || '/images/catalogo/roisin-bw-pinklips.jpg';
            roisinOverlay.style.position = 'absolute';
            roisinOverlay.style.inset = '0';
            roisinOverlay.style.width = '100%';
            roisinOverlay.style.height = '100%';
            roisinOverlay.style.backgroundImage = `url("${bwSrc}")`;
            roisinOverlay.style.backgroundSize = state.fit ? 'contain' : 'cover';
            roisinOverlay.style.backgroundPosition = state.fit ? 'center' : (scene.style.getPropertyValue('--position') || '61.1% 58.6%');
            roisinOverlay.style.backgroundRepeat = 'no-repeat';
            roisinOverlay.style.pointerEvents = 'none';
            roisinOverlay.style.willChange = 'opacity,transform';
            roisinOverlay.style.zIndex = '2';
            const pan = $('.art-pan', scene) || scene;
            pan.appendChild(roisinOverlay);
          }
          if (still) {
            roisinOverlay.style.transform = '';
            roisinOverlay.style.opacity = '0';
          } else {
            roisinOverlay.style.backgroundSize = state.fit ? 'contain' : 'cover';
            roisinOverlay.style.backgroundPosition = state.fit ? 'center' : (scene.style.getPropertyValue('--position') || '61.1% 58.6%');
            roisinOverlay.style.transformOrigin = image.style.transformOrigin;
            roisinOverlay.style.transform = image.style.transform;
            if (!transition) {
              const colorProgress = smooth(pose.explore);
              roisinOverlay.style.opacity = (1 - colorProgress).toFixed(4);
            } else {
              roisinOverlay.style.opacity = outgoing ? '0' : '1';
            }
          }
        }
        if (works[index].slug === 'julio-iglesias-como-un-reloj-suizo') {
          const julioRig = ensureJulioPuppetRig(scene);
          julioRig.setAttribute('preserveAspectRatio', state.fit ? 'xMidYMid meet' : 'xMidYMid slice');
          julioRig.style.transformOrigin = image.style.transformOrigin;
          julioRig.style.transform = still ? '' : image.style.transform;
          julioRig.style.filter = image.style.filter;
          const scrollProgress = transition ? fraction : (pose.explore || 0);
          const scrollAngle = -12.5 * Math.sin(scrollProgress * Math.PI) + (scrollProgress * -4.0);
          if (reduced.matches || (typeof window !== 'undefined' && window.location.hostname === 'portfolio.test')) {
            applyJulioArmAngle(julioRig, scrollAngle);
          } else if (!julioRig.dataset.armAngle) {
            applyJulioArmAngle(julioRig, -6.0);
          }
        }
        if (works[index].slug === 'cantinflowers') {
          const cantinRig = ensureCantinflowersSmokeRig(scene);
          cantinRig.setAttribute('preserveAspectRatio', state.fit ? 'xMidYMid meet' : 'xMidYMid slice');
          cantinRig.style.transformOrigin = image.style.transformOrigin;
          cantinRig.style.transform = still ? '' : image.style.transform;
          cantinRig.style.filter = image.style.filter;
          const holdSpan = Math.max(0.01, entry.transitionStart - entry.start);
          const localHold = clamp((pose.distance - entry.start) / holdSpan, 0, 1);
          const dragProgress = still ? 0 : transition
            ? (outgoing ? clamp(0.28 + fraction * 0.72, 0, 1) : clamp(fraction * 0.75, 0, 1))
            : clamp(0.16 + localHold * 0.68, 0, 1);
          if (cantinLastProgress === null) cantinLastProgress = pose.distance;
          const deltaCantin = still ? 0 : pose.distance - cantinLastProgress;
          if (Math.abs(deltaCantin) > 0.006) {
            const nextDir = deltaCantin > 0 ? 1 : -1;
            if (cantinDirection !== 0 && nextDir !== cantinDirection) {
              cantinPuffCount = Math.min(8, cantinPuffCount + 1);
              soundscape?.puff?.(0.75);
            }
            cantinDirection = nextDir;
            cantinLastProgress = pose.distance;
          }
          if (dragProgress >= 0.22 && dragProgress <= 0.55) {
            soundscape?.puff?.(dragProgress);
          }
          applyCantinflowersDrag(cantinRig, dragProgress, cantinPuffCount);
        }
        if (works[index].slug === 'lauralore') {
          const holdSpan = Math.max(0.01, entry.transitionStart - entry.start);
          const localHold = clamp((pose.distance - entry.start) / holdSpan, 0, 1);
          const lauraProgress = still ? 0 : transition
            ? (outgoing ? clamp(0.84 + fraction * 0.16, 0, 1) : clamp(fraction * 0.16, 0, 1))
            : clamp(0.16 + localHold * 0.68, 0, 1);
          if (lauraLastProgress === null) lauraLastProgress = lauraProgress;
          const deltaLaura = lauraProgress - lauraLastProgress;
          if (Math.abs(deltaLaura) > 0.018) {
            const nextDir = deltaLaura > 0 ? 1 : -1;
            if (lauraDirection !== 0 && nextDir !== lauraDirection) {
              lauraVaivenCount = Math.min(12, lauraVaivenCount + 1);
              fireLauraLorePause();
            }
            lauraDirection = nextDir;
            lauraLastProgress = lauraProgress;
          }
          const lauraZoom = +(1.68 + (lauraVaivenCount - 1) * 0.36).toFixed(3);
          const lauraBright = +(1.04 + Math.min(0.24, (lauraVaivenCount - 1) * 0.035)).toFixed(3);
          scene.dataset.vaivenCount = String(lauraVaivenCount);
          scene.dataset.vaivenZoom = String(lauraZoom);
          stage.style.setProperty('--laura-vaiven-zoom', String(lauraZoom));
          stage.style.setProperty('--laura-vaiven-bright', String(lauraBright));
          const lauraPan = $('.art-pan', scene);
          if (lauraPan) {
            lauraPan.style.transformOrigin = '38% 34%';
            lauraPan.style.transform = (!still && lauraVaivenCount > 1) ? `scale(${lauraZoom})` : '';
          }
        }
      });
      const activeSlug = transition && fraction >= .5 ? works[incoming].slug : works[base].slug;
      stage.style.setProperty('--scene-accent', SCENE_ACCENTS[(transition && fraction >= .5 ? incoming : base) % SCENE_ACCENTS.length]);
      if (heroThreshold) {
        if (reachedFinale && pose.distance < 0.36) {
          reachedFinale = false;
          const looked = visitLooked();
          if (looked.length >= VISIT_MIN_WORKS) {
            const src = reflectWork(looked[0].work);
            monocleShader?.loadTexture(src);
          }
        }
        const thresholdPlane = $('[data-threshold-plane]', heroThreshold);
        const thresholdWink = $('[data-threshold-wink]', heroThreshold);
        const monoclePortal = $('[data-monocle-portal]', heroThreshold);
        const monocleMarilyn = $('[data-monocle-marilyn]', heroThreshold);
        nameTrigger();
        // Pasado el retrato, sus animaciones infinitas se detienen (app.css).
        heroThreshold.classList.toggle('is-passed', state.fit || pose.distance >= 0.36);
        // La obra asoma primero por el cristal. Fuera del cruce evitamos la capa de máscara.
        const crossing = !state.fit && !state.quiet && !reduced.matches && pose.distance > 0.36 * 0.45 && pose.distance < 0.36;
        heroThreshold.classList.toggle('is-crossing', crossing);
        if (state.fit || state.quiet || pose.distance >= 0.36) {
          heroThreshold.style.visibility = 'hidden';
          heroThreshold.style.opacity = '0';
          heroThreshold.style.setProperty('--hero-split', '1');
        } else if (reduced.matches) {
          // Sin efectos de movimiento el retrato también recibe: quieto, sin zoom ni guiño,
          // y se disuelve en la primera obra con el scroll.
          const veil = smooth(pose.distance / 0.36);
          heroThreshold.style.visibility = 'visible';
          heroThreshold.style.opacity = (1 - veil).toFixed(4);
          heroThreshold.style.setProperty('--hero-split', veil.toFixed(4));
          for (const [name, value] of [['--hero-mx', '0'], ['--hero-my', '0'], ['--hero-rx', '0deg'], ['--hero-ry', '0deg'], ['--hero-skew', '0deg'], ['--hero-letter', '0em']]) heroThreshold.style.setProperty(name, value);
          if (thresholdPlane) thresholdPlane.style.transform = 'scale(1.0000)';
          if (thresholdWink) thresholdWink.style.opacity = '0';
          if (monoclePortal) monoclePortal.style.opacity = '1';
          if (monocleMarilyn) monocleMarilyn.style.transform = '';
        } else {
          const tRaw = clamp(pose.distance / 0.36, 0, 1);
          const t = smooth(tRaw);
          const scale = Math.exp(Math.log(7.2) * t);
          const fade = 1 - smooth((tRaw - 0.45) / 0.55);
          if (crossing) heroThreshold.style.setProperty('--lens-veil', (1 - smooth((tRaw - 0.45) / 0.34)).toFixed(4));
          const splitCurtain = smooth(clamp(tRaw / 0.72, 0, 1));
          const skewDeg = Math.sin(tRaw * Math.PI) * -14;
          const letterEm = splitCurtain * 0.28;
          heroThreshold.style.visibility = 'visible';
          heroThreshold.style.opacity = fade.toFixed(4);
          heroThreshold.style.setProperty('--hero-split', splitCurtain.toFixed(4));
          heroThreshold.style.setProperty('--hero-skew', `${skewDeg.toFixed(2)}deg`);
          heroThreshold.style.setProperty('--hero-letter', `${letterEm.toFixed(4)}em`);
          if (thresholdPlane) thresholdPlane.style.transform = `scale(${scale.toFixed(4)})`;
          if (thresholdWink) thresholdWink.style.opacity = (tRaw >= 0.08 && tRaw <= 0.48) ? '1' : '0';
          if (monoclePortal) {
            const portalFade = 1 - smooth(clamp((tRaw - 0.28) / 0.45, 0, 1));
            monoclePortal.style.opacity = portalFade.toFixed(4);
          }
          if (monocleMarilyn) {
            const innerCounterScale = Math.exp(Math.log(1.35) * (1 - t));
            monocleMarilyn.style.transform = `scale(${innerCounterScale.toFixed(4)})`;
          }
        }
      }
      const artBottom = $('.art-bottom', stage);
      if (artBottom) {
        // Con el foco visible dentro, el pie de obra no se funde: quien vuelve al umbral con teclado no pierde su sitio.
        const focused = document.activeElement;
        const holdsFocus = artBottom.contains(focused) && focused.matches(':focus-visible');
        let faded = false;
        if ((!still || (heroThreshold && !state.fit)) && pose.distance < 0.36 && !holdsFocus) {
          const bottomFade = smooth((pose.distance - 0.20) / 0.16);
          artBottom.style.opacity = bottomFade.toFixed(4);
          artBottom.style.pointerEvents = bottomFade > 0.5 ? 'auto' : 'none';
          faded = bottomFade <= 0.5;
          // Retirada por el retrato: si el foco de teclado entra, vuelven los controles, no el título (app.css).
          artBottom.classList.toggle('is-veiled', bottomFade < 0.5);
        } else {
          artBottom.style.opacity = '';
          artBottom.style.pointerEvents = '';
          artBottom.classList.remove('is-veiled');
        }
        // Mientras no se ven, los controles tampoco reciben el foco (WCAG 2.4.7). Solo los controles: el título
        // sigue expuesto a los lectores de pantalla, y el `inert` de «Solo obra» sobre el pie entero es de metadata().
        $$('.art-more-row,.art-controls', artBottom).forEach(el => { if (el.inert !== faded) el.inert = faded; });
      }
      // La entrada permanece disponible al contemplar; al cruzar el umbral deja también el orden de tabulación.
      const heroEntry = $('[data-hero-entry]', stage);
      if (heroEntry) {
        const entryFade = heroThreshold && !state.fit && !state.quiet ? 1 - smooth(pose.distance / 0.28) : 0;
        heroEntry.hidden = entryFade <= 0;
        heroEntry.inert = entryFade < 0.5;
        heroEntry.style.setProperty('--entry-fade', entryFade.toFixed(4));
      }
      // Aviso del guiño hecho con IA (§7): se apaga al bajar hacia la primera obra, antes de que asome el pie.
      const thresholdNote = $('[data-threshold-note]', stage);
      if (thresholdNote) {
        const noteFade = heroThreshold && !state.fit && !state.quiet ? 1 - smooth(pose.distance / 0.2) : 0;
        thresholdNote.style.setProperty('--note-fade', noteFade.toFixed(4));
      }
      if (works[base].slug === 'dustin' || works[incoming].slug === 'dustin') {
        if (!dustinVisited && (works[state.index].slug === 'dustin' || (transition && works[incoming].slug === 'dustin' && fraction >= 0.45))) {
          dustinVisited = true;
          clearTimeout(dustinEpilogueTimer);
          dustinEpilogueTimer = setTimeout(() => {
            if (works[state.index]?.slug === 'dustin') {
              stage.classList.add('is-silent-epilogue');
            }
          }, 2400);
        }
        stage.dataset.finale = 'silence';
      } else if (works[base].slug === 'game-over' || works[incoming].slug === 'game-over') {
        stage.dataset.finale = 'gameover';
        stage.classList.remove('is-silent-epilogue');
        dustinVisited = false;
        clearTimeout(dustinEpilogueTimer);
      } else {
        dustinVisited = false;
        clearTimeout(dustinEpilogueTimer);
        stage.classList.remove('is-silent-epilogue');
        delete stage.dataset.finale;
      }
      if (works[base].slug === 'game-over' || works[incoming].slug === 'game-over') {
        if (!gameOverVisited && (works[state.index].slug === 'game-over' || (transition && works[incoming].slug === 'game-over' && fraction >= 0.35))) {
          gameOverVisited = true;
          fireGameOver8Bit();
        }
      } else {
        gameOverVisited = false;
      }
      if (continueLink && works[state.index]?.slug !== 'game-over') dismissContinue();
      if (!isDustinToGameOver && works[state.index]?.slug !== 'game-over') {
        stage.classList.remove('is-glitching');
      }
      if (works[base].slug === 'saio-puzzle' || works[incoming].slug === 'saio-puzzle') {
        if (!puzzleVisited && (works[state.index].slug === 'saio-puzzle' || (transition && works[incoming].slug === 'saio-puzzle' && fraction >= 0.70))) {
          puzzleVisited = true;
          firePuzzleSnap();
        }
        if (works[base].slug === 'saio-puzzle' && transition) {
          if (fraction >= 0.74 && fraction <= 0.84 && !puzzleReassembled) {
            puzzleReassembled = true;
            firePuzzleSnap();
          } else if (fraction < 0.40 || fraction > 0.90) {
            puzzleReassembled = false;
          }
        }
      } else {
        puzzleVisited = false;
        puzzleReassembled = false;
      }
      if (works[base].slug === 'julio-iglesias-como-un-reloj-suizo' || works[incoming].slug === 'julio-iglesias-como-un-reloj-suizo') {
        if (!clockVisited && (works[state.index].slug === 'julio-iglesias-como-un-reloj-suizo' || (transition && works[incoming].slug === 'julio-iglesias-como-un-reloj-suizo' && fraction >= 0.35))) {
          clockVisited = true;
          fireSwissClock();
        }
        if (julioRaf === null && !reduced.matches && !(typeof window !== 'undefined' && window.location.hostname === 'portfolio.test')) {
          julioRaf = requestAnimationFrame(stepJulioClockwork);
        }
      } else {
        clockVisited = false;
      }
      if (works[base].slug === 'red-red-wine' || works[incoming].slug === 'red-red-wine') {
        if (!wineVisited && (works[state.index].slug === 'red-red-wine' || (transition && works[incoming].slug === 'red-red-wine' && fraction >= 0.35))) {
          wineVisited = true;
          fireWineClink();
        }
      } else {
        wineVisited = false;
      }
      if (works[base].slug === 'entre-tantas-flores-de-dia' || works[incoming].slug === 'entre-tantas-flores-de-dia') {
        if (!deltoyaVisited && (works[state.index].slug === 'entre-tantas-flores-de-dia' || (transition && works[incoming].slug === 'entre-tantas-flores-de-dia' && fraction >= 0.35))) {
          deltoyaVisited = true;
          fireDeltoya();
        }
      } else {
        deltoyaVisited = false;
      }
      if (works[base].slug === 'lauralore' || works[incoming].slug === 'lauralore') {
        if (!lauraVisited && works[state.index]?.slug === 'lauralore' && !transition) {
          lauraVisited = true;
          fireLauraLorePause();
        }
      } else {
        lauraVisited = false;
        lauraVaivenCount = 1;
        lauraDirection = 0;
        lauraLastProgress = null;
        stage.style.removeProperty('--laura-vaiven-zoom');
        stage.style.removeProperty('--laura-vaiven-bright');
        const lauraPanReset = stage.querySelector('.art-scene[data-work="lauralore"] .art-pan');
        if (lauraPanReset) lauraPanReset.style.transform = '';
      }
      if (works[base].slug === 'can-dy-queen' || works[incoming].slug === 'can-dy-queen') {
        if (works[state.index]?.slug === 'can-dy-queen' && !transition) {
          startCandySlowMo();
        } else {
          if (candyTimer) { clearInterval(candyTimer); candyTimer = null; }
        }
      } else {
        if (candyTimer) { clearInterval(candyTimer); candyTimer = null; }
      }
      const isAjenjoPhoto = transition && works[base]?.slug === 'ajenjo-cam' && works[incoming]?.slug === 'beatriz-de-pandora';
      const isRaraToAmor = transition && works[base]?.slug === 'rara-avis' && works[incoming]?.slug === 'amor-en-conserva';
      const isAmorToAmy = transition && works[base]?.slug === 'amor-en-conserva' && works[incoming]?.slug === 'amy-rocks';
      const isJamesToMario = transition && works[base]?.slug === 'james-rocks' && works[incoming]?.slug === 'mario-moreno';
      const isJaioTo13n = transition && works[base]?.slug === 'custom-jaio' && works[incoming]?.slug === '13n';
      const isBowieToOlinga = transition && works[base]?.slug === 'el-hombre-que-susurraba-a-las-estrellas' && works[incoming]?.slug === 'olinga-a-la-naranja';
      const isSistaToMulti = transition && works[base]?.slug === 'sistashark' && works[incoming]?.slug === 'multi-dimensional-love';
      const isArmigoTransition = transition && (works[incoming]?.slug === 'el-armigo-atomico' || works[base]?.slug === 'el-armigo-atomico');
      const isMurrayToEzquerra = transition && works[base]?.slug === 'i-got-you-babe' && works[incoming]?.slug === 'jose-manuel-ezquerra';
      const isSeriesPortal = transition && (works[base]?.category !== works[incoming]?.category || works[base]?.series !== works[incoming]?.series);
      const isFloresToJohnny = transition && works[base]?.slug === 'entre-tantas-flores-de-dia' && works[incoming]?.slug === 'johnny-rocks';
      const isMunsterPortal = transition && works[base]?.slug === 'out-por-los-pelos' && works[incoming]?.slug === 'lily-munster';
      const isPensadoraToFreddy = transition && !still && works[base]?.slug === 'la-pensadora' && works[incoming]?.slug === 'baroque-farrokh';
      const inPensadoraFreddySector = works[base]?.slug === 'la-pensadora' || works[incoming]?.slug === 'baroque-farrokh' || works[base]?.slug === 'baroque-farrokh';
      if (!inPensadoraFreddySector) {
        kissVolleyCount = 1;
        kissDirection = 0;
        lastKissFraction = 0;
        kissInSector = false;
      }
      if (isPensadoraToFreddy && kissStage) {
        kissStage.removeAttribute('hidden');
        kissStage.classList.add('is-kissing');
        const deltaKiss = fraction - lastKissFraction;
        if (!kissInSector) {
          kissInSector = true;
          lastKissFraction = fraction;
          kissDirection = fraction >= 0.5 ? -1 : 1;
          soundscape?.kiss?.(kissVolleyCount);
        } else if (Math.abs(deltaKiss) > 0.015) {
          const nextDir = deltaKiss > 0 ? 1 : -1;
          if (kissDirection !== 0 && nextDir !== kissDirection) {
            kissVolleyCount = Math.min(MAX_KISS_CUTOUTS, kissVolleyCount + 1);
            soundscape?.kiss?.(kissVolleyCount);
          }
          kissDirection = nextDir;
          lastKissFraction = fraction;
        }
        kissStage.dataset.kissVolley = String(kissVolleyCount);
        const stageW = geometry.width || window.innerWidth || 1280;
        const stageH = geometry.height || window.innerHeight || 800;
        const dirH = mode === 'H' ? entry.direction : 0;
        const shiftY = mode === 'V' ? stageH : 0;
        // Outgoing La Pensadora lips start around (80.71%, 33.07%) of her canvas; incoming Freddie cheek/face is around (48.5%, 49.5%)
        const outSceneShiftX = -progress * stageW * dirH;
        const inSceneShiftX = (1 - progress) * stageW * dirH;
        const startBaseX = stageW * 0.77 + outSceneShiftX * 0.42;
        const startBaseY = stageH * 0.34 - progress * shiftY * 0.42;
        const endBaseX = stageW * 0.49 + inSceneShiftX * 0.28;
        const endBaseY = stageH * 0.49 + (1 - progress) * shiftY * 0.28;

        kissCutouts.forEach((cutout, k) => {
          if (k >= kissVolleyCount) {
            cutout.classList.remove('is-active');
            cutout.style.opacity = '0';
            return;
          }
          const spec = KISS_LANDING_OFFSETS[k % KISS_LANDING_OFFSETS.length];
          const localRaw = clamp((fraction - spec.stagger * 0.55) / Math.max(0.28, 1 - spec.stagger * 0.55), 0, 1);
          const flight = smooth(localRaw);
          const startX = startBaseX + (k === 0 ? 0 : (k % 2 === 0 ? -1 : 1) * (k * 6));
          const startY = startBaseY + (k === 0 ? 0 : ((k % 3) - 1) * 10);
          const targetX = endBaseX + spec.dx * stageW;
          const targetY = endBaseY + spec.dy * stageH;
          const arcLift = Math.sin(flight * Math.PI) * (spec.arc * stageH);
          const flutter = Math.sin(flight * Math.PI * (2.2 + (k % 3) * 0.6)) * (k === 0 ? 6 : 12);
          const x = startX + (targetX - startX) * flight - 120;
          const y = startY + (targetY - startY) * flight + arcLift + flutter - 64;
          const pucker = localRaw < 0.22
            ? 1 + Math.sin((localRaw / 0.22) * Math.PI) * 0.28
            : localRaw > 0.82
              ? 1 + Math.sin(((localRaw - 0.82) / 0.18) * Math.PI) * 0.18
              : 1;
          const scale = spec.scale * pucker;
          const rot = spec.rot * flight + Math.sin(flight * Math.PI * 2) * 8;
          const op = localRaw <= 0.01 ? 0 : localRaw > 0.94 ? clamp((1 - localRaw) / 0.06, 0.25, 1) : 1;
          cutout.classList.add('is-active');
          cutout.style.opacity = op.toFixed(3);
          cutout.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
        });
      } else if (kissStage && !kissStage.hasAttribute('hidden')) {
        kissStage.setAttribute('hidden', '');
        kissStage.classList.remove('is-kissing');
        kissCutouts.forEach(cutout => {
          cutout.classList.remove('is-active');
          cutout.style.opacity = '0';
        });
      }
      const isPippiToRosetta = transition && !still && works[base]?.slug === 'pippilotta' && works[incoming]?.slug === 'rosetta';
      if (isPippiToRosetta) {
        if (!monkeyInSector) {
          monkeyInSector = true;
          lastMonkeyFraction = fraction;
          monkeyDirection = 0;
          monkeyStrumFired = false;
        }
        const deltaMonkey = fraction - lastMonkeyFraction;
        if (Math.abs(deltaMonkey) > 0.008) {
          const newDir = deltaMonkey > 0 ? 1 : -1;
          if (monkeyDirection !== 0 && newDir !== monkeyDirection) {
            monkeyStrumCount = Math.min(16, monkeyStrumCount + 1);
            soundscape?.guitarStrum?.(monkeyStrumCount);
          }
          monkeyDirection = newDir;
          lastMonkeyFraction = fraction;
        }
        monkeyStage.removeAttribute('hidden');
        monkeyStage.classList.add('is-leaping');
        monkeyStage.dataset.monkeyStrums = String(monkeyStrumCount);

        const stageW = geometry.width || window.innerWidth;
        const stageH = geometry.height || window.innerHeight;
        // Origen: Hombro derecho de Pippi (Mr. Nilsson posado en Loving Långstrump)
        const startX = stageW * 0.69 - 105;
        const startY = stageH * 0.54 - 145;
        // Destino: Cuerdas arcoíris de la guitarra blanca de Sister Rosetta Tharpe
        const targetX = stageW * 0.51 - 105;
        const targetY = stageH * 0.60 - 145;

        // Fase 1 (0..0.48): Salto parabólico acrobático desde el hombro de Pippi hasta el mástil/cuerdas de Rosetta
        const leapT = clamp(fraction / 0.48, 0, 1);
        const flight = smooth(leapT);
        // Fase 2 (0.48..1.0): Guitarrazo rasgueando las 6 cuerdas arcoíris con slide por el mástil (-53°)
        const strumT = clamp((fraction - 0.48) / 0.52, 0, 1);

        const strumFreq = 3.5 + Math.min(7, monkeyStrumCount);
        const strumOsc = strumT > 0 ? Math.sin(strumT * Math.PI * strumFreq * 2) : 0;
        const neckSlide = strumT > 0 ? Math.sin(strumT * Math.PI * 2) * 26 : 0;
        const arcLift = Math.sin(flight * Math.PI) * (-stageH * 0.29);

        // Vector perpendicular al mástil (rasgueo de púa) + slide paralelo al diapasón de Rosetta
        const x = startX + (targetX - startX) * flight + strumOsc * 24 + neckSlide * 0.58;
        const y = startY + (targetY - startY) * flight + arcLift + strumOsc * 18 - neckSlide * 0.76;
        const scale = 0.78 + Math.sin(flight * Math.PI) * 0.28 + (strumT > 0 ? 0.14 + Math.abs(strumOsc) * 0.09 : 0);
        const rot = -26 * Math.sin(flight * Math.PI) + strumOsc * 21;
        const op = fraction > 0.96 ? clamp((1 - fraction) / 0.04, 0.22, 1) : 1;

        if (pippiMonkeyEl) {
          pippiMonkeyEl.classList.add('is-active');
          pippiMonkeyEl.classList.toggle('is-strumming', strumT > 0);
          pippiMonkeyEl.style.opacity = op.toFixed(3);
          pippiMonkeyEl.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
        }
        if (guitarStringEls.length) {
          const stringOp = strumT > 0 ? clamp(Math.sin(strumT * Math.PI * 0.95) * 1.15, 0.18, 0.96) : 0;
          const ampBoost = 1 + Math.min(5, monkeyStrumCount - 1) * 0.22;
          guitarStringEls.forEach((pathEl, idx) => {
            // Geometría exacta de las 6 cuerdas arcoíris en Rosetta: puente (472, 662) -> cejuela Gibson (762, 276)
            const spread = (idx - 2.5) * 4.4;
            const x1 = 472 + spread * 0.8, y1 = 662 + spread * 0.6;
            const x2 = 762 + spread * 0.5, y2 = 276 + spread * 0.4;
            const vib = strumT > 0
              ? Math.sin(strumT * Math.PI * (strumFreq * 2.4 + idx * 0.7) + idx * 1.1) * 19 * ampBoost
              : 0;
            // Desplazamiento transversal normal al eje del mástil (nx = 0.79, ny = 0.61)
            const cx = (x1 + x2) * 0.5 + vib * 0.79;
            const cy = (y1 + y2) * 0.5 + vib * 0.61;
            pathEl.setAttribute('d', `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
            pathEl.style.opacity = stringOp.toFixed(3);
          });
        }
        if (guitarShockwaveEl) {
          const waveOp = strumT > 0 ? Math.sin(strumT * Math.PI) * 0.88 : 0;
          const waveScale = 0.55 + strumT * 1.65 + Math.abs(strumOsc) * 0.28;
          guitarShockwaveEl.style.opacity = waveOp.toFixed(3);
          guitarShockwaveEl.style.transform = `translate3d(${(stageW * 0.51).toFixed(2)}px,${(stageH * 0.63).toFixed(2)}px,0) translate(-50%,-50%) scale(${waveScale.toFixed(3)}) rotate(${(strumOsc * 15).toFixed(1)}deg)`;
        }
        if (fraction >= 0.46 && fraction <= 0.82 && !monkeyStrumFired) {
          monkeyStrumFired = true;
          soundscape?.guitarStrum?.(monkeyStrumCount);
        } else if (fraction < 0.28) {
          monkeyStrumFired = false;
        }
      } else if (monkeyStage && !monkeyStage.hasAttribute('hidden')) {
        monkeyStage.setAttribute('hidden', '');
        monkeyStage.classList.remove('is-leaping');
        if (pippiMonkeyEl) {
          pippiMonkeyEl.classList.remove('is-active', 'is-strumming');
          pippiMonkeyEl.style.opacity = '0';
        }
        if (guitarShockwaveEl) {
          guitarShockwaveEl.style.opacity = '0';
        }
        guitarStringEls.forEach(pathEl => { pathEl.style.opacity = '0'; });
        if (works[base]?.slug !== 'pippilotta' && works[incoming]?.slug !== 'rosetta') {
          monkeyInSector = false;
          monkeyStrumFired = false;
        }
      }

      const activePairKey = (transition && !still)
        ? INTERWORK_PAIRS[`${works[base]?.slug}->${works[incoming]?.slug}`] || null
        : null;
      if (activePairKey && interworkStage) {
        const st = interworkState[activePairKey];
        if (!st.inSector) {
          st.inSector = true;
          st.lastFrac = fraction;
          st.dir = 0;
          st.fired = false;
        }
        const dFrac = fraction - st.lastFrac;
        if (Math.abs(dFrac) > 0.008) {
          const nextD = dFrac > 0 ? 1 : -1;
          if (st.dir !== 0 && nextD !== st.dir) {
            st.count = Math.min(16, st.count + 1);
          }
          st.dir = nextD;
          st.lastFrac = fraction;
        }
        if (fraction >= 0.34 && fraction <= 0.78 && !st.fired) {
          st.fired = true;
        } else if (fraction < 0.22) {
          st.fired = false;
        }

        interworkStage.removeAttribute('hidden');
        interworkStage.dataset.activeFx = activePairKey;
        interworkStage.dataset.vaivenCount = String(st.count);
        Object.entries(interworkRigs).forEach(([k, el]) => {
          if (k === activePairKey) el.removeAttribute('hidden');
          else if (!el.hasAttribute('hidden')) el.setAttribute('hidden', '');
        });

        const rig = interworkRigs[activePairKey];
        if (activePairKey === 'bowiestar' && rig) {
          // Vuela por encima de las dos escenas; al posarse (BINDI_LAND) la releva la de dentro de Olinga.
          const starEl = rig.querySelector('[data-bowie-star]'), face = starEl?.firstElementChild;
          const star = mode === 'Z' ? bowieStarPose(base, incoming, fraction) : null;
          if (starEl && face) {
            if (!star || fraction >= BINDI_LAND || star.size < .5) starEl.style.opacity = '0';
            else {
              const s = star.size / 100;
              starEl.style.opacity = '1';
              // La capa mide lo que `.art-pan` (10 px más por cada lado): sus coordenadas van 10 px por delante.
              starEl.style.transform = `translate3d(${(star.x + 10 - STAR_ORIGIN.x).toFixed(2)}px,${(star.y + 10 - STAR_ORIGIN.y).toFixed(2)}px,0) scale(${s.toFixed(5)})`;
              // La sombra no gira con la estrella: va en la capa que solo se mueve y crece.
              starEl.style.filter = `drop-shadow(0 ${((2 + 20 * star.lift) / s).toFixed(2)}px ${((2 + 22 * star.lift) / s).toFixed(2)}px rgba(0,0,0,${(.42 + .1 * star.lift).toFixed(3)}))`;
              face.style.transform = `rotate(${star.rot.toFixed(2)}deg)`;
              face.style.filter = `brightness(${star.glint.toFixed(3)})`;
            }
          }
        }
      } else if (interworkStage && !interworkStage.hasAttribute('hidden')) {
        interworkStage.setAttribute('hidden', '');
        delete interworkStage.dataset.activeFx;
        Object.values(interworkRigs).forEach(el => {
          if (!el.hasAttribute('hidden')) el.setAttribute('hidden', '');
        });
        Object.entries(INTERWORK_PAIRS).forEach(([pairStr, key]) => {
          const [sA, sB] = pairStr.split('->');
          if (works[base]?.slug !== sA && works[incoming]?.slug !== sB && works[base]?.slug !== sB) {
            interworkState[key].inSector = false;
            interworkState[key].fired = false;
          }
        });
      }
      if (bindiEl) {
        // El bindi sigue a la foto de Olinga (copia su transformación) y se retira si el pase de fotos cambia de foto.
        const arriving = transition && mode === 'Z' && incoming === bindiIndex && works[base]?.slug === 'el-hombre-que-susurraba-a-las-estrellas';
        if (arriving && fraction >= BINDI_LAND) bindiLanded = true;
        const show = bindiLanded && !still && visible.has(bindiIndex) && !(arriving && fraction < BINDI_LAND) && !(dwell.index === bindiIndex && dwell.photo);
        bindiEl.classList.toggle('is-on', show);
        if (show) {
          const img = images[bindiIndex], spot = coverPoint(bindiIndex, BINDI.u, BINDI.v), s = BINDI.size * spot.pw / 100, star = bindiEl.firstChild;
          bindiEl.style.transformOrigin = img.style.transformOrigin;
          bindiEl.style.transform = img.style.transform;
          star.style.transform = `translate3d(${(spot.bx - STAR_ORIGIN.x).toFixed(2)}px,${(spot.by - STAR_ORIGIN.y).toFixed(2)}px,0) scale(${s.toFixed(5)})`;
          star.style.filter = `drop-shadow(0 ${(2 / s / restZoom(bindiIndex, true)).toFixed(2)}px ${(2 / s / restZoom(bindiIndex, true)).toFixed(2)}px rgba(0,0,0,.42))`;
          star.firstChild.style.transform = `rotate(${BINDI.turn}deg)`;
        }
      }
      const isTinCanPeelOuter = isAmorToAmy || (transition && (works[base]?.slug === 'dar-la-lata' || works[base]?.slug === 'enlatadas'));
      if (isTinCanPeelOuter && fraction >= 0.08 && fraction <= 0.35) {
        soundscape?.canPeel?.();
      }
      const isKutxaBoxJump = transition && works[base]?.slug === 'beatriz-de-pandora' && works[incoming]?.slug === 'el-gato-que-es-kutxa';
      const shouldRunStickman = transition && !still && (isFloresToJohnny || isMunsterPortal || isKutxaBoxJump);

      if (shouldRunStickman) {
        stickman.removeAttribute('hidden');
        stickman.classList.add('is-running');
        const stageW = geometry.width || window.innerWidth;
        const stageH = geometry.height || window.innerHeight;
        if (fraction > lastStickFraction + 0.002) stickDirection = 1;
        else if (fraction < lastStickFraction - 0.002) stickDirection = -1;
        lastStickFraction = fraction;
        const floorY = mode === 'V' ? (1 - progress) * stageH : (stageH - 140);
        const runwayY = floorY - 104;
        stickman.style.transform = `translate3d(0px,${runwayY.toFixed(2)}px,0)`;

        if (isKutxaBoxJump) {
          stickman.classList.add('is-kutxa-jump');
          stickKutxa.removeAttribute('hidden');
          const boxTargetX = stageW * 0.56 - 64;
          // 1. Approach (0..0.42), 2. Head-first Dive (0.42..0.64), 3. Inside Box + Lid Slam + Cat Peek (0.64..1.0)
          const runT = clamp(fraction / 0.42, 0, 1);
          const diveT = clamp((fraction - 0.42) / 0.22, 0, 1);
          const settleT = clamp((fraction - 0.64) / 0.36, 0, 1);
          const runnerX = fraction <= 0.42
            ? -90 + (boxTargetX - 24 + 90) * smooth(runT)
            : (boxTargetX - 24) + diveT * 38;
          const diveArc = diveT > 0 && diveT < 1 ? Math.sin(diveT * Math.PI) : 0;
          const phaseAngle = Math.min(fraction, 0.44) * 46;
          const bounce = diveT > 0 ? 0 : Math.abs(Math.sin(phaseAngle)) * 7.2;
          const runnerY = -bounce - diveArc * 52 + (diveT > 0.55 ? (diveT - 0.55) * 48 : 0);
          const diveRot = diveT * 108;
          const diveScale = fraction >= 0.64 ? 0.01 : (1 - Math.pow(diveT, 1.6) * 0.58);
          stickRunner.style.opacity = fraction >= 0.64 ? '0' : '1';
          stickRunner.style.transform = `translate3d(${runnerX.toFixed(2)}px,${runnerY.toFixed(2)}px,0) scale(${diveScale.toFixed(3)}) rotate(${diveRot.toFixed(1)}deg)`;
          updateStickmanPose(phaseAngle, diveArc, 0);

          const impactBounce = settleT > 0 ? Math.sin(settleT * Math.PI * 3.5) * Math.exp(-settleT * 4.5) : 0;
          const boxScaleX = 1 + impactBounce * 0.11;
          const boxScaleY = 1 - impactBounce * 0.09;
          stickKutxa.style.transform = `translate3d(${boxTargetX.toFixed(2)}px,0px,0) scale(${boxScaleX.toFixed(3)},${boxScaleY.toFixed(3)})`;
          if (kutxaLid) {
            const lidDeg = fraction < 0.60
              ? 46
              : settleT < 0.38
                ? Math.max(0, 46 * (1 - settleT / 0.16) + Math.abs(impactBounce) * 14)
                : 11 * smooth(clamp((settleT - 0.38) / 0.35, 0, 1));
            kutxaLid.setAttribute('transform', `rotate(${lidDeg.toFixed(1)} 94 68)`);
          }
          if (kutxaPeek) {
            const peekOp = settleT > 0.38 ? clamp((settleT - 0.38) / 0.25, 0, 1) : 0;
            kutxaPeek.setAttribute('opacity', peekOp.toFixed(2));
          }
          if (fraction >= 0.62 && fraction <= 0.78 && !kutxaSoundFired) {
            kutxaSoundFired = true;
            soundscape?.kutxaBox?.();
            if (!soundscape?.kutxaBox) window.NAROA_SOUND?.kutxaBox?.();
          } else if (fraction < 0.35) {
            kutxaSoundFired = false;
          }
          stickman.style.setProperty('--stick-pct', `${(Math.min(fraction, 0.56) * 100).toFixed(1)}%`);
        } else {
          stickman.classList.remove('is-kutxa-jump');
          if (!stickKutxa.hasAttribute('hidden')) stickKutxa.setAttribute('hidden', '');
          stickRunner.style.opacity = '1';
          const portalStyle = isFloresToJohnny ? 0 : (base % 3);
          const leapWindow = fraction > 0.38 && fraction < 0.62 ? (fraction - 0.38) / 0.24 : 0;
          const leapArc = leapWindow > 0 ? Math.sin(leapWindow * Math.PI) : 0;
          const airLift = portalStyle === 1 ? leapArc * 30 : portalStyle === 0 ? leapArc * 22 : leapArc * 10;
          const spinDeg = portalStyle === 1 && leapWindow > 0 ? leapWindow * 360 * stickDirection : (leapArc * -11 * stickDirection);
          const posX = -110 + fraction * (stageW + 220);
          const phaseAngle = fraction * 42;
          const bounce = Math.abs(Math.sin(phaseAngle)) * (7.5 * (1 - leapArc * 0.6));
          stickman.style.setProperty('--stick-pct', `${(fraction * 100).toFixed(1)}%`);
          stickRunner.style.transform = `translate3d(${posX.toFixed(2)}px,${(-bounce - airLift).toFixed(2)}px,0) scaleX(${stickDirection}) rotate(${spinDeg.toFixed(1)}deg)`;
          updateStickmanPose(phaseAngle, leapArc, portalStyle);
        }
      } else {
        kutxaSoundFired = false;
        if (!stickman.hasAttribute('hidden') && !isBreakdancing) {
          stickman.setAttribute('hidden', '');
          stickman.classList.remove('is-running', 'is-kutxa-jump');
          if (stickKutxa && !stickKutxa.hasAttribute('hidden')) stickKutxa.setAttribute('hidden', '');
          stickRunner.style.opacity = '1';
        }
      }
      if (works[base]?.slug === 'ajenjo-cam' || works[incoming]?.slug === 'ajenjo-cam') {
        if (!ajenjoVisited && isAjenjoPhoto && fraction >= 0.16 && fraction <= 0.42) {
          ajenjoVisited = true;
          fireAjenjoFlash();
        } else if (fraction < 0.08 || fraction > 0.65) {
          ajenjoVisited = false;
        }
      } else {
        ajenjoVisited = false;
      }
      if (works[base]?.slug === 'el-armigo-atomico' || works[incoming]?.slug === 'el-armigo-atomico') {
        const armigoIdx = works.findIndex(w => w.slug === 'el-armigo-atomico');
        if (!armigoVisited && (works[state.index]?.slug === 'el-armigo-atomico' || (transition && works[incoming]?.slug === 'el-armigo-atomico' && fraction >= 0.35))) {
          armigoVisited = true;
          if (armigoIdx >= 0) fireArmigoSpin(scenes[armigoIdx]);
        }
      } else {
        armigoVisited = false;
      }
      if (works[base]?.slug === 'i-got-you-babe' || works[incoming]?.slug === 'jose-manuel-ezquerra' || works[state.index]?.slug === 'jose-manuel-ezquerra') {
        if (isMurrayToEzquerra && fraction >= 0.35 && fraction <= 0.48) {
          if (!punchVisited) {
            punchVisited = true;
            soundscape?.punch?.();
            stage.classList.remove('has-monitor-hit');
            void stage.offsetWidth;
            stage.classList.add('has-monitor-hit');
          }
        } else if (fraction < 0.20 || fraction > 0.65) {
          punchVisited = false;
        }

        if (!ezquerraVisited && works[state.index]?.slug === 'jose-manuel-ezquerra' && (!transition || fraction >= 0.80)) {
          ezquerraVisited = true;
          fireEzquerraDazed();
        }
      } else {
        ezquerraVisited = false;
        punchVisited = false;
        clearTimeout(ezquerraDazedTimer);
        stage.classList.remove('is-ezquerra-dazed', 'has-monitor-hit');
      }
      if (isAmorToAmy) {
        if (!canPeelVisited && fraction >= 0.18 && fraction <= 0.45) {
          canPeelVisited = true;
          soundscape?.canPeel?.();
        } else if (fraction < 0.10 || fraction > 0.70) {
          canPeelVisited = false;
        }
      } else {
        canPeelVisited = false;
      }
      // V2 (#7): Transición de Portal 3D entre Series Artísticas
      if (portalRing) {
        if (isSeriesPortal && !still) {
          portalRing.removeAttribute('hidden');
          portalRing.classList.add('is-portal-open');
          const portalScale = 0.14 + smooth(fraction) * 2.25;
          const portalOpacity = Math.sin(fraction * Math.PI) * 0.92;
          portalRing.style.transform = `translate(-50%,-50%) scale(${portalScale.toFixed(3)}) rotate(${(fraction * 180).toFixed(1)}deg)`;
          portalRing.style.opacity = portalOpacity.toFixed(3);
          stage.dataset.portalTransition = 'series-portal';
        } else {
          if (!portalRing.hasAttribute('hidden')) {
            portalRing.setAttribute('hidden', '');
            portalRing.classList.remove('is-portal-open');
          }
          delete stage.dataset.portalTransition;
        }
      }
      const flash = isAjenjoPhoto
        ? Math.exp(-Math.pow((fraction - 0.22) / 0.065, 2)) * 0.98
        : 0;
      stage.style.setProperty('--camera-flash', flash.toFixed(4));
      soundscape?.frame({
        distance: still ? scrollY / Math.max(1, geometry.height) : pose.distance,
        depth: still ? 0 : depth,
        mode: still ? 'still' : mode,
        phase: still ? 'scroll' : travelling ? 'transition' : phase === 'explore' ? 'explore' : 'hold',
        axisDirection: mode === 'H' && !lateral ? entry.direction : 1,
        slug: activeSlug,
        gallery: true,
        resting: stage.classList.contains('is-resting'),
        // Velocidad de la cámara en alturas de pantalla por segundo: marca el pulso de la banda sonora.
        velocity: still ? 0 : motion.velocity * 60,
        flash: Number(flash.toFixed(4)),
        punch: isMurrayToEzquerra && fraction >= 0.34 && fraction <= 0.46
      });
      if (kineticTitle.textContent) kineticTitle.textContent = '';
      kineticTitle.style.opacity = '0';
      kineticTitle.style.transform = '';
      caption.style.opacity = '1';
      caption.style.transform = '';
      // Attenuate reading controls down to a minimum of 35% opacity while moving, recovering to 100% at rest.
      const veil = travelling ? Math.sin(fraction * Math.PI) : phase === 'explore' ? Math.sin(pose.explore * Math.PI) * .5 : 0;
      stage.style.setProperty('--camera-veil', (veil * .65).toFixed(4));
      if (still) restCamera();
      const cue = $('[data-journey-cue]', stage);
      const isMunsterWork = munsterSlugs.includes(works[state.index]?.slug);
      if (works[state.index]?.slug === 'dustin' && !transition) {
        cue.textContent = 'La última nota ya es silencio · Sigue hacia el final ↓';
      } else if (works[state.index]?.slug === 'game-over' && !transition) {
        cue.textContent = 'GAME OVER · INSERT COIN · Volver al origen ↺';
      } else if (isDustinToGameOver) {
        cue.textContent = 'GAME OVER · 8-BIT GLITCH ↓';
      } else if (works[state.index]?.slug === 'el-armigo-atomico' || isArmigoTransition) {
        cue.textContent = '¡Giro atómico 720°! · sigue ↓';
      } else if (works[state.index]?.slug === 'jose-manuel-ezquerra' && !transition && stage.classList.contains('is-ezquerra-dazed')) {
        cue.textContent = 'Jose Manuel Ezquerra · Aturdido por el impacto (3s) ↓';
      } else if (isMurrayToEzquerra) {
        cue.textContent = '¡PUMBA en el monitor! · sigue ↓';
      } else if ((works[state.index]?.slug === 'lauralore' || (transition && (works[base]?.slug === 'lauralore' || works[incoming]?.slug === 'lauralore'))) && !still) {
        cue.textContent = lauraVaivenCount > 1
          ? `LauraLore · Vaivén ×${lauraVaivenCount} · Zoom ${(1.68 + (lauraVaivenCount - 1) * 0.36).toFixed(2)}× en eguzkilore ↓↑`
          : 'LauraLore · Flor de cerámica y eguzkilore vegetal ✦';
      } else if (works[state.index]?.slug === 'can-dy-queen' && !transition) {
        cue.textContent = 'Can-dy Queen · Slow-Motion Caramelo ↓';
      } else if (isPensadoraToFreddy) {
        cue.textContent = kissVolleyCount > 1
          ? `LIPS en acción · ×${kissVolleyCount} besos a Freddie ↓↑`
          : 'LIPS en acción · Beso a Freddie ↓';
      } else if (isPippiToRosetta) {
        cue.textContent = monkeyStrumCount > 1
          ? `Mr. Nilsson al vuelo · ¡Guitarrazo ×${monkeyStrumCount} en Rosetta! 🎸↓↑`
          : 'Mr. Nilsson salta · ¡Guitarrazo en Sister Rosetta! 🎸↓';
      } else if (activePairKey) {
        const iwCount = interworkState[activePairKey]?.count || 1;
        const INTERWORK_CUES = {
          bowiestar: iwCount > 1 ? `Susurro Estelar · Estrella plateada ×${iwCount} hacia Olinga ↓↑` : 'La estrella plateada de Bowie viaja hacia Olinga a la Naranja ↓'
        };
        cue.textContent = INTERWORK_CUES[activePairKey] || 'Atravesando obra ↓';
      } else if ((works[state.index]?.slug === 'cantinflowers' || (transition && (works[base]?.slug === 'cantinflowers' || works[incoming]?.slug === 'cantinflowers'))) && !still) {
        cue.textContent = cantinPuffCount > 1
          ? `Cantinflowers · Calada ×${cantinPuffCount} y volutas de humo ↓↑`
          : 'Cantinflowers · Una calada con el scroll ↓';
      } else if (isSistaToMulti) {
        cue.textContent = 'Gafas de buceo a filtro 3D rojo ↓';
      } else if (isMunsterWork && !transition) {
        const mIdx = munsterSlugs.indexOf(works[state.index].slug) + 1;
        const mNames = ['Lily Munster', 'Herman Munster', 'Eddie Munster', 'El Abuelo Munster'];
        cue.textContent = mIdx < 4
          ? `Familia Munster (${mIdx}/4) · ${mNames[mIdx - 1]} · Sigue recorriendo`
          : 'Familia Munster (4/4) · El Abuelo Munster · Sigue hacia adelante ↓';
      } else {
        cue.textContent = still ? 'Desplázate para recorrer ↕' : !transition ? phase === 'explore' ? 'Explora la superficie ↓' : 'Una pausa para mirar · sigue ↓' : isAjenjoPhoto ? 'Dispara y revela la foto ↓' : isRaraToAmor ? 'El azogue se disuelve · sigue ↓' : isTinCanPeelOuter ? 'Abre la lata de conserva · sigue ↓' : isJamesToMario ? 'La cantera de pizarra se quiebra · sigue ↓' : isJaioTo13n ? 'Deshilachar las costuras · sigue ↓' : isBowieToOlinga ? 'Refracción de estrella · sigue ↓' : isSeriesPortal ? 'Atravesando portal de serie ↓' : ({ E: 'Entra en la mirada ↓', H: 'Atravesar · sigue bajando ↓', V: 'Déjate llevar ↓', Z: (transition && works[base]?.slug === 'hugo-box') ? 'Entra en la lente rosa ↓' : 'Acércate ↓', P: 'Mezclar y volver a unir ↓' })[mode];
      }
      stage.classList.toggle('is-travelling', travelling);
      const holdProgress = still ? 0 : phase === 'hold' ? smooth(clamp((pose.distance - entry.start) / Math.max(0.01, entry.hold), 0, 1)) : 1;
      stage.style.setProperty('--hold-progress', holdProgress.toFixed(4));
      stage.style.setProperty('--progress', (pose.distance / journey.total * (works.length - 1) * 100).toFixed(3) + '%');
      $$('[data-select]:not([hidden])', stage).forEach(b => {
        const bi = Number(b.dataset.select);
        const prox = still ? (bi === state.index ? 1 : 0) : Math.exp(-Math.pow(bi - pose.position, 2) / 1.35);
        b.style.setProperty('--index-proximity', prox.toFixed(3));
      });
      tieReveal?.refresh(!still && !travelling && base === state.index);
      checkMilestone(pose.distance / Math.max(1, journey.total));
    }
    function measure() {
      const bounds = track.getBoundingClientRect(), viewport = stage.getBoundingClientRect(), height = viewport.height || innerHeight;
      geometry.width = viewport.width || innerWidth; geometry.height = height;
      geometry.top = bounds.top + scrollY;
      geometry.unit = (bounds.height - height) / journey.total || height;
    }
    function leaveFit() { if (state.fit) { state.fit = false; images[state.index].src = coverSrc(works[state.index].cover, images[state.index]); } }
    function syncScroll() {
      if (document.querySelector('dialog[open]')) return;
      let pixels = scrollY - geometry.top;
      // Native scroll positions round to device pixels, including direct-link jumps.
      const boundary = journey.entries.find(entry => Math.abs(entry.start * geometry.unit - pixels) < 1);
      const targetDist = clamp(boundary ? boundary.start : pixels / geometry.unit, 0, journey.total);
      if (isLauraZooming) {
        motion.current = lauraPauseDistance;
        motion.target = lauraPauseDistance;
        window.scrollTo({ top: geometry.top + lauraPauseDistance * geometry.unit, behavior: 'auto' });
        return;
      }
      motion.target = targetDist;
      if (reduced.matches || state.fit) {
        motion.current = targetDist;
      }
      stage.classList.remove('is-resting');
      scheduleMotion();
      armScrollSettle();
    }
    // Quien para el scroll a mitad de un paso no se queda mirando dos obras partidas: al quedarse quieto,
    // el paso termina hacia la obra más cercana (la que se iba si no había llegado a la mitad).
    // Nunca con el dedo o el puntero aún pulsados, con un diálogo, la lupa o una secuencia que retiene el scroll.
    // var y no let: syncScroll puede correr antes de llegar a esta línea.
    // Solo tras un gesto de quien visita (rueda, dedo, teclas o soltar la barra): un scroll por script
    // (enlace directo, pruebas, el propio asentarse) no lo dispara. El puzle se puede dejar a medias a propósito.
    var SCROLL_SETTLE_MS = 420, SCROLL_GESTURE_MS = 4000, scrollSettleTimer = null, scrollPointerHeld = false, scrollGestureAt = -Infinity;
    const markScrollGesture = event => {
      if (event.isTrusted && !event.ctrlKey && !event.metaKey) scrollGestureAt = performance.now();
    };
    for (const type of ['wheel', 'touchmove', 'touchend', 'keydown']) addEventListener(type, markScrollGesture, { passive: true });
    addEventListener('pointerdown', () => { scrollPointerHeld = true; clearTimeout(scrollSettleTimer); }, { passive: true });
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, event => {
      if (!scrollPointerHeld) return;
      scrollPointerHeld = false;
      markScrollGesture(event);
      armScrollSettle();
    }, { passive: true });
    function armScrollSettle() {
      clearTimeout(scrollSettleTimer);
      scrollSettleTimer = setTimeout(settleScroll, SCROLL_SETTLE_MS || 420);
    }
    function settleScroll() {
      scrollSettleTimer = null;
      if (performance.now() - scrollGestureAt > (SCROLL_GESTURE_MS || 4000)) return;
      // Una navegación de la propia página (flechas, deslizar, índice) lleva su destino: no se corrige.
      if (motion.navigation !== null && motion.navigation !== undefined) return;
      if (reduced.matches || state.fit || scrollPointerHeld || isLauraZooming || isBreakdancing) return;
      if (document.querySelector('dialog[open]') || document.body.classList.contains('is-lens') || stage.classList.contains('is-ezquerra-dazed') || stage.classList.contains('is-eguzkilore-stage')) return;
      if (!(geometry.unit > 0)) return;
      const unit = (scrollY - geometry.top) / geometry.unit;
      if (unit <= 0 || unit >= journey.total) return;
      const pose = journey.read(unit);
      if (pose.phase !== 'transition' || pose.entry.mode === 'P' || pose.progress < 0.04 || pose.progress > 0.96) return;
      const back = pose.progress < 0.5;
      const top = geometry.top + (back ? pose.entry.transitionStart : pose.entry.end) * geometry.unit;
      window.scrollTo({ top: back ? Math.floor(top) : Math.ceil(top), behavior: 'smooth' });
    }
    function scheduleMotion() {
      if (motion.frame === null) motion.frame = requestAnimationFrame(stepMotion);
    }
    function stepMotion(now = performance.now()) {
      motion.frame = null;
      if (document.querySelector('dialog[open]')) return;
      const still = state.fit || reduced.matches;
      // dt en fotogramas de 60 Hz; hasta 240 Hz sin recortar (con 0,5 de mínimo, a 144 Hz la cámara iba un 20 % rápida).
      const dt = motion.lastTime > 0 ? clamp((now - motion.lastTime) / 16.6667, 0.25, 2.2) : 1;
      motion.lastTime = now;
      const delta = motion.target - motion.current;
      if (still || Math.abs(delta) < 0.00012) {
        motion.current = motion.target;
        motion.velocity = 0;
        motion.lastTime = 0;
        stage.style.setProperty('--scroll-energy', '0');
        stage.style.setProperty('--scroll-velocity', '0');
        stage.style.setProperty('--scroll-accel', '0');
        stage.style.setProperty('--camera-tension', '0');
        stage.style.setProperty('--velocity-skew', '0deg');
        stage.style.setProperty('--velocity-depth', '0px');
        stage.style.setProperty('--velocity-tilt-x', '0deg');
        stage.classList.add('is-resting');
      } else {
        stage.classList.remove('is-resting');
        // Amortiguamiento continuo de 2º orden invariante al framerate (60Hz / 120Hz ProMotion) — Ley 1 (INV_C5_SCROLL_SUBSTEP_DYNAMICS)
        const currentBase = Math.floor(motion.desired || motion.position || 0);
        const isPuzzle = works[currentBase]?.interaction === 'puzzle' || works[currentBase]?.slug === 'saio-puzzle';
        const baseAlpha = isPuzzle
          ? clamp(0.088 + Math.abs(delta) * 0.035, 0.082, 0.125)
          : clamp(0.142 + Math.tanh(Math.abs(delta) * 1.35) * 0.095, 0.142, 0.238);
        const alpha = 1 - Math.pow(1 - baseAlpha, dt);
        const rawStep = delta * alpha;
        const sameDir = motion.velocity !== 0 && Math.sign(delta) === Math.sign(motion.velocity);
        const blendedMag = sameDir && Math.abs(delta) > 0.015
          ? Math.min(Math.abs(delta), Math.abs(rawStep) * 0.78 + Math.abs(motion.velocity * dt) * 0.22)
          : Math.abs(rawStep);
        const step = Math.sign(delta) * blendedMag;
        const instVel = step / dt;
        const accel = clamp((instVel - motion.velocity) * 24, -1, 1);
        motion.current += step;
        const keepVelocity = Math.pow(0.68, dt);
        // Al invertir la marcha, la inclinación y el humo deben seguir el primer paso de vuelta.
        // Conservamos el suavizado, sin arrastrar velocidad del sentido anterior.
        motion.velocity = (sameDir ? motion.velocity * keepVelocity : 0) + instVel * (1 - keepVelocity);
        const energy = clamp(Math.abs(delta) * 2.4, 0, 1);
        const normVel = clamp(motion.velocity * 18, -1, 1);
        const tension = clamp(energy * 0.65 + Math.abs(normVel) * 0.35, 0, 1);
        const velDepth = clamp(-(Math.abs(normVel) * 18 + energy * 10), -28, 0);
        const velTiltX = clamp(normVel * 1.65, -2.4, 2.4);
        stage.style.setProperty('--scroll-energy', energy.toFixed(3));
        stage.style.setProperty('--scroll-velocity', normVel.toFixed(3));
        stage.style.setProperty('--scroll-accel', accel.toFixed(3));
        stage.style.setProperty('--camera-tension', tension.toFixed(3));
        stage.style.setProperty('--velocity-depth', `${(Math.abs(velDepth) < 0.05 ? 0 : velDepth).toFixed(2)}px`);
        stage.style.setProperty('--velocity-tilt-x', `${(Math.abs(velTiltX) < 0.02 ? 0 : velTiltX).toFixed(2)}deg`);
        if (Math.abs(normVel) > 0.08 && Math.abs(delta) > 0.012 && window.NAROA_FLUID?.splat) {
          // El humo del scroll sale por los márgenes, alternando de lado, y empuja hacia fuera: en el centro
          // blanqueaba la cara de los retratos.
          const wave = Math.sin(motion.current * 2.4);
          const side = wave < 0 ? -1 : 1;
          const fx = 0.5 + side * (0.45 - Math.abs(wave) * 0.03);
          const fy = clamp(0.5 - normVel * 0.12, 0.14, 0.86);
          window.NAROA_FLUID.splat(fx, fy, side * Math.abs(normVel) * 40, normVel * 215, null, dt);
        }
      }
      const pose = journey.read(motion.current);
      const position = pose.position;
      motion.desired = position;
      if (seasonNav) {
        // Se ve en la obra por la que se entra; al alejarse se retira y ya solo vuelve arriba del todo.
        if (seasonHome === null) seasonHome = position;
        const away = Math.abs(position - seasonHome) > .3;
        if (away) seasonHome = 0;
        seasonNav.classList.toggle('is-away', away);
      }
      if (motion.navigation !== null && Math.abs(position - motion.navigation) < .002 && pose.phase !== 'transition') {
        motion.navigation = null;
      }
      if (Math.abs(pose.distance - motion.pose.distance) > .0004) {
        const pixels = motion.current * geometry.unit;
        const instSkew = ((pixels - lastScrollPixels) / Math.max(0.25, dt)) * 0.032;
        const keepSkew = Math.pow(0.65, dt);
        const prevSkew = parseFloat(stage.style.getPropertyValue('--velocity-skew')) || 0;
        const skew = clamp(prevSkew * keepSkew + instSkew * (1 - keepSkew), -3.2, 3.2);
        stage.style.setProperty('--velocity-skew', `${(Math.abs(skew) < 0.03 ? 0 : skew).toFixed(2)}deg`);
        leaveFit(); resetDwell(); releasePan(); travelCamera(); closeMore();
        lastScrollPixels = pixels;
      }
      motion.pose = pose;
      motion.position = position;
      const base = Math.floor(position);
      const index = !reduced.matches && works[base].interaction === 'puzzle' && position - base < .9 ? base : clamp(Math.round(position), 0, works.length - 1);
      if (index !== state.index) { state.index = index; metadata(); saveRoute(); }
      else stage.classList.toggle('is-fit', state.fit);
      render();
      ensureImage(Math.floor(position));
      ensureImage(Math.ceil(position));
      // Si el último paso cae justo en el destino, falta el fotograma que deja la cámara en reposo.
      if (motion.current !== motion.target || motion.lastTime > 0) {
        motion.frame = requestAnimationFrame(stepMotion);
      } else {
        if (motion.navigation === null) motion.lateral = null;
        armDwell();
      }
    }
    function scheduleScroll() { syncScroll(); }
    function moveTo(index, smooth = false) {
      if (isLauraZooming) {
        isLauraZooming = false;
        clearTimeout(lauraTimer);
        images[state.index]?.classList.remove('is-mouth-zooming');
      }
      const targetDist = journey.at(index);
      if (!smooth || reduced.matches) {
        motion.current = motion.target = targetDist;
      } else {
        motion.target = targetDist;
      }
      window.scrollTo({ top: geometry.top + targetDist * geometry.unit, behavior: smooth && !reduced.matches ? 'smooth' : 'auto' });
      scheduleScroll();
    }
    function pause() {
      restCamera();
      motion.request++;
      motion.navigation = null;
      motion.lateral = null;
      if (motion.frame !== null) cancelAnimationFrame(motion.frame);
      motion.frame = null;
      motion.current = motion.target;
      render();
    }
    function change(next, lateral = null) {
      if (document.querySelector('dialog[open]') || next < 0 || next >= works.length) return;
      leaveFit(); releasePan(); metadata();
      motion.navigation = next;
      motion.lateral = lateral;
      // Nearby controls use the browser's smooth scroll; catalogue jumps go directly there.
      moveTo(next, Math.abs(next - motion.position) <= 2);
    }
    addEventListener('scroll', scheduleScroll, { passive: true });

    const canTurnPage = target => target instanceof Element && stage.contains(target) &&
      !target.closest('input,textarea,select,nav,dialog,.art-bottom,.art-index,[data-tie-reveal],[contenteditable=true]') &&
      !document.querySelector('dialog[open]') && !document.body.classList.contains('is-lens');
    function turnPage(direction) {
      if (heroThresholdEl && !state.fit && motion.pose.distance < 0.28) {
        if (direction > 0) enterGallery();
        return;
      }
      const current = motion.navigation ?? motion.desired;
      const next = direction > 0 ? Math.floor(current) + 1 : Math.ceil(current) - 1;
      change(next, direction > 0 ? next - 1 : next);
    }

    // Consume solo los barridos horizontales. La cola de inercia no cuenta como otro gesto.
    const WHEEL_GAP = 190, WHEEL_THRESHOLD = 44;
    let wheelAt = -Infinity, wheelDistance = 0, wheelTurned = false;
    addEventListener('wheel', event => {
      if (event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      if (!canTurnPage(event.target) || Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.25) {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) motion.navigation = null;
        return;
      }
      const now = event.timeStamp;
      if (now - wheelAt > WHEEL_GAP) {
        wheelDistance = 0;
        wheelTurned = motion.navigation !== null && motion.lateral !== null;
      }
      wheelAt = now;
      if (event.cancelable) event.preventDefault();
      if (wheelTurned) return;
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? geometry.width : 1;
      wheelDistance += event.deltaX * units;
      if (Math.abs(wheelDistance) >= WHEEL_THRESHOLD) {
        wheelTurned = true;
        turnPage(Math.sign(wheelDistance));
      }
    }, { passive: false });

    // En táctil, arrastrar la obra a la izquierda trae la siguiente desde la derecha.
    let swipe = null;
    addEventListener('touchstart', event => {
      const touch = event.touches?.[0];
      swipe = touch && event.touches.length === 1 && canTurnPage(event.target)
        ? { x: touch.clientX, y: touch.clientY } : null;
    }, { passive: true });
    addEventListener('touchmove', event => {
      if (!swipe) return;
      const touch = event.touches?.[0];
      if (!touch || event.touches.length !== 1) { swipe = null; return; }
      const dx = Math.abs(touch.clientX - swipe.x), dy = Math.abs(touch.clientY - swipe.y);
      if (dy > 16 && dy >= dx) { swipe = null; motion.navigation = null; }
    }, { passive: true });
    addEventListener('touchend', event => {
      const from = swipe, end = event.changedTouches?.[0];
      swipe = null;
      if (!from || !end || !canTurnPage(event.target)) return;
      const dx = end.clientX - from.x, dy = end.clientY - from.y;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      turnPage(dx < 0 ? 1 : -1);
    }, { passive: true });
    addEventListener('touchcancel', () => { swipe = null; }, { passive: true });
    $$('[data-select]', stage).forEach(b => b.addEventListener('click', () => change(Number(b.dataset.select))));
    $('[data-prev]', stage).addEventListener('click', () => {
      const cur = motion.navigation ?? motion.desired;
      change(Math.floor(cur) === Math.ceil(cur) ? Math.round(cur) - 1 : Math.floor(cur));
    });
    $('[data-next]', stage).addEventListener('click', () => {
      if (heroThresholdEl && !state.fit && motion.pose.distance < 0.28) { $('[data-threshold-enter]', stage)?.click(); return; }
      const cur = motion.navigation ?? motion.desired;
      change(Math.floor(cur) + 1);
    });
    $('[data-ouroboros]', stage)?.addEventListener('click', () => change(0));
    $('[data-journey-cue]', stage)?.addEventListener('click', () => {
      if (works[state.index]?.slug === 'dustin' || works[state.index]?.slug === 'game-over') change(0);
    });
    $('[data-fit]', stage).addEventListener('click', () => {
      pause(); resetDwell(0); closeMore();
      state.fit = !state.fit;
      const image = images[state.index], work = works[state.index];
      setArtSrc(image, state.fit ? work.photos[0].src : coverSrc(work.cover, image));
      resetPan(); metadata(); measureFitMargins(); render();
    });
    function enterGallery(sound = null) {
      // El gesto conserva la activación del navegador: el motor decide antes de mover la cámara.
      document.dispatchEvent(new CustomEvent('naroa:enter-gallery', { detail: { sound } }));
      window.NAROA_SOUND?.menuNote?.(0);
      window.scrollTo({ top: Math.ceil(geometry.top + 0.38 * geometry.unit), behavior: reduced.matches ? 'auto' : 'smooth' });
      scheduleScroll();
    }
    $('[data-threshold-enter]', stage)?.addEventListener('click', () => enterGallery());
    $$('[data-enter-gallery]', stage).forEach(button => button.addEventListener('click', () => {
      enterGallery(button.dataset.enterSound === 'on');
      // Al retirarse la entrada, el teclado sigue en la galería, no en un botón oculto.
      $('.art-gallery-trigger', stage)?.focus({ preventScroll: true });
    }));
    $('[data-open-story]', stage).addEventListener('click', () => openDialog('#story-dialog'));
    // El fundido del pie de obra sobre el umbral depende de si el foco visible está dentro (render):
    // en reposo nadie repinta, así que se repinta al entrar o salir el foco.
    ['focusin', 'focusout'].forEach(type => $('.art-bottom', stage)?.addEventListener(type, () => requestAnimationFrame(render)));
    // La ficha y las acciones secundarias se pliegan al moverse la cámara; la vista completa queda a mano.
    const moreMenu = $('.art-view-actions', stage), moreStory = $('[data-open-story]', stage), moreAnchor = $('[data-art-copy]', stage);
    let closeMore = () => {};
    if (moreMenu && moreStory && moreAnchor) {
      const moreRow = document.createElement('div');
      const moreToggle = document.createElement('button');
      moreRow.className = 'art-more-row';
      moreToggle.type = 'button'; moreToggle.className = 'art-more'; moreToggle.setAttribute('data-more', '');
      moreToggle.setAttribute('aria-controls', 'art-actions');
      moreToggle.innerHTML = '<span aria-hidden="true">+</span>';
      moreMenu.id = 'art-actions';
      moreMenu.prepend(moreStory);
      moreRow.append(moreToggle, moreMenu);
      moreAnchor.after(moreRow);
      const setMore = open => {
        stage.classList.toggle('is-more-open', open);
        moreToggle.setAttribute('aria-expanded', String(open));
        moreToggle.setAttribute('aria-label', open ? 'Cerrar las opciones de la obra' : 'Más sobre esta obra');
      };
      setMore(false);
      closeMore = () => { if (stage.classList.contains('is-more-open')) setMore(false); };
      moreToggle.addEventListener('click', () => setMore(!stage.classList.contains('is-more-open')));
      moreRow.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || !stage.classList.contains('is-more-open')) return;
        e.preventDefault(); e.stopPropagation(); setMore(false); moreToggle.focus();
      });
      stage.addEventListener('pointerdown', e => { if (!moreRow.contains(e.target)) closeMore(); }, { passive: true });
    }

    // --- El Rasgado Kintsugi: Dual-State Scraper Controller ---
    const kintsugiDialog = $('#kintsugi-dialog');
    const kintsugiToggle = $('[data-kintsugi-toggle]', stage);
    const kintsugiStage = kintsugiDialog ? $('.kintsugi-stage', kintsugiDialog) : null;
    const kintsugiHandle = kintsugiDialog ? $('[data-kintsugi-handle]', kintsugiDialog) : null;
    let kintsugiSplit = 50;
    let kintsugiDragging = false;

    function setKintsugiSplit(val, playSound = false) {
      kintsugiSplit = clamp(val, 5, 95);
      if (kintsugiStage) {
        kintsugiStage.style.setProperty('--split', `${kintsugiSplit.toFixed(1)}%`);
      }
      if (kintsugiHandle) {
        kintsugiHandle.setAttribute('aria-valuenow', String(Math.round(kintsugiSplit)));
      }
      if (playSound && window.NAROA_SOUND?.playHapticSlide) {
        window.NAROA_SOUND.playHapticSlide(kintsugiSplit / 100);
      }
    }

    if (kintsugiToggle) {
      kintsugiToggle.addEventListener('click', () => {
        setKintsugiSplit(50, false);
        openDialog('#kintsugi-dialog');
        $$('img[data-src]', kintsugiDialog).forEach(img => {
          if (!img.getAttribute('src')) img.src = artSrc(img.dataset.src, kintsugiStage?.getBoundingClientRect(), imgAspect(img));
        });
      });
    }

    if (kintsugiStage) {
      const updateSplitFromPointer = (clientX) => {
        const rect = kintsugiStage.getBoundingClientRect();
        if (rect.width <= 0) return;
        const percent = ((clientX - rect.left) / rect.width) * 100;
        setKintsugiSplit(percent, true);
      };

      kintsugiStage.addEventListener('pointerdown', (e) => {
        kintsugiDragging = true;
        kintsugiStage.setPointerCapture?.(e.pointerId);
        updateSplitFromPointer(e.clientX);
      });

      kintsugiStage.addEventListener('pointermove', (e) => {
        if (!kintsugiDragging) return;
        updateSplitFromPointer(e.clientX);
      });

      const onPointerEnd = (e) => {
        if (!kintsugiDragging) return;
        kintsugiDragging = false;
        kintsugiStage.releasePointerCapture?.(e.pointerId);
      };
      kintsugiStage.addEventListener('pointerup', onPointerEnd);
      kintsugiStage.addEventListener('pointercancel', onPointerEnd);

      kintsugiHandle?.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          setKintsugiSplit(kintsugiSplit - 5, true);
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          setKintsugiSplit(kintsugiSplit + 5, true);
        } else if (e.key === 'Home') {
          e.preventDefault();
          setKintsugiSplit(5, true);
        } else if (e.key === 'End') {
          e.preventDefault();
          setKintsugiSplit(95, true);
        }
      });
    }
    document.querySelector('[data-share-link]')?.addEventListener('click', e => {
      const p = works[state.index];
      const url = location.origin + BASE + '/obra/' + p.slug + '/';
      const btn = e.currentTarget;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(() => {
          const prev = btn.textContent;
          btn.textContent = '¡Enlace copiado! ✓';
          setTimeout(() => { btn.textContent = prev; }, 2000);
        }).catch(() => {
          window.prompt('Copia el enlace directo:', url);
        });
      } else {
        window.prompt('Copia el enlace directo:', url);
      }
    });
    // Social sharing and Instagram Story remixing are handled globally by setupStoryRemix()
    function showPhoto() {
      const p = works[state.index];
      state.photo = clamp(state.photo, 0, p.photos.length - 1);
      const photo = p.photos[state.photo], image = $('[data-photo-image]', photosDialog);
      $('#photos-heading').textContent = p.title;
      $('[data-close-dialog]', photosDialog).textContent = 'Volver a las fotos ↙';
      image.width = photo.width; image.height = photo.height;
      image.src = photo.original || photo.src;
      image.alt = p.title + ' — ' + photo.caption;
      image.style.gridColumn = p.photos.length === 1 ? '1 / -1' : '';
      const description = $('[data-photo-caption]', photosDialog);
      description.setAttribute('aria-atomic', 'true');
      description.textContent = `${String(state.photo + 1).padStart(2, '0')} / ${String(p.photos.length).padStart(2, '0')} · ${photo.caption}`;
      const previous = $('[data-photo-prev]', photosDialog), next = $('[data-photo-next]', photosDialog);
      previous.hidden = next.hidden = p.photos.length < 2;
      previous.disabled = state.photo === 0; next.disabled = state.photo === p.photos.length - 1;
    }
    // La foto de la ficha va a todo el ancho de la pantalla: si esta pide más de lo que da la copia
    // de 1800 px, se usa el original (el mismo archivo que ya carga la lupa). Da la fuente y su reserva.
    function plateSources(photo) {
      const wide = innerWidth * Math.min(devicePixelRatio || 1, 2) > 2000 && photo.original;
      return [(wide ? photo.original : photo.src) || photo.original, wide ? photo.src : photo.original];
    }
    function openWorkGallery(trigger = galleryTrigger) {
      const p = works[state.index];
      if (workGallery.open || !p.photos.length) return;
      galleryReturnFocus = trigger;
      state.photo = 0;
      workGallery.dataset.work = p.slug;
      workGallery.style.setProperty('--gallery-backdrop', `url("${p.cover}")`);
      gallerySerial.textContent = `Obra ${String(state.index + 1).padStart(2, '0')} de ${String(works.length).padStart(2, '0')} · ${p.series || p.category || 'Estudio Bilbao'}`;
      galleryTitle.textContent = p.title;
      // El título es un cartel: cuanto más corto, más grande; uno largo se reparte en dos líneas.
      const titleWeight = Math.max(...p.title.split(/\s+/).map(word => word.length), p.title.length / 2.2);
      workGallery.style.setProperty('--title-scale', clamp(9 / titleWeight, .34, 1).toFixed(3));
      galleryMeta.textContent =`${p.label} · ${p.photos.length} ${p.photos.length === 1 ? 'mirada' : 'miradas'}`;
      const rawStory = (p.story || '').replace(/^[«“"\s]+|[»”"\s]+$/g, '').trim();
      dissectionStory.textContent = rawStory ? `«${rawStory}»` : '';
      dissectionStory.dataset.expanded = 'false';
      dissectionStory.hidden = true;
      if (p.story) {
        storyOpenBtn.hidden = false;
        storyOpenBtn.style.display = '';
        storyOpenBtn.textContent = 'Historia de la obra +';
        storyOpenBtn.classList.remove('is-active');
        storyOpenBtn.setAttribute('aria-expanded', 'false');
      } else {
        storyOpenBtn.hidden = true;
        storyOpenBtn.style.display = 'none';
      }
      const pillItems = [
        p.technique || null,
        p.support || null,
        p.dimensions || null,
        p.series ? (/^serie\b/i.test(p.series) ? p.series : `Serie ${p.series}`) : null,
        p.year ? String(p.year) : null
      ].filter(Boolean);
      dissectionPills.replaceChildren(...pillItems.map(txt => createGalleryElement('span', 'work-dissection-pill', txt)));
      galleryGrid.dataset.count = String(p.photos.length);
      workGallery.dataset.category = p.category || '';
      workGallery.dataset.support = p.support || '';
      const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
      const figures = p.photos.map((photo, index) => {
        const figure = createGalleryElement('figure', 'work-gallery-figure');
        figure.dataset.plateIndex = String(index);
        if (index === 0 && p.photos.length > 1) figure.classList.add('is-hero-plate');
        const plateHead = createGalleryElement('div', 'work-gallery-plate-bar');
        const plateRole = index === 0 ? 'Obra completa' : `Detalle de cerca · ${roman[index] || index + 1}`;
        plateHead.append(
          createGalleryElement('span', 'work-gallery-plate-tag', plateRole),
          createGalleryElement('span', 'work-gallery-plate-spec', `${String(index + 1).padStart(2, '0')} / ${String(p.photos.length).padStart(2, '0')}`)
        );
        const link = createGalleryElement('a', 'work-gallery-image');
        link.href = photo.original || photo.src;
        link.setAttribute('aria-label', `Ampliar ${p.title}: ${photo.caption}`);
        link.setAttribute('aria-haspopup', 'dialog');
        link.setAttribute('aria-controls', 'photos-dialog');
        const image = createGalleryElement('img');
        image.width = photo.width; image.height = photo.height;
        image.alt = p.title + ' — ' + photo.caption;
        image.decoding = 'async'; image.loading = index === 0 ? 'eager' : 'lazy';
        const [first, second] = plateSources(photo);
        image.src = first;
        image.addEventListener('error', () => {
          if (second && image.getAttribute('src') !== second) image.src = second;
        }, { once: true });
        const loupe = createGalleryElement('span', 'work-gallery-loupe');
        loupe.dataset.workLoupe = '';
        loupe.setAttribute('aria-hidden', 'true');
        loupe.style.backgroundImage = `url("${photo.original || photo.src}")`;
        link.addEventListener('pointermove', e => {
          if (workGallery.dataset.loupeActive !== 'true') return;
          const r = link.getBoundingClientRect();
          if (!r.width || !r.height) return;
          const nx = clamp((e.clientX - r.left) / r.width, 0, 1);
          const ny = clamp((e.clientY - r.top) / r.height, 0, 1);
          link.style.setProperty('--loupe-x', `${(nx * 100).toFixed(1)}%`);
          link.style.setProperty('--loupe-y', `${(ny * 100).toFixed(1)}%`);
          link.classList.add('is-loupe-hover');
        }, { passive: true });
        link.addEventListener('pointerleave', () => {
          link.classList.remove('is-loupe-hover');
        }, { passive: true });
        link.append(image, loupe);
        const openPhoto = event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          state.photo = index; photoReturnFocus = event.currentTarget;
          showPhoto(); openDialog('#photos-dialog');
        };
        link.addEventListener('click', openPhoto);
        const expand = createGalleryElement('a', 'work-gallery-expand', 'Ampliar ↗');
        expand.href = link.href;
        expand.setAttribute('aria-label', link.getAttribute('aria-label'));
        expand.setAttribute('aria-haspopup', 'dialog');
        expand.setAttribute('aria-controls', 'photos-dialog');
        expand.addEventListener('click', openPhoto);
        const description = createGalleryElement('figcaption');
        description.append(
          createGalleryElement('span', 'work-gallery-number', `${String(index + 1).padStart(2, '0')} / ${String(p.photos.length).padStart(2, '0')}`),
          createGalleryElement('span', '', photo.caption), expand);
        figure.append(plateHead, link, description);
        return figure;
      });
      galleryGrid.replaceChildren(...figures);
      const onward = works[(state.index + 1) % works.length];
      onwardTitle.textContent = onward.title;
      onwardPoster.style.setProperty('--onward', `url("${onward.tile || onward.cover}")`);
      openDialog('#work-gallery-dialog');
      workGallery.scrollTop = 0;
    }
    function inspect(slug) {
      const index = works.findIndex(work => work.slug === slug);
      if (index < 0) return;
      // Commit an index jump before opening the dialog; an older decode cannot
      // overwrite the selection while syncScroll is waiting for an image.
      motion.request++;
      if (motion.frame !== null) cancelAnimationFrame(motion.frame);
      motion.frame = null; motion.navigation = null;
      leaveFit(); resetPan();
      state.index = index; state.photo = 0;
      motion.position = motion.desired = index;
      motion.current = motion.target = journey.at(index);
      motion.pose = journey.read(journey.at(index));
      metadata(); saveRoute(); render(); moveTo(index);
      openWorkGallery(galleryTrigger);
    }
    function photoStep(d) { state.photo = clamp(state.photo + d, 0, works[state.index].photos.length - 1); showPhoto(); }
    galleryTrigger.addEventListener('click', () => {
      // Sobre el retrato de bienvenida la obra aún no se ha visto: el gesto es entrar, no abrir su ficha.
      if (heroThresholdEl && !state.fit && motion.pose.distance < 0.36) { $('[data-threshold-enter]', stage)?.click(); return; }
      openWorkGallery(galleryTrigger);
    });
    const progressBar = $('.art-progress', stage);
    if (progressBar) {
      const tooltip = createGalleryElement('div', 'scrubber-tooltip');
      tooltip.hidden = true;
      progressBar.append(tooltip);
      const indexFromEvent = e => {
        const rect = progressBar.getBoundingClientRect();
        const ratio = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
        return { ratio, idx: Math.round(ratio * (works.length - 1)) };
      };
      progressBar.addEventListener('pointermove', e => {
        const { ratio, idx } = indexFromEvent(e);
        const w = works[idx];
        if (!w) return;
        tooltip.hidden = false;
        tooltip.style.left = `${(ratio * 100).toFixed(2)}%`;
        tooltip.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(works.length).padStart(2, '0')} · ${w.title}`;
        if (e.buttons === 1) {
          leaveFit(); resetPan();
          window.scrollTo({ top: geometry.top + ratio * journey.total * geometry.unit, behavior: 'auto' });
          scheduleScroll();
        }
      });
      progressBar.addEventListener('pointerleave', () => { tooltip.hidden = true; });
      progressBar.addEventListener('click', e => {
        const { idx } = indexFromEvent(e);
        change(idx);
      });
    }
    $('[data-ouroboros]', stage)?.addEventListener('click', () => change(0));
    $('[data-journey-cue]', stage)?.addEventListener('click', () => {
      if (works[state.index]?.slug === 'dustin' || works[state.index]?.slug === 'game-over') change(0);
    });
    $('[data-art-title]', stage)?.addEventListener('click', insertCoin);
    $('[data-open-photos]', stage).addEventListener('click', event => openWorkGallery(event.currentTarget));
    $('[data-photo-prev]').addEventListener('click', () => photoStep(-1)); $('[data-photo-next]').addEventListener('click', () => photoStep(1));
    photosDialog.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight') { event.preventDefault(); photoStep(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); photoStep(-1); }
    });
    photosDialog.addEventListener('close', () => {
      if (workGallery.open && photoReturnFocus?.isConnected) photoReturnFocus.focus({ preventScroll: true });
      photoReturnFocus = null;
    });
    const quietButton = $('[data-quiet]'), quietHome = quietButton.nextElementSibling;
    const mobileNav = matchMedia('(max-width: 760px)');
    function placeQuiet() {
      const target = mobileNav.matches ? $('.menu-top [data-close-dialog]', menu) : quietHome;
      target.before(quietButton);
    }
    mobileNav.addEventListener('change', placeQuiet);
    placeQuiet();
    function quiet(value) {
      state.quiet = value;
      if (value) resetDwell();
      render(); metadata();
      const trigger = mobileNav.matches ? $('[data-open-menu]') : quietButton;
      (value ? $('[data-restore]', stage) : trigger).focus();
    }
    quietButton.addEventListener('click', () => {
      if (menu.open) menu.close();
      quiet(true);
    });
    $('[data-restore]', stage).addEventListener('click', () => quiet(false));
    function imageBox(img, nw, nh) {
      if (!img || !nw || !nh) return;
      const rect = img.getBoundingClientRect(), style = getComputedStyle(img);
      if (!rect.width || !rect.height) return;
      const contain = style.objectFit === 'contain';
      const scale = contain ? Math.min(rect.width / nw, rect.height / nh) : Math.max(rect.width / nw, rect.height / nh);
      const [x, y] = contain ? [50, 50] : style.objectPosition.split(' ').map(value => parseFloat(value) || 50);
      const width = nw * scale, height = nh * scale;
      return { left: rect.left + (rect.width - width) * x / 100, top: rect.top + (rect.height - height) * y / 100, width, height };
    }
    function setupTieReveal() {
      const index = works.findIndex(work => work.slug === 'mario-moreno');
      const photo = catalogue.projects.find(work => work.slug === 'cantinflowers')?.photos[0];
      if (index < 0 || !photo) return null;
      const source = images[index];
      const button = createGalleryElement('button', 'art-tie-button');
      const hint = createGalleryElement('span', 'art-tie-label', 'Mantén la corbata');
      button.type = 'button';
      button.dataset.tieReveal = '';
      button.hidden = true;
      button.setAttribute('aria-label', 'Revelar Cantinflowers en la corbata');
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-controls', 'art-tie-reveal');
      button.append(hint);
      const reveal = createGalleryElement('div', 'art-tie-reveal');
      const picture = createGalleryElement('div', 'art-tie-picture');
      reveal.id = 'art-tie-reveal';
      reveal.setAttribute('aria-hidden', 'true');
      reveal.append(picture, createGalleryElement('span', 'art-tie-credit', 'Cantinflowers'));
      stage.append(reveal, button);
      Object.assign(picture.style, { width: `${photo.width}px`, height: `${photo.height}px` });

      // Puntos normalizados en las dos fotografías completas, medidos sobre la corbata y los iris.
      const tie = [.42, .645], marioEyes = [[.3183, .3259], [.4941, .3286]];
      const flowerEyes = [[.3084, .369], [.4169, .3724]];
      let stillFrame = false, press = null, hold = null, request = null, loading = null;

      function close() {
        clearTimeout(hold);
        hold = press = request = null;
        stage.classList.remove('is-tie-open');
        button.setAttribute('aria-pressed', 'false');
        reveal.setAttribute('aria-hidden', 'true');
      }
      function position() {
        const box = imageBox(source, source.naturalWidth, source.naturalHeight);
        if (!box) return false;
        const stageBox = stage.getBoundingClientRect();
        const point = ([x, y]) => [box.left - stageBox.left + box.width * x, box.top - stageBox.top + box.height * y];
        const [x, y] = point(tie);
        if (x < 24 || x > stageBox.width - 24 || y < 24 || y > stageBox.height - 24) return false;
        stage.style.setProperty('--tie-x', `${x.toFixed(2)}px`);
        stage.style.setProperty('--tie-y', `${y.toFixed(2)}px`);
        // Una similitud sitúa los dos iris de Cantinflowers sobre los de Mario, sin deformar la obra.
        const [[x1, y1], [x2, y2]] = marioEyes.map(point);
        const [[u1, v1], [u2, v2]] = flowerEyes.map(([u, v]) => [u * photo.width, v * photo.height]);
        const du = u2 - u1, dv = v2 - v1, length = du * du + dv * dv;
        const a = ((x2 - x1) * du + (y2 - y1) * dv) / length;
        const b = ((y2 - y1) * du - (x2 - x1) * dv) / length;
        picture.style.transform = `matrix(${a},${b},${-b},${a},${x1 - a * u1 + b * v1},${y1 - b * u1 - a * v1})`;
        return true;
      }
      function refresh(frame = stillFrame) {
        stillFrame = frame;
        const available = frame && state.index === index && !state.quiet &&
          !document.body.classList.contains('is-lens') && !document.querySelector('dialog[open]') && position();
        button.hidden = !available;
        if (!available && (press || request)) close();
        return available;
      }
      function prepare() {
        if (!loading) {
          const box = { width: stage.clientWidth * 1.5, height: stage.clientHeight };
          const src = artSrc(photo.src, box, photo.width / photo.height);
          loading = loadImageAsync(src).catch(() => loadImageAsync(photo.src).catch(() => null)).then(image => {
            if (!image) loading = null;
            return image?.src;
          });
        }
        return loading;
      }
      async function open() {
        if (!refresh()) return;
        const pending = request = {};
        const src = await prepare();
        if (request !== pending || !refresh()) return;
        if (!src) { close(); return; }
        picture.style.backgroundImage = `url("${src}")`;
        stage.classList.add('is-tie-open');
        button.setAttribute('aria-pressed', 'true');
        reveal.setAttribute('aria-hidden', 'false');
        soundscape?.score?.tieAccent?.();
      }

      button.addEventListener('pointerenter', prepare);
      button.addEventListener('focus', prepare);
      button.addEventListener('pointerdown', event => {
        if (event.button !== 0 || event.isPrimary === false || !refresh()) return;
        close();
        press = { id: event.pointerId, x: event.clientX, y: event.clientY };
        button.setPointerCapture?.(event.pointerId);
        prepare();
        hold = setTimeout(open, 270);
      });
      button.addEventListener('pointermove', event => {
        if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 16) close();
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, event => { if (press?.id === event.pointerId) close(); });
      }
      button.addEventListener('click', event => {
        if (event.detail === 0) { if (request) close(); else open(); }
      });
      button.addEventListener('blur', () => { if (request && !press) close(); });
      addEventListener('keydown', event => {
        if (event.key === 'Escape' && (press || request)) close();
      });
      for (const type of ['blur', 'scroll', 'resize']) {
        addEventListener(type, () => { if (press || request) close(); }, { passive: true });
      }
      document.addEventListener('visibilitychange', () => { if (document.hidden && (press || request)) close(); });
      source.addEventListener('load', () => refresh());
      return { refresh };
    }
    // Lupa de macro (INV_MACRO_LENS): una lente sobre el original a resolución completa; la obra
    // entera sigue a la vista detrás. Pulsar «Lupa» o mantener el dedo/ratón 0,45 s; Esc o soltar la cierra.
    {
      const btn = $('[data-lens]', stage);
      const lens = document.createElement('div');
      lens.className = 'art-lens'; lens.setAttribute('aria-hidden', 'true'); lens.hidden = true;
      stage.append(lens);
      // Leer un retrato (§7d.3): con la lupa encendida, unas marcas a mano señalan lo que la ficha
      // nombra y la foto deja ver; al pasar la lente sobre una, su nota se escribe al lado.
      const marks = document.createElement('div'), say = document.createElement('p');
      marks.className = 'art-readings'; marks.setAttribute('aria-hidden', 'true'); marks.hidden = true;
      say.className = 'art-reading-note'; say.setAttribute('aria-hidden', 'true');
      stage.append(marks, say);
      let marksFor = null;
      function hush() { marks.hidden = true; say.classList.remove('is-on'); }
      function read(notes, left, top, dw, dh, rad) {
        if (!notes?.length) { hush(); return; }
        if (marksFor !== notes) { marksFor = notes; marks.replaceChildren(...notes.map(() => document.createElement('i'))); }
        let near = null, best = rad * .8;
        notes.forEach((n, i) => {
          const x = left + n.x * dw, y = top + n.y * dh, d = Math.hypot(x - px, y - py);
          marks.children[i].style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
          if (d < best) { best = d; near = n; }
        });
        marks.hidden = false;
        if (!near) { say.classList.remove('is-on'); return; }
        if (say.textContent !== near.text) say.textContent = near.text;
        // La nota va fuera de la lente: a su derecha si cabe, si no a la izquierda; con el dedo puesto, encima.
        const w = say.offsetWidth, h = say.offsetHeight, gap = 14;
        let x = px + rad + gap, y = py - h / 2;
        if (!held && x + w > innerWidth - 8) x = px - rad - gap - w;
        // Sin sitio a los lados (móvil) o con el dedo puesto: encima de la lente, o debajo si no cabe.
        if (held || x < 8) { x = px - w / 2; y = py - rad - gap - h; if (y < 8) y = py + rad + gap; }
        x = Math.max(8, Math.min(x, innerWidth - w - 8)); y = Math.max(8, Math.min(y, innerHeight - h - 8));
        say.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(-2deg)`;
        say.classList.add('is-on');
      }
      const ZOOM = 3.2, HOLD_MS = 450, HOLD_TOLERANCE = 8;
      let on = false, held = false, swallow = false, hold = null, px = 0, py = 0, loadedFor = '', original = null;
      const restorerGuide = $('[data-restorer-guide]', stage);
      const restorerWorks = new Set(['marilyn-rocks', 'rara-avis']);
      const restorerKey = 'naroa-lupa-aprendida';
      let restorerTimer = null, restorerX = 0, restorerY = 0, restorerPrompted = false, restorerLearned = false;
      let restorerPress = null, restorerDragged = false;
      try { restorerLearned = sessionStorage.getItem(restorerKey) === '1'; } catch {}
      restorerGuide?.style.setProperty('--restorer-hold', `${HOLD_MS}ms`);
      const beforeGallery = () => heroThresholdEl && !state.fit && motion.pose.distance < 0.36;
      const lensPhase = () => ['hold', 'explore', 'still'].includes(stage.dataset.transition);
      function clearRestorer() {
        if (!galleryTrigger.classList.contains('is-restorer-pointer')) return;
        clearTimeout(restorerTimer);
        restorerGuide.hidden = true;
        restorerPrompted = false;
        galleryTrigger.classList.remove('is-restorer-pointer');
        galleryTrigger.removeAttribute('data-fluid-quiet');
      }
      function canGuide() {
        if (on || state.quiet || beforeGallery() || !lensPhase() || !restorerWorks.has(works[state.index]?.slug) || document.querySelector('dialog[open]')) return false;
        const img = images[state.index];
        const box = imageBox(img, img?.naturalWidth, img?.naturalHeight);
        return box && px >= box.left && px <= box.left + box.width && py >= box.top && py <= box.top + box.height;
      }
      function showRestorer(mode) {
        const box = stage.getBoundingClientRect(), x = px - box.left, y = py - box.top;
        const explain = mode === 'hover' && !restorerPrompted && !restorerLearned;
        restorerGuide.classList.toggle('has-label', explain);
        restorerPrompted ||= explain;
        restorerGuide.style.setProperty('--restorer-x', `${x}px`);
        restorerGuide.style.setProperty('--restorer-y', `${y}px`);
        restorerGuide.classList.toggle('is-left', x > Math.max(box.width / 2, box.width - 210));
        restorerGuide.dataset.state = mode;
        restorerGuide.hidden = false;
      }
      function cancelRestorerPress(dragged = false) {
        if (!restorerPress) return;
        clearTimeout(hold);
        restorerPress = null;
        restorerDragged ||= dragged;
        clearRestorer();
      }
      function trackRestorer(event) {
        if (!restorerGuide || event.target !== galleryTrigger || event.buttons || !['mouse', 'pen'].includes(event.pointerType) || !canGuide()) { clearRestorer(); return; }
        if (galleryTrigger.classList.contains('is-restorer-pointer') && Math.hypot(px - restorerX, py - restorerY) < 4) return;
        restorerX = px; restorerY = py;
        galleryTrigger.classList.add('is-restorer-pointer');
        galleryTrigger.setAttribute('data-fluid-quiet', '');
        restorerGuide.hidden = true;
        clearTimeout(restorerTimer);
        restorerTimer = setTimeout(() => {
          if (!canGuide() || document.elementFromPoint(px, py) !== galleryTrigger) { clearRestorer(); return; }
          showRestorer('hover');
        }, 500);
      }
      const radius = () => lens.offsetWidth / 2 || 110;
      // La lente enseña el original de la foto que está en escena: la principal o la que puso el pase de fotos;
      // en «Ver imagen completa», la primera.
      function source() {
        const w = works[state.index], list = !state.fit && dwell.index === state.index && dwell.photo ? dwellPhotos(state.index) : null;
        const ph = list?.[dwell.photo] || (!state.fit && w?.photos?.find(p => p.src === w.cover)) || w?.photos?.[0];
        return ph?.original || ph?.src || '';
      }
      function paint() { if (!aim()) hush(); }
      function aim() {
        const img = images[state.index], src = source();
        if (!on || !img || !src || beforeGallery() || !lensPhase()) { lens.hidden = true; return; }
        if (loadedFor !== src) {
          loadedFor = src; original = new Image();
          original.onload = paint; original.src = src;
          lens.style.backgroundImage = `url("${src}")`;
        }
        const nw = original?.naturalWidth || img.naturalWidth, nh = original?.naturalHeight || img.naturalHeight;
        const box = imageBox(img, nw, nh);
        if (!box) { lens.hidden = true; return; }
        const { left, top, width: dw, height: dh } = box;
        const nx = (px - left) / dw, ny = (py - top) / dh;
        if (nx < 0 || nx > 1 || ny < 0 || ny > 1) { lens.hidden = true; return; }
        // La Story y el retrato de la visita recortan photos[0]: solo cuenta la mirada sobre esa foto.
        const first = works[state.index]?.photos?.[0], onFirst = src === (first?.original || first?.src);
        if (onFirst) visitFocus(works[state.index]?.slug, nx, ny);
        const rad = radius();
        lens.style.backgroundSize = `${dw * ZOOM}px ${dh * ZOOM}px`;
        lens.style.backgroundPosition = `${rad - nx * dw * ZOOM}px ${rad - ny * dh * ZOOM}px`;
        lens.style.transform = `translate3d(${px - rad}px,${py - rad}px,0)`;
        lens.hidden = false;
        // Las anotaciones se midieron sobre photos[0]: con otra foto en escena no se enseñan.
        read(onFirst ? works[state.index]?.readings : null, left, top, dw, dh, rad);
        return true;
      }
      function set(value) {
        on = value; document.body.classList.toggle('is-lens', on);
        if (on) clearRestorer();
        // Con la lupa encendida el pase de fotos se detiene: la foto no cambia bajo la lente.
        btn?.setAttribute('aria-pressed', String(on)); if (!on) { lens.hidden = true; hush(); clearTimeout(hold); armDwell(); }
        else {
          // Las anotaciones se midieron sobre la primera foto: una obra que las tiene vuelve a ella al encender la lupa.
          if (works[state.index]?.readings?.length && dwell.index === state.index && dwell.photo) resetDwell();
          haltDwell(); paint();
        }
      }
      btn?.addEventListener('click', () => { held = false; set(!on); });
      stage.addEventListener('pointermove', e => {
        px = e.clientX; py = e.clientY;
        if (on) paint();
        else if (restorerPress) {
          if (e.pointerId === restorerPress.id && Math.hypot(px - restorerPress.x, py - restorerPress.y) >= HOLD_TOLERANCE) cancelRestorerPress(true);
        } else trackRestorer(e);
      }, { passive: true });
      galleryTrigger.addEventListener('pointerleave', () => { cancelRestorerPress(true); clearRestorer(); });
      ['blur', 'resize'].forEach(type => addEventListener(type, () => { cancelRestorerPress(); clearRestorer(); }));
      addEventListener('pointerdown', e => {
        if (e.isPrimary === false) { cancelRestorerPress(true); return; }
        if (e.button > 0) return;
        cancelRestorerPress(); clearRestorer(); restorerDragged = false;
        if (on || !stage.contains(e.target) || e.target.closest('input,nav,dialog,.art-bottom button,.art-bottom a,.site-nav,[data-tie-reveal]')) return;
        px = e.clientX; py = e.clientY; const x0 = px, y0 = py;
        if (restorerGuide && e.target === galleryTrigger && canGuide()) {
          restorerPress = { id: e.pointerId, x: x0, y: y0 };
          galleryTrigger.classList.add('is-restorer-pointer');
          galleryTrigger.setAttribute('data-fluid-quiet', '');
          showRestorer('press');
        }
        clearTimeout(hold);
        hold = setTimeout(() => {
          const tutorial = !!restorerPress;
          restorerPress = null;
          if (Math.hypot(px - x0, py - y0) >= HOLD_TOLERANCE || beforeGallery() || (tutorial && !canGuide())) { clearRestorer(); return; }
          if (tutorial && !restorerLearned) {
            restorerLearned = true;
            try { sessionStorage.setItem(restorerKey, '1'); } catch {}
          }
          held = true;
          set(true);
        }, HOLD_MS);
      }, { passive: true, capture: true });
      ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, e => {
        if (e.isPrimary === false) return;
        clearTimeout(hold); cancelRestorerPress();
        if (on && held) set(false);
        if (held || restorerDragged) { swallow = true; setTimeout(() => { swallow = false; }, 60); }
        held = false; restorerDragged = false;
      }, { passive: true, capture: true }));
      addEventListener('click', e => { if (swallow) { e.preventDefault(); e.stopImmediatePropagation(); swallow = false; } }, true);
      addEventListener('keydown', e => { if (e.key === 'Escape') { cancelRestorerPress(true); clearRestorer(); if (on) set(false); } }, true);
      addEventListener('scroll', () => {
        cancelRestorerPress(true); clearRestorer();
        if (on && !lensPhase()) { lens.hidden = true; hush(); } else if (on) paint();
      }, { passive: true });
    }
    // Contemplación (INV_INTERFACE_DISSOLVES): con la obra quieta, la interfaz se retira sola.
    // Vuelve con cualquier gesto del visitante; nada queda inerte, así que el teclado y el
    // acercamiento a los bordes la devuelven al instante, y Encargos/Contacto siguen en el DOM.
    {
      const CALM_MS = 3200;
      let calmTimer = null, lastX = -1, lastY = -1;
      const root = document.body;
      const busy = () => heroBurst?.active || document.querySelector('dialog[open]') || stage.dataset.continue ||
        stage.classList.contains('is-more-open') || stage.matches(':has(:focus-visible)') || document.querySelector('.site-nav:has(:focus-visible)');
      function settle() { calmTimer = null; if (busy() || state.quiet) { arm(); return; } root.classList.add('is-contemplating'); }
      function arm() { clearTimeout(calmTimer); calmTimer = setTimeout(settle, CALM_MS); }
      function wake() { if (root.classList.contains('is-contemplating')) root.classList.remove('is-contemplating'); arm(); }
      addEventListener('pointermove', e => {
        if (Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY) < 6) return;
        const first = lastX < 0; lastX = e.clientX; lastY = e.clientY;
        if (!first) wake();
      }, { passive: true });
      ['pointerdown', 'wheel', 'touchstart', 'scroll', 'keydown', 'focusin'].forEach(t => addEventListener(t, wake, { passive: true, capture: true }));
      document.addEventListener('visibilitychange', () => { if (document.hidden) wake(); });
      arm();
    }
    document.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]') || e.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
      if (e.key === 'Escape' && state.quiet) { e.preventDefault(); quiet(false); return; }
      // Enter sobre un control lo activa; solo cuenta como moneda cuando no hay ninguno enfocado.
      if (e.key === 'Enter' && !e.repeat && !e.target.closest?.('a,button,summary,[role=button]')) insertCoin();
      if (e.key === 'Enter' && !e.repeat && !e.target.closest?.('a,button,summary,[role=button]') && heroThresholdEl && !state.fit && !state.quiet && motion.pose.distance < 0.36) {
        e.preventDefault(); enterGallery(); return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        // Desde el retrato, «siguiente» es la primera obra, que aún no se ha visto: mismo gesto que tocarlo.
        if (heroThresholdEl && !state.fit && !state.quiet && motion.pose.distance < 0.36) { if (!e.repeat) $('[data-threshold-enter]', stage)?.click(); return; }
        const cur = motion.navigation ?? motion.desired;
        change(Math.floor(cur) + 1);
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const cur = motion.navigation ?? motion.desired;
        change(Math.floor(cur) === Math.ceil(cur) ? Math.round(cur) - 1 : Math.floor(cur));
      }
    });
    function resetPan() { if (pan.frame !== null) cancelAnimationFrame(pan.frame); pan.x = pan.y = pan.rx = pan.ry = pan.vx = pan.vy = pan.vrx = pan.vry = pan.tx = pan.ty = pan.trx = pan.try = pan.last = 0; pan.frame = null; stage.style.setProperty('--pan-x', '0px'); stage.style.setProperty('--pan-y', '0px'); stage.style.setProperty('--pan-rx', '0deg'); stage.style.setProperty('--pan-ry', '0deg'); stage.style.setProperty('--pan-vx', '0'); stage.style.setProperty('--pan-vy', '0'); stage.style.setProperty('--pan-vrx', '0'); stage.style.setProperty('--pan-vry', '0'); }
    stage.addEventListener('pointermove', e => {
      if (reduced.matches || state.fit || !stage.classList.contains('is-resting')) return;
      if (heroThresholdEl && motion.pose.distance < 0.36) return;
      const r = stage.getBoundingClientRect();
      const w = r.width || geometry.width || innerWidth || 1280;
      const h = r.height || geometry.height || innerHeight || 800;
      const nx = clamp((e.clientX - r.left) / w - 0.5, -0.5, 0.5) * 2;
      const ny = clamp((e.clientY - r.top) / h - 0.5, -0.5, 0.5) * 2;
      schedulePan(-nx * 5.8, -ny * 4.6);
    }, { passive: true });
    stage.addEventListener('pointerleave', () => {
      if (pan.tx !== 0 || pan.ty !== 0) schedulePan(0, 0);
    }, { passive: true });
    window.addEventListener('deviceorientation', e => {
      if (reduced.matches || state.fit || !stage.classList.contains('is-resting') || e.gamma === null || e.beta === null) return;
      if (heroThresholdEl && motion.pose.distance < 0.36) return;
      const gx = clamp(e.gamma / 28, -1, 1);
      const gy = clamp((e.beta - 35) / 28, -1, 1);
      schedulePan(-gx * 5.2, -gy * 4.2);
    }, { passive: true });
    reduced.addEventListener('change', () => { resetPan(); pause(); if (reduced.matches) $('.art-layers', stage).getAnimations?.().forEach(animation => animation.cancel()); });
    addEventListener('resize', () => {
      const distance = (scrollY - geometry.top) / geometry.unit;
      const oldUnit = geometry.unit, oldTop = geometry.top;
      focusPictures(); measure();
      if (Math.abs(oldUnit - geometry.unit) > .5 || Math.abs(oldTop - geometry.top) > .5) window.scrollTo({ top: geometry.top + distance * geometry.unit, behavior: 'auto' });
      scheduleScroll();
    }, { passive: true });
    addEventListener('pageshow', scheduleScroll, { passive: true });
    $$('dialog').forEach(dialog => dialog.addEventListener('close', scheduleScroll));
    // Empieza a cargar la primera foto de la ficha antes del clic, para que el paso desde el índice
    // (openFromIndex) no tenga que esperarla.
    // Se guardan las últimas: sin nadie que la sujete, el navegador soltaba una foto grande
    // (Marilyn Rocks, 1,2 MB) antes de que la ficha la pidiera.
    const warmed = new Map();
    function warm(slug) {
      const photo = works.find(w => w.slug === slug)?.photos[0];
      if (!photo || warmed.has(slug)) return;
      const img = new Image();
      img.decoding = 'async';
      img.src = plateSources(photo)[0];
      img.decode?.().catch(() => {});
      warmed.set(slug, img);
      if (warmed.size > 8) warmed.delete(warmed.keys().next().value);
    }
    gallery = { pause, inspect, warm, has: slug => works.some(w => w.slug === slug), select: slug => change(works.findIndex(w => w.slug === slug)) };
    tieReveal = setupTieReveal();
    measure(); metadata(); render(); moveTo(state.index);
    if (location.hash === '#fotos') openWorkGallery(galleryTrigger);
    addEventListener('hashchange', () => {
      if (location.hash === '#fotos' && !workGallery.open && !document.querySelector('dialog[open]')) openWorkGallery(galleryTrigger);
    });
  }

  // Trayectoria: filtros combinables por año y por tipo de encuentro.
  const years = $$('[data-year]'), kinds = $$('[data-career-kind]'), events = $$('[data-exhibition-year]'), yearMarks = $$('[data-timeline-year]');
  let careerYear = 'all', careerKind = 'all';
  function filterCareer() {
    let count = 0; const shownYears = new Set();
    events.forEach(entry => {
      entry.hidden = (careerYear !== 'all' && entry.dataset.exhibitionYear !== careerYear) || (careerKind !== 'all' && entry.dataset.exhibitionKind !== careerKind);
      if (!entry.hidden) { count++; shownYears.add(entry.dataset.exhibitionYear); }
    });
    yearMarks.forEach(mark => { mark.hidden = !shownYears.has(mark.dataset.timelineYear); });
    years.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.year === careerYear)));
    kinds.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.careerKind === careerKind)));
    const counter = $('.career-count');
    if (counter) counter.textContent = count ? `${count} ${count === 1 ? 'encuentro documentado' : 'encuentros documentados'}` : 'Ningún encuentro con esa combinación';
    paintCareerWall(true);
  }

  // Trayectoria: fondo parallax en dos planos. Detrás, la pared, que pasa a WALL_RATE del scroll; delante,
  // el papel de las tarjetas, que va con el scroll. El año va pintado en la pared y los cromos pegados a
  // ella: viajan a su mismo paso exacto, no flotan. Con ratón, el plano de la pared cede un poco contra el puntero.
  const careerWall = $('.career-wall');
  const wallLayers = careerWall ? $$('[data-wall-layer]', careerWall) : [];
  const wallYear = careerWall ? $('[data-wall-year]', careerWall) : null;
  const wallCromos = careerWall ? $$('[data-wall-cromo]', careerWall) : [];
  const WALL_RATE = .35;
  // Al píxel físico: en pantallas densas el medio píxel existe y el paso lento no tiembla.
  const snapPx = value => { const dpr = window.devicePixelRatio || 1; return Math.round(value * dpr) / dpr; };
  let wallEntry = null, wallTicking = false;
  function paintCareerWall(force = false) {
    wallTicking = false;
    if (!careerWall) return;
    const mid = innerHeight * .5;
    let best = null, bestGap = Infinity, bestBox = null;
    events.forEach(entry => {
      if (entry.hidden) return;
      const box = entry.getBoundingClientRect();
      const gap = box.top > mid ? box.top - mid : box.bottom < mid ? mid - box.bottom : 0;
      if (gap < bestGap) { bestGap = gap; best = entry; bestBox = box; }
    });
    if (best !== wallEntry || force) {
      const changed = best !== wallEntry;
      wallEntry = best;
      const wall = best?.dataset.wall || 'pared';
      wallLayers.forEach(layer => {
        const on = layer.dataset.wallLayer === wall;
        layer.classList.toggle('is-on', on);
        // La foto de una pared se pide al verla por primera vez y ya no se suelta: así puede fundirse al salir.
        if (on) layer.dataset.seen = '';
      });
      if (wallYear) wallYear.textContent = best?.dataset.exhibitionYear || '';
      let arts = [];
      try { arts = JSON.parse(best?.dataset.artworks || '[]'); } catch {}
      wallCromos.forEach((cromo, i) => {
        const art = arts[i];
        cromo.classList.toggle('is-on', !!art);
        if (art) cromo.style.backgroundImage = `url("${art.thumb}")`;
      });
      // Al cambiar de encuentro, año y cromos saltan a su sitio en el tramo nuevo de pared: entran fundiéndose.
      if (changed && !reduced.matches) [wallYear, ...wallCromos].forEach(el => el?.animate?.([{ opacity: 0 }, {}], { duration: 700, easing: 'cubic-bezier(.16,1,.3,1)' }));
    }
    if (reduced.matches || !bestBox) return;
    // Avance del encuentro activo por la pantalla: 0 al entrar por abajo, 1 al salir por arriba.
    const travel = Math.max(0, Math.min(1, (innerHeight - bestBox.top) / (innerHeight + bestBox.height)));
    careerWall.style.setProperty('--wall-shift', `${snapPx(-scrollY * WALL_RATE)}px`);
    // Lo que va en la pared se mueve WALL_RATE px por cada px de scroll, centrado cuando el encuentro lo está.
    careerWall.style.setProperty('--wall-ride', `${snapPx((.5 - travel) * (innerHeight + bestBox.height) * WALL_RATE)}px`);
  }
  if (careerWall) {
    addEventListener('scroll', () => { if (!wallTicking) { wallTicking = true; requestAnimationFrame(() => paintCareerWall()); } }, { passive: true });
    addEventListener('resize', () => paintCareerWall(), { passive: true });
    paintCareerWall(true);
    // Profundidad con ratón: la pared se desplaza contra el puntero (±14 px a lo ancho, ±8 a lo alto), con inercia.
    if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
      let px = 0, py = 0, targetX = 0, targetY = 0, pointerFrame = 0;
      const easePointer = () => {
        px += (targetX - px) * .12; py += (targetY - py) * .12;
        careerWall.style.setProperty('--wall-px', `${px.toFixed(2)}px`);
        careerWall.style.setProperty('--wall-py', `${py.toFixed(2)}px`);
        pointerFrame = Math.abs(targetX - px) + Math.abs(targetY - py) > .05 ? requestAnimationFrame(easePointer) : 0;
      };
      addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse' || reduced.matches) return;
        const box = careerWall.getBoundingClientRect();
        if (box.bottom < 0 || box.top > innerHeight) return;
        targetX = (.5 - event.clientX / innerWidth) * 28; targetY = (.5 - event.clientY / innerHeight) * 16;
        if (!pointerFrame) pointerFrame = requestAnimationFrame(easePointer);
      }, { passive: true });
    }
  }
  years.forEach(button => button.addEventListener('click', () => { careerYear = button.dataset.year; filterCareer(); }));
  kinds.forEach(button => button.addEventListener('click', () => { careerKind = button.dataset.careerKind; filterCareer(); }));
  const portraitTrack = $('[data-portrait-scroll]');
  if (portraitTrack) {
    document.documentElement.classList.add('portrait-scroll-native');
    // La cabecera sigue oscura mientras el retrato o el recorrido ocupan la pantalla; el rosa empieza con el artículo.
    if ('IntersectionObserver' in window) new IntersectionObserver(entries => document.documentElement.classList.toggle('portrait-on-stage', entries.some(entry => entry.isIntersecting)), { rootMargin: '-72px 0px 0px 0px' }).observe(portraitTrack);
    const hero = $('[data-eye-portrait]', portraitTrack), plane = $('[data-portrait-plane]', hero);
    const photograph = $('img', plane), copy = $('.page-hero-copy', hero), shade = $('.page-hero-shade', hero);
    const artwork = $('[data-portrait-artwork]', hero), artCopy = $('[data-portrait-work-copy]', hero);
    const controls = $('[data-portrait-controls]', hero), previous = $('[data-portrait-prev]', hero), next = $('[data-portrait-next]', hero);
    const cue = $('.hero-down', hero), wink = $('[data-portrait-wink]', hero), monocleGlint = $('[data-portrait-monocle-glint]', hero);
    const eye = { x: 571 / 1248, y: 766 / 1966, iris: .030 };
    const eyes = {
      'rara-avis': { x: .683, y: .417, iris: .025 },
      'marilyn-rocks': { x: .635, y: .392, iris: .030 },
      'amy-rocks': { x: .512, y: .424, iris: .018 },
      'johnny-rocks': { x: .583, y: .459, iris: .028 },
      'rockagipsy': { x: .459, y: .347, iris: .018 },
      'infusion-de-berto': { x: .469, y: .463, iris: .020 },
      'buena-fuente': { x: .678, y: .439, iris: .025 },
      'james-rocks': { x: .420, y: .345, iris: .025 },
      'elene': { x: .487, y: .406, iris: .029 }
    };
    const opening = Object.keys(eyes);
    const works = [...opening.map(slug => catalogue.projects.find(p => p.slug === slug)), ...catalogue.projects.filter(p => !opening.includes(p.slug))];
    // The very same Rara Avis element opens the portal and starts the exhibition.
    // There is no second stage, document navigation or image swap at the join.
    const scenes = works.map((work, index) => {
      const scene = index ? document.createElement('div') : artwork;
      const photo = work.photos.find(p => p.src === work.cover) || work.photos[0];
      const img = index ? document.createElement('img') : $('img', scene);
      scene.classList.add('portrait-artwork'); scene.dataset.portraitScene = String(index); scene.dataset.work = work.slug;
      scene.setAttribute('aria-hidden', 'true');
      if (index) {
        img.width = photo.width; img.height = photo.height;
        img.alt = work.title + ' — ' + work.label; img.decoding = 'async'; img.draggable = false;
        img.dataset.src = work.cover; scene.append(img); $('.portrait-frame', hero).append(scene);
      } else {
        // Rara Avis abre el recorrido con la variante que el navegador eligió para el zoom del iris;
        // se recuerda para volver a ella al regresar al retrato, en vez de a una más pequeña.
        adoptSrcset(img, work.cover); img.dataset.src = work.cover; img.dataset.adopted = img.getAttribute('src') || '';
      }
      return scene;
    });
    const images = scenes.map(scene => $('img', scene)), decoded = new Set(), pending = new Map(), failed = new Set();
    const smooth = value => { const t = clamp(value, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
    let frame = null, geometry = null, current = 0, captionIndex = -1, heldFocus = null;
    let interactiveWinkTimer = null, interactiveWinkVal = 0, hasWinkedOnScroll = false;
    function triggerInteractiveWink() {
      const travel = Math.max(0, -portraitTrack.getBoundingClientRect().top);
      if (travel > 60 || interactiveWinkTimer) return;
      soundscape?.portraitWink?.();
      const startTime = performance.now();
      const duration = 520;
      function step(now) {
        const elapsed = now - startTime;
        if (elapsed >= duration) {
          interactiveWinkVal = 0;
          interactiveWinkTimer = null;
          schedulePortrait();
          return;
        }
        const t = elapsed / duration;
        interactiveWinkVal = t < 0.35 ? smooth(t / 0.35) : t > 0.65 ? 1 - smooth((t - 0.65) / 0.35) : 1;
        schedulePortrait();
        interactiveWinkTimer = requestAnimationFrame(step);
      }
      interactiveWinkTimer = requestAnimationFrame(step);
    }
    plane.addEventListener('click', triggerInteractiveWink);
    plane.style.cursor = 'pointer';
    let mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    function onPointerMove(e) {
      if (reduced.matches) return;
      const rect = hero.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      mouse.tx = clamp((e.clientX - rect.left) / rect.width - 0.5, -0.5, 0.5);
      mouse.ty = clamp((e.clientY - rect.top) / rect.height - 0.5, -0.5, 0.5);
      schedulePortrait();
    }
    function onPointerLeave() {
      mouse.tx = 0; mouse.ty = 0;
      schedulePortrait();
    }
    hero.addEventListener('pointermove', onPointerMove, { passive: true });
    hero.addEventListener('pointerleave', onPointerLeave, { passive: true });
    const active = new Set([0]);
    function ready(index) { return decoded.has(index) && images[index]?.complete && !!images[index]?.naturalWidth; }
    function ensureScene(index) {
      const img = images[index]; if (!img || ready(index) || failed.has(index)) return Promise.resolve();
      if (pending.has(index)) return pending.get(index);
      if (!img.getAttribute('src')) img.src = img.dataset.adopted || fitSrc(img.dataset.src, img);
      const source = img.getAttribute('src');
      const job = Promise.resolve().then(async () => {
        try {
          if (img.decode) await img.decode();
          else if (!img.complete) await new Promise(resolve => {
            img.addEventListener('load', resolve, { once: true }); img.addEventListener('error', resolve, { once: true });
          });
          if (img.getAttribute('src') === source && img.complete && img.naturalWidth) decoded.add(index);
        } catch { if (!avifFallback(img) && img.getAttribute('src') === source) failed.add(index); }
      }).finally(() => {
        if (pending.get(index) === job) pending.delete(index);
        schedulePortrait();
      });
      pending.set(index, job); return job;
    }
    function pruneDistant(base) {
      images.forEach((img, i) => {
        if (Math.abs(i - base) > 1 && !active.has(i) && img.hasAttribute('src')) {
          img.removeAttribute('src'); decoded.delete(i); pending.delete(i); failed.delete(i);
        }
      });
    }
    function releaseDistant(base) {
      pruneDistant(base);
      [base - 1, base, base + 1].forEach(i => { ensureScene(i); });
    }
    function measurePortrait() {
      const rect = hero.getBoundingClientRect();
      const width = rect.width || innerWidth, height = rect.height || innerHeight;
      const resized = !!geometry && geometry.height !== height;
      const cover = (aspect, x, y) => {
        const imageWidth = Math.max(width, height * aspect), imageHeight = imageWidth / aspect;
        return { width: imageWidth, height: imageHeight, left: (width - imageWidth) * x, top: (height - imageHeight) * y };
      };
      const boxes = works.map((work, i) => {
        const aspect = Number(images[i].getAttribute('width')) / Number(images[i].getAttribute('height'));
        return cover(aspect, i === 0 && width <= 760 ? .72 : .5, .42);
      });
      geometry = { width, height, portrait: cover(2201 / 3468, .5, .29), art: boxes[0], boxes };
      [[plane, geometry.portrait], ...scenes.map((scene, i) => [scene, boxes[i]])].forEach(([element, box]) => {
        Object.assign(element.style, reduced.matches
          ? { width: '', height: '', left: '', top: '' }
          : { width: `${box.width}px`, height: `${box.height}px`, left: '0px', top: '0px' });
      });
      plane.classList.toggle('is-measured', !reduced.matches);
      // Girar el móvil o cambiar el alto de la ventana no cambia de obra: el recorrido se mide en
      // alturas de pantalla, así que se vuelve a la altura del último frame pintado (el scroll en
      // píxeles que conserva el navegador ya no corresponde a la misma obra).
      if (resized && !reduced.matches && anchorUnits > 0 && anchorUnits <= 2.8 + (works.length - 1) * 1.1) {
        window.scrollTo({ top: portraitTrack.getBoundingClientRect().top + scrollY + anchorUnits * height, behavior: 'auto' });
      }
      schedulePortrait();
    }
    function pose(element, box, point, zoom, focus, offset = 0) {
      const g = geometry, x = box.left + point.x * box.width, y = box.top + point.y * box.height;
      const tx = x + (g.width * .5 - x) * focus - zoom * point.x * box.width;
      const ty = y + (g.height * .46 - y) * focus - zoom * point.y * box.height + offset;
      element.style.transform = reduced.matches ? '' : `translate3d(${tx.toFixed(3)}px,${ty.toFixed(3)}px,0) scale(${zoom.toFixed(5)})`;
    }
    function eyePass(from, target, fromBox, targetBox, fromEye, targetEye, progress) {
      const start = fromEye.iris * fromBox.width, finish = targetEye.iris * targetBox.width;
      // Minimum iris immersion needed to cover the viewport frame with a 2% margin.
      const deep = Math.hypot(geometry.width, geometry.height) * 1.02;
      const approach = smooth(progress / .64), reveal = smooth((progress - .64) / .32);
      const diameter = Math.exp(progress <= .64
        ? Math.log(start) + Math.log(deep / start) * approach
        : Math.log(deep) + Math.log(finish / deep) * reveal);
      const focus = smooth(progress / .34) * (1 - reveal);
      const depth = approach * (1 - reveal);
      pose(from, fromBox, fromEye, Math.max(1, diameter / start), focus);
      pose(target, targetBox, targetEye, Math.max(1, diameter / finish), focus);
      return { blend: smooth((progress - .44) / .14), depth };
    }
    // Two-stage overture for /sobre-mi/:
    // Phase 1 (progress 0.00 -> 0.24): Naroa first winks her left eye at full portrait framing.
    // Phase 2 (progress 0.24 -> 0.64): Camera locks onto the monocle and plunges into Rara Avis.
    function portraitPass(from, target, fromBox, targetBox, fromEye, targetEye, progress) {
      const start = fromEye.iris * fromBox.width, finish = targetEye.iris * targetBox.width;
      const deep = Math.hypot(geometry.width, geometry.height) * 1.02;
      const pre = 0.015 * smooth(progress / .24);
      const u = clamp((progress - .24) / .40, 0, 1);
      const approach = progress <= .24
        ? pre
        : pre + (1 - pre) * (0.68 * smooth(u / .58) + 0.32 * smooth(u));
      const reveal = smooth((progress - .64) / .32);
      const diameter = Math.exp(progress <= .64
        ? Math.log(start) + Math.log(deep / start) * approach
        : Math.log(deep) + Math.log(finish / deep) * reveal);
      const focusIn = progress <= .24
        ? 0.06 * smooth(progress / .24)
        : 0.06 + 0.94 * smooth((progress - .24) / .18);
      const focus = focusIn * (1 - reveal);
      const depth = approach * (1 - reveal);
      pose(from, fromBox, fromEye, Math.max(1, diameter / start), focus);
      pose(target, targetBox, targetEye, Math.max(1, diameter / finish), focus);
      return { blend: smooth((progress - .44) / .14), depth, approach };
    }
    function showCaption(index, opacity) {
      const work = works[index]; current = index;
      if (captionIndex !== index) {
        $('[data-portrait-title]', hero).textContent = work.title;
        $('[data-portrait-label]', hero).textContent = `${index ? work.label : 'Del rostro al autorretrato'} · ${String(index + 1).padStart(2, '0')} / ${works.length}`;
        $('[data-portrait-link]', hero).href = BASE + '/obra/' + work.slug + '/';
        const focused = document.activeElement;
        previous.disabled = index === 0; next.disabled = index === works.length - 1;
        // El botón que se desactiva al llegar a un extremo no deja el foco en el aire: en la última
        // obra pasa a «Biografía ↓», que es por donde se sigue; en la primera, a «Obra siguiente».
        if (focused === next && next.disabled) $('a', controls).focus({ preventScroll: true });
        else if (focused === previous && previous.disabled) next.focus({ preventScroll: true });
        hero.dataset.work = work.slug; captionIndex = index;
      }
      [artCopy, controls].forEach(element => {
        // Quien navega con teclado no pierde su sitio cuando los controles se ocultan entre dos obras.
        if (opacity < .2 && element.contains(document.activeElement)) heldFocus = document.activeElement;
        element.style.opacity = opacity.toFixed(3); element.style.visibility = opacity > 0 ? 'visible' : 'hidden'; element.inert = opacity < .2;
      });
      artCopy.style.transform = reduced.matches ? '' : `translate3d(0,${((1 - opacity) * 12).toFixed(2)}px,0)`;
      if (heldFocus && opacity >= .2) {
        const target = heldFocus.disabled ? (heldFocus === next ? previous : next) : heldFocus;
        heldFocus = null;
        if (document.activeElement === document.body) target.focus({ preventScroll: true });
      }
    }
    function renderExhibition(position, totalDistance) {
      const g = geometry, base = Math.floor(position), fraction = position - base;
      const incoming = Math.min(base + 1, works.length - 1), pair = fraction > 0 && incoming !== base;
      // Al pasar deprisa por muchas obras se sueltan las que ya quedaron atrás antes de pedir la
      // pareja nueva: así no se descargan todas las intermedias (la pareja pintada se conserva).
      pruneDistant(base);
      ensureScene(base); if (pair) ensureScene(incoming);
      // Wait for the requested pair while retaining the last painted pair.
      // Scroll remains native even when several works are skipped quickly.
      if (!ready(base) || pair && !ready(incoming)) return;
      active.clear(); active.add(base); if (pair) active.add(incoming);
      scenes.forEach((scene, i) => {
        const visible = active.has(i); scene.style.visibility = visible ? 'visible' : 'hidden'; scene.classList.toggle('is-visible', visible);
        scene.setAttribute('aria-hidden', String(i !== Math.round(position)));
      });
      const outgoing = scenes[base], target = scenes[incoming], fromEye = eyes[works[base].slug], toEye = eyes[works[incoming].slug];
      outgoing.style.opacity = '1'; outgoing.style.zIndex = '1';
      const eyeMatch = pair && fromEye && toEye;
      const activeSlug = pair && fraction >= .5 ? works[incoming].slug : works[base].slug;
      hero.dataset.transition = eyeMatch ? 'eyes' : pair ? 'depth' : 'still';
      if (eyeMatch) {
        const pass = eyePass(outgoing, target, g.boxes[base], g.boxes[incoming], fromEye, toEye, fraction);
        target.style.opacity = pass.blend.toFixed(4);
        soundscape?.frame({ distance: totalDistance, depth: pass.depth, mode: 'E', phase: 'transition', axisDirection: 1, slug: activeSlug });
      } else {
        const progress = smooth(fraction), centre = { x: .5, y: .5 };
        pose(outgoing, g.boxes[base], centre, 1 + progress * .06, 0, -g.height * .025 * progress);
        if (pair) {
          pose(target, g.boxes[incoming], centre, 1 + (1 - progress) * .06, 0, g.height * .025 * (1 - progress));
          target.style.opacity = smooth((fraction - .10) / .80).toFixed(4);
        }
        soundscape?.frame({ distance: totalDistance, depth: 0, mode: 'Z', phase: pair ? 'transition' : 'hold', axisDirection: 1, slug: activeSlug });
      }
      if (pair) target.style.zIndex = '2';
      const opacity = eyeMatch ? 1 - smooth(fraction / .22) + smooth((fraction - .84) / .12)
        : pair ? .4 + .6 * Math.pow(Math.abs(fraction - .5) * 2, .6) : 1;
      showCaption(Math.round(position), opacity);
      plane.style.visibility = 'hidden'; plane.setAttribute('aria-hidden', 'true');
      copy.style.opacity = cue.style.opacity = '0'; cue.tabIndex = controls.inert ? 0 : -1; cue.style.pointerEvents = 'none';
      shade.style.opacity = '.75';
      releaseDistant(base);
    }
    let parked = false, anchorUnits = null;
    function renderPortrait() {
      frame = null;
      const g = geometry; if (!g || document.querySelector('dialog[open]')) return;
      const trackRect = portraitTrack.getBoundingClientRect();
      // El recorrido ya salió de pantalla y se lee la biografía: no se sigue pintando la última obra
      // («Game Over», que calla la banda sonora) y se avisa una vez para que la música pueda volver.
      if (!reduced.matches && trackRect.height > 0 && trackRect.bottom <= 1) {
        if (!parked) { parked = true; soundscape?.frame({ mode: 'page', phase: 'scroll', slug: 'sobre-mi' }); }
        cue.tabIndex = -1; // la flecha «ir a la biografía» ya no hace falta: se está en ella
        anchorUnits = null;
        if (trackRect.bottom > -g.height * 1.5) ensureScene(works.length - 1);
        return;
      }
      parked = false;
      const travel = Math.max(0, -trackRect.top);
      anchorUnits = reduced.matches ? null : travel / g.height;
      const progress = reduced.matches ? 0 : clamp(travel / (g.height * 2.8), 0, 1);
      const position = reduced.matches ? 0 : clamp((travel - g.height * 2.8) / (g.height * 1.1), 0, works.length - 1);
      if (!reduced.matches && travel >= g.height * 2.8) { renderExhibition(position, travel / g.height); return; }
      ensureScene(0);
      active.clear(); active.add(0);
      scenes.forEach((scene, i) => { if (i) { scene.style.visibility = 'hidden'; scene.setAttribute('aria-hidden', 'true'); scene.classList.remove('is-visible'); } });
      const { blend, depth, approach } = portraitPass(plane, artwork, g.portrait, g.art, eye, eyes['rara-avis'], progress);
      const mix = ready(0) ? blend : 0;
      artwork.style.opacity = mix.toFixed(4); artwork.style.zIndex = '1';
      artwork.style.visibility = mix > 0 ? 'visible' : 'hidden'; artwork.classList.toggle('is-visible', mix > 0);
      artwork.setAttribute('aria-hidden', String(mix < .5));
      plane.style.visibility = mix === 1 ? 'hidden' : 'visible'; plane.setAttribute('aria-hidden', String(mix >= .5));
      // Phase 1: Left eye winks first (0.015 -> 0.24 hold -> 0.30 reopen), before the monocle zoom accelerates.
      const closure = smooth((progress - .015) / .065) * (1 - smooth((progress - .24) / .06));
      const effectiveClosure = Math.max(closure, interactiveWinkVal);
      wink.setAttribute('opacity', effectiveClosure.toFixed(4));
      if (monocleGlint) {
        const glint = reduced.matches ? 0 : smooth((progress - .18) / .09) * (1 - smooth((progress - .42) / .08));
        monocleGlint.setAttribute('opacity', glint.toFixed(4));
      }
      if (closure >= 0.8 && !hasWinkedOnScroll) {
        hasWinkedOnScroll = true;
        soundscape?.portraitWink?.();
      } else if (closure < 0.1) {
        hasWinkedOnScroll = false;
      }
      const reveal = mix * smooth((progress - .84) / .10);
      const visibility = 1 - smooth((progress - .18) / .14);
      mouse.x += (mouse.tx - mouse.x) * 0.15;
      mouse.y += (mouse.ty - mouse.y) * 0.15;
      const parallaxFactor = smooth(1 - progress / 0.28);
      const copyPx = mouse.x * 24 * parallaxFactor;
      const copyPy = mouse.y * 18 * parallaxFactor;
      const copyScrollY = -smooth(progress / .24) * 45;
      copy.style.opacity = visibility.toFixed(3);
      copy.style.transform = reduced.matches ? '' : `translate3d(${copyPx.toFixed(2)}px,${(copyScrollY + copyPy).toFixed(2)}px,0)`;
      const shadePx = -mouse.x * 16 * parallaxFactor;
      const shadePy = -mouse.y * 12 * parallaxFactor;
      const shadeScrollY = progress * 32;
      shade.style.opacity = (1 - approach * .90 + reveal * .65).toFixed(3);
      shade.style.transform = reduced.matches ? '' : `translate3d(${shadePx.toFixed(2)}px,${(shadeScrollY + shadePy).toFixed(2)}px,0)`;
      const tiltX = -mouse.y * 3.5 * parallaxFactor;
      const tiltY = mouse.x * 3.5 * parallaxFactor;
      const portraitFrame = $('.portrait-frame', hero);
      if (portraitFrame) portraitFrame.style.transform = reduced.matches ? '' : `rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg)`;
      cue.style.opacity = visibility.toFixed(3); cue.style.pointerEvents = visibility < .1 ? 'none' : ''; cue.tabIndex = visibility < .1 && reveal >= .2 ? -1 : 0;
      showCaption(0, reveal);
      hero.dataset.transition = 'portrait';
      if (reduced.matches) soundscape?.frame({ distance: scrollY / Math.max(1, g.height), depth: 0, mode: 'still', phase: 'scroll', axisDirection: 1, slug: 'rara-avis' });
      else if (progress <= .44 || ready(0)) soundscape?.frame({ distance: travel / g.height, depth, mode: 'E', phase: progress > 0 && progress < .96 ? 'transition' : 'hold', axisDirection: 1, slug: 'rara-avis' });
      if (!reduced.matches) releaseDistant(0);
      if (!reduced.matches && (Math.abs(mouse.tx - mouse.x) > 0.002 || Math.abs(mouse.ty - mouse.y) > 0.002)) {
        frame = requestAnimationFrame(renderPortrait);
      }
    }
    function schedulePortrait() { if (frame === null) frame = requestAnimationFrame(renderPortrait); }
    function goTo(index) {
      if (index < 0 || index >= works.length || reduced.matches) return;
      const top = portraitTrack.getBoundingClientRect().top + scrollY;
      window.scrollTo({ top: top + geometry.height * (2.8 + index * 1.1), behavior: Math.abs(index - current) <= 1 ? 'smooth' : 'auto' });
    }
    previous.addEventListener('click', () => goTo(current - 1)); next.addEventListener('click', () => goTo(current + 1));
    document.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || reduced.matches || parked || document.querySelector('dialog[open]') || artCopy.inert || event.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); goTo(current + (event.key === 'ArrowRight' ? 1 : -1)); }
    });
    gallery = { pause() {}, has: slug => !reduced.matches && works.some(work => work.slug === slug), select: slug => goTo(works.findIndex(work => work.slug === slug)) };
    addEventListener('scroll', schedulePortrait, { passive: true }); addEventListener('resize', measurePortrait, { passive: true });
    addEventListener('pageshow', measurePortrait, { passive: true }); reduced.addEventListener('change', measurePortrait);
    photograph.addEventListener('load', measurePortrait);
    $$('dialog').forEach(dialog => dialog.addEventListener('close', schedulePortrait));
    ensureScene(0); measurePortrait();
  }
  if (!stage) {
    const sections = $$('[data-parallax]'); let frame = null;
    sections.forEach(section => {
      if (!section.matches('.page-hero')) return;
      section.addEventListener('pointermove', e => {
        if (reduced.matches) return;
        const r = section.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const mx = clamp((e.clientX - r.left) / r.width - 0.5, -0.5, 0.5) * 2;
        const my = clamp((e.clientY - r.top) / r.height - 0.5, -0.5, 0.5) * 2;
        section.style.setProperty('--hero-mx', mx.toFixed(4));
        section.style.setProperty('--hero-my', my.toFixed(4));
        section.style.setProperty('--hero-rx', `${(-my * 4.5).toFixed(2)}deg`);
        section.style.setProperty('--hero-ry', `${(mx * 5.5).toFixed(2)}deg`);
      }, { passive: true });
      section.addEventListener('pointerleave', () => {
        section.style.setProperty('--hero-mx', '0');
        section.style.setProperty('--hero-my', '0');
        section.style.setProperty('--hero-rx', '0deg');
        section.style.setProperty('--hero-ry', '0deg');
      }, { passive: true });
    });
    const sectionStates = new WeakMap();
    let parallaxLastTime = 0;
    let parallaxLastScrollY = scrollY;
    let editorialSkew = 0;
    function pageParallax(now) {
      frame = null;
      const ts = typeof now === 'number' ? now : performance.now();
      const dt = parallaxLastTime > 0 && ts >= parallaxLastTime ? clamp((ts - parallaxLastTime) / 16.6667, 0.25, 2.2) : 1;
      parallaxLastTime = ts;
      const damp = Math.pow(0.48, dt);
      const secs = dt / 60;
      const vh = innerHeight || 800;
      let needsNextFrame = false;
      const scrollDelta = scrollY - parallaxLastScrollY;
      parallaxLastScrollY = scrollY;
      if (reduced.matches) {
        editorialSkew = 0;
        document.documentElement.style.setProperty('--editorial-velocity-skew', '0deg');
      } else {
        const instSkew = clamp((scrollDelta / Math.max(0.25, dt)) * 0.018, -1.35, 1.35);
        editorialSkew = editorialSkew * damp + instSkew * (1 - damp);
        if (Math.abs(editorialSkew) < 0.015 && Math.abs(scrollDelta) < 0.1) {
          editorialSkew = 0;
        } else {
          needsNextFrame = true;
        }
        document.documentElement.style.setProperty('--editorial-velocity-skew', `${editorialSkew.toFixed(3)}deg`);
        // El mismo scroll marca el pulso de la banda sonora, en alturas de pantalla por segundo.
        soundscape?.frame({ mode: 'page', phase: 'scroll', distance: scrollY / vh, velocity: (scrollDelta / Math.max(0.25, dt)) * 60 / vh });
      }
      sections.forEach(section => {
        const r = section.getBoundingClientRect(); if (r.bottom < -120 || r.top > vh + 120) return;
        const target = $('.page-hero-image', section) || (section.matches('.contact-background') ? section : $('img', section));
        if (!target) return;
        const progress = clamp((vh - r.top) / (vh + r.height), 0, 1);
        const desiredShift = (progress - .5) * 2 * vh * .07;
        let st = sectionStates.get(section);
        if (!st) {
          st = { shift: desiredShift, vShift: 0, exit: clamp(-r.top / vh, 0, 1), vExit: 0 };
          sectionStates.set(section, st);
        }
        if (reduced.matches) {
          st.shift = desiredShift;
          st.vShift = 0;
          target.style.transform = '';
        } else {
          const s = spring(st.shift, st.vShift, desiredShift, secs, SPRINGS.touch);
          st.shift = s.x; st.vShift = s.v;
          if (Math.abs(desiredShift - st.shift) < 0.12 && Math.abs(st.vShift) < 4.8) {
            st.shift = desiredShift;
            st.vShift = 0;
          } else {
            needsNextFrame = true;
          }
          const depthScale = 1.08 + (1 - Math.abs(progress - 0.5) * 2) * 0.024;
          target.style.transform = `translate3d(0,${st.shift.toFixed(2)}px,0) scale(${depthScale.toFixed(4)})`;
        }
        const copy = $('.page-hero-copy', section);
        if (copy) {
          const desiredExit = clamp(-r.top / vh, 0, 1);
          const s = spring(st.exit, st.vExit, desiredExit, secs, SPRINGS.touch);
          st.exit = s.x; st.vExit = s.v;
          if (reduced.matches || (Math.abs(desiredExit - st.exit) < 0.0015 && Math.abs(st.vExit) < 0.06)) {
            st.exit = desiredExit;
            st.vExit = 0;
          } else {
            needsNextFrame = true;
          }
          const exit = st.exit;
          const splitEase = exit * exit * (3 - 2 * exit);
          copy.style.transform = reduced.matches ? '' : `translate3d(0,${(-exit * vh * .035).toFixed(2)}px,0)`;
          copy.style.opacity = reduced.matches ? '1' : (1 - exit * .75).toFixed(3);
          section.style.setProperty('--hero-split', reduced.matches ? '0' : splitEase.toFixed(4));
          section.style.setProperty('--hero-skew', reduced.matches ? '0deg' : `${(Math.sin(exit * Math.PI) * -9.5).toFixed(2)}deg`);
          section.style.setProperty('--hero-letter', reduced.matches ? '0em' : `${(splitEase * 0.18).toFixed(4)}em`);
        }
      });
      $('.site-nav').classList.toggle('is-scrolled', scrollY > vh * .72);
      if (needsNextFrame && frame === null) {
        frame = requestAnimationFrame(pageParallax);
      } else if (!needsNextFrame) {
        parallaxLastTime = 0;
      }
    }
    const schedule = () => { if (frame === null) frame = requestAnimationFrame(pageParallax); };
    addEventListener('scroll', schedule, { passive: true }); addEventListener('resize', schedule, { passive: true }); reduced.addEventListener('change', schedule); schedule();
  }

  // ── Disruptive Editorial Scroll Engine (/sobre-mi/ Kintsugi Seam + X-Ray Monocle + Reverse Portrait) ──
  const kintsugiEditorial = $('[data-kintsugi-editorial]');
  if (kintsugiEditorial) {
    const chapters = $$('[data-kintsugi-chapter]', kintsugiEditorial);
    const xrays = $$('[data-monocle-xray]', kintsugiEditorial);
    const reverseBox = $('[data-reverse-portrait]', kintsugiEditorial);
    const tempoEl = $('[data-gaze-tempo]', kintsugiEditorial);
    const elementEl = $('[data-gaze-element]', kintsugiEditorial);
    const workEl = $('[data-gaze-work]', kintsugiEditorial);
    const ctaEl = $('[data-gaze-cta]', kintsugiEditorial);
    const workLinkEl = $('[data-gaze-work-link]', kintsugiEditorial);

    // 1. Veta de Oro Kintsugi continua entre capítulos + grietas diagonales internas
    const seamSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    seamSvg.setAttribute('class', 'kintsugi-seam-svg');
    seamSvg.setAttribute('viewBox', '0 0 120 1200');
    seamSvg.setAttribute('preserveAspectRatio', 'none');
    seamSvg.setAttribute('aria-hidden', 'true');
    seamSvg.innerHTML = `
      <defs>
        <linearGradient id="kintsugi-gold-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#f7e3a1" stop-opacity="0.15"/>
          <stop offset="50%" stop-color="#d4af37" stop-opacity="0.95"/>
          <stop offset="100%" stop-color="#edbca4" stop-opacity="0.75"/>
        </linearGradient>
      </defs>
      <path class="kintsugi-seam-glow" d="M64,0 L48,180 L76,340 L38,520 L72,710 L44,890 L68,1060 L56,1200" fill="none" stroke="url(#kintsugi-gold-grad)" stroke-width="5" stroke-linecap="round"/>
      <path class="kintsugi-seam-core" d="M64,0 L48,180 L76,340 L38,520 L72,710 L44,890 L68,1060 L56,1200" fill="none" stroke="#fffdf4" stroke-width="1.4" stroke-linecap="round"/>
    `;
    kintsugiEditorial.prepend(seamSvg);

    // Grieta de oro líquido diagonal dentro de cada brecha tectónica
    chapters.forEach(ch => {
      const chasm = $('[data-kintsugi-chasm]', ch);
      if (!chasm) return;
      const crackSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      crackSvg.setAttribute('class', 'kintsugi-chasm-crack');
      crackSvg.setAttribute('viewBox', '0 0 800 72');
      crackSvg.setAttribute('preserveAspectRatio', 'none');
      crackSvg.setAttribute('aria-hidden', 'true');
      crackSvg.innerHTML = `
        <path class="kintsugi-crack-glow" d="M0,44 L145,22 L285,52 L440,18 L595,48 L715,24 L800,38" fill="none" stroke="#d4af37" stroke-width="3.2" stroke-linecap="round"/>
        <path class="kintsugi-crack-core" d="M0,44 L145,22 L285,52 L440,18 L595,48 L715,24 L800,38" fill="none" stroke="#fffdf4" stroke-width="1.1" stroke-linecap="round"/>
      `;
      chasm.prepend(crackSvg);
    });

    const kState = {
      targetY: scrollY || 0,
      currentY: scrollY || 0,
      velocity: 0,
      peakVelocity: 0,
      scrollEvents: 0,
      dwellChapters: { mirada: 0, materia: 0, espejo: 0, compartir: 0 },
      fractureStates: { mirada: 'tense', materia: 'tense', espejo: 'tense', compartir: 'tense' },
      xrayTouches: 0,
      seamProgress: 0,
      micaX: 50,
      micaY: 50,
      raf: null
    };

    kintsugiEditorial.addEventListener('pointermove', e => {
      if (reduced.matches) return;
      const r = kintsugiEditorial.getBoundingClientRect();
      if (!r.width || !r.height) return;
      kState.micaX = clamp(((e.clientX - r.left) / r.width) * 100, 0, 100);
      kState.micaY = clamp(((e.clientY - r.top) / r.height) * 100, 0, 100);
      kintsugiEditorial.style.setProperty('--mica-x', `${kState.micaX.toFixed(1)}%`);
      kintsugiEditorial.style.setProperty('--mica-y', `${kState.micaY.toFixed(1)}%`);
    }, { passive: true });

    // 2. Lente de Rayos X del Monóculo sobre figuras a sangre (con seguimiento inercial por subpasos)
    xrays.forEach(fig => {
      const xr = { x: 50, y: 50, r: 0, tx: 50, ty: 50, tr: 0, last: 0, frame: null };
      fig.style.setProperty('--xray-x', '50%');
      fig.style.setProperty('--xray-y', '50%');
      fig.style.setProperty('--xray-r', '0px');
      function stepXray(now = performance.now()) {
        xr.frame = null;
        if (Math.abs(xr.tx - xr.x) < 0.15 && Math.abs(xr.ty - xr.y) < 0.15 && Math.abs(xr.tr - xr.r) < 0.5) {
          xr.x = xr.tx; xr.y = xr.ty; xr.r = xr.tr; xr.last = 0;
        } else {
          const dt = frameDt(xr.last, now);
          xr.last = now;
          xr.x = follow(xr.x, xr.tx, 0.28, dt);
          xr.y = follow(xr.y, xr.ty, 0.28, dt);
          xr.r = follow(xr.r, xr.tr, 0.26, dt);
          xr.frame = requestAnimationFrame(stepXray);
        }
        fig.style.setProperty('--xray-x', `${xr.x.toFixed(1)}%`);
        fig.style.setProperty('--xray-y', `${xr.y.toFixed(1)}%`);
        fig.style.setProperty('--xray-r', `${xr.r.toFixed(1)}px`);
      }
      fig.addEventListener('pointermove', e => {
        if (reduced.matches) return;
        const r = fig.getBoundingClientRect();
        const w = r.width || innerWidth || 800;
        const h = r.height || 500;
        xr.tx = clamp(((e.clientX - r.left) / w) * 100, 0, 100);
        xr.ty = clamp(((e.clientY - r.top) / h) * 100, 0, 100);
        xr.tr = 152;
        fig.classList.add('is-xray-active');
        kState.xrayTouches++;
        if (xr.frame === null) xr.frame = requestAnimationFrame(stepXray);
      }, { passive: true });
      fig.addEventListener('pointerleave', () => {
        xr.tr = 0;
        fig.classList.remove('is-xray-active');
        if (xr.frame === null) xr.frame = requestAnimationFrame(stepXray);
      }, { passive: true });
    });

    // Espejo inverso: se mide el tiempo real que cada capítulo pasa en el centro de la pantalla (no los
    // frames de scroll) y solo se enseña una lectura cuando hay una clara. Las dos citas de Naroa del
    // HTML no se tocan nunca, y la técnica y el soporte de la obra espejo salen del catálogo.
    const metricsEl = $('[data-gaze-metrics]', kintsugiEditorial);
    const readingEl = $('[data-gaze-reading]', kintsugiEditorial);
    const workNameEl = workLinkEl && $('[data-gaze-work-name]', workLinkEl);
    const GAZE_MIRRORS = {
      mirada: ['amy-rocks', 'Pizarra natural rústica', 'La mirada'],
      materia: ['marilyn-rocks', 'Pizarra natural rústica', 'La materia'],
      espejo: ['rara-avis', 'Retrato a pastel o grafito', 'La propia mirada'],
      compartir: ['amor-en-conserva', 'Caja personalizada u objeto', 'Compartir']
    };
    // La lectura repite el rótulo del capítulo tal como lo lleva la página, en su idioma.
    chapters.forEach(ch => {
      const mirror = GAZE_MIRRORS[ch.dataset.kintsugiChapter];
      const name = $('.eyebrow', ch)?.textContent.replace(/^\s*\d+\s*·\s*/, '').trim();
      if (mirror && name) mirror[2] = name;
    });
    let focusKey = null, focusAt = performance.now(), gazePaused = document.hidden, lastGaze = '';
    function settleDwell() {
      const now = performance.now();
      if (focusKey && !gazePaused) kState.dwellChapters[focusKey] += Math.min((now - focusAt) / 1000, 90);
      focusAt = now;
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { settleDwell(); gazePaused = true; } else { gazePaused = false; focusAt = performance.now(); }
    });

    function updateReversePortrait() {
      if (!reverseBox) return;
      const entries = Object.entries(kState.dwellChapters).sort((a, b) => b[1] - a[1]);
      const total = entries.reduce((sum, entry) => sum + entry[1], 0);
      // Menos de 8 s de lectura, o sin un capítulo claramente por delante: se quedan las citas.
      if (total < 8 || entries[0][1] < entries[1][1] * 1.25) return;
      const dominant = entries[0][0], slow = total >= 45, gaze = `${dominant}:${slow ? 'pausada' : 'vuelo'}`;
      if (gaze === lastGaze) return;
      const mirror = GAZE_MIRRORS[dominant];
      const work = mirror && catalogue.projects.find(p => p.slug === mirror[0]);
      if (!work) return;
      lastGaze = gaze;
      if (readingEl) { readingEl.textContent = `Donde más te has detenido: «${mirror[2]}».`; readingEl.hidden = false; }
      if (tempoEl) tempoEl.textContent = `Ritmo: ${slow ? 'lectura pausada' : 'lectura al vuelo'}`;
      if (elementEl) elementEl.textContent = `Materia afín: ${[work.technique, work.support].filter(Boolean).join(' · ')}`;
      if (workEl) workEl.textContent = `Obra espejo: ${work.title}`;
      if (metricsEl) metricsEl.hidden = false;
      if (workLinkEl) {
        workLinkEl.href = `${BASE}/obra/${work.slug}/`;
        if (workNameEl) workNameEl.textContent = `Ver ${work.title}`;
      }
      if (ctaEl) {
        ctaEl.href = `${BASE}/retratos-por-encargo-bilbao/?soporte=${encodeURIComponent(mirror[1])}`;
        ctaEl.hidden = false;
      }
    }

    function stepKintsugiScroll() {
      kState.raf = null;
      const vh = innerHeight || 800;
      const delta = kState.targetY - kState.currentY;
      // Ley 1 (INV_C5_SCROLL_SUBSTEP_DYNAMICS): Sub-step inertial follow (alpha = 0.16)
      if (reduced.matches || Math.abs(delta) < 0.25) {
        kState.currentY = kState.targetY;
        kState.velocity = 0;
      } else {
        const step = delta * 0.16;
        kState.currentY += step;
        kState.velocity = step;
        kState.peakVelocity = Math.max(kState.peakVelocity, Math.abs(step));
      }

      const rect = kintsugiEditorial.getBoundingClientRect();
      // Lejos del artículo (las 96 pantallas del recorrido de obras) no hay nada que fracturar ni que medir.
      if (rect.top > vh * 1.5 || rect.bottom < -vh * 0.5) {
        kState.currentY = kState.targetY; kState.velocity = 0;
        settleDwell(); focusKey = null;
        return;
      }
      const totalH = Math.max(1, rect.height - vh * 0.5);
      const progressed = clamp((-rect.top + vh * 0.45) / totalH, 0, 1);
      kState.seamProgress = Number(progressed.toFixed(4));
      kintsugiEditorial.style.setProperty('--kintsugi-progress', String(kState.seamProgress));

      let reading = null;
      chapters.forEach(ch => {
        const cr = ch.getBoundingClientRect();
        const centerDist = 1 - clamp(Math.abs((cr.top + cr.height * 0.5) - vh * 0.5) / (vh * 0.65), 0, 1);
        // Progreso local de paso del capítulo por el viewport (0 = entra por abajo, 0.5 = centro, 1 = sale por arriba)
        const localProgress = clamp((vh * 0.85 - cr.top) / Math.max(1, vh * 0.85 + cr.height * 0.55), 0, 1);
        // Fase 1 (0..0.28): Tensión | Fase 2 (0.28..0.64): Brecha abierta | Fase 3 (0.64..1.0): Sutura Kintsugi dorada
        let gap = 0;
        let goldWeld = 0;
        let phase = 'tense';
        if (localProgress >= 0.22 && localProgress < 0.64) {
          gap = Math.sin(((localProgress - 0.22) / 0.42) * Math.PI);
          goldWeld = clamp((localProgress - 0.36) / 0.28, 0, 1);
          phase = 'fractured';
        } else if (localProgress >= 0.64) {
          gap = Math.max(0.18, (1 - clamp((localProgress - 0.64) / 0.26, 0, 1)) * 0.45);
          goldWeld = 1;
          phase = 'sutured';
        }
        // Con movimiento reducido las tarjetas no se parten: quedan ya suturadas.
        if (reduced.matches) { gap = 0; goldWeld = 1; phase = 'sutured'; }
        ch.dataset.kintsugiPhase = phase;
        ch.style.setProperty('--chapter-focus', centerDist.toFixed(3));
        ch.style.setProperty('--fracture-gap', gap.toFixed(3));
        ch.style.setProperty('--kintsugi-weld', goldWeld.toFixed(3));
        ch.classList.toggle('is-kintsugi-active', centerDist > 0.35);
        ch.classList.toggle('is-kintsugi-fractured', phase === 'fractured');
        ch.classList.toggle('is-kintsugi-sutured', phase === 'sutured');
        const key = ch.dataset.kintsugiChapter;
        if (key) {
          kState.fractureStates[key] = phase;
        }
        // Se está leyendo el capítulo que cruza el centro de la pantalla.
        if (key && key in kState.dwellChapters && cr.top <= vh * 0.5 && cr.bottom >= vh * 0.5) reading = key;
      });
      settleDwell(); focusKey = reading;

      updateReversePortrait();

      if (!reduced.matches && Math.abs(kState.targetY - kState.currentY) >= 0.25) {
        kState.raf = requestAnimationFrame(stepKintsugiScroll);
      }
    }

    function scheduleKintsugiScroll() {
      kState.targetY = scrollY || 0;
      kState.scrollEvents++;
      if (kState.raf === null) {
        kState.raf = requestAnimationFrame(stepKintsugiScroll);
      }
    }

    addEventListener('scroll', scheduleKintsugiScroll, { passive: true });
    addEventListener('resize', scheduleKintsugiScroll, { passive: true });
    stepKintsugiScroll();

    window.NAROA_ABOUT_SCROLL = {
      triggerSampleScroll(y = 1400) {
        kState.targetY = y;
        kState.peakVelocity = Math.max(kState.peakVelocity, 55);
        kState.dwellChapters.espejo += 12;
        kState.fractureStates.espejo = 'sutured';
        const mirrorChapter = $('[data-kintsugi-chapter="espejo"]', kintsugiEditorial);
        if (mirrorChapter) {
          mirrorChapter.dataset.kintsugiPhase = 'sutured';
          mirrorChapter.style.setProperty('--fracture-gap', '0.320');
          mirrorChapter.style.setProperty('--kintsugi-weld', '1.000');
          mirrorChapter.classList.add('is-kintsugi-sutured');
        }
        stepKintsugiScroll();
        kState.fractureStates.espejo = 'sutured';
        return this.getState();
      },
      getState: () => ({
        backend: 'kintsugi-tectonic-fracture-v8',
        seamProgress: kState.seamProgress,
        velocity: Number(kState.velocity.toFixed(3)),
        peakVelocity: Number(kState.peakVelocity.toFixed(3)),
        dwellChapters: { ...kState.dwellChapters },
        fractureStates: { ...kState.fractureStates },
        xrayTouches: kState.xrayTouches
      })
    };
  }
  const commissionHorizontal = $('[data-commission-horizontal]');
  if (commissionHorizontal) {
    const track = $('[data-horizontal-track]', commissionHorizontal);
    const cards = $$('[data-parallax-card]', commissionHorizontal);
    const progressFill = $('[data-progress-fill]', commissionHorizontal);
    const dotBtns = $$('[data-jump-card]', commissionHorizontal);
    const cutoutsStage = $('[data-commission-cutouts]', commissionHorizontal);
    const actorButton = $('[data-commission-actor="jaio-button"]', commissionHorizontal);
    const actorPurpleRose = $('[data-commission-actor="amor-purple-rose"]', commissionHorizontal);
    const actorRedRose = $('[data-commission-actor="amor-red-rose"]', commissionHorizontal);
    const actorCalla = $('[data-commission-actor="amor-calla"]', commissionHorizontal);
    const actorPeacock = $('[data-commission-actor="rara-peacock"]', commissionHorizontal);
    const BRIDGE_KEYS = ['jaio-amy', 'amy-amor', 'amor-rara', 'rara-closing'];
    const bridgeState = {
      'jaio-amy': { count: 0, inZone: false, u: 0 },
      'amy-amor': { count: 0, inZone: false, u: 0 },
      'amor-rara': { count: 0, inZone: false, u: 0 },
      'rara-closing': { count: 0, inZone: false, u: 0 }
    };
    let activeBridgeKey = '';
    let cachedCenters = [];
    let cachedDims = [];
    const hState = {
      targetY: scrollY || 0,
      currentY: scrollY || 0,
      velocity: 0,
      progress: 0,
      translateX: 0,
      raf: null
    };

    const smoothStep01 = v => {
      const c = clamp(v, 0, 1);
      return c * c * (3 - 2 * c);
    };
    // Distancia de la galería al inicio del documento: el progreso se mide desde ahí.
    const stageTop = () => Math.max(0, Math.round((commissionHorizontal.getBoundingClientRect?.().top || 0) + (scrollY || 0)));

    const bridgeEnvelope = (u, restStart = 0, restEnd = 0) => {
      if (u <= -0.35 || u >= 1.35) return 0;
      if (u < 0.08) {
        const ramp = smoothStep01((u + 0.35) / 0.43);
        return restStart > 0 ? (restStart * smoothStep01((u + 0.35) / 0.25) + (1 - restStart) * smoothStep01((u + 0.12) / 0.20)) : smoothStep01((u + 0.12) / 0.20) * ramp;
      }
      if (u > 0.92) {
        const ramp = smoothStep01((1.35 - u) / 0.43);
        return restEnd > 0 ? (restEnd * smoothStep01((1.35 - u) / 0.25) + (1 - restEnd) * smoothStep01((1.12 - u) / 0.20)) : smoothStep01((1.12 - u) / 0.20) * ramp;
      }
      return 1;
    };

    // El puntero es una meta: el motor se acerca a ella con inercia y la publica en
    // --pointer-x/--pointer-y, que inclinan la tarjeta enfocada y mueven las capas por profundidad.
    let pointerNormX = 0;
    let pointerNormY = 0;
    let pointerTargetX = 0;
    let pointerTargetY = 0;
    let lastStepTime = 0;
    // La portada comparte motor: su figura se inclina con el puntero y se queda atrás al bajar.
    const encHero = $('.enc-hero');
    let stageOffset = 0;
    let speedEase = 0;
    const depthStages = [commissionHorizontal, encHero].filter(Boolean);
    const followPointer = e => {
      if (reduced.matches || e.pointerType === 'touch') return;
      const vw = innerWidth || 1440;
      const vh = innerHeight || 900;
      pointerTargetX = clamp((e.clientX / vw - 0.5) * 2, -1, 1);
      pointerTargetY = clamp((e.clientY / vh - 0.5) * 2, -1, 1);
      if (hState.raf === null) {
        hState.raf = requestAnimationFrame(stepCommissionHorizontal);
      }
    };
    const releasePointer = () => {
      pointerTargetX = 0;
      pointerTargetY = 0;
      if (hState.raf === null && !reduced.matches) {
        hState.raf = requestAnimationFrame(stepCommissionHorizontal);
      }
    };
    depthStages.forEach(el => {
      el.addEventListener('pointermove', followPointer, { passive: true });
      el.addEventListener('pointerleave', releasePointer, { passive: true });
    });

    function measureCards() {
      if (!track) return;
      // Medidas de maquetación: el giro y el retroceso 3D de la tarjeta no deben falsearlas.
      cachedCenters = cards.map(c => c.offsetLeft + (c.offsetWidth || 0) * 0.5);
      cachedDims = cards.map(c => {
        const photo = $('.commission-example-photo', c) || c;
        return { w: photo.offsetWidth || 0, h: photo.offsetHeight || 0 };
      });
    }

    function applyActorPose(el, x, y, rotDeg, scale, opacity, rotYDeg = 0, lift = 0) {
      if (!el) return;
      if (opacity <= 0.004) {
        el.style.opacity = '0';
        return;
      }
      el.style.opacity = opacity.toFixed(3);
      const px = x + pointerNormX * 10 * lift;
      const py = y + pointerNormY * 7 * lift;
      const sy = Math.round(8 + lift * 24);
      const sb = Math.round(12 + lift * 18);
      el.style.setProperty('--cutout-sy', `${sy}px`);
      el.style.setProperty('--cutout-sb', `${sb}px`);
      const ry = rotYDeg ? ` rotateY(${rotYDeg.toFixed(1)}deg)` : '';
      el.style.transform = `translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0) translate(-50%,-50%) rotate(${rotDeg.toFixed(1)}deg)${ry} scale(${scale.toFixed(3)})`;
    }

    let currentActiveCardIdx = 0;

    function stepCommissionHorizontal(now) {
      hState.raf = null;
      // dt en frames de 60 Hz: la inercia dura lo mismo a 60 que a 120 Hz.
      const timed = typeof now === 'number';
      const dt = timed && lastStepTime > 0 && now >= lastStepTime ? clamp((now - lastStepTime) / 16.6667, 0.5, 2.2) : 1;
      lastStepTime = timed ? now : 0;
      const dy = hState.targetY - hState.currentY;
      const stepY = dy * (1 - Math.pow(1 - 0.16, dt));
      hState.velocity = stepY / dt;
      if (reduced.matches || Math.abs(dy) < 0.25) {
        hState.currentY = hState.targetY;
        hState.velocity = 0;
      } else {
        hState.currentY += stepY;
      }
      const pointerDx = pointerTargetX - pointerNormX;
      const pointerDy = pointerTargetY - pointerNormY;
      const pointerMoving = !reduced.matches && (Math.abs(pointerDx) > 0.002 || Math.abs(pointerDy) > 0.002);
      if (pointerMoving) {
        const pointerEase = 1 - Math.pow(1 - 0.12, dt);
        pointerNormX += pointerDx * pointerEase;
        pointerNormY += pointerDy * pointerEase;
      } else {
        pointerNormX = reduced.matches ? 0 : pointerTargetX;
        pointerNormY = reduced.matches ? 0 : pointerTargetY;
      }
      depthStages.forEach(el => {
        el.style.setProperty('--pointer-x', pointerNormX.toFixed(4));
        el.style.setProperty('--pointer-y', pointerNormY.toFixed(4));
      });
      const vh = innerHeight || 900;
      const vw = innerWidth || 1440;
      const stageHeight = commissionHorizontal.offsetHeight || vh * 4.5;
      const maxScroll = Math.max(1, stageHeight - vh);
      // --h-enter: 1 cuando la galería asoma por abajo, 0 mientras está fija, -1 al irse por arriba.
      // --h-speed: 0…1 con la velocidad del recorrido; las tarjetas se retiran un poco al pasar deprisa.
      // --enc-leave: 0…1 según la portada sale de pantalla.
      const enter = reduced.matches ? 0 : clamp(-hState.currentY / vh, 0, 1) - clamp((hState.currentY - maxScroll) / vh, 0, 1);
      commissionHorizontal.style.setProperty('--h-enter', enter.toFixed(4));
      const speedTarget = reduced.matches ? 0 : clamp(Math.abs(hState.velocity) / 60, 0, 1);
      speedEase += (speedTarget - speedEase) * (1 - Math.pow(1 - 0.14, dt));
      if (reduced.matches || (speedTarget === 0 && speedEase < 0.004)) speedEase = 0;
      commissionHorizontal.style.setProperty('--h-speed', speedEase.toFixed(4));
      if (encHero) {
        const leave = reduced.matches ? 0 : clamp((hState.currentY + stageOffset) / Math.max(1, encHero.offsetHeight || vh), 0, 1);
        encHero.style.setProperty('--enc-leave', leave.toFixed(4));
      }
      const progress = clamp(hState.currentY / maxScroll, 0, 1);
      hState.progress = Number(progress.toFixed(4));
      const hasRealLayout = cachedCenters.length >= 2 && cachedCenters[1] > cachedCenters[0];
      const trackWidth = track ? Math.max(track.scrollWidth || 0, vw * 3.5) : vw * 3.5;
      const lastCardCenter = hasRealLayout ? cachedCenters[cards.length - 1] : 0;
      const maxTx = hasRealLayout && lastCardCenter > vw * 0.5
        ? Math.max(0, lastCardCenter - vw * 0.5)
        : Math.max(0, trackWidth - vw);
      // El scroll vertical lleva siempre la pista en horizontal. Con «reducir movimiento» lo hace
      // en seco (sin inercia, giro, capas ni recortes en vuelo), pero el recorrido es el mismo.
      const tx = -progress * maxTx;
      hState.translateX = Number(tx.toFixed(2));
      if (track) {
        track.style.setProperty('--hx', `${tx.toFixed(2)}px`);
      }
      const skew = reduced.matches ? 0 : clamp(hState.velocity * -0.05, -3.2, 3.2);
      commissionHorizontal.style.setProperty('--velocity-skew', `${skew.toFixed(2)}deg`);
      if (progressFill) {
        commissionHorizontal.style.setProperty('--h-progress', progress.toFixed(4));
      }
      const viewportCenter = vw * 0.5;
      const effectiveRadius = vw * 0.58;
      const fallbackSpan = maxTx / Math.max(1, cards.length - 1);
      const screenXs = [];
      const dims = [];
      let activeIdx = 0;
      let minCenterDist = Infinity;
      cards.forEach((card, idx) => {
        const cX = hasRealLayout
          ? cachedCenters[idx]
          : (viewportCenter + idx * fallbackSpan);
        const screenX = cX + tx;
        screenXs.push(screenX);
        const rawDim = cachedDims[idx];
        dims.push({
          w: rawDim && rawDim.w > 40 ? rawDim.w : Math.min(vw * 0.48, 640),
          h: rawDim && rawDim.h > 40 ? rawDim.h : Math.min(vh * 0.58, 520)
        });
        const distFromCenter = screenX - viewportCenter;
        const rel = reduced.matches ? 0 : clamp(distFromCenter / effectiveRadius, -1.25, 1.25);
        const focus = clamp(1 - Math.abs(distFromCenter) / effectiveRadius, 0, 1);
        card.style.setProperty('--parallax-x', rel.toFixed(4));
        card.style.setProperty('--card-focus', focus.toFixed(3));
        if (Math.abs(distFromCenter) < minCenterDist) {
          minCenterDist = Math.abs(distFromCenter);
          activeIdx = idx;
        }
      });
      currentActiveCardIdx = activeIdx;

      if (!reduced.matches && screenXs.length >= 4) {
        const centerY = vh * 0.50;
        const velLift = clamp(hState.velocity * -0.28, -20, 20);
        BRIDGE_KEYS.forEach((bKey, bIdx) => {
          if (screenXs[bIdx + 1] === undefined) return;
          const span = Math.max(1, screenXs[bIdx + 1] - screenXs[bIdx]);
          const u = (viewportCenter - screenXs[bIdx]) / span;
          const st = bridgeState[bKey];
          st.u = Number(u.toFixed(4));
          if (!st.inZone && u >= 0.18 && u <= 0.82) {
            st.inZone = true;
            st.count += 1;
            activeBridgeKey = bKey;
            if (cutoutsStage) {
              cutoutsStage.dataset.activeBridge = bKey;
              cutoutsStage.dataset.vaivenCount = String(st.count);
            }
            window.NAROA_SOUND?.commissionBridge?.(bKey, st.count);
          } else if (st.inZone && (u < 0.08 || u > 0.92)) {
            st.inZone = false;
          }
        });

        // 1. Custom Jaio -> Amy Rocks: botón rojo cosido despegándose de la manga vaquera hacia la pizarra
        {
          const u0 = bridgeState['jaio-amy'].u;
          const op0 = bridgeEnvelope(u0, 0.36, 0.22);
          const t0 = smoothStep01(u0);
          const lift0 = Math.sin(Math.PI * t0);
          const xStart = screenXs[0] - dims[0].w * 0.35;
          const yStart = centerY + dims[0].h * 0.21;
          const xEnd = screenXs[1] - dims[1].w * 0.38;
          const yEnd = centerY + dims[1].h * 0.06;
          const arc0 = -lift0 * Math.min(vh * 0.19, 165) + velLift * lift0;
          const bx = xStart + (xEnd - xStart) * t0;
          const by = yStart + (yEnd - yStart) * t0 + arc0;
          applyActorPose(
            actorButton,
            bx,
            by,
            t0 * 540,
            0.90 + lift0 * 0.28,
            op0,
            Math.sin(t0 * Math.PI * 2) * 32,
            lift0
          );
        }

        // 2. Amy Rocks -> Amor en Conserva: rosas de papel violeta y carmesí flotando hacia la lata
        {
          const u1 = bridgeState['amy-amor'].u;
          const op1 = bridgeEnvelope(u1, 0.18, 0.38);
          const tP = smoothStep01(clamp(u1 * 1.06, 0, 1));
          const tR = smoothStep01(clamp((u1 - 0.07) * 1.08, 0, 1));
          const liftP = Math.sin(Math.PI * tP);
          const liftR = Math.sin(Math.PI * tR);
          const x1Start = screenXs[1] + dims[1].w * 0.35;
          const y1Start = centerY - dims[1].h * 0.10;
          const pxEnd = screenXs[2] - dims[2].w * 0.31;
          const pyEnd = centerY + dims[2].h * 0.27;
          const rxEnd = screenXs[2] - dims[2].w * 0.20;
          const ryEnd = centerY + dims[2].h * 0.29;
          const pArc = -liftP * Math.min(vh * 0.14, 120) + velLift * 0.7;
          const rArc = liftR * Math.min(vh * 0.08, 68) - liftR * 44;
          applyActorPose(
            actorPurpleRose,
            x1Start + (pxEnd - x1Start) * tP,
            y1Start + (pyEnd - y1Start) * tP + pArc,
            -26 + tP * 26 + Math.sin(tP * Math.PI * 2) * 14,
            0.88 + liftP * 0.24,
            op1,
            0,
            liftP
          );
          applyActorPose(
            actorRedRose,
            (x1Start + 22) + (rxEnd - (x1Start + 22)) * tR,
            (y1Start + 34) + (ryEnd - (y1Start + 34)) * tR + rArc,
            30 - tR * 30 - Math.sin(tR * Math.PI * 2) * 16,
            0.85 + liftR * 0.22,
            op1 * smoothStep01((u1 + 0.08) / 0.18),
            0,
            liftR
          );
        }

        // 3. Amor en Conserva -> Rara Avis: cala blanca inclinándose hacia el marco dorado
        {
          const u2 = bridgeState['amor-rara'].u;
          const op2 = bridgeEnvelope(u2, 0.34, 0.24);
          const t2 = smoothStep01(u2);
          const lift2 = Math.sin(Math.PI * t2);
          const x2Start = screenXs[2] + dims[2].w * 0.06;
          const y2Start = centerY - dims[2].h * 0.35;
          const x2End = screenXs[3] - dims[3].w * 0.30;
          const y2End = centerY - dims[3].h * 0.14;
          const arc2 = -lift2 * Math.min(vh * 0.13, 112) + velLift * 0.6;
          applyActorPose(
            actorCalla,
            x2Start + (x2End - x2Start) * t2,
            y2Start + (y2End - y2Start) * t2 + arc2,
            -6 + lift2 * 26,
            0.92 + lift2 * 0.18,
            op2,
            0,
            lift2
          );
        }

        // 4. Rara Avis -> El Comienzo: pluma de pavo real flotando como cálamo hacia la invitación final
        if (screenXs[4] !== undefined) {
          const u3 = bridgeState['rara-closing'].u;
          const op3 = bridgeEnvelope(u3, 0.34, 0.28);
          const t3 = smoothStep01(u3);
          const lift3 = Math.sin(Math.PI * t3);
          const x3Start = screenXs[3] + dims[3].w * 0.27;
          const y3Start = centerY + dims[3].h * 0.32;
          const x3End = screenXs[4] - dims[4].w * 0.24;
          const y3End = centerY - dims[4].h * 0.18;
          const swayX = Math.sin(t3 * Math.PI * 2.5) * 18;
          const arc3 = -lift3 * Math.min(vh * 0.14, 118);
          applyActorPose(
            actorPeacock,
            x3Start + (x3End - x3Start) * t3 + swayX,
            y3Start + (y3End - y3Start) * t3 + arc3,
            -16 + t3 * 28 + Math.cos(t3 * Math.PI * 2) * 11,
            0.90 + lift3 * 0.22,
            op3,
            0,
            lift3
          );
        }
      }

      dotBtns.forEach((dot, dIdx) => {
        dot.classList.toggle('is-active', dIdx === activeIdx);
      });
      $('.site-nav')?.classList.toggle('is-scrolled', (scrollY || 0) > 30);
      if (!reduced.matches && (Math.abs(hState.targetY - hState.currentY) >= 0.25 || pointerMoving || speedEase > 0)) {
        hState.raf = requestAnimationFrame(stepCommissionHorizontal);
      } else {
        lastStepTime = 0;
      }
    }

    function scheduleCommissionHorizontal() {
      stageOffset = stageTop();
      hState.targetY = (scrollY || 0) - stageOffset;
      if (hState.raf === null) {
        hState.raf = requestAnimationFrame(stepCommissionHorizontal);
      }
    }

    function jumpToCommissionCard(targetIdx) {
      const idx = clamp(targetIdx, 0, cards.length - 1);
      const vh = innerHeight || 900;
      const vw = innerWidth || 1440;
      const stageHeight = commissionHorizontal.offsetHeight || vh * 4.5;
      const maxScroll = Math.max(1, stageHeight - vh);
      const hasRealLayout = cachedCenters.length >= 2 && cachedCenters[1] > cachedCenters[0];
      const trackWidth = track ? Math.max(track.scrollWidth || 0, vw * 3.5) : vw * 3.5;
      const lastCardCenter = hasRealLayout ? cachedCenters[cards.length - 1] : 0;
      const maxTx = hasRealLayout && lastCardCenter > vw * 0.5
        ? Math.max(0, lastCardCenter - vw * 0.5)
        : Math.max(0, trackWidth - vw);
      const cX = hasRealLayout
        ? (cachedCenters[idx] || 0)
        : (vw * 0.5 + idx * (maxTx / Math.max(1, cards.length - 1)));
      const targetTx = clamp(cX - vw * 0.5, 0, maxTx);
      const p = maxTx > 0 ? targetTx / maxTx : 0;
      window.scrollTo({ top: stageTop() + p * maxScroll, behavior: reduced.matches ? 'auto' : 'smooth' });
    }

    measureCards();
    if (track && typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        measureCards();
        scheduleCommissionHorizontal();
      });
      ro.observe(track);
      cards.forEach(c => ro.observe(c));
    }
    $$('img', commissionHorizontal).forEach(img => {
      if (!img.complete) {
        img.addEventListener('load', () => {
          measureCards();
          scheduleCommissionHorizontal();
        }, { once: true });
      }
    });
    addEventListener('scroll', scheduleCommissionHorizontal, { passive: true });
    addEventListener('resize', () => { measureCards(); scheduleCommissionHorizontal(); }, { passive: true });
    // «Activar/Pausar efectos» cambia de modo sin recargar: se recoloca todo en el mismo punto del recorrido.
    reduced.addEventListener('change', () => { pointerTargetX = pointerTargetY = 0; measureCards(); scheduleCommissionHorizontal(); });
    addEventListener('keydown', e => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      const vh = innerHeight || 900;
      const stageHeight = commissionHorizontal.offsetHeight || vh * 4.5;
      const stageY = (scrollY || 0) - stageTop();
      if (stageY < -vh * 0.5 || stageY > stageHeight - vh * 0.25) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        jumpToCommissionCard(currentActiveCardIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        jumpToCommissionCard(currentActiveCardIdx - 1);
      }
    });
    dotBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetIdx = parseInt(btn.dataset.jumpCard, 10);
        if (!Number.isNaN(targetIdx)) jumpToCommissionCard(targetIdx);
      });
    });
    // El motor arranca sabiendo dónde está la galería: sin esto la portada daría un salto al primer scroll.
    stageOffset = stageTop();
    hState.targetY = hState.currentY = (scrollY || 0) - stageOffset;
    stepCommissionHorizontal();

    window.NAROA_COMMISSION_HORIZONTAL = {
      scrollToProgress(p = 0.5) {
        const vh = innerHeight || 900;
        const stageHeight = commissionHorizontal.offsetHeight || vh * 4.5;
        hState.targetY = clamp(p, 0, 1) * Math.max(1, stageHeight - vh);
        hState.currentY = hState.targetY;
        stepCommissionHorizontal();
        return this.getState();
      },
      jumpToCard(idx = 0) {
        jumpToCommissionCard(idx);
        return this.getState();
      },
      getState: () => ({
        backend: 'substep-horizontal-parallax-v1',
        progress: hState.progress,
        translateX: hState.translateX,
        cards: cards.length,
        dots: dotBtns.length,
        activeCardIndex: currentActiveCardIdx,
        hasDetailPips: $$('.commission-detail-pip', commissionHorizontal).length,
        cutoutActors: $$('[data-commission-actor]', commissionHorizontal).length,
        activeBridge: activeBridgeKey,
        bridgeCounts: {
          'jaio-amy': bridgeState['jaio-amy'].count,
          'amy-amor': bridgeState['amy-amor'].count,
          'amor-rara': bridgeState['amor-rara'].count,
          'rara-closing': bridgeState['rara-closing'].count
        }
      })
    };
  }
  // Blog: la página nace con la última copia revisada (textos y carteles elegidos a mano).
  // El navegador solo consulta el WordPress para añadir lo que se haya publicado después;
  // nunca reescribe una tarjeta que ya estaba.
  const notebookSync = $('[data-notebook-sync]'), notebookGrid = $('[data-notebook-posts]');
  if (notebookSync && notebookGrid && typeof fetch === 'function') {
    const endpoint = notebookSync.dataset.notebookSync;
    const notebookStatus = $('[data-notebook-status]', notebookSync), notebookStatusText = $('[data-notebook-status-text]', notebookSync);
    const NOTEBOOK_VISIBLE = 6, NOTEBOOK_RECHECK_MS = 10 * 60 * 1000;
    let notebookChecked = -Infinity, notebookChecking = false, notebookAdded = 0;
    const plain = value => {
      const doc = new DOMParser().parseFromString(String(value || ''), 'text/html');
      return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
    };
    const safeUrl = (value, isImage = false) => {
      try {
        const u = new URL(value);
        return u.protocol === 'https:' && u.hostname === 'naroagutierrez.wordpress.com' && (!isImage || u.pathname.startsWith('/wp-content/uploads/')) ? u.href : null;
      } catch { return null; }
    };
    const isoDay = value => String(value || '').slice(0, 10);
    const longDate = iso => new Intl.DateTimeFormat({ en: 'en-GB', eu: 'eu' }[LANG] || 'es', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
    const externalLink = (className, url) => {
      const link = document.createElement('a');
      if (className) link.className = className;
      link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      return link;
    };
    const buildNotebookCard = post => {
      const title = plain(post.title), url = safeUrl(post.URL), iso = isoDay(post.date);
      const article = document.createElement('article');
      article.className = 'notebook-card is-revealed is-new';
      article.dataset.notebookEntry = ''; article.dataset.postId = String(post.ID);
      const poster = safeUrl(post.featured_image, true);
      if (poster) {
        const photoLink = externalLink('notebook-photo', url);
        photoLink.tabIndex = -1; photoLink.setAttribute('aria-hidden', 'true');
        const img = document.createElement('img');
        img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
        img.addEventListener('load', () => photoLink.style.setProperty('--poster-ratio', `${img.naturalWidth}/${img.naturalHeight}`));
        img.addEventListener('error', () => photoLink.remove());
        img.src = `${poster}?w=960`;
        photoLink.append(img); article.append(photoLink);
      }
      const body = document.createElement('div'); body.className = 'notebook-card-body';
      const eyebrow = document.createElement('p'); eyebrow.className = 'eyebrow';
      const time = document.createElement('time'); time.dateTime = iso; time.textContent = longDate(iso);
      eyebrow.append(time);
      const h3 = document.createElement('h3'), titleLink = externalLink('', url);
      titleLink.textContent = title;
      const arrow = document.createElement('span'); arrow.className = 'nb-arrow'; arrow.setAttribute('aria-hidden', 'true'); arrow.textContent = ' ↗';
      titleLink.append(arrow); h3.append(titleLink);
      const summary = document.createElement('p'); summary.className = 'notebook-summary';
      summary.textContent = plain(post.excerpt).replace(/\s*\[(…|\.\.\.)\]$/, '…');
      const readLink = externalLink('text-link', url);
      readLink.textContent = 'Leer la entrada completa ↗'; readLink.setAttribute('aria-label', `Leer la entrada completa: ${title}`);
      body.append(eyebrow, h3, summary, readLink); article.append(body);
      return article;
    };
    const shortDate = iso => new Intl.DateTimeFormat({ en: 'en-GB', eu: 'eu' }[LANG] || 'es', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
    const archiveNotebookCard = card => {
      const years = $('[data-notebook-years]'), link = $('h3 a', card), iso = $('time', card)?.getAttribute('datetime') || '';
      if (!years || !link || iso.length < 10) return;
      const yearKey = iso.slice(0, 4), yearOf = group => $('.notebook-year-number', group)?.textContent || '';
      let group = $$('.notebook-year', years).find(other => yearOf(other) === yearKey);
      if (!group) {
        group = document.createElement('details'); group.className = 'notebook-year'; group.setAttribute('name', 'notebook-archive');
        const summary = document.createElement('summary'), number = document.createElement('span'), count = document.createElement('span');
        number.className = 'notebook-year-number'; number.textContent = yearKey; count.className = 'notebook-year-count';
        summary.append(number, count); group.append(summary, document.createElement('ol'));
        years.insertBefore(group, $$('.notebook-year', years).find(other => yearOf(other) < yearKey) || null);
      }
      const list = $('ol', group), item = document.createElement('li'), time = document.createElement('time'), entry = externalLink('', link.href);
      time.dateTime = iso; time.textContent = shortDate(iso); entry.textContent = link.textContent;
      item.append(time, entry);
      const encounter = $('.notebook-encounter', card);
      if (encounter) item.append(encounter.cloneNode(true));
      list.insertBefore(item, $$('li', list).find(other => ($('time', other)?.getAttribute('datetime') || '') < iso) || null);
      const count = $$('li', list).length;
      $('.notebook-year-count', group).textContent = count === 1 ? '1 entrada' : `${count} entradas`;
    };
    async function syncNotebook() {
      if (!endpoint || document.hidden || notebookChecking || performance.now() - notebookChecked < NOTEBOOK_RECHECK_MS) return;
      notebookChecking = true;
      try {
        const res = await fetch(endpoint, { credentials: 'omit' });
        if (!res.ok) return;
        const data = await res.json();
        const posts = (data?.posts || [])
          .filter(post => post && post.ID && safeUrl(post.URL) && plain(post.title) && !Number.isNaN(Date.parse(post.date)))
          .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
          .slice(0, NOTEBOOK_VISIBLE);
        if (!posts.length) return;
        notebookChecked = performance.now();
        const current = $$('[data-notebook-entry]', notebookGrid);
        const known = new Map(current.map(card => [card.dataset.postId, card]));
        const wanted = posts.map(post => {
          const card = known.get(String(post.ID));
          if (!card) { notebookAdded += 1; return buildNotebookCard(post); }
          // La tarjeta revisada se queda como está; solo se corrige el enlace si la entrada cambió de dirección.
          const url = safeUrl(post.URL);
          $$('a[href^="https://naroagutierrez.wordpress.com/"]', card).forEach(link => { if (link.getAttribute('href') !== url) link.href = url; });
          return card;
        });
        const next = [...wanted, ...current.filter(card => !wanted.includes(card))].slice(0, NOTEBOOK_VISIBLE);
        if (next.length !== current.length || next.some((card, index) => card !== current[index])) {
          const latestMark = $('[data-notebook-latest]', notebookGrid), firstEyebrow = $('.eyebrow', next[0]);
          notebookGrid.replaceChildren(...next);
          if (latestMark && firstEyebrow && latestMark.parentNode !== firstEyebrow) firstEyebrow.prepend(latestMark);
          // La entrada que cede su sitio no desaparece: pasa al archivo, en su año.
          current.filter(card => !next.includes(card)).forEach(archiveNotebookCard);
        }
        if (notebookStatus && notebookStatusText) {
          const total = Number(data.found) || 0, latest = longDate(isoDay(posts[0].date));
          const lead = notebookAdded ? (notebookAdded === 1 ? '1 entrada nueva' : `${notebookAdded} entradas nuevas`) : 'Al día con su WordPress';
          notebookStatus.dataset.state = notebookAdded ? 'new' : 'live';
          notebookStatusText.textContent = `${lead} · ${total ? `${total} entradas · ` : ''}la última, del ${latest}`;
        }
      } catch {} finally { notebookChecking = false; }
    }
    syncNotebook();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNotebook(); });
  }
  // Buscador del archivo del blog: filtra las entradas antiguas por palabras (todas deben estar),
  // sin distinguir tildes ni mayúsculas. Mientras se busca, los años con resultados se abren a la vez.
  const notebookSearch = $('[data-notebook-search]'), notebookYears = $('[data-notebook-years]');
  const notebookSearchInput = notebookSearch && $('[data-notebook-search-input]', notebookSearch);
  if (notebookSearchInput && notebookYears) {
    const notebookSearchCount = $('[data-notebook-search-count]', notebookSearch);
    const fold = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    let openBeforeSearch = null;
    const filterNotebook = () => {
      const words = fold(notebookSearchInput.value).split(/[^\p{L}\p{N}]+/u).filter(Boolean), searching = words.length > 0;
      const years = $$('.notebook-year', notebookYears);
      if (searching && !openBeforeSearch) openBeforeSearch = new Map(years.map(year => [year, year.open]));
      let shown = 0, total = 0;
      years.forEach(year => {
        let hits = 0;
        $$('li', year).forEach(item => {
          const time = $('time', item);
          const text = fold(`${time?.textContent || ''} ${time?.getAttribute('datetime') || ''} ${$('a', item)?.textContent || ''}`);
          const hit = words.every(word => text.includes(word));
          item.hidden = !hit; total += 1; if (hit) hits += 1;
        });
        shown += hits;
        year.hidden = hits === 0;
        // El acordeón solo deja un año abierto; al buscar se suelta para enseñar todos los que tienen resultados.
        if (searching) { year.removeAttribute('name'); year.open = hits > 0; }
        else { year.setAttribute('name', 'notebook-archive'); year.open = openBeforeSearch?.get(year) ?? year.open; }
      });
      if (!searching) openBeforeSearch = null;
      notebookYears.classList.toggle('is-searching', searching);
      if (notebookSearchCount) notebookSearchCount.textContent = !searching ? '' : shown ? `${shown} de ${total} entradas` : 'Ninguna entrada con esas palabras';
    };
    notebookSearchInput.addEventListener('input', filterNotebook);
    notebookSearchInput.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !notebookSearchInput.value) return;
      event.preventDefault(); notebookSearchInput.value = ''; filterNotebook();
    });
    notebookSearch.hidden = false;
  }
  const detectAttribution = () => {
    let source = 'direct', generative = false;
    try {
      const params = new URLSearchParams(location.search);
      const utm = (params.get('utm_source') || params.get('ref') || params.get('source') || '').toLowerCase();
      const ref = (document.referrer || '').toLowerCase();
      const token = `${utm} ${ref}`;
      if (/chatgpt|openai/.test(token)) { source = 'chatgpt'; generative = true; }
      else if (/perplexity/.test(token)) { source = 'perplexity'; generative = true; }
      else if (/copilot|bing\.com\/chat/.test(token)) { source = 'copilot'; generative = true; }
      else if (/claude\.ai|anthropic/.test(token)) { source = 'claude'; generative = true; }
      else if (/gemini\.google|google\.com\/search\?.*udm=50/.test(token)) { source = 'google_ai'; generative = true; }
      else if (/google\.|bing\.|duckduckgo|ecosia|yahoo/.test(token)) { source = 'organic_search'; }
      else if (utm) { source = utm.slice(0, 24); }
      else if (ref && !ref.includes(location.hostname)) { source = 'referral'; }
    } catch {}
    try {
      if (source !== 'direct') sessionStorage.setItem('naroa-attribution', JSON.stringify({ source, generative }));
      else {
        const saved = JSON.parse(sessionStorage.getItem('naroa-attribution') || 'null');
        if (saved?.source) return saved;
      }
    } catch {}
    return { source, generative };
  };
  const attribution = detectAttribution();
  window.NAROA_ATTRIBUTION = attribution;

  const configurator = $('[data-commission-configurator]');
  let supportEl, motifEl, timingEl, noteEl, updateLink = () => {};
  const commissionState = {
    backend: 'commission-atelier-configurator-v2',
    selectedSupport: '',
    selectedMotif: 'Retrato individual',
    selectedTiming: '',
    selectedNote: '',
    lastCopiedMessage: '',
    seededFromUrl: false,
    seedSupport: null
  };
  if (configurator) {
    supportEl = $('#cfg-support');
    motifEl = $('#cfg-motif');
    timingEl = $('#cfg-timing');
    noteEl = $('#cfg-note');
    const btn = $('#cfg-whatsapp-btn');
    const emailBtn = $('#cfg-email-btn');
    const copyBtn = $('#cfg-copy-btn');
    const previewEl = $('#cfg-preview');
    const sentenceEl = $('.enc-sentence', configurator);
    const seedBanner = $('#cfg-seed-banner');
    const visualImg = $('#cfg-visual-img');
    const visualTitle = $('#cfg-visual-title');
    const visualTag = $('#cfg-visual-tag');
    const swatchCutout = $('#cfg-swatch-cutout');
    const supportCards = $$('[data-support-card]');
    const pickBtns = $$('[data-pick-support]');
    const cycleBtns = $$('[data-cfg-cycle]', configurator);
    const cycleSelect = field => field === 'support' ? supportEl : field === 'motif' ? motifEl : field === 'timing' ? timingEl : null;
    const syncCycleWords = () => cycleBtns.forEach(word => {
      const select = cycleSelect(word.dataset.cfgCycle);
      const option = select?.options[select.selectedIndex];
      if (!option) return;
      const say = option.dataset.say || option.textContent;
      if (word.textContent !== say) word.textContent = say;
      word.setAttribute('aria-label', `${word.dataset.cycleLabel || ''}: ${say}. Pulsa para cambiar.`);
    });
    const mobileCta = $('[data-atelier-mobile-cta]');
    const mobileCtaSummary = $('[data-mobile-cta-summary]');
    const mobileCtaWa = $('[data-mobile-cta-wa]');

    const supportVisualMap = {
      'Collage textil sobre madera': {
        slug: 'custom-jaio',
        title: 'Custom Jaio · Collage textil y madera',
        tag: 'Tela vaquera, costuras y dibujo',
        mobileTag: 'Tela Vaquera',
        swatchSrc: '/images/catalogo/commission-jaio-button.webp',
        swatchAlt: 'Botón rojo cosido a mano sobre tela vaquera'
      },
      'Caja personalizada u objeto': {
        slug: 'amor-en-conserva',
        title: 'Amor en Conserva · Caja de memoria 3D',
        tag: 'Objeto tridimensional intervenido',
        mobileTag: 'Lata 3D',
        swatchSrc: '/images/catalogo/commission-amor-purple-rose.webp',
        swatchAlt: 'Rosa morada de collage en lata de conserva'
      },
      'Pizarra natural rústica': {
        slug: 'amy-rocks',
        title: 'Amy Rocks · Pizarra natural y mica',
        tag: 'Piedra de cantera con escamas minerales',
        mobileTag: 'Pizarra & Mica',
        swatchSrc: '/images/catalogo/commission-amor-red-rose.webp',
        swatchAlt: 'Rosa carmesí sobre pizarra con mica mineral'
      },
      'Retrato a pastel o grafito': {
        slug: 'rara-avis',
        title: 'Rara Avis · Pastel, grafito y lápiz',
        tag: 'Pastel Conté y collage sobre papel',
        mobileTag: 'Papel & Grafito',
        swatchSrc: '/images/catalogo/commission-rara-peacock.webp',
        swatchAlt: 'Pluma de pavo real sobre papel de algodón'
      },
      // Soportes sin recorte propio: enseñan la obra, sin objeto prendido en la esquina.
      'Lienzo': { slug: 'la-pensadora', title: 'La pensadora · Lienzo 3D', tag: 'Acrílico sobre lienzo con laterales pintados', mobileTag: 'Lienzo' },
      'Plato de madera': { slug: 'elene', title: 'Elene · Plato de madera', tag: 'Lápices, acrílico, pastel y flores añadidas', mobileTag: 'Plato de madera' },
      'Caja de madera': { slug: 'hugo-box', title: 'Hugo Box · Caja de madera', tag: 'Fotocopia intervenida y collage', mobileTag: 'Caja de madera' },
      'Rodaja de árbol': { slug: 'patxi-en-su-pino', title: 'Patxi en su-pino · Rodaja de pino', tag: 'Lápices de colores, pastel y acrílico', mobileTag: 'Rodaja de árbol' },
      'Un objeto tuyo': { slug: 'i-got-you-babe', title: 'I Got You Babe · Reloj de pared de bambú', tag: 'Pintura y ensamblaje sobre un objeto', mobileTag: 'Un objeto tuyo' },
      'Asesoramiento en estudio': {
        slug: 'el-armigo-atomico',
        title: 'El Armigo Atómico · Asesoramiento con Naroa',
        tag: 'Elección conjunta en el estudio de Bilbao',
        mobileTag: 'Asesoramiento',
        swatchSrc: '/images/catalogo/commission-amor-calla.webp',
        swatchAlt: 'Cala blanca esculpida de estudio'
      }
    };

    const syncActiveSupportUI = supportVal => {
      supportCards.forEach(card => {
        card.classList.toggle('is-selected-support', !!supportVal && card.dataset.supportCard === supportVal);
      });
      if (!supportVal) {
        if (visualTitle) visualTitle.textContent = 'Cuando elijas una materia, verás una obra.';
        if (visualTag) visualTag.textContent = 'El estudio enseña un ejemplo hasta entonces.';
        if (swatchCutout) swatchCutout.hidden = true;
        return;
      }
      const vMeta = supportVisualMap[supportVal] || supportVisualMap['Collage textil sobre madera'];
      const foundWork = projects.find(p => p.slug === vMeta.slug) || projects[0];
      // La foto solo cambia con la obra; la primera vez se adopta la que ya eligió el srcset del HTML.
      if (visualImg && foundWork?.cover && visualImg.dataset.shown !== foundWork.slug) {
        const ph = foundWork.photos?.find(p => p.src === foundWork.cover);
        if (!visualImg.dataset.shown && visualImg.getAttribute('src') === foundWork.cover) adoptSrcset(visualImg, foundWork.cover);
        else setArtSrc(visualImg, artSrc(foundWork.cover, visualImg.getBoundingClientRect(), ph ? ph.width / ph.height : imgAspect(visualImg)));
        visualImg.dataset.shown = foundWork.slug;
      }
      if (visualTitle) visualTitle.textContent = vMeta.title;
      if (visualTag) visualTag.textContent = vMeta.tag;
      if (swatchCutout) {
        swatchCutout.hidden = !vMeta.swatchSrc;
        if (vMeta.swatchSrc) {
          swatchCutout.src = vMeta.swatchSrc;
          swatchCutout.alt = vMeta.swatchAlt;
        }
      }
    };

    updateLink = () => {
      if (!supportEl || !motifEl || !timingEl || !btn) return;
      const s = supportEl.value;
      const m = motifEl.value;
      const t = timingEl.value;
      const n = (noteEl?.value || '').trim();
      commissionState.selectedSupport = s;
      commissionState.selectedMotif = m;
      commissionState.selectedTiming = t;
      commissionState.selectedNote = n;
      syncActiveSupportUI(s);
      syncCycleWords();
      sentenceEl?.querySelectorAll('[data-enc-when]').forEach(part => {
        part.hidden = part.dataset.encWhen === 'known' ? !s : !!s;
      });
      const vMeta = supportVisualMap[s];
      // Se envía lo que se lee. El texto de un trozo oculto no entra en el mensaje.
      const shown = sentenceEl?.cloneNode(true);
      shown?.querySelectorAll('[hidden]').forEach(node => node.remove());
      const said = (shown?.textContent || '').replace(/\s+/g, ' ').trim();
      const told = n ? n.charAt(0).toLocaleUpperCase() + n.slice(1) : '';
      const noteClause = told ? ' ' + told + (/[.!?…]$/.test(told) ? '' : '.') : '';
      const refSuffix = attribution.generative ? ` [vía ${attribution.source}]` : '';
      const msg = said + noteClause + refSuffix;
      if (previewEl) previewEl.textContent = msg;
      const waHref = `https://wa.me/34636060609?text=${encodeURIComponent(msg)}`;
      btn.href = waHref;
      if (emailBtn) {
        emailBtn.href = `mailto:encargos@naroagutierrezgil.com?subject=${encodeURIComponent(emailBtn.dataset.subject || '')}&body=${encodeURIComponent(msg)}`;
      }
      if (mobileCtaWa) mobileCtaWa.href = waHref;
      if (mobileCtaSummary) {
        const shortMotif = m === 'Retrato individual' ? 'Individual' : m;
        mobileCtaSummary.textContent = s ? `${vMeta?.mobileTag || s} · ${shortMotif}` : 'Elige materia';
      }
    };

    const selectSupport = (targetSupport, fromSeed = false) => {
      if (!supportEl || !targetSupport) return false;
      const options = Array.from(supportEl.options);
      const exact = options.find(opt => opt.value.toLowerCase() === targetSupport.toLowerCase());
      const fuzzy = exact || options.find(opt => opt.value && (
        opt.value.toLowerCase().includes(targetSupport.toLowerCase()) ||
        targetSupport.toLowerCase().includes(opt.value.toLowerCase())
      ));
      if (!fuzzy) return false;
      supportEl.value = fuzzy.value;
      if (fromSeed) {
        commissionState.seededFromUrl = true;
        commissionState.seedSupport = fuzzy.value;
        if (seedBanner) {
          seedBanner.hidden = false;
          seedBanner.textContent = `Materia elegida en tu recorrido: ${fuzzy.value}`;
        }
      }
      updateLink();
      return true;
    };

    try {
      const params = new URLSearchParams(location.search);
      const urlSupport = params.get('soporte') || params.get('support');
      const urlMotif = params.get('motivo') || params.get('motif');
      const urlNote = params.get('nota') || params.get('note');
      if (urlMotif && motifEl) {
        const mOpt = Array.from(motifEl.options).find(o => o.value.toLowerCase().includes(urlMotif.toLowerCase()));
        if (mOpt) motifEl.value = mOpt.value;
      }
      if (urlNote && noteEl) {
        noteEl.value = urlNote.slice(0, 180);
      }
      if (urlSupport) {
        selectSupport(urlSupport, true);
      } else {
        updateLink();
      }
    } catch {
      updateLink();
    }

    pickBtns.forEach(pickBtn => {
      pickBtn.addEventListener('click', () => {
        const sup = pickBtn.dataset.pickSupport;
        const wTitle = pickBtn.dataset.workTitle;
        if (selectSupport(sup, false)) {
          if (seedBanner) {
            seedBanner.hidden = false;
            seedBanner.textContent = wTitle
              ? `Materia de «${wTitle}»: ${supportEl.value}`
              : `Materia elegida: ${supportEl.value}`;
          }
          window.NAROA_SOUND?.atelierMaterial?.(supportEl.value);
          configurator.scrollIntoView?.({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'center' });
        }
      });
    });

    // Con tantas opciones hace falta saber por dónde se va y poder volver atrás:
    // el toque avanza, las flechas van en los dos sentidos y la pista cuenta la posición.
    const cycleHint = $('.enc-hint', configurator);
    const turnWord = (word, step) => {
        const field = word.dataset.cfgCycle;
        const select = cycleSelect(field);
        if (!select) return;
        const count = select.options.length;
        select.selectedIndex = (select.selectedIndex + step + count) % count;
        if (cycleHint) cycleHint.textContent = `${word.dataset.cycleLabel} · ${select.selectedIndex + 1} de ${count} · toca otra vez para seguir`;
        updateLink();
        word.classList.toggle('is-flipped', false);
        void word.offsetWidth;
        word.classList.toggle('is-flipped', true);
        window.NAROA_SOUND?.atelierMaterial?.(field === 'support' ? select.value : field);
    };
    cycleBtns.forEach(word => {
      word.addEventListener('keydown', e => {
        const step = e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        turnWord(word, step);
      });
      word.addEventListener('click', () => turnWord(word, 1));
    });

    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const msg = previewEl?.textContent || '';
        commissionState.lastCopiedMessage = msg;
        if (!(await copyText(msg))) return;
        if (copyBtn.classList.contains('is-copied')) return;
        const span = $('span', copyBtn) || copyBtn;
        const prevText = span.textContent;
        span.textContent = 'Copiado ✓';
        copyBtn.classList.add('is-copied');
        window.NAROA_SOUND?.atelierMaterial?.('paper');
        setTimeout(() => {
          span.textContent = prevText;
          copyBtn.classList.remove('is-copied');
        }, 2200);
      });
    }

    [supportEl, motifEl, timingEl].forEach(el => el?.addEventListener('change', updateLink));
    noteEl?.addEventListener('input', updateLink);
    noteEl?.addEventListener('change', updateLink);
    if (mobileCta && 'IntersectionObserver' in window) {
      const hideZones = [configurator, $('.commission-minimal'), $('.atelier-hero')].filter(Boolean);
      const visible = new Set();
      const ctaObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => entry.isIntersecting ? visible.add(entry.target) : visible.delete(entry.target));
        mobileCta.classList.toggle('is-hidden', visible.size > 0);
      }, { threshold: 0.12 });
      hideZones.forEach(zone => ctaObserver.observe(zone));
    }
    window.NAROA_COMMISSION = {
      selectSupport,
      setNote(note = '') {
        if (noteEl) noteEl.value = String(note).slice(0, 180);
        updateLink();
        return this.getState();
      },
      getState: () => ({ ...commissionState })
    };
  }
  // Contacto: la nota. El motivo rodeado y lo que se escriba componen el mensaje que se abre en el WhatsApp o en el
  // correo de quien visita; desde la página no se envía ni se guarda nada. El saludo, la frase de cada motivo y el
  // asunto se leen del HTML, que ya llega traducido (§9 y §10 de AGENTS.md).
  const copyText = async text => {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    // Sin permiso o sin API (http, navegadores antiguos): el portapapeles de siempre.
    const ghost = document.createElement('textarea');
    ghost.value = text;
    ghost.setAttribute('readonly', '');
    ghost.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(ghost);
    ghost.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch {}
    ghost.remove();
    return done;
  };
  const showCopied = (button, status) => {
    if (button.classList.contains('is-copied')) return;
    const label = $('span', button) || button, before = label.textContent;
    label.textContent = 'Copiado ✓';
    button.classList.add('is-copied');
    if (status) status.textContent = label.textContent;
    setTimeout(() => {
      label.textContent = before;
      button.classList.remove('is-copied');
      if (status) status.textContent = '';
    }, 2200);
  };
  const contactNote = $('[data-contact-note]');
  if (contactNote) {
    const contactReasons = $$('input[name="ct-reason"]', contactNote), contactHints = $$('[data-contact-hint]', contactNote);
    const contactMore = $('[data-contact-more]', contactNote), contactStatus = $('[data-contact-status]', contactNote);
    const contactWa = $('[data-contact-wa]', contactNote), contactMail = $('[data-contact-mail]', contactNote);
    const contactSheet = contactNote.closest('.ct-note-wrap');
    const contactHello = ($('[data-contact-hello]', contactNote)?.textContent || '').trim();
    const waBase = (contactWa?.getAttribute('href') || '').split('?')[0], mailBase = (contactMail?.getAttribute('href') || '').split('?')[0];
    const reasonNow = () => contactReasons.find(reason => reason.checked) || contactReasons[0];
    const isolatedReasons = new Set(['retrato', 'exposicion']);
    const reasonDrafts = { retrato: '', exposicion: '' };
    const params = new URLSearchParams(location.search);
    const askedReason = params.get('motivo');
    if (askedReason) {
      const asked = contactReasons.find(reason => reason.value === askedReason);
      if (asked) asked.checked = true;
    }
    const askedTitle = (params.get('titulo') || '').replace(/\s+/g, ' ').trim();
    if (askedTitle && contactMore && reasonNow()?.value === 'obra') {
      const cap = Number(contactMore.maxLength) > 0 ? contactMore.maxLength : 400;
      contactMore.value = askedTitle.slice(0, cap);
      // Al cambiar de idioma solo viaja el título público de origen, nunca la nota.
      if (projects.some(work => work.title === askedTitle)) {
        const links = $$('a[data-lang]');
        const syncLanguage = () => {
          const query = reasonNow()?.value === 'obra' ? '?motivo=obra&titulo=' + encodeURIComponent(askedTitle) : '';
          links.forEach(link => { link.search = query; });
        };
        contactNote.addEventListener('change', syncLanguage);
        syncLanguage();
      }
    }
    let lastReason = reasonNow()?.value || 'retrato';
    const messageNow = () => [contactHello, reasonNow()?.dataset.say, (contactMore?.value || '').trim()].filter(Boolean).join('\n');
    const syncNote = () => {
      const reason = reasonNow(), text = messageNow();
      if (reason) contactNote.dataset.reason = reason.value;
      contactHints.forEach(hint => hint.classList.toggle('is-on', hint.dataset.contactHint === reason?.value));
      // El renglón en blanco sugiere qué ayuda contar según el motivo.
      const tip = reason && $(`[data-contact-tip="${reason.value}"]`, contactNote);
      if (contactMore && tip) contactMore.placeholder = tip.textContent;
      if (contactWa) contactWa.href = `${waBase}?text=${encodeURIComponent(text)}`;
      if (contactMail) contactMail.href = `${mailBase}?subject=${encodeURIComponent(reason?.dataset.subject || '')}&body=${encodeURIComponent(text.replace(/\n/g, '\r\n'))}`;
    };
    // La pluma acompaña cada gesto con un trazo corto.
    const quill = () => {
      if (!contactSheet || reduced.matches) return;
      contactSheet.classList.remove('is-writing');
      void contactSheet.offsetWidth;
      contactSheet.classList.add('is-writing');
    };
    contactSheet?.addEventListener('animationend', e => { if (e.animationName === 'ct-feather-write') contactSheet.classList.remove('is-writing'); });
    contactReasons.forEach(reason => reason.addEventListener('change', () => {
      const next = reasonNow()?.value;
      if (isolatedReasons.has(lastReason) && isolatedReasons.has(next) && lastReason !== next && contactMore) {
        reasonDrafts[lastReason] = contactMore.value;
        contactMore.value = reasonDrafts[next] || '';
        fitMore();
      }
      lastReason = next;
      contactNote.classList.add('is-touched');
      syncNote();
      quill();
    }));
    // La hoja crece con lo escrito, hasta el tope que marca la hoja de estilos.
    const fitMore = () => {
      if (!contactMore) return;
      contactMore.style.height = 'auto';
      contactMore.style.height = `${contactMore.scrollHeight}px`;
    };
    contactMore?.addEventListener('input', () => {
      fitMore();
      syncNote();
    });
    $('[data-contact-copy]', contactNote)?.addEventListener('click', async e => {
      const button = e.currentTarget;
      if (await copyText(messageNow())) showCopied(button, contactStatus);
    });
    syncNote();
    // Al volver atrás o recargar, el navegador repone lo escrito: la hoja se ajusta a ello desde el principio.
    if (contactMore?.value) fitMore();
    // Profundidad de collage: la obra, la hoja y la pluma se desplazan muy poco con el puntero, cada una a su distancia.
    const contactStage = contactNote.closest('.ct-stage');
    if (contactStage && matchMedia('(hover: hover) and (pointer: fine)').matches) {
      let depthFrame = null, depthX = 0, depthY = 0;
      const paintDepth = () => {
        depthFrame = null;
        contactStage.style.setProperty('--ct-px', depthX.toFixed(3));
        contactStage.style.setProperty('--ct-py', depthY.toFixed(3));
      };
      contactStage.addEventListener('pointermove', e => {
        if (reduced.matches) return;
        const box = contactStage.getBoundingClientRect();
        depthX = clamp((e.clientX - box.left) / box.width * 2 - 1, -1, 1);
        depthY = clamp((e.clientY - box.top) / box.height * 2 - 1, -1, 1);
        depthFrame ||= requestAnimationFrame(paintDepth);
      }, { passive: true });
      contactStage.addEventListener('pointerleave', () => {
        depthX = depthY = 0;
        depthFrame ||= requestAnimationFrame(paintDepth);
      });
    }
    window.NAROA_CONTACT = { getMessage: messageNow, getReason: () => reasonNow()?.value };
  }
  $$('[data-contact-copy-address]').forEach(button => button.addEventListener('click', async () => {
    if (await copyText(button.dataset.contactCopyAddress)) { showCopied(button, $('[data-contact-status]')); return; }
    // Si el navegador no deja copiar, la dirección queda seleccionada para copiarla a mano.
    const address = $('.ct-address-value', button.closest('.ct-address'));
    if (!address) return;
    const range = document.createRange();
    range.selectNodeContents(address);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }));
  // Vías directas: la palabra de la frase y su dirección se encienden juntas, se mire la una o la otra.
  const contactWords = $$('[data-contact-way]'), contactAddresses = $$('[data-contact-address]');
  const lightWays = keys => {
    contactWords.forEach(word => word.classList.toggle('is-lit', keys.includes(word.dataset.contactWay)));
    contactAddresses.forEach(address => address.classList.toggle('is-lit', address.dataset.contactAddress.split(' ').some(key => keys.includes(key))));
  };
  [...contactWords.map(word => [word, [word.dataset.contactWay]]), ...contactAddresses.map(address => [address, address.dataset.contactAddress.split(' ')])].forEach(([el, keys]) => {
    el.addEventListener('pointerenter', () => lightWays(keys));
    el.addEventListener('focusin', () => lightWays(keys));
    el.addEventListener('pointerleave', () => lightWays([]));
    el.addEventListener('focusout', () => lightWays([]));
  });

  const faqKnowledge = {
    precios: {
      intent: 'Precios y presupuestos de retratos por encargo',
      question: '¿Cuánto cuesta un retrato personalizado por encargo?',
      answer: 'Presupuesto cerrado previo por escrito según técnica, soporte y formato (piezas en madera, collage textil, pizarra natural o cajas de memoria). Valoración inicial de la idea sin compromiso.',
      canonical_url: 'https://naroagutierrezgil.com/retratos-por-encargo-bilbao/'
    },
    plazos: {
      intent: 'Plazos de ejecución y tiempos de secado',
      question: '¿Cuál es el plazo de entrega habitual?',
      answer: 'Entre 2 y 4 semanas según complejidad y tiempos de secado de óleos, acrílicos, barnices y fijación mineral. Modalidad prioritaria disponible para aniversarios o fechas señaladas con aviso previo.',
      canonical_url: 'https://naroagutierrezgil.com/retratos-por-encargo-bilbao/'
    },
    fotos: {
      intent: 'Proceso de encargo a partir de fotografías',
      question: '¿Cómo encargar un retrato personalizado a partir de fotografías?',
      answer: 'Se envían una o varias fotografías de referencia (incluso tomadas con el móvil) por WhatsApp o email; Naroa estudia el gesto y la historia para crear una reinterpretación artística de autor.',
      canonical_url: 'https://naroagutierrezgil.com/retratos-por-encargo-bilbao/'
    },
    soportes: {
      intent: 'Comparativa de soportes y técnicas plásticas',
      question: '¿Qué técnicas y soportes se pueden elegir para el encargo?',
      answer: 'Collage textil y dibujo a grafito/pastel sobre madera noble, cajas tridimensionales de memoria e intervención de objetos, retrato al óleo sobre tabla y pizarra natural de cantera con mica mineral.',
      canonical_url: 'https://naroagutierrezgil.com/retratos-por-encargo-bilbao/'
    },
    envios: {
      intent: 'Entrega local en Bilbao y envíos',
      question: '¿Dónde y cómo se entrega la obra?',
      answer: 'Entrega personal en mano en Bilbao y Bizkaia, o envío con seguimiento a cualquier destino de España e internacional.',
      canonical_url: 'https://naroagutierrezgil.com/retratos-por-encargo-bilbao/'
    }
  };
  window.WebMCP = {
    manifestUrl: '/.well-known/mcp.json',
    callTool: async (name, params = {}) => {
      switch (name) {
        case 'search_catalogue': {
          const query = (params.query || '').toLowerCase().trim();
          const cat = params.category;
          const catalog = Array.isArray(window.NAROA_CATALOG) ? window.NAROA_CATALOG : (window.NAROA_CATALOG?.projects || []);
          return catalog.filter(p => {
            const matchCat = !cat || cat === 'all' || p.category === cat || (cat === 'Vaivenes' && p.series === 'Vaivenes');
            const matchQ = !query || [p.title, p.label, p.technique, p.support, p.story, p.materials].some(t => (t || '').toLowerCase().includes(query));
            return matchCat && matchQ;
          }).map(p => ({
            slug: p.slug,
            title: p.title,
            label: p.label,
            technique: p.technique,
            support: p.support,
            year: p.year,
            url: `/obra/${p.slug}/`
          }));
        }
        case 'get_artwork_details': {
          const slug = params.slug;
          const catalog = Array.isArray(window.NAROA_CATALOG) ? window.NAROA_CATALOG : (window.NAROA_CATALOG?.projects || []);
          const p = catalog.find(w => w.slug === slug);
          if (!p) throw new Error(`Artwork not found: ${slug}`);
          return p;
        }
        case 'configure_commission_inquiry': {
          const s = params.support || '';
          const m = params.motif || 'Retrato individual';
          const t = params.timing || '';
          const n = typeof params.note === 'string' ? params.note.trim().slice(0, 180) : '';
          if (supportEl && s) { supportEl.value = s; }
          if (motifEl) { motifEl.value = m; }
          if (timingEl) { timingEl.value = t; }
          if (noteEl && typeof params.note === 'string') { noteEl.value = n; }
          updateLink();
          const noteSuffix = n ? ` ${n}` : '';
          const msg = s
            ? `Naroa, quiero un retrato sobre ${s}${t ? ', ' + t : ', sin fecha cerrada'}.${noteSuffix}`
            : `Naroa, quiero un retrato. Aún no sé en qué soporte. ¿Me ayudas a elegir?${noteSuffix}`;
          return {
            support: s,
            motif: m,
            timing: t,
            note: n,
            message: msg,
            attribution: window.NAROA_ATTRIBUTION,
            whatsapp_url: `https://wa.me/34636060609?text=${encodeURIComponent(msg)}`,
            email_url: `mailto:encargos@naroagutierrezgil.com?subject=${encodeURIComponent('Consulta encargo: ' + s)}&body=${encodeURIComponent(msg)}`
          };
        }
        case 'answer_commission_faq': {
          const topic = (params.topic || 'todos').toLowerCase();
          if (topic === 'todos' || !faqKnowledge[topic]) {
            return { topics: Object.values(faqKnowledge) };
          }
          return faqKnowledge[topic];
        }
        case 'get_artist_profile': {
          return {
            entity_id: 'https://naroagutierrezgil.com/#artist',
            studio_id: 'https://naroagutierrezgil.com/#studio',
            name: 'Naroa Gutiérrez Gil',
            role: 'Artista plástica y retratista',
            url: 'https://naroagutierrezgil.com/',
            location: 'Bilbao, Bizkaia, España',
            coordinates: { latitude: 43.2630, longitude: -2.9350 },
            contact: {
              email: 'naroa@naroagutierrezgil.com',
              whatsapp: '+34636060609',
              inquiry_form: 'https://naroagutierrezgil.com/contacto/'
            },
            sameAs: [
              'https://www.facebook.com/naroa.artista.plastica',
              'https://instagram.com/naroa_art/',
              'https://naroagutierrez.wordpress.com/',
              'https://www.deia.eus/bizkaia/vida-social/2026/06/05/bwall-collective-inaugura-exposicion-ocho-11159371.html',
              'https://agenda.elcorreo.com/evento/naroa-gutierrez-gil-espejos-del-alma-112114.html',
              'https://agenda.elcorreo.com/evento/naroa-gutierrez-gil-espejos-del-alma-476343.html',
              'https://gara.naiz.eus/paperezkoa/20130427/399965/es/Walking-gallery-arte-aire-libre-movimiento-arte-evolucion',
              'https://siarte.com/2022-03-25-siarte-exposicion-pintura-collage-arte-naroa-gutierrez.php',
              'https://www.youtube.com/@naroagutierrezgil'
            ],
            specialty: 'Retratos de autor sobre pizarra natural, técnica mixta con mica mineral y collage textil sobre madera',
            exhibitions: [
              { year: 2026, title: 'BWALL Collective', venue: 'Colegio de Abogados de Bilbao', press: 'DEIA' },
              { year: 2018, title: 'Dock Bilbao Showcase', venue: 'Dock Bilbao' },
              { year: 2014, title: 'Politena Encuentros de Arte', venue: 'Politena Espacio de Arte, Bilbao' },
              { year: 2010, title: 'Espejos del alma', venue: 'Colegio de Abogados de Bilbao', press: 'GARA, El Correo' },
              { year: '2010+', title: 'Walking Gallery Bilbao', venue: 'Espacios públicos y galerías abiertas, Bilbao' }
            ]
          };
        }
        default:
          throw new Error(`Unknown WebMCP tool: ${name}`);
      }
    }
  };
  window.addEventListener('message', async (e) => {
    if (e.data && e.data.type === 'webmcp:call_tool' && e.data.tool) {
      try {
        const result = await window.WebMCP.callTool(e.data.tool, e.data.params);
        e.source?.postMessage({ type: 'webmcp:tool_result', id: e.data.id, result }, '*');
      } catch (err) {
        e.source?.postMessage({ type: 'webmcp:tool_error', id: e.data.id, error: err.message }, '*');
      }
    }
  });
  const reveals = $$('.chapter>div,.chapter>.eyebrow,.section-opening,.editorial blockquote,.timeline-entry,.notebook-posts article,.commission-example,.commission-steps article,.commission-configurator,.commission-faq-item,.closing,.ct-ways-head,.ct-address,.ct-coda,.ct-card');
  if ('IntersectionObserver' in window) {
    // Los elementos que entran a la vez aparecen en cascada, no en bloque.
    const observer = new IntersectionObserver(entries => {
      let order = 0;
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        if (!reduced.matches) {
          el.style.transitionDelay = `${Math.min(order++, 6) * 70}ms`;
          el.addEventListener('transitionend', () => { el.style.transitionDelay = ''; }, { once: true });
        }
        el.classList.add('is-revealed');
        observer.unobserve(el);
      });
    }, { threshold: .08, rootMargin: '0px 0px -24px 0px' });
    reveals.forEach(el => { el.classList.add('motion-reveal'); observer.observe(el); });
    reduced.addEventListener('change', () => { if (reduced.matches) reveals.forEach(el => el.classList.add('is-revealed')); });
  }
  const magnetTargets = $$('.art-arrows button,.hero-down,.art-story-link,.text-link,.art-index button,.share-btn,.ouroboros-loop-btn,.commission-cta-btn,.commission-pick-btn,.menu-index-pill');
  magnetTargets.forEach(el => {
    const m = { x: 0, y: 0, rot: 0, vx: 0, vy: 0, vrot: 0, tx: 0, ty: 0, trot: 0, lastTime: 0, frame: null };
    function stepMagnet(now = performance.now()) {
      m.frame = null;
      const dt = frameDt(m.lastTime, now);
      m.lastTime = now;
      let s = spring(m.x, m.vx, m.tx, dt, SPRINGS.touch); m.x = s.x; m.vx = s.v;
      s = spring(m.y, m.vy, m.ty, dt, SPRINGS.touch); m.y = s.x; m.vy = s.v;
      s = spring(m.rot, m.vrot, m.trot, dt, SPRINGS.touch); m.rot = s.x; m.vrot = s.v;
      if (
        Math.abs(m.tx - m.x) < 0.06 && Math.abs(m.ty - m.y) < 0.06 && Math.abs(m.trot - m.rot) < 0.03 &&
        Math.abs(m.vx) < 2.4 && Math.abs(m.vy) < 2.4 && Math.abs(m.vrot) < 1.2
      ) {
        m.x = m.tx;
        m.y = m.ty;
        m.rot = m.trot;
        m.vx = m.vy = m.vrot = 0;
        m.lastTime = 0;
      } else {
        m.frame = requestAnimationFrame(stepMagnet);
      }
      el.style.setProperty('--magnet-x', `${m.x.toFixed(2)}px`);
      el.style.setProperty('--magnet-y', `${m.y.toFixed(2)}px`);
      el.style.setProperty('--magnet-rot', `${m.rot.toFixed(2)}deg`);
    }
    el.addEventListener('pointermove', e => {
      if ((e.pointerType && e.pointerType !== 'mouse') || reduced.matches || el.disabled) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const ox = e.clientX - r.left - r.width / 2;
      const oy = e.clientY - r.top - r.height / 2;
      m.tx = clamp(ox * .18, -7.5, 7.5);
      m.ty = clamp(oy * .18, -7.5, 7.5);
      m.trot = clamp((ox / Math.max(24, r.width)) * 2.4, -2.2, 2.2);
      if (m.frame === null) m.frame = requestAnimationFrame(stepMagnet);
    }, { passive: true });
    const clear = () => {
      m.tx = 0; m.ty = 0; m.trot = 0;
      if (reduced.matches) {
        if (m.frame !== null) cancelAnimationFrame(m.frame);
        m.frame = null;
        m.x = m.y = m.rot = m.vx = m.vy = m.vrot = m.lastTime = 0;
        el.style.setProperty('--magnet-x', '0px');
        el.style.setProperty('--magnet-y', '0px');
        el.style.setProperty('--magnet-rot', '0deg');
      } else if (m.frame === null && (m.x !== 0 || m.y !== 0 || m.rot !== 0 || m.vx !== 0 || m.vy !== 0)) {
        m.frame = requestAnimationFrame(stepMagnet);
      }
    };
    el.addEventListener('pointerleave', clear, { passive: true });
    el.addEventListener('blur', clear);
    reduced.addEventListener('change', clear);
  });

  // Las tarjetas (Trayectoria, Cuaderno, fotos de la obra) no se inclinan en 3D: el giro nunca llegaba a la
  // pantalla, porque el :hover, el giro del papel o el sesgo editorial de cada una pisan su transform, y sus
  // reglas les quitaban sus propias transiciones. Retirado el 2026-11-18.
  window.NAROA_KINETICS = {
    version: 'c5-substep-inertial-kinetics-v6',
    getState() {
      const st = $('[data-gallery]');
      return {
        version: 'c5-substep-inertial-kinetics-v6',
        backend: 'c5-substep-inertial-kinetics-v6',
        scrollFeel: 'critically-damped-substep-v6',
        substepScroll: true,
        holdOpticalBreath: Boolean(st),
        zeroScrollLock: true,
        microPan25D: Boolean(st),
        springPan2ndOrder: Boolean(st),
        velocityDepthCoupling: Boolean(st),
        differentialLayerParallax: Boolean(st),
        fluidScrollCoupling: true,
        secondOrderMagnet: magnetTargets.length > 0,
        secondOrderSpline: true,
        secondOrderLens: true,
        gyroPan3D: Boolean(st),
        indexGaussianWave: Boolean(st),
        magneticSpring: magnetTargets.length > 0,
        magneticCount: magnetTargets.length,
        editorialInertialParallax: !st && $$('[data-parallax]').length > 0,
        holdProgress: st ? parseFloat(st.style.getPropertyValue('--hold-progress') || '0') : 0,
        scrollEnergy: st ? parseFloat(st.style.getPropertyValue('--scroll-energy') || '0') : 0,
        scrollVelocity: st ? parseFloat(st.style.getPropertyValue('--scroll-velocity') || '0') : 0,
        scrollAccel: st ? parseFloat(st.style.getPropertyValue('--scroll-accel') || '0') : 0,
        cameraTension: st ? parseFloat(st.style.getPropertyValue('--camera-tension') || '0') : 0,
        velocityDepth: st ? parseFloat(st.style.getPropertyValue('--velocity-depth') || '0') : 0,
        velocityTiltX: st ? parseFloat(st.style.getPropertyValue('--velocity-tilt-x') || '0') : 0,
        panX: st ? parseFloat(st.style.getPropertyValue('--pan-x') || '0') : 0,
        panY: st ? parseFloat(st.style.getPropertyValue('--pan-y') || '0') : 0,
        panRx: st ? parseFloat(st.style.getPropertyValue('--pan-rx') || '0') : 0,
        panRy: st ? parseFloat(st.style.getPropertyValue('--pan-ry') || '0') : 0,
        panVelX: st ? parseFloat(st.style.getPropertyValue('--pan-vx') || '0') : 0,
        panVelY: st ? parseFloat(st.style.getPropertyValue('--pan-vy') || '0') : 0,
        panVelRx: st ? parseFloat(st.style.getPropertyValue('--pan-vrx') || '0') : 0,
        panVelRy: st ? parseFloat(st.style.getPropertyValue('--pan-vry') || '0') : 0
      };
    }
  };

  // ── 3. Simulación Euleriana de Fluidos Navier-Stokes y Advect-Curl (FBO Ping-Pong) ──
  (() => {
    if (typeof window === 'undefined' || !document.body) return;
    if (document.querySelector('[data-fluid-canvas]')) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'naroa-fluid-canvas';
    canvas.setAttribute('data-fluid-canvas', '');
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);

    // Paleta mineral de Naroa: Humo Plateado, Niebla de Mica, Vapor Etéreo y Luz Neutra de Pizarra (cero tonos amarillos)
    const PALETTE = [
      [0.88, 0.90, 0.94], // Humo etéreo plateado
      [0.75, 0.78, 0.84], // Niebla de mica sutil
      [0.94, 0.95, 0.98], // Vapor blanco etéreo
      [0.82, 0.85, 0.89]  // Luz de pizarra mineral neutra
    ];
    let paletteIdx = 0;

    const fluidState = {
      active: false,
      backend: 'eulerian-fbo-pingpong',
      simWidth: 128,
      simHeight: 128,
      dyeWidth: 512,
      dyeHeight: 512,
      curlStrength: 28.0,
      pressureIterations: 14,
      velocityDissipation: 0.975,
      dyeDissipation: 0.962,
      splatRadius: 0.0028,
      kineticEnergy: 0,
      vorticityPeak: 0,
      splatCount: 0,
      lastPointer: { x: 0.5, y: 0.5, vx: 0, vy: 0 }
    };

    let gl = null;
    let ext = null;
    let programs = null;
    let velocityFBO = null;
    let dyeFBO = null;
    let divergenceFBO = null;
    let curlFBO = null;
    let pressureFBO = null;
    let quadVBO = null;
    let rafId = null;
    let idleFrames = 0;
    let lastStep = 0;
    const MAX_STAMPS = 32;
    let pointerIsSmoke = false;
    const WISP_MS = 2600;

    function initWebGL() {
      try {
        const params = { alpha: true, depth: false, stencil: false, antialias: false, preserveDrawingBuffer: false };
        gl = canvas.getContext('webgl2', params);
        const isWebGL2 = !!gl;
        if (!isWebGL2) {
          gl = canvas.getContext('webgl', params) || canvas.getContext('experimental-webgl', params);
        }
        if (!gl) return false;

        let halfFloatTexType;
        let formatRGBA;
        let formatRG;
        let formatR;

        if (isWebGL2) {
          gl.getExtension('EXT_color_buffer_float');
          const linearSupport = gl.getExtension('OES_texture_float_linear');
          halfFloatTexType = gl.HALF_FLOAT;
          formatRGBA = getSupportedFormat(gl, gl.RGBA16F, gl.RGBA, halfFloatTexType);
          formatRG = getSupportedFormat(gl, gl.RG16F, gl.RG, halfFloatTexType);
          formatR = getSupportedFormat(gl, gl.R16F, gl.RED, halfFloatTexType);
          ext = { formatRGBA, formatRG, formatR, halfFloatTexType, supportLinearFiltering: !!linearSupport };
        } else {
          const halfFloat = gl.getExtension('OES_texture_half_float');
          const linearSupport = gl.getExtension('OES_texture_half_float_linear');
          if (!halfFloat) return false;
          halfFloatTexType = halfFloat.HALF_FLOAT_OES;
          formatRGBA = getSupportedFormat(gl, gl.RGBA, gl.RGBA, halfFloatTexType);
          formatRG = formatRGBA;
          formatR = formatRGBA;
          ext = { formatRGBA, formatRG, formatR, halfFloatTexType, supportLinearFiltering: !!linearSupport };
        }
        if (!ext.formatRGBA) return false;

        const baseVS = `
          precision highp float;
          attribute vec2 aPosition;
          varying vec2 vUv;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          uniform vec2 texelSize;
          void main () {
            vUv = aPosition * 0.5 + 0.5;
            vL = vUv - vec2(texelSize.x, 0.0);
            vR = vUv + vec2(texelSize.x, 0.0);
            vT = vUv + vec2(0.0, texelSize.y);
            vB = vUv - vec2(0.0, texelSize.y);
            gl_Position = vec4(aPosition, 0.0, 1.0);
          }
        `;

        const clearFS = `
          precision mediump float;
          precision mediump sampler2D;
          varying highp vec2 vUv;
          uniform sampler2D uTexture;
          uniform float value;
          void main () {
            gl_FragColor = value * texture2D(uTexture, vUv);
          }
        `;

        const splatFS = `
          precision highp float;
          precision highp sampler2D;
          varying vec2 vUv;
          uniform sampler2D uTarget;
          uniform float aspectRatio;
          uniform vec3 color;
          uniform vec2 point;
          uniform float radius;
          void main () {
            vec2 p = vUv - point.xy;
            p.x *= aspectRatio;
            vec3 splat = exp(-dot(p, p) / radius) * color;
            vec3 base = texture2D(uTarget, vUv).xyz;
            gl_FragColor = vec4(base + splat, 1.0);
          }
        `;

        const advectionFS = `
          precision highp float;
          precision highp sampler2D;
          varying vec2 vUv;
          uniform sampler2D uVelocity;
          uniform sampler2D uSource;
          uniform vec2 texelSize;
          uniform float dt;
          uniform float dissipation;
          void main () {
            vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
            gl_FragColor = dissipation * texture2D(uSource, coord);
          }
        `;

        const divergenceFS = `
          precision mediump float;
          precision mediump sampler2D;
          varying highp vec2 vUv;
          varying highp vec2 vL;
          varying highp vec2 vR;
          varying highp vec2 vT;
          varying highp vec2 vB;
          uniform sampler2D uVelocity;
          void main () {
            float L = texture2D(uVelocity, vL).x;
            float R = texture2D(uVelocity, vR).x;
            float T = texture2D(uVelocity, vT).y;
            float B = texture2D(uVelocity, vB).y;
            vec2 C = texture2D(uVelocity, vUv).xy;
            if (vL.x < 0.0) { L = -C.x; }
            if (vR.x > 1.0) { R = -C.x; }
            if (vT.y > 1.0) { T = -C.y; }
            if (vB.y < 0.0) { B = -C.y; }
            float div = 0.5 * (R - L + T - B);
            gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
          }
        `;

        const curlFS = `
          precision mediump float;
          precision mediump sampler2D;
          varying highp vec2 vUv;
          varying highp vec2 vL;
          varying highp vec2 vR;
          varying highp vec2 vT;
          varying highp vec2 vB;
          uniform sampler2D uVelocity;
          void main () {
            float L = texture2D(uVelocity, vL).y;
            float R = texture2D(uVelocity, vR).y;
            float T = texture2D(uVelocity, vT).x;
            float B = texture2D(uVelocity, vB).x;
            float vorticity = R - L - T + B;
            gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
          }
        `;

        const vorticityFS = `
          precision highp float;
          precision highp sampler2D;
          varying vec2 vUv;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          uniform sampler2D uVelocity;
          uniform sampler2D uCurl;
          uniform float curl;
          uniform float dt;
          void main () {
            float L = texture2D(uCurl, vL).x;
            float R = texture2D(uCurl, vR).x;
            float T = texture2D(uCurl, vT).x;
            float B = texture2D(uCurl, vB).x;
            float C = texture2D(uCurl, vUv).x;
            vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
            force /= length(force) + 0.0001;
            force *= curl * C;
            force.y *= -1.0;
            vec2 vel = texture2D(uVelocity, vUv).xy;
            gl_FragColor = vec4(vel + force * dt, 0.0, 1.0);
          }
        `;

        const pressureFS = `
          precision mediump float;
          precision mediump sampler2D;
          varying highp vec2 vUv;
          varying highp vec2 vL;
          varying highp vec2 vR;
          varying highp vec2 vT;
          varying highp vec2 vB;
          uniform sampler2D uPressure;
          uniform sampler2D uDivergence;
          void main () {
            float L = texture2D(uPressure, vL).x;
            float R = texture2D(uPressure, vR).x;
            float T = texture2D(uPressure, vT).x;
            float B = texture2D(uPressure, vB).x;
            float divergence = texture2D(uDivergence, vUv).x;
            float pressure = (L + R + B + T - divergence) * 0.25;
            gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
          }
        `;

        const gradSubtractFS = `
          precision mediump float;
          precision mediump sampler2D;
          varying highp vec2 vUv;
          varying highp vec2 vL;
          varying highp vec2 vR;
          varying highp vec2 vT;
          varying highp vec2 vB;
          uniform sampler2D uPressure;
          uniform sampler2D uVelocity;
          void main () {
            float L = texture2D(uPressure, vL).x;
            float R = texture2D(uPressure, vR).x;
            float T = texture2D(uPressure, vT).x;
            float B = texture2D(uPressure, vB).x;
            vec2 velocity = texture2D(uVelocity, vUv).xy;
            velocity.xy -= vec2(R - L, T - B);
            gl_FragColor = vec4(velocity, 0.0, 1.0);
          }
        `;

        // Shader de visualización con relieve especular de mercurio/mica y dispersión cromática sutil
        const displayFS = `
          precision highp float;
          precision highp sampler2D;
          varying vec2 vUv;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          uniform sampler2D uTexture;
          void main () {
            vec3 c = texture2D(uTexture, vUv).rgb;
            vec3 l = texture2D(uTexture, vL).rgb;
            vec3 r = texture2D(uTexture, vR).rgb;
            vec3 t = texture2D(uTexture, vT).rgb;
            vec3 b = texture2D(uTexture, vB).rgb;
            float dx = length(r) - length(l);
            float dy = length(t) - length(b);
            vec3 normal = normalize(vec3(-dx * 4.5, -dy * 4.5, 1.0));
            vec3 lightDir = normalize(vec3(0.35, 0.45, 0.82));
            float spec = pow(max(dot(normal, lightDir), 0.0), 18.0) * 0.38;
            vec3 finalColor = c + vec3(spec * 0.95, spec * 0.86, spec * 0.65);
            float alpha = clamp(max(max(finalColor.r, finalColor.g), finalColor.b) * 0.85, 0.0, 0.82);
            gl_FragColor = vec4(finalColor, alpha);
          }
        `;

        programs = {
          clear: createProgram(gl, baseVS, clearFS),
          splat: createProgram(gl, baseVS, splatFS),
          advection: createProgram(gl, baseVS, advectionFS),
          divergence: createProgram(gl, baseVS, divergenceFS),
          curl: createProgram(gl, baseVS, curlFS),
          vorticity: createProgram(gl, baseVS, vorticityFS),
          pressure: createProgram(gl, baseVS, pressureFS),
          gradSubtract: createProgram(gl, baseVS, gradSubtractFS),
          display: createProgram(gl, baseVS, displayFS)
        };

        quadVBO = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
        const ibo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(0);

        initFramebuffers();
        fluidState.active = true;
        return true;
      } catch {
        return false;
      }
    }

    function getSupportedFormat(glCtx, internalFormat, format, type) {
      if (!supportRenderTextureFormat(glCtx, internalFormat, format, type)) {
        if (internalFormat === glCtx.R16F) return getSupportedFormat(glCtx, glCtx.RG16F, glCtx.RG, type);
        if (internalFormat === glCtx.RG16F) return getSupportedFormat(glCtx, glCtx.RGBA16F, glCtx.RGBA, type);
        return null;
      }
      return { internalFormat, format };
    }

    function supportRenderTextureFormat(glCtx, internalFormat, format, type) {
      const texture = glCtx.createTexture();
      glCtx.bindTexture(glCtx.TEXTURE_2D, texture);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.NEAREST);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.NEAREST);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
      glCtx.texImage2D(glCtx.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);
      const fbo = glCtx.createFramebuffer();
      glCtx.bindFramebuffer(glCtx.FRAMEBUFFER, fbo);
      glCtx.framebufferTexture2D(glCtx.FRAMEBUFFER, glCtx.COLOR_ATTACHMENT0, glCtx.TEXTURE_2D, texture, 0);
      const status = glCtx.checkFramebufferStatus(glCtx.FRAMEBUFFER);
      glCtx.deleteFramebuffer(fbo);
      glCtx.deleteTexture(texture);
      return status === glCtx.FRAMEBUFFER_COMPLETE;
    }

    function compileShader(glCtx, type, source) {
      const shader = glCtx.createShader(type);
      glCtx.shaderSource(shader, source);
      glCtx.compileShader(shader);
      return shader;
    }

    function createProgram(glCtx, vsSource, fsSource) {
      const program = glCtx.createProgram();
      const vs = compileShader(glCtx, glCtx.VERTEX_SHADER, vsSource);
      const fs = compileShader(glCtx, glCtx.FRAGMENT_SHADER, fsSource);
      glCtx.attachShader(program, vs);
      glCtx.attachShader(program, fs);
      glCtx.bindAttribLocation(program, 0, 'aPosition');
      glCtx.linkProgram(program);
      const uniforms = {};
      const count = glCtx.getProgramParameter(program, glCtx.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) {
        const name = glCtx.getActiveUniform(program, i).name;
        uniforms[name] = glCtx.getUniformLocation(program, name);
      }
      return { program, uniforms, bind() { glCtx.useProgram(program); } };
    }

    function createFBO(w, h, internalFormat, format, type, param) {
      gl.activeTexture(gl.TEXTURE0);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, param);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, param);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return {
        texture, fbo, width: w, height: h,
        texelSizeX: 1.0 / w, texelSizeY: 1.0 / h,
        attach(id) { gl.activeTexture(gl.TEXTURE0 + id); gl.bindTexture(gl.TEXTURE_2D, texture); return id; }
      };
    }

    function createDoubleFBO(w, h, internalFormat, format, type, param) {
      let fbo1 = createFBO(w, h, internalFormat, format, type, param);
      let fbo2 = createFBO(w, h, internalFormat, format, type, param);
      return {
        width: w, height: h,
        texelSizeX: fbo1.texelSizeX, texelSizeY: fbo1.texelSizeY,
        get read() { return fbo1; },
        set read(v) { fbo1 = v; },
        get write() { return fbo2; },
        set write(v) { fbo2 = v; },
        swap() { const temp = fbo1; fbo1 = fbo2; fbo2 = temp; }
      };
    }

    function initFramebuffers() {
      const w = innerWidth || 1280;
      const h = innerHeight || 800;
      canvas.width = w;
      canvas.height = h;
      const aspect = w / Math.max(1, h);
      const simW = aspect >= 1 ? Math.round(128 * aspect) : 128;
      const simH = aspect >= 1 ? 128 : Math.round(128 / aspect);
      const dyeW = aspect >= 1 ? Math.round(512 * aspect) : 512;
      const dyeH = aspect >= 1 ? 512 : Math.round(512 / aspect);
      fluidState.simWidth = simW;
      fluidState.simHeight = simH;
      fluidState.dyeWidth = dyeW;
      fluidState.dyeHeight = dyeH;

      const texType = ext.halfFloatTexType;
      const rgba = ext.formatRGBA;
      const rg = ext.formatRG;
      const r = ext.formatR;
      const filtering = ext.supportLinearFiltering ? gl.LINEAR : gl.NEAREST;

      velocityFBO = createDoubleFBO(simW, simH, rg.internalFormat, rg.format, texType, filtering);
      dyeFBO = createDoubleFBO(dyeW, dyeH, rgba.internalFormat, rgba.format, texType, filtering);
      divergenceFBO = createFBO(simW, simH, r.internalFormat, r.format, texType, gl.NEAREST);
      curlFBO = createFBO(simW, simH, r.internalFormat, r.format, texType, gl.NEAREST);
      pressureFBO = createDoubleFBO(simW, simH, r.internalFormat, r.format, texType, gl.NEAREST);
    }

    function blit(target) {
      if (target == null) {
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      } else {
        gl.viewport(0, 0, target.width, target.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      }
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    // El humo va con el reloj, no con los fotogramas. `frames` es siempre una duración medida en fotogramas de 60 Hz
    // (0,5 en una pantalla de 120 Hz), y los empujes y velocidades se expresan como los vería una pantalla de 60 Hz:
    // con `frames` = 1 todo queda como estaba.

    // Lo que el estado y el escenario notan de un gesto.
    function feel(x, y, dx, dy, speed, frames) {
      const keep = Math.pow(0.7, frames);
      fluidState.kineticEnergy = Math.min(1.0, fluidState.kineticEnergy * keep + Math.min(speed / 900, 1.0) * (0.65 / 0.3) * (1 - keep));
      fluidState.vorticityPeak = Math.min(1.0, fluidState.kineticEnergy * 1.15);
      fluidState.splatCount++;
      fluidState.lastPointer = { x, y, vx: dx, vy: dy };
      idleFrames = 0;

      // Acoplar viscosidad y vorticidad al escenario activo (deformación sutil del lienzo)
      if (stage) {
        stage.style.setProperty('--fluid-vorticity', fluidState.vorticityPeak.toFixed(4));
        stage.style.setProperty('--fluid-vx', clamp(dx * 0.008, -6, 6).toFixed(2) + 'px');
        stage.style.setProperty('--fluid-vy', clamp(dy * 0.008, -6, 6).toFixed(2) + 'px');
      }
    }

    // Una huella: empuje en el campo de velocidades y tinta en el de pigmento.
    function stamp(x, y, dx, dy, c, intensity, radius = fluidState.splatRadius) {
      const aspect = canvas.width / Math.max(1, canvas.height);
      programs.splat.bind();
      gl.uniform1i(programs.splat.uniforms.uTarget, velocityFBO.read.attach(0));
      gl.uniform1f(programs.splat.uniforms.aspectRatio, aspect);
      gl.uniform2f(programs.splat.uniforms.point, x, y);
      gl.uniform3f(programs.splat.uniforms.color, dx, dy, 0.0);
      gl.uniform1f(programs.splat.uniforms.radius, radius);
      blit(velocityFBO.write);
      velocityFBO.swap();

      gl.uniform1i(programs.splat.uniforms.uTarget, dyeFBO.read.attach(0));
      gl.uniform3f(programs.splat.uniforms.color, c[0] * intensity, c[1] * intensity, c[2] * intensity);
      blit(dyeFBO.write);
      dyeFBO.swap();
    }

    // Tinta que deja un gesto por cada fotograma de 60 Hz que dura, según su velocidad.
    const dyeFor = speed => Math.min(1.15, Math.max(0.28, speed / 550));

    // Una bocanada suelta en un punto. Quien la lance en cada fotograma pasa `frames` para soltar lo mismo por segundo.
    function splat(x, y, dx, dy, customColor, frames = 1) {
      if (reduced.matches) return;
      const c = customColor || PALETTE[paletteIdx++ % PALETTE.length];
      const speed = Math.hypot(dx, dy);
      feel(x, y, dx, dy, speed, frames);
      if (!gl || !programs) return;
      stamp(x, y, dx * frames, dy * frames, c, dyeFor(speed) * frames);
      scheduleFluidStep();
    }

    // Un trazo del puntero: `path` son sus posiciones en píxeles de pantalla, de la anterior a la actual. Si el
    // tramo es más largo que una huella, se reparte en varias a lo largo del camino: mismo empuje y misma tinta en
    // total, sin huecos entre bocanadas cuando el gesto es rápido.
    function stroke(path, frames) {
      if (reduced.matches) return;
      const w = innerWidth || 1280;
      const h = innerHeight || 800;
      let len = 0;
      for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      if (len * 6.5 <= 0.25) return;
      const a = path[0];
      const b = path[path.length - 1];
      const c = PALETTE[paletteIdx++ % PALETTE.length];
      const speed = len * 6.5 / frames;
      feel(b.x / w, 1 - b.y / h, (b.x - a.x) * 6.5 / frames, (a.y - b.y) * 6.5 / frames, speed, frames);
      if (!gl || !programs) return;
      // Huellas separadas como mucho el radio de una: a esa distancia se funden en una cinta sin rizado.
      const n = Math.min(MAX_STAMPS, Math.max(1, Math.ceil(len / (Math.sqrt(fluidState.splatRadius) * h))));
      const dye = dyeFor(speed) * frames / n;
      const stride = len / n;
      let from = a, walked = 0, next = stride, sx = a.x, sy = a.y, left = n - 1;
      for (let i = 1; i < path.length && left > 0; i++) {
        const to = path[i];
        const seg = Math.hypot(to.x - from.x, to.y - from.y);
        while (left > 0 && seg > 0 && walked + seg >= next) {
          const t = (next - walked) / seg;
          const px = from.x + (to.x - from.x) * t;
          const py = from.y + (to.y - from.y) * t;
          stamp(px / w, 1 - py / h, (px - sx) * 6.5, (sy - py) * 6.5, c, dye);
          sx = px; sy = py; next += stride; left--;
        }
        walked += seg;
        from = to;
      }
      stamp(b.x / w, 1 - b.y / h, (b.x - sx) * 6.5, (sy - b.y) * 6.5, c, dye);
      scheduleFluidStep();
    }

    function stepFluid(now) {
      rafId = null;
      if (reduced.matches) {
        fluidState.kineticEnergy = 0;
        fluidState.vorticityPeak = 0;
        lastStep = 0;
        return;
      }
      // Lo que ha durado este paso, en fotogramas de 60 Hz. Con un paso fijo, a 120 Hz el humo corría y se apagaba
      // el doble de rápido.
      const frames = lastStep > 0 && now > lastStep ? clamp((now - lastStep) / 16.6667, 0.1, 2.2) : 1;
      lastStep = now;
      fluidState.kineticEnergy *= Math.pow(0.94, frames);
      fluidState.vorticityPeak *= Math.pow(0.93, frames);
      if (stage) {
        stage.style.setProperty('--fluid-vorticity', fluidState.vorticityPeak.toFixed(4));
      }

      if (gl && programs) {
        const dt = 0.016 * frames;
        gl.disable(gl.BLEND);

        // El humo es el puntero: al parar, el punto suelta un hilo fino que sube y se apaga antes de que la interfaz
        // se retire (CALM_MS). Va sin `feel`: no cuenta como gesto ni mueve el escenario. Con el dedo no hay punto
        // ni hilo.
        const still = pointerIsSmoke && !gloveCursor() && prevHover && prevX >= 0 ? now - prevT : -1;
        if (still > 120 && still < WISP_MS) {
          const fade = 1 - still / WISP_MS;
          idleFrames = Math.min(idleFrames, 60);   // el bucle sigue dos segundos más: que el hilo se apague del todo y no quede un resto fijo
          stamp(prevX / (innerWidth || 1280), 1 - prevY / (innerHeight || 800), Math.sin(now / 260) * 14 * frames, 46 * fade * frames, PALETTE[0], 0.05 * fade * frames, fluidState.splatRadius / 7);
        }

        // 1. Curl (Vorticidad: rotacional del campo de velocidades)
        programs.curl.bind();
        gl.uniform2f(programs.curl.uniforms.texelSize, velocityFBO.texelSizeX, velocityFBO.texelSizeY);
        gl.uniform1i(programs.curl.uniforms.uVelocity, velocityFBO.read.attach(0));
        blit(curlFBO);

        // 2. Vorticity Confinement (Inyección de turbulencia espiral Advect-Curl)
        programs.vorticity.bind();
        gl.uniform2f(programs.vorticity.uniforms.texelSize, velocityFBO.texelSizeX, velocityFBO.texelSizeY);
        gl.uniform1i(programs.vorticity.uniforms.uVelocity, velocityFBO.read.attach(0));
        gl.uniform1i(programs.vorticity.uniforms.uCurl, curlFBO.attach(1));
        gl.uniform1f(programs.vorticity.uniforms.curl, fluidState.curlStrength);
        gl.uniform1f(programs.vorticity.uniforms.dt, dt);
        blit(velocityFBO.write);
        velocityFBO.swap();

        // 3. Divergence (Divergencia Euleriana)
        programs.divergence.bind();
        gl.uniform2f(programs.divergence.uniforms.texelSize, velocityFBO.texelSizeX, velocityFBO.texelSizeY);
        gl.uniform1i(programs.divergence.uniforms.uVelocity, velocityFBO.read.attach(0));
        blit(divergenceFBO);

        // 4. Atenuación previa del campo de presión
        programs.clear.bind();
        gl.uniform1i(programs.clear.uniforms.uTexture, pressureFBO.read.attach(0));
        gl.uniform1f(programs.clear.uniforms.value, 0.80);
        blit(pressureFBO.write);
        pressureFBO.swap();

        // 5. Solver iterativo de Jacobi para la ecuación de Poisson de presión
        programs.pressure.bind();
        gl.uniform2f(programs.pressure.uniforms.texelSize, velocityFBO.texelSizeX, velocityFBO.texelSizeY);
        gl.uniform1i(programs.pressure.uniforms.uDivergence, divergenceFBO.attach(0));
        for (let i = 0; i < fluidState.pressureIterations; i++) {
          gl.uniform1i(programs.pressure.uniforms.uPressure, pressureFBO.read.attach(1));
          blit(pressureFBO.write);
          pressureFBO.swap();
        }

        // 6. Sustracción del gradiente de presión (Proyección de Helmholtz-Hodge libre de divergencia)
        programs.gradSubtract.bind();
        gl.uniform2f(programs.gradSubtract.uniforms.texelSize, velocityFBO.texelSizeX, velocityFBO.texelSizeY);
        gl.uniform1i(programs.gradSubtract.uniforms.uPressure, pressureFBO.read.attach(0));
        gl.uniform1i(programs.gradSubtract.uniforms.uVelocity, velocityFBO.read.attach(1));
        blit(velocityFBO.write);
        velocityFBO.swap();

        // 7. Advección semi-Lagrangiana del campo de velocidades
        programs.advection.bind();
        gl.uniform2f(programs.advection.uniforms.texelSize, velocityFBO.texelSizeX, velocityFBO.texelSizeY);
        gl.uniform1i(programs.advection.uniforms.uVelocity, velocityFBO.read.attach(0));
        gl.uniform1i(programs.advection.uniforms.uSource, velocityFBO.read.attach(0));
        gl.uniform1f(programs.advection.uniforms.dt, dt);
        gl.uniform1f(programs.advection.uniforms.dissipation, Math.pow(fluidState.velocityDissipation, frames));
        blit(velocityFBO.write);
        velocityFBO.swap();

        // 8. Advección del pigmento mineral / tinta sobre el campo de velocidades
        gl.uniform2f(programs.advection.uniforms.texelSize, dyeFBO.texelSizeX, dyeFBO.texelSizeY);
        gl.uniform1i(programs.advection.uniforms.uVelocity, velocityFBO.read.attach(0));
        gl.uniform1i(programs.advection.uniforms.uSource, dyeFBO.read.attach(1));
        gl.uniform1f(programs.advection.uniforms.dissipation, Math.pow(fluidState.dyeDissipation, frames));
        blit(dyeFBO.write);
        dyeFBO.swap();

        // 9. Renderizado final con iluminación especular de normales en pantalla
        programs.display.bind();
        gl.uniform2f(programs.display.uniforms.texelSize, 1.0 / Math.max(1, canvas.width), 1.0 / Math.max(1, canvas.height));
        gl.uniform1i(programs.display.uniforms.uTexture, dyeFBO.read.attach(0));
        blit(null);
      }

      idleFrames += frames;
      const maxIdle = gl ? 180 : 12;
      if (idleFrames < maxIdle || (gl && fluidState.kineticEnergy > 0.002)) {
        scheduleFluidStep();
      } else {
        lastStep = 0;
      }
    }

    function scheduleFluidStep() {
      if (rafId === null && !reduced.matches) {
        rafId = requestAnimationFrame(stepFluid);
      }
    }

    initWebGL();

    // El humo es el puntero: con el humo en marcha, el pincel se cambia por un punto del que nace el humo (reglas
    // .pointer-smoke en app.css) y que al parar suelta un hilo (ver stepFluid). Sin WebGL o sin efectos de movimiento
    // el puntero sigue siendo el pincel. `?puntero=brocha` deja el pincel mientras dure la pestaña y `?puntero=humo`
    // lo devuelve: sirve para comparar al revisar.
    let pointerWanted = true;
    try {
      const asked = new URLSearchParams(location.search).get('puntero');
      if (asked === 'humo' || asked === 'brocha') sessionStorage.setItem('naroa-puntero', asked);
      pointerWanted = sessionStorage.getItem('naroa-puntero') !== 'brocha';
    } catch {}
    const paintPointer = () => {
      pointerIsSmoke = pointerWanted && !!(gl && programs) && !reduced.matches;
      document.documentElement.classList.toggle('pointer-smoke', pointerIsSmoke);
    };
    paintPointer();
    reduced.addEventListener('change', paintPointer);

    // El rastro del puntero, en píxeles de pantalla: dónde estaba, cuándo, cuál era y si lleva cursor (ratón o lápiz).
    let prevX = -1, prevY = -1, prevT = 0, prevId, prevHover = false;
    const track = e => { prevX = e.clientX; prevY = e.clientY; prevT = e.timeStamp; prevId = e.pointerId; prevHover = e.pointerType === 'mouse' || e.pointerType === 'pen'; };
    // Sobre una superficie de lectura clara (la hoja de contacto) el humo, que se funde en «screen», borraría el texto:
    // ahí no se emite. Al salir se olvida la posición anterior para no soltar una ráfaga de golpe.
    const fluidQuiet = e => (gloveCursor() && (e.pointerType === 'mouse' || e.pointerType === 'pen')) || !!e.target?.closest?.('[data-fluid-quiet]');
    addEventListener('pointermove', e => {
      if (reduced.matches) return;
      if (fluidQuiet(e)) { prevX = -1; return; }
      const since = e.timeStamp - prevT;
      // Solo hay trazo si el rastro sigue vivo: mismo puntero y menos de medio segundo desde el aviso anterior (una
      // página atascada los retrasa). Otro dedo, o volver tras salir de la ventana, empieza de nuevo en vez de cruzar
      // la pantalla con humo.
      if (prevX < 0 || e.pointerId !== prevId || !(since <= 500)) { track(e); return; }
      // Entre dos avisos el navegador agrupa varias posiciones del ratón; con ellas el trazo sigue la curva real.
      const path = [{ x: prevX, y: prevY }];
      const grouped = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const p of grouped) path.push({ x: p.clientX, y: p.clientY });
      const end = path[path.length - 1];
      if (end.x !== e.clientX || end.y !== e.clientY) path.push({ x: e.clientX, y: e.clientY });
      track(e);
      stroke(path, since > 0 ? clamp(since / 16.6667, 0.05, 3) : 1);
    }, { passive: true });

    document.documentElement.addEventListener('pointerleave', () => { prevX = -1; }, { passive: true });

    addEventListener('pointerdown', e => {
      if (reduced.matches || fluidQuiet(e)) return;
      track(e);
      const w = innerWidth || 1280;
      const h = innerHeight || 800;
      const x = e.clientX / w;
      const y = 1.0 - e.clientY / h;
      for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * Math.PI * 2 + Math.random() * 0.5;
        splat(x, y, Math.cos(angle) * 320, Math.sin(angle) * 320);
      }
    }, { passive: true });

    addEventListener('resize', () => {
      if (gl) initFramebuffers();
    }, { passive: true });

    window.NAROA_FLUID = {
      splat,
      getState: () => ({ ...fluidState }),
      pulseCenter: () => {
        splat(0.5, 0.5, 420, 260, PALETTE[0]);
        splat(0.5, 0.5, -380, -240, PALETTE[1]);
      }
    };
  })();

  // ── 7. Cámaras en Spline 3D con Inversión de Ejes y «Portal Scrollytelling» (Catmull-Rom 3D + Secondary RenderTarget FBO) ──
  (() => {
    if (document.querySelector('[data-portal-canvas]')) return;

    const portalCanvas = document.createElement('canvas');
    portalCanvas.className = 'naroa-portal-canvas';
    portalCanvas.setAttribute('data-portal-canvas', '');
    portalCanvas.setAttribute('aria-hidden', 'true');
    (stage || document.body).appendChild(portalCanvas);

    // Construcción de los nodos 3D de la curva Catmull-Rom centrípeta a través de las cámaras de resonancia
    const catalogProjects = Array.isArray(catalogue.projects) && catalogue.projects.length ? catalogue.projects : [{ slug: 'origin' }];
    const numChambers = catalogProjects.length;
    const WAYPOINTS = [];
    for (let i = 0; i < numChambers; i++) {
      const theta = (i / numChambers) * Math.PI * 2;
      const radius = 18.0 + (i % 2 === 0 ? 2.4 : -2.1);
      const x = Math.sin(theta) * radius;
      const y = Math.cos(theta * 2.0) * 3.2 + (i % 3 - 1) * 1.15;
      const z = -i * 6.5 + Math.cos(theta) * 4.2;
      WAYPOINTS.push({ x, y, z, slug: catalogProjects[i].slug, chamberIndex: i });
    }

    // Interpolador cúbico de Catmull-Rom 3D (tensión 0.5) y derivada tangencial analítica
    function catmullRomScalar(p0, p1, p2, p3, t) {
      const t2 = t * t;
      const t3 = t2 * t;
      return 0.5 * (
        (2 * p1) +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3
      );
    }

    function catmullRomDerivative(p0, p1, p2, p3, t) {
      const t2 = t * t;
      return 0.5 * (
        (-p0 + p2) +
        2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * t +
        3 * (-p0 + 3 * p1 - 3 * p2 + p3) * t2
      );
    }

    function evaluateAt(uRaw) {
      const n = WAYPOINTS.length;
      const u = ((uRaw % 1) + 1) % 1;
      const scaled = u * n;
      const seg = Math.floor(scaled) % n;
      const localT = scaled - Math.floor(scaled);

      const p0 = WAYPOINTS[(seg - 1 + n) % n];
      const p1 = WAYPOINTS[seg];
      const p2 = WAYPOINTS[(seg + 1) % n];
      const p3 = WAYPOINTS[(seg + 2) % n];

      const x = catmullRomScalar(p0.x, p1.x, p2.x, p3.x, localT);
      const y = catmullRomScalar(p0.y, p1.y, p2.y, p3.y, localT);
      const z = catmullRomScalar(p0.z, p1.z, p2.z, p3.z, localT);

      const dx = catmullRomDerivative(p0.x, p1.x, p2.x, p3.x, localT);
      const dy = catmullRomDerivative(p0.y, p1.y, p2.y, p3.y, localT);
      const dz = catmullRomDerivative(p0.z, p1.z, p2.z, p3.z, localT);
      const len = Math.hypot(dx, dy, dz) || 1;
      const tx = dx / len, ty = dy / len, tz = dz / len;

      // Inversión de ejes: el desplazamiento vertical invierte pitch/yaw en el umbral del portal y genera alabeo (roll)
      const portalWave = Math.sin(localT * Math.PI);
      const axisInversion = Number((Math.cos(localT * Math.PI * 2) * -1).toFixed(4));
      const yaw = Number((Math.atan2(tx, -tz) * (180 / Math.PI)).toFixed(3));
      const pitch = Number((-Math.asin(clamp(ty, -1, 1)) * (180 / Math.PI) * axisInversion).toFixed(3));
      const roll = Number((tx * -14.5 * portalWave).toFixed(3));
      const portalAperture = Number(Math.pow(portalWave, 1.35).toFixed(4));

      return {
        u: Number(u.toFixed(6)),
        chamberIndex: seg,
        chamberSlug: p1.slug,
        nextChamberSlug: p2.slug,
        position: { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)), z: Number(z.toFixed(3)) },
        tangent: { x: Number(tx.toFixed(4)), y: Number(ty.toFixed(4)), z: Number(tz.toFixed(4)) },
        euler: { pitch, yaw, roll },
        axisInversion,
        portalAperture
      };
    }

    const portalState = {
      backend: 'catmull-rom-3d-portal-fbo',
      waypointCount: WAYPOINTS.length,
      u: 0,
      targetU: 0,
      velocityU: 0,
      portalTargetSize: 512,
      portalFrameCount: 0,
      hasSecondaryRenderTarget: false,
      pose: evaluateAt(0)
    };

    let glPortal = null;
    let portalFBO = null;
    let portalSceneProgram = null;
    let portalCompositeProgram = null;
    let portalRaf = null;

    function initPortalWebGL() {
      try {
        if (typeof window === 'undefined' || !window.WebGLRenderingContext) return false;
        const params = { alpha: true, depth: false, stencil: false, antialias: false, preserveDrawingBuffer: false };
        glPortal = portalCanvas.getContext('webgl2', params) || portalCanvas.getContext('webgl', params);
        if (!glPortal) return false;

        const vs = `
          attribute vec2 aPos;
          varying vec2 vUv;
          void main() {
            vUv = aPos * 0.5 + 0.5;
            gl_Position = vec4(aPos, 0.0, 1.0);
          }
        `;

        // Pase 1 (Secondary RenderTarget FBO): Neutralizado (Cero halos o velos cromáticos superpuestos)
        const innerWorldFS = `
          precision highp float;
          void main() {
            gl_FragColor = vec4(0.0);
          }
        `;

        // Pase 2 (Composite): Neutralizado (Transparencia absoluta para preservar la pureza de la obra)
        const compositeFS = `
          precision highp float;
          void main() {
            gl_FragColor = vec4(0.0);
          }
        `;

        const compile = (type, src) => {
          const sh = glPortal.createShader(type);
          glPortal.shaderSource(sh, src);
          glPortal.compileShader(sh);
          return sh;
        };
        const link = (fsSrc) => {
          const prog = glPortal.createProgram();
          glPortal.attachShader(prog, compile(glPortal.VERTEX_SHADER, vs));
          glPortal.attachShader(prog, compile(glPortal.FRAGMENT_SHADER, fsSrc));
          glPortal.bindAttribLocation(prog, 0, 'aPos');
          glPortal.linkProgram(prog);
          return prog;
        };

        portalSceneProgram = link(innerWorldFS);
        portalCompositeProgram = link(compositeFS);

        const buf = glPortal.createBuffer();
        glPortal.bindBuffer(glPortal.ARRAY_BUFFER, buf);
        glPortal.bufferData(glPortal.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), glPortal.STATIC_DRAW);
        glPortal.enableVertexAttribArray(0);
        glPortal.vertexAttribPointer(0, 2, glPortal.FLOAT, false, 0, 0);

        // Creación del RenderTarget secundario (512x512 FBO)
        const tex = glPortal.createTexture();
        glPortal.bindTexture(glPortal.TEXTURE_2D, tex);
        glPortal.texParameteri(glPortal.TEXTURE_2D, glPortal.TEXTURE_MIN_FILTER, glPortal.LINEAR);
        glPortal.texParameteri(glPortal.TEXTURE_2D, glPortal.TEXTURE_MAG_FILTER, glPortal.LINEAR);
        glPortal.texParameteri(glPortal.TEXTURE_2D, glPortal.TEXTURE_WRAP_S, glPortal.CLAMP_TO_EDGE);
        glPortal.texParameteri(glPortal.TEXTURE_2D, glPortal.TEXTURE_WRAP_T, glPortal.CLAMP_TO_EDGE);
        glPortal.texImage2D(glPortal.TEXTURE_2D, 0, glPortal.RGBA, 512, 512, 0, glPortal.RGBA, glPortal.UNSIGNED_BYTE, null);

        const fbo = glPortal.createFramebuffer();
        glPortal.bindFramebuffer(glPortal.FRAMEBUFFER, fbo);
        glPortal.framebufferTexture2D(glPortal.FRAMEBUFFER, glPortal.COLOR_ATTACHMENT0, glPortal.TEXTURE_2D, tex, 0);
        glPortal.bindFramebuffer(glPortal.FRAMEBUFFER, null);

        portalFBO = { fbo, texture: tex, size: 512 };
        portalState.hasSecondaryRenderTarget = true;
        portalCanvas.width = innerWidth || 1280;
        portalCanvas.height = innerHeight || 800;
        return true;
      } catch {
        return false;
      }
    }

    function applySplinePoseToStage(pose) {
      portalState.pose = pose;
      portalState.portalFrameCount++;
      const targetEl = stage || document.documentElement;
      targetEl.style.setProperty('--spline-u', String(pose.u));
      targetEl.style.setProperty('--spline-x', `${pose.position.x}px`);
      targetEl.style.setProperty('--spline-y', `${pose.position.y}px`);
      targetEl.style.setProperty('--spline-z', `${pose.position.z}px`);
      targetEl.style.setProperty('--spline-pitch', `${pose.euler.pitch}deg`);
      targetEl.style.setProperty('--spline-yaw', `${pose.euler.yaw}deg`);
      targetEl.style.setProperty('--spline-roll', `${pose.euler.roll}deg`);
      targetEl.style.setProperty('--portal-aperture', String(pose.portalAperture));
      targetEl.style.setProperty('--axis-inversion', String(pose.axisInversion));

      if (glPortal && portalFBO && portalSceneProgram && portalCompositeProgram && !reduced.matches) {
        // Halos eliminados: cero dibujo WebGL superpuesto para pureza matérica absoluta y 0% GPU
      }
    }

    // Ley 1 & 2 & 4 (INV_C5_SCROLL_SUBSTEP_DYNAMICS): Sub-step 2nd-order dt-invariant inertial follow y reposo a 0% CPU
    let splineLastTime = 0;
    function stepSplineRig(now = performance.now()) {
      portalRaf = null;
      const dt = frameDt(splineLastTime, now);
      splineLastTime = now;
      const s = spring(portalState.u, portalState.velocityU, portalState.targetU, dt, SPRINGS.touch);
      portalState.u = s.x;
      portalState.velocityU = s.v;
      if (reduced.matches || (Math.abs(portalState.targetU - portalState.u) < 0.00015 && Math.abs(portalState.velocityU) < 0.0048)) {
        portalState.u = portalState.targetU;
        portalState.velocityU = 0;
        splineLastTime = 0;
        applySplinePoseToStage(evaluateAt(portalState.u));
        return;
      }
      applySplinePoseToStage(evaluateAt(portalState.u));
      portalRaf = requestAnimationFrame(stepSplineRig);
    }

    function scheduleSplineRig() {
      if (portalRaf === null) {
        portalRaf = requestAnimationFrame(stepSplineRig);
      }
    }

    function pushWheel(deltaY = 100, deltaX = 0) {
      // Inversión de ejes: el impulso vertical/horizontal empuja el rig a lo largo de la curva Catmull-Rom 3D
      const dominant = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : -deltaX;
      const stepU = dominant * 0.00065;
      portalState.targetU = ((portalState.targetU + stepU) % 1 + 1) % 1;
      if (reduced.matches) {
        portalState.u = portalState.targetU;
        applySplinePoseToStage(evaluateAt(portalState.u));
      } else {
        scheduleSplineRig();
      }
      return portalState.pose;
    }

    initPortalWebGL();
    applySplinePoseToStage(evaluateAt(0));

    addEventListener('wheel', e => {
      pushWheel(e.deltaY, e.deltaX);
    }, { passive: true });

    addEventListener('scroll', () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      portalState.targetU = clamp(scrollY / maxScroll, 0, 1);
      scheduleSplineRig();
    }, { passive: true });

    addEventListener('resize', () => {
      if (glPortal) {
        portalCanvas.width = innerWidth || 1280;
        portalCanvas.height = innerHeight || 800;
      }
    }, { passive: true });

    window.NAROA_SPLINE_PORTAL = {
      evaluateAt,
      pushWheel,
      stepFrame: stepSplineRig,
      getState: () => ({
        ...portalState,
        pose: { ...portalState.pose }
      })
    };

    // V2 (#1): Lente de «Liquid Glass» Refractiva con Dispersión Cromática (IOR)
    if (!document.querySelector('[data-liquid-lens]')) {
      const lens = document.createElement('div');
      lens.className = 'naroa-liquid-lens';
      lens.setAttribute('data-liquid-lens', '');
      lens.setAttribute('aria-hidden', 'true');
      document.body.appendChild(lens);
      const lensState = { x: -200, y: -200, vx: 0, vy: 0, tx: -200, ty: -200, lastTime: 0, ior: 1.48, dispersion: 0.032, active: false, raf: null };
      function stepLens(now = performance.now()) {
        lensState.raf = null;
        if (reduced.matches) return;
        const dt = frameDt(lensState.lastTime, now);
        lensState.lastTime = now;
        let s = spring(lensState.x, lensState.vx, lensState.tx, dt, SPRINGS.touch); lensState.x = s.x; lensState.vx = s.v;
        s = spring(lensState.y, lensState.vy, lensState.ty, dt, SPRINGS.touch); lensState.y = s.x; lensState.vy = s.v;
        const settled = Math.hypot(lensState.tx - lensState.x, lensState.ty - lensState.y) <= 0.35 && Math.hypot(lensState.vx, lensState.vy) <= 10.8;
        if (settled) {
          lensState.x = lensState.tx;
          lensState.y = lensState.ty;
          lensState.vx = lensState.vy = 0;
          lensState.lastTime = 0;
        }
        // El estirón se calcula, como antes, con la velocidad por fotograma de 60 Hz.
        const velMag = Math.hypot(lensState.vx, lensState.vy) / 60;
        const stretch = clamp(velMag * 0.012, 0, 0.18);
        const angle = velMag > 0.05 ? Math.atan2(lensState.vy, lensState.vx) * (180 / Math.PI) : 0;
        lens.style.transform = `translate3d(${(lensState.x - 42).toFixed(1)}px,${(lensState.y - 42).toFixed(1)}px,0) rotate(${angle.toFixed(1)}deg) scale(${(1 + stretch).toFixed(3)},${(1 - stretch * 0.5).toFixed(3)})`;
        if (!settled && window.WebGLRenderingContext) {
          lensState.raf = requestAnimationFrame(stepLens);
        }
      }
      // La lente está retirada en app.css (display: none): oculta, no se calcula. Y un solo bucle a la vez: antes
      // cada movimiento del ratón abría otro sin cerrar el anterior.
      let lensHidden = null;
      addEventListener('pointermove', e => {
        if (reduced.matches || e.pointerType === 'touch') return;
        if (lensHidden === null) lensHidden = getComputedStyle(lens).display === 'none';
        if (lensHidden) return;
        lensState.tx = e.clientX;
        lensState.ty = e.clientY;
        if (!lensState.active) {
          lensState.x = e.clientX;
          lensState.y = e.clientY;
          lensState.active = true;
          lens.classList.add('is-active');
        }
        const target = e.target;
        const isInteractive = target?.closest?.('a,button,summary,[data-open-photos],[data-open-story]');
        lens.classList.toggle('is-interactive', Boolean(isInteractive));
        if (lensState.raf === null) lensState.raf = requestAnimationFrame(stepLens);
      }, { passive: true });
      window.NAROA_LIQUID_LENS = {
        getState: () => ({ ...lensState })
      };
    }
  })();

  // V2: Walking Gallery · Cursor Magnético de Cromos en Trayectoria
  (() => {
    const timeline = document.querySelector('.career .timeline');
    if (!timeline) return;

    let cursorDeck = document.querySelector('#timeline-cursor-cards');
    if (!cursorDeck) {
      cursorDeck = document.createElement('aside');
      cursorDeck.id = 'timeline-cursor-cards';
      cursorDeck.className = 'timeline-cursor-cards';
      cursorDeck.setAttribute('aria-hidden', 'true');
      document.body.appendChild(cursorDeck);
    }

    const isFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    let activeEntry = null;
    let targetX = -400, targetY = -400;
    let currentX = -400, currentY = -400;
    let velX = 0, lastX = 0;
    let rot = 0;
    let rafId = null;
    let isVisible = false;

    function renderDeck(artworks) {
      if (!artworks || !artworks.length) {
        cursorDeck.innerHTML = '';
        cursorDeck.classList.remove('is-active');
        isVisible = false;
        return;
      }
      const count = artworks.length;
      cursorDeck.innerHTML = `
        <div class="cursor-cromo-deck count-${count}">
          ${artworks.slice(0, 3).map((art, idx) => {
            const rotDeg = count === 1 ? 0 : idx === 0 ? -6 : idx === 1 ? 5 : -1;
            const transX = count === 1 ? 0 : idx === 0 ? -18 : idx === 1 ? 16 : 0;
            const transY = count === 1 ? 0 : idx === 0 ? 0 : idx === 1 ? -4 : -8;
            return `
              <div class="cursor-cromo-card" style="--card-rot:${rotDeg}deg;--card-tx:${transX}px;--card-ty:${transY}px;z-index:${idx + 1};">
                <div class="cromo-paper">
                  <div class="cromo-photo">
                    <img src="${art.thumb}" alt="${art.title}" width="140" height="175" loading="eager" decoding="async">
                  </div>
                  <div class="cromo-caption">
                    <span class="cromo-name">${art.title}</span>
                    <span class="cromo-kicker">${art.medium || 'Obra'}</span>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
      cursorDeck.classList.add('is-active');
      isVisible = true;
    }

    let deckLast = 0;
    function tickPhysics(now = performance.now()) {
      rafId = null;
      if (!isVisible && Math.abs(currentX - targetX) < 1 && Math.abs(currentY - targetY) < 1) { deckLast = 0; return; }
      const dt = frameDt(deckLast, now);
      deckLast = now;
      const dx = targetX - currentX;
      const dy = targetY - currentY;
      currentX = follow(currentX, targetX, 0.18, dt);
      currentY = follow(currentY, targetY, 0.18, dt);
      // La baraja se inclina con la velocidad del puntero, contada por fotograma de 60 Hz.
      velX = (targetX - lastX) / Math.max(dt * 60, 0.25);
      lastX = targetX;
      const targetRot = Math.max(-14, Math.min(14, velX * 0.38));
      rot = follow(rot, targetRot, 0.12, dt);

      cursorDeck.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg)`;

      // Quieta, no gasta fotogramas: el próximo movimiento del puntero la despierta.
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(rot) > 0.05) {
        rafId = requestAnimationFrame(tickPhysics);
      } else deckLast = 0;
    }

    function onPointerMove(e) {
      if (!isFinePointer.matches) return;
      const offsetRight = (e.clientX + 220 < window.innerWidth);
      targetX = offsetRight ? e.clientX + 24 : e.clientX - 190;
      targetY = e.clientY - 95;

      if (!rafId) {
        rafId = requestAnimationFrame(tickPhysics);
      }
    }

    timeline.addEventListener('pointermove', onPointerMove, { passive: true });

    timeline.addEventListener('pointerleave', () => {
      activeEntry = null;
      cursorDeck.classList.remove('is-active');
      isVisible = false;
    }, { passive: true });

    const entries = timeline.querySelectorAll('.timeline-entry');
    entries.forEach(entry => {
      entry.addEventListener('pointerenter', () => {
        if (!isFinePointer.matches) return;
        if (entry.querySelector('.timeline-cards-strip')) return;
        if (activeEntry === entry) return;
        activeEntry = entry;
        try {
          const raw = entry.getAttribute('data-artworks');
          if (raw) {
            const arts = JSON.parse(raw);
            renderDeck(arts);
          }
        } catch {}
      }, { passive: true });
    });

    window.NAROA_TIMELINE_CROMOS = {
      getActive: () => activeEntry,
      renderDeck
    };
  })();

  // Avisos de temporada (fecha límite de encargos): cada línea se retira sola al pasar su día.
  document.querySelectorAll('[data-season-note]').forEach((note) => {
    const lines = [...note.querySelectorAll('[data-until]')];
    lines.forEach((line) => { if (Date.now() > new Date(line.dataset.until + 'T23:59:59').getTime()) line.hidden = true; });
    if (lines.every((line) => line.hidden)) note.hidden = true;
  });

  const isObraIndexRoute = location.pathname.replace(/\/$/, '') === BASE + '/obra';
  if (location.hash === '#indice' || isObraIndexRoute) openDialog('#index-dialog');
})();
