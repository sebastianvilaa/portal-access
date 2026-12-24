import { S, kv, file, saved, settings } from './store.js';
import { choose, legible } from './logic.js';
// La foto de Inicio cambia en cada sesión y queda quieta mientras se navega. Sale de las ciudades que esta persona puede ver:
// las demás no llegan al teléfono. Lo que recuerda (última foto y la siguiente) está con los datos privados y se borra al salir.
const REST = 4 * 36e5; // el teléfono retoma la app sin reabrirla: después de cuatro horas cuenta como sesión nueva
let rec = { seen: [] }, have = new Set(), list = [];
const valid = c => (c.editorial?.portada || []).filter(p => /^media\/[a-z]+\/[\w.-]+$/.test(p?.path || '')).map(p => ({ ...p, city: c.id }));
const same = (a, b) => a.length === b.length && a.every((p, i) => p.path === b[i].path);
/** Las portadas de una ciudad durante el viaje, o las de todas. Sin portadas cargadas queda la foto fija de siempre. */
export function options(city) {
  const own = city ? valid(city) : [], all = own.length ? own : city ? [] : S.cities.flatMap(valid);
  if (all.length) return all; const one = city ? null : settings().hero || S.cities[0]?.hero_path || S.cities[0]?.cover_path; return one ? [{ path: one }] : [];
}
const keep = () => { if (S.cities.length) kv.set('portada', rec).catch(() => {}); };
function take(p) {
  rec = { ...rec, path: p.path, seen: [p.path, ...rec.seen.filter(x => x !== p.path)].slice(0, 60) };
  rec.next = choose(list, rec.seen)?.path; keep();
}
/** La siguiente se baja con anticipación: la próxima vez aparece al instante, también sin conexión. */
export const ahead = () => { if (rec.path) have.add(rec.path); if (rec.next && !have.has(rec.next) && !navigator.connection?.saveData) file(rec.next).then(() => have.add(rec.next)).catch(() => {}); };
/** Foto actual. Si dejó de corresponder (otra ciudad, otra selección o menos permisos) elige una nueva. */
export function pick(city) {
  const l = options(city); if (!l.length) return null;
  const moved = !same(l, list); list = l; let p = l.find(x => x.path === rec.path);
  if (!p) { p = fresh(l); take(p); } else if (moved && !l.some(x => x.path === rec.next)) { rec.next = choose(l, rec.seen)?.path; keep(); }
  return p;
}
function fresh(l) {
  const next = l.find(p => p.path === rec.next && p.path !== rec.seen[0]) || choose(l, rec.seen);
  if (have.has(next.path)) return next; const local = l.filter(p => have.has(p.path) && p.path !== rec.seen[0]);
  return !navigator.onLine && local.length ? choose(local, rec.seen) : next;
}
/** Al abrir la app. Recargar la página dentro de la misma sesión conserva la foto. */
export async function open(city, again = false) {
  if (again) sessionStorage.removeItem('portada');
  const sid = sessionStorage.getItem('portada') || crypto.randomUUID(); sessionStorage.setItem('portada', sid);
  rec = { seen: [], ...await kv.get('portada').catch(() => null) }; have = await saved().catch(() => new Set()); list = options(city);
  if (rec.sid !== sid) { rec.sid = sid; rec.path = null; }
  pick(city);
}
/** Si la foto no se pudo traer, una que ya esté en el teléfono. */
export function other(path) { const l = list.filter(p => p.path !== path && have.has(p.path)), p = choose(l, rec.seen); if (p) take(p); return p; }
let left = 0;
export const pause = () => { left = Date.now(); };
export const rested = () => { const long = left && Date.now() - left > REST; left = 0; return !!long; };

// ---------- Legibilidad ----------
/** Mide la foto detrás de cada texto y oscurece lo justo para que siempre se lea. La foto original no cambia. */
export function tone(img, box, anew) {
  const b = box.getBoundingClientRect(); if (!b.width || !img.naturalWidth) return;
  const w = 64, h = Math.max(1, Math.round(64 * b.height / b.width)), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = w; c.height = h;
  const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), [px, py] = getComputedStyle(img).objectPosition.split(' ').map(v => parseFloat(v) / 100);
  x.drawImage(img, (w - img.naturalWidth * k) * px, (h - img.naturalHeight * k) * py, img.naturalWidth * k, img.naturalHeight * k);
  const texts = [...box.querySelectorAll('.brand strong,.brand small,.count p,.count strong,.count em,.start,.when,.wx')].map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => [(r.left - b.left) / b.width, (r.top - b.top) / b.height, (r.right - b.left) / b.width, (r.bottom - b.top) / b.height]);
  const dim = legible(x.getImageData(0, 0, w, h).data, w, h, texts, box.classList.contains('cover') ? 'cover' : 'hero');
  if (anew || dim > (parseFloat(box.style.getPropertyValue('--dim')) || 0)) box.style.setProperty('--dim', dim.toFixed(3));
}
