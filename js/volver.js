// La flecha de volver lleva a la sección desde donde se entró, no a la última pantalla tocada.
// Cada entrada del historial guarda su camino (`up`): las secciones por las que se llegó, de la más general a la más cercana.
// El historial del teléfono se mantiene igual a ese camino, así el gesto de deslizar hace lo mismo que la flecha.
const ROOTS = ['inicio', 'viaje', 'explorar', 'docs', 'mas'], SHEETS = ['doc', 'evento', 'dia', 'idea', 'comer', 'lugar', 'alojamiento', 'elegir', 'ciudad'];
/** La pantalla, sin filtros ni pestañas: «#/mas/presupuesto?tramo=solo» es la misma que «#/mas/presupuesto». */
export const key = h => (h || '').split('?')[0].replace(/\/$/, '').replace(/^#?$/, '#/inicio');
const parts = h => key(h).slice(2).split('/'), kind = h => parts(h)[0];
const root = h => parts(h).length === 1 && ROOTS.includes(kind(h));
/** Pasar de un documento a otro, o de un día a otro, es seguir en el mismo nivel. */
const beside = (a, b) => kind(a) === kind(b) && SHEETS.includes(kind(a));
/** Camino lógico para quien entra directo por un enlace o un aviso. */
export function above(h, S) {
  const [a, b, c] = parts(h), city = id => id ? ['#/viaje', '#/ciudad/' + id] : ['#/viaje'], row = t => S[t]?.find(r => r.id === decodeURIComponent(b || ''));
  const l = root(h) ? [] : a === 'mas' ? b === 'escena' ? ['#/mas', '#/mas/admin'] : b === 'ayuda' && c ? ['#/mas', '#/mas/ayuda'] : ['#/mas'] : a === 'ciudad' ? ['#/viaje'] : ['dia', 'comer', 'elegir'].includes(a) ? city(b)
    : a === 'evento' ? city(row('events')?.city_id) : a === 'alojamiento' ? city(row('lodgings')?.city_id) : a === 'idea' ? city(row('guides')?.body?.ciudad) : a === 'resumen' ? ['#/inicio'] : a === 'doc' ? ['#/docs'] : ['lugar', 'grupo'].includes(a) ? ['#/explorar'] : ['#/inicio'];
  return l.map(x => ({ h: x }));
}
/** Camino de la pantalla `h` cuando se llega desde `from` ({ h, i, up }). */
export function path(from, h, S) {
  if (!from) return above(h, S); if (root(h)) return [];
  if (key(from.h) === key(h) || beside(from.h, h)) return from.up;
  const n = from.up.findIndex(x => key(x.h) === key(h));
  return n < 0 ? [...from.up, { h: from.h, i: from.i }] : from.up.slice(0, n);
}
/** Qué hacer al tocar un enlace: nada, retroceder hasta esa pantalla si ya está en el camino, reemplazar la actual o sumar una. */
export function step(from, h) {
  if (!from) return { how: 'push' }; if (from.h === h) return { how: 'stay' };
  if (key(from.h) === key(h)) return { how: 'replace' };
  const x = from.up.find(u => key(u.h) === key(h)); if (x) return x.i == null ? { how: 'replace' } : { how: 'go', by: x.i - from.i };
  return { how: beside(from.h, h) ? 'replace' : 'push' };
}

let cur = null, how = 'push', going = null, top = false;
const here = () => location.hash || '#/inicio';
/** Anota la pantalla actual en el historial. Devuelve su identificador y si se la abrió de nuevo, para empezar arriba. */
export function arrive(S, uuid) {
  const st = history.state, h = here(), again = top; top = false;
  if (st?.up) cur = { n: st.n, i: st.i, up: st.up, h };
  else { cur = { n: uuid(), i: !cur ? 0 : how === 'replace' ? cur.i : cur.i + 1, up: path(cur, h, S), h }; const { h: _, ...keep } = cur; history.replaceState(keep, ''); }
  how = 'push'; return { n: cur.n, again };
}
const replace = h => { if (here() === h) return; how = 'replace'; location.replace(h); };
/** Retrocede y, si hace falta, cambia el filtro de la pantalla a la que llega. Si el teléfono perdió el historial, va igual. */
function go(by, h) { going = { h, timer: setTimeout(() => { going = null; replace(h); }, 900) }; history.go(by); }
/** Se llama en cada cambio de pantalla. Devuelve false si todavía falta un paso para llegar. */
export function landed(S, uuid) {
  if (!going) return true; const { h, timer } = going; clearTimeout(timer); going = null;
  if (here() === h) return true;
  arrive(S, uuid); top = false; replace(h); return false;
}
/** Abre una pantalla. Con `instead` ocupa el lugar de la actual. */
export function open(h, instead) {
  if (going) return; const s = step(cur, h);
  if (s.how === 'go') { top = true; go(s.by, h); } else if (s.how === 'replace' || (instead && s.how === 'push')) replace(h); else if (s.how === 'push') location.hash = h;
}
export function back(S) {
  if (going) return; const up = cur?.up.at(-1) || above(here(), S).at(-1) || { h: '#/inicio' };
  if (up.i == null || up.i >= cur.i) replace(up.h); else go(up.i - cur.i, up.h);
}
/** Cambia el filtro sin volver a dibujar ni sumar un paso. */
export function filter(h) { history.replaceState(history.state, '', h); if (cur) cur.h = h; }
export function forget() { cur = null; history.replaceState(null, ''); }
