// Adapta la distribución al espacio real: cuántos caracteres entran a lo ancho con el tamaño de letra y el zoom de cada persona.
// No achica nada ni limita el zoom: marca <html> con clases y css/app.css reacomoda. Con la configuración normal no pone ninguna.
const root = document.documentElement, probe = document.createElement('b');
probe.className = 'medida'; probe.textContent = 'M'; probe.setAttribute('aria-hidden', 'true');
const ios = navigator.standalone !== undefined && navigator.maxTouchPoints > 0;
/** El iPhone no aplica su tamaño de texto a las páginas: se lo lee de la letra del sistema (17 px es el normal). */
function phoneText() {
  const e = document.createElement('i'); e.style.cssText = 'position:absolute;visibility:hidden;font:-apple-system-body'; document.body.append(e);
  const k = Math.min(2, parseFloat(getComputedStyle(e).fontSize) / 17); e.remove(); root.style.fontSize = k > 1.02 ? Math.round(k * 100) + '%' : '';
}
/** Decide la distribución. w y h: pantalla; rem: tamaño elegido (1 = normal); zoom: ampliación que el navegador suma por su cuenta. */
export function layout(w, h, rem = 1, zoom = 1) {
  const k = 16 * rem * zoom, side = w > h && h < 540 && w >= 400 && w / h > 1.2, rail = side ? 76 : 0, two = side && (w - rail) / k >= 35, ems = (two ? (w - rail) * 0.57 : Math.min(w - rail, side ? 760 : 560)) / k;
  return { echado: side, dos: two, angosto: ems < 19, estrecho: ems < 16.5 };
}
const after = new Set();
/** Avisa después de cada cambio de tamaño, ya reacomodado. */
export const onFit = f => { after.add(f); return () => after.delete(f); };

// ---------- Posición: lo que se estaba leyendo sigue a la vista ----------
let held = null, size = '', quiet = 0, marks = new Map();
const sizeOf = () => `${root.clientWidth}x${root.className}|${root.style.fontSize}`;
const content = () => { const m = document.getElementById('main'); return m && m.getClientRects().length ? m : null; };
function hold() {
  const m = content(); if (!m || Date.now() < quiet || size !== sizeOf()) return;
  const r = m.getBoundingClientRect(), x = r.left + r.width * (root.classList.contains('dos') ? 0.75 : 0.5), e = document.elementsFromPoint(x, 84).find(n => m.contains(n) && n !== m);
  marks = new Map([[size, scrollY]]); held = e && scrollY > 0 && !e.closest('.cover,.hero') ? { e, top: e.getBoundingClientRect().top } : null;
}
function restore() {
  if (marks.has(size)) scrollTo({ top: marks.get(size), behavior: 'instant' }); // volvió a la posición anterior
  else if (!held) scrollTo({ top: 0, behavior: 'instant' });
  else if (held.e.isConnected) scrollTo({ top: scrollY + held.e.getBoundingClientRect().top - Math.min(held.top, innerHeight / 3), behavior: 'instant' });
  marks.set(size, scrollY);
}

// ---------- Carruseles: queda la misma foto ----------
/** Recuerda qué lámina se ve y la vuelve a centrar cuando cambia el ancho. */
export function keepSlide(row) {
  let w = row.clientWidth, i = Math.round(row.scrollLeft / w) || 0;
  row.addEventListener('scroll', () => { if (row.clientWidth === w && w) i = Math.round(row.scrollLeft / w); }, { passive: true });
  new ResizeObserver(() => { const n = row.clientWidth; if (!n || n === w) return; w = n; row.scrollTo({ left: i * n, behavior: 'instant' }); }).observe(row);
}

/** Si los nombres del menú no entran en partes iguales, se reparten el ancho según su largo y, recién entonces, se ajustan. */
function menu() {
  const nav = document.getElementById('tabs'), links = [...nav.children]; if (!links[0].getClientRects().length) return;
  nav.classList.remove('justo'); nav.style.removeProperty('--ajuste');
  const side = root.classList.contains('echado'), need = links.map(a => { const g = document.createRange(); g.selectNodeContents(a.lastChild); return g.getBoundingClientRect().width; });
  const cell = links[0].clientWidth, sum = need.reduce((a, b) => a + b, 0), room = links.reduce((a, x) => a + x.clientWidth, 0) - 5 * 11;
  if (Math.max(...need) > cell - 2) { nav.classList.add('justo'); const k = side ? (cell - 4) / Math.max(...need) : room / sum; if (k < 1) nav.style.setProperty('--ajuste', k.toFixed(3)); }
}
function apply(first) {
  if (!document.body) return; if (!probe.isConnected) document.body.append(probe);
  if (ios) phoneText();
  const s = getComputedStyle(probe), rem = parseFloat(s.width) / 160 || 1, zoom = probe.getBoundingClientRect().height / parseFloat(s.width) * 10 || 1;
  const now = layout(root.clientWidth, root.clientHeight, rem, zoom); for (const k in now) root.classList.toggle(k, now[k]);
  root.style.setProperty('--z', zoom > 1.02 ? zoom.toFixed(3) : 1); menu();
  const next = sizeOf(); if (next === size) return; size = next; quiet = Date.now() + 700;
  if (!first) { restore(); after.forEach(f => f()); setTimeout(() => { if (size === sizeOf() && Date.now() >= quiet - 50 && !moved) restore(); }, 660); }
}
let moved = false, wait = 0;
const soon = () => { cancelAnimationFrame(wait); wait = requestAnimationFrame(() => { moved = false; apply(); }); };
export const refit = () => apply();
export function start() {
  apply(true); addEventListener('resize', soon); addEventListener('orientationchange', soon);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); }); document.fonts?.ready.then(() => menu());
  new ResizeObserver(soon).observe(probe); // cambió el tamaño de letra con la app abierta
  for (const t of ['touchmove', 'wheel', 'keydown', 'pointerdown']) addEventListener(t, () => { moved = true; quiet = 0; }, { passive: true });
  let t = 0; addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(hold, 120); }, { passive: true });
}
/** Al cambiar de pantalla no hay nada que conservar. */
export const forget = () => { held = null; marks = new Map([[size, scrollY]]); };
