import { addDays } from './dates.js';
import { agenda } from './flow.js';

/**
 * Guía de cada destino. Cuatro tipos de registro en la tabla guides, iguales para todas las ciudades:
 *
 * dia   body: { ciudad, dia, resumen, foto, estado: 'definido' | 'propuesta', recorrido: [lugar, …], bloques: [bloque, …] }
 *       bloque: { momento, titulo, nota, lugares: [lugar, …], cerca: [lugar, …], opciones: [lugar, …], consejos: [{ tipo, texto }], practico: [texto, …] }
 *       lugar: { evento: id } | { alojamiento: 'ingreso' | 'salida' } | { idea: id } | { nombre, texto, ver: [texto, …], duracion, lugar, estado, enlace, foto, traslado: id de evento, parte: 'ida' | 'viaje' | 'llegada' }
 * idea  body: { ciudad, resumen, especial, ver: [texto, …], duracion, lugar, lat, lng, precio, verificado, encaja, cambio: 'libre' | 'reemplaza', fotos, enlace, techo: true si sirve con lluvia }
 *
 * destacado body: { ciudad, resumen, especial, ver: [texto, …], duracion, lugar, lat, lng, fotos, enlace }, con ficha propia; o { ciudad, idea: id } o { ciudad, evento: id }, y resumen si hace falta otra bajada:
 *       el lugar ya tiene su ficha y se enlaza esa, sin repetir el contenido.
 *
 * comer body: { ciudad, momento: 'comer' | 'paso' | 'tomar' | 'ocasion', antojo, resumen, pedir: [texto, …], cerca, lugar, lat, lng, precio, puntaje, resenas, verificado, reserva, dias: [fecha, …], fotos, enlace }
 *       antojo: la palabra con la que alguien lo buscaría (Pastas, Pizza, Pub, Tragos). dias: fechas en que queda de paso. En la ciudad, lo típico va en editorial.platos: [{ nombre, texto }].
 *
 * Horarios, estados y reservas salen siempre de events y lodgings: la guía los cita, nunca los copia. Lo que está en el itinerario
 * y la guía no nombra, o ya tiene un horario en otro momento, se ubica solo en su momento del día, así que un cambio de último minuto nunca queda escondido.
 */
export const MOMENTOS = ['manana', 'mediodia', 'tarde', 'atardecer', 'noche'];
const TOPE = ['12:00', '15:00', '19:00', '21:00', '24:00'];
export const momentoDe = time => MOMENTOS[TOPE.findIndex(t => time < t)] || 'noche';
const VISITA = ['tour', 'actividad', 'comida'];
export const esVisita = e => VISITA.includes(e.kind) && e.status !== 'cancelado';
const visible = g => !g.body?.oculto;
export const ideas = (data, city) => data.guides.filter(g => g.kind === 'idea' && g.body.ciudad === city && visible(g));
/** Lo más representativo de la ciudad, en el orden cargado, con la ficha a la que lleva cada uno. Si lo que cita ya no está, no aparece. */
export const destacados = (data, city) => data.guides.filter(g => g.kind === 'destacado' && g.body.ciudad === city && visible(g)).sort((a, b) => a.position - b.position).map(g => {
  const { idea, evento, resumen } = g.body; if (!idea && !evento) return { id: g.id, title: g.title, resumen, foto: g.body.fotos?.[0], href: '#/idea/' + g.id };
  if (idea) { const i = ideas(data, city).find(x => x.id === idea); return i && { id: g.id, idea, title: g.title, resumen: resumen || i.body.resumen, foto: i.body.fotos?.[0], href: '#/idea/' + idea }; }
  const e = data.events.find(x => x.id === evento); return e && { id: g.id, title: g.title, resumen: resumen || e.description, foto: e.details?.fotos?.[0], href: '#/evento/' + evento };
}).filter(Boolean);
/** Las alternativas que no figuran ya entre los destacados, para no mostrar dos veces lo mismo en la ciudad. */
export const otras = (data, city) => { const ya = destacados(data, city).map(d => d.idea); return ideas(data, city).filter(g => !ya.includes(g.id)); };
/** Dónde comer y tomar algo, en el orden cargado. Con `day`, solo lo que queda de paso esa fecha. */
export const comida = (data, city, day) => data.guides.filter(g => g.kind === 'comer' && g.body.ciudad === city && visible(g) && (!day || g.body.dias?.includes(day))).sort((a, b) => a.position - b.position);
export const guiaDe = (data, city, day) => data.guides.find(g => g.kind === 'dia' && g.body.ciudad === city && g.body.dia === day && visible(g)) || null;

/** Fechas de una ciudad: todas las de la estadía, tengan o no algo cargado, y las de los transportes que caen afuera. */
export function fechas(data, c) {
  const l = new Set(agenda(data, { city: c.id }).map(r => r.day));
  for (let d = c.arrives; d <= c.departs; d = addDays(d, 1)) l.add(d);
  return [...l].sort();
}
const PARTE = { 'Mañana': 'manana', 'Mediodía': 'mediodia', 'Tarde': 'tarde', 'Atardecer': 'atardecer', 'Noche': 'noche' };
/** Sin hora ni momento cargados no se inventa uno: null queda al principio del día. */
const momentoFila = r => r.e && !r.e.starts ? PARTE[r.e.part] || (r.key.slice(11, 16) === '23:58' ? null : momentoDe(r.key.slice(11, 16))) : momentoDe(r.key.slice(11, 16));
/** Une lo que cuenta la guía con lo que hay en el itinerario. Sin `city`, el día entero, aunque se cambie de ciudad. */
export function armar(data, { day, city }) {
  const rows = city ? agenda(data, { city }).filter(r => r.day === day) : agenda(data, { day }), left = new Set(rows), blocks = [];
  const guias = (city ? [city] : data.cities.filter(c => c.arrives <= day && c.departs >= day).map(c => c.id)).map(id => guiaDe(data, id, day)).filter(Boolean);
  const take = r => { if (!r || !left.has(r)) return null; left.delete(r); return { row: r, key: r.key }; };
  for (const g of guias) for (const b of g.body.bloques || []) {
    const c = data.cities.find(x => x.id === g.body.ciudad); let key = '';
    const items = (b.lugares || []).map(x => {
      const i = x.evento ? take(rows.find(r => r.e?.id === x.evento && !(esVisita(r.e) && r.e.starts && momentoDe(r.e.starts) !== b.momento))) : x.alojamiento ? take(rows.find(r => r.s?.type === (x.alojamiento === 'ingreso' ? 'in' : 'out') && r.s.l.city_id === c.id && (r.s.opts || r.s.l.status !== 'alternativa'))) : { x, key };
      if (i) key = i.key; return i;
    }).filter(Boolean);
    blocks.push({ ...b, city: c.id, items });
  }
  for (const r of [...left]) {
    const m = momentoFila(r), id = r.s?.l.city_id || r.e.city_id; let b = blocks.filter(x => x.momento === m); b = b.find(x => x.city === id) || b[0];
    if (!b) blocks.push(b = { momento: m, city: id, items: [], solo: true });
    const at = b.items.findLastIndex(i => i.key <= r.key); b.items.splice(at + 1, 0, { row: r, key: r.key });
  }
  const n = b => MOMENTOS.indexOf(b.momento);
  return { day, guias, rows, blocks: blocks.map((b, i) => ({ b, i })).sort((p, q) => n(p.b) - n(q.b) || p.i - q.i).map(x => x.b) };
}
/** Fotos de un registro de la guía, estén donde estén. */
export function fotos(x) {
  if (!x || typeof x !== 'object') return [];
  return typeof x.path === 'string' ? [x] : Object.values(x).flatMap(fotos);
}
/** Enlace a Google Maps con todas las paradas, en orden. */
export function ruta(l, city) {
  const q = l.map(x => `${x.lugar || x.nombre || x}, ${city}`); if (q.length < 2) return null;
  const p = new URLSearchParams({ api: 1, travelmode: 'walking', origin: q[0], destination: q.at(-1) }); if (q.length > 2) p.set('waypoints', q.slice(1, -1).join('|'));
  return `https://www.google.com/maps/dir/?${p}`;
}
