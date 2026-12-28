// Presentación por actos: cada acto tiene un audio ya mezclado y planos que entran en un segundo exacto de ese audio.
// Todo el contenido (textos, estilos, dibujos, fotos y sonido) llega de la base; acá solo está el reproductor.
// Con data.vertical, en un teléfono parado el lienzo ocupa toda la pantalla y el guion trae su propio diseño vertical (@container).
// Con data.horizontal, la función se ve siempre de costado (stage.js gira la caja en un teléfono parado) y --x dice cuánto sobra a cada lado del 16:9, para que los fondos lleguen al borde.
// data: { css, vertical, piezas: { nombre: html }, actos: [{ audio, seg, espera, bucle: [desde, hasta], planos: [{ en, clase, html, sale }] } | { video }] }
const DAY = 864e5, two = n => String(n).padStart(2, '0');
/** Reemplaza {{pieza}}, {hora} y {faltan:AAAA-MM-DD}. */
export function texto(t, piezas = {}, d = new Date()) {
  return t.replace(/\{\{([\w-]+)\}\}/g, (_, k) => piezas[k] || '').replace(/\{hora\}/g, `${d.getHours()}:${two(d.getMinutes())}`)
    .replace(/\{faltan:(\d+)-(\d+)-(\d+)\}/g, (_, y, m, x) => Math.max(0, Math.round((Date.UTC(y, m - 1, x) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / DAY)));
}
export const plano = (a, t) => { let k = 0; a.planos.forEach((p, i) => { if (p.en <= t + 0.005) k = i; }); return k; };
/** Punto del audio que corresponde al segundo t, contando las vueltas del final. */
export const enAudio = (a, t) => { const [x, y] = a.bucle || []; return y && t > y ? x + (t - x) % (y - x) : t; };
export const medios = d => [...new Set(JSON.stringify([d.piezas || {}, d.actos]).match(/media\/(?:family|solo)\/[a-z0-9-]+\.(?:jpg|png|webp)/g) || [])];
const cifra = n => Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, '.');

export function lienzo(box, data) {
  const host = document.createElement('div'); host.style.cssText = 'position:absolute;inset:0;display:grid;place-items:center' + (data.horizontal ? ';container-type:size;overflow:hidden' : ''); box.append(host);
  const root = host.attachShadow({ mode: 'open' }), sheet = new CSSStyleSheet();
  sheet.replaceSync(':host{color:#f1efe7}.lienzo{position:relative;width:min(100vw,177.78vh);aspect-ratio:16/9;overflow:hidden;container-type:size;background:#050505}.plano{position:absolute;inset:0;overflow:hidden}' + (data.vertical ? '@media(orientation:portrait){.lienzo{width:100%;height:100%;aspect-ratio:auto}}' : '') + (data.horizontal ? '.lienzo{width:min(100cqw,177.78cqh);overflow:visible}.plano{overflow:visible}' : '') + (data.css || '')); root.adoptedStyleSheets = [sheet];
  const el = document.createElement('div'); el.className = 'lienzo'; root.append(el);
  if (data.horizontal) { const mide = () => el.style.setProperty('--x', Math.max(0, (host.clientWidth - el.offsetWidth) / 2) + 'px'); mide(); new ResizeObserver(mide).observe(host); }
  return { root, el };
}
/** Dibuja un plano y lo deja en el instante `at` (en segundos desde que entra). */
export function pinta({ root, el }, data, p, at, url, when) {
  const s = document.createElement('section'); s.className = 'plano ' + (p.clase || ''); s.innerHTML = texto(p.html, data.piezas, when);
  for (const i of s.querySelectorAll('[data-m]')) i.src = url(i.dataset.m) || '';
  const old = [...el.children]; el.append(s);
  for (const o of old) { if (p.funde && !o.dataset.out) { o.dataset.out = 1; const f = o.animate({ opacity: [1, 0] }, { duration: p.funde * 1000, fill: 'both' }); f.onfinish = () => o.remove(); } else o.remove(); }
  if (at > 0.03) for (const a of root.getAnimations()) if (s.contains(a.effect.target)) a.currentTime = at * 1000;
  const nums = [...s.querySelectorAll('[data-cuenta]')].map(n => [n, ...n.dataset.cuenta.split(',').map(Number)]); cuentas(nums, at); return nums;
}
export function cuentas(nums, at) { for (const [n, a, b, d = 0, len = 1, lisa] of nums) { const k = Math.min(1, Math.max(0, (at - d) / len)), v = lisa ? String(Math.round(a + (b - a) * k)) : cifra(a + (b - a) * (1 - (1 - k) ** 3)); if (n.textContent !== v) n.textContent = v; } }

/** Mueve la función. La imagen sigue al audio; si el audio se corta, la imagen sigue y el audio la alcanza. */
export function funcion({ box, ctx, data, url, tunes }) {
  const L = lienzo(box, data), actos = data.actos; let i = -1, j = -1, base = 0, src = null, nums = [], raf = 0, over = false, held = 0, film = null, frozen = [];
  const largo = actos.map(a => a.seg || 0), antes = n => largo.slice(0, n).reduce((x, y) => x + y, 0), total = antes(actos.length);
  const now = () => ((held || performance.now()) - base) / 1000, late = () => ctx.outputLatency || 0;
  function sonar(t) {
    if (src) { const { s, g } = src; if (held) g.disconnect(); else g.gain.setTargetAtTime(0, ctx.currentTime, 0.03); s.stop(ctx.currentTime + 0.3); src = null; }
    const a = actos[i], b = tunes[a.audio]; if (!b) return; const s = ctx.createBufferSource(), g = ctx.createGain(), at = enAudio(a, t); s.buffer = b;
    if (a.bucle) { s.loop = true; [s.loopStart, s.loopEnd] = a.bucle; } if (t > 0.05) { g.gain.setValueAtTime(0, ctx.currentTime); g.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.03); } // Sin chasquido al entrar por la mitad.
    s.connect(g).connect(ctx.destination); if (at < b.duration) s.start(0, at); src = { s, g, t0: ctx.currentTime - t };
  }
  const congelar = () => { frozen = L.root.getAnimations().filter(a => a.playState === 'running'); frozen.forEach(a => a.pause()); };
  function ver(k, at) { j = k; const p = actos[i].planos[k]; nums = pinta(L, data, held ? { ...p, funde: 0 } : p, at, url); if (held) congelar(); }
  function ir(n, t = 0) {
    if (over || n < 0 || n >= actos.length) return; i = n; j = -1; base = (held || performance.now()) - t * 1000; film?.pause(); film = null; const a = actos[n];
    if (a.video) { if (src) { src.s.stop(); src = null; } nums = []; const v = film = document.createElement('video'), next = () => { if (film === v) ir(n + 1); }; v.src = url(a.video) || ''; v.playsInline = true; v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#050505'; v.onended = v.onerror = next; L.el.replaceChildren(v); if (!held) v.play().catch(next); return; }
    sonar(t); ver(plano(a, t), t - a.planos[plano(a, t)].en);
  }
  function paso() {
    if (over) return; raf = requestAnimationFrame(paso); if (held || film) return; const a = actos[i]; let t = now();
    if (src && ctx.state === 'running') { const gap = ctx.currentTime - src.t0 - late() - t; if (Math.abs(gap) > 0.3) sonar(t); else if (Math.abs(gap) > 0.04) { base -= gap * 1000; t = now(); } }
    if (t >= a.seg && !a.espera && i < actos.length - 1) return ir(i + 1);
    const k = plano(a, t); if (k !== j) ver(k, t - a.planos[k].en); cuentas(nums, t - a.planos[k].en);
  }
  return {
    empezar() { ir(0); raf = requestAnimationFrame(paso); },
    /** Adelante o atrás de a un plano, siempre con el audio en su lugar. */
    ir(d) { const a = actos[i], t = film ? 0 : now(); if (d > 0) return !film && j < a.planos.length - 1 ? ir(i, a.planos[j + 1].en) : ir(i + 1); if (film || (j < 1 && t < 1.5)) return ir(Math.max(0, i - 1)); ir(i, a.planos[t - a.planos[j].en > 1.5 ? j : Math.max(0, j - 1)].en); },
    pausa(on) { if (on) { held = performance.now(); film?.pause(); ctx.suspend(); congelar(); } else if (held) { base += performance.now() - held; held = 0; film?.play().catch(() => {}); ctx.resume(); frozen.forEach(a => a.play()); frozen = []; } },
    /** Salta a cualquier punto de la función. En pausa, muestra el cuadro y sigue en pausa. */
    saltar(seg) { let n = 0; const t = Math.min(Math.max(0, seg), total - 0.05); while (n < actos.length - 1 && t >= antes(n + 1)) n++; ir(n, t - antes(n)); },
    /** Dónde va: segundos recorridos, total y si está detenida esperando que alguien toque para seguir. */
    donde() { const a = actos[i], t = film ? 0 : now(); return { seg: antes(i) + Math.min(t, largo[i]), total, espera: !film && !!a.espera && i < actos.length - 1 && j === a.planos.length - 1 && t - a.planos[j].en > 2 }; },
    cerrar() { over = true; cancelAnimationFrame(raf); film?.pause(); },
  };
}
