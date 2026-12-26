import { instant, addDays, localDay, localTime } from './dates.js';
import { sortKey, km, norm } from './logic.js';

// Continuidad entre ciudades. Todo se calcula al dibujar, con los eventos y alojamientos que ya recibió esta persona: no se guarda nada.
const off = e => e.status === 'cancelado';
/** Un traslado cuenta como conexión solo si dice desde dónde y hasta dónde va: retirar equipaje no lo es. */
const moves = e => ['vuelo', 'tren'].includes(e.kind) || (e.kind === 'traslado' && !!e.details?.desde && !!e.details?.hasta);
/** Qué ciudades une un transporte. Pertenece a la de destino; la de origen es la anterior del recorrido. Sin ciudad, es la vuelta a casa. */
export function link(e, cities) {
  if (!moves(e)) return null;
  const i = cities.findIndex(c => c.id === e.city_id), c = cities[i];
  if (!c) { const from = e.city_id ? null : cities.filter(x => x.scope === e.scope && x.arrives <= e.day).at(-1); return from && e.day >= from.departs ? { from, to: null } : null; }
  if (e.day <= c.arrives) { const p = cities[i - 1]; return { from: p && e.day >= p.arrives ? p : null, to: c }; }
  const next = cities[i + 1];
  return next && e.day >= c.departs && norm(`${e.title} ${e.details?.hasta || ''}`).includes(norm(next.name)) ? { from: c, to: next } : null;
}
const lands = e => e.end_day || e.day;
const times = t => String(t || '').match(/\d\d:\d\d/g) || [];
const min = l => l.filter(Boolean).sort()[0], max = l => l.filter(Boolean).sort().at(-1);

/** Minutos de puerta a puerta estimados por distancia: a pie si es cerca; si no, un margen fijo más el viaje. Siempre redondeado hacia arriba. */
export function travel(a, b) {
  if (![a?.lat, a?.lng, b?.lat, b?.lng].every(Number.isFinite)) return null;
  const d = km(a, b) * 1.35;
  return Math.ceil((d <= 1.6 ? d * 15 : 20 + d * 3) / 5) * 5;
}
/** Cuándo conviene estar en la estación y salir del alojamiento. Solo con datos cargados: lo que no se puede calcular queda en null. */
export function exit(e, l) {
  if (!e.starts) return null;
  const d = e.details || {}, at = instant(e.day, e.starts, e.tz), be = d.anticipacion_min ? new Date(at - d.anticipacion_min * 6e4) : null;
  if (/^\d\d:\d\d$/.test(d.salida_alojamiento || '')) return { be, leave: instant(e.day, d.salida_alojamiento, e.tz), min: null };
  const m = be && l && travel(l.details, d);
  return { be, leave: m ? new Date(Math.floor((be - m * 6e4) / 3e5) * 3e5) : null, min: m || null };
}
const leaves = (e, l) => e.day === l.checkout_date || (e.day === addDays(l.checkout_date, 1) && !!e.starts && e.starts < '06:00');
/** La reserva que no se eligió: sigue activa hasta cancelarla donde se hizo, pero ya no es parte del itinerario. */
export const dropped = l => l.status === 'alternativa' && !!l.details?.descartada;
const overlap = (a, b) => a.city_id === b.city_id && a.scope === b.scope && a.checkin_date < b.checkout_date && b.checkin_date < a.checkout_date;
/** Reservas activas para las mismas noches: una sola elección por ciudad, igual que en Pendientes. */
export function choices({ lodgings, cities }) {
  const live = lodgings.filter(l => l.status !== 'cancelado' && !dropped(l)), both = live.filter(l => live.some(o => o !== l && overlap(o, l)));
  return cities.map(c => ({ city: c, opts: both.filter(l => l.city_id === c.id).sort((a, b) => a.name.localeCompare(b.name)) })).filter(g => g.opts.length);
}
/** Hasta cuándo se resuelve una reserva sin costo: su límite de cancelación gratuita y la víspera de su cobro. Primero, lo que vence antes. */
export function limits(l, tz, expenses = []) {
  const [, day, time] = /^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d))?$/.exec(l.details?.cancela_gratis || '') || [], out = day ? [{ l, type: 'cancela', day, time: time || '23:59' }] : [];
  for (const x of expenses) if (x.due_on && x.status !== 'pagado' && x.covers?.includes(l.id)) out.push({ l, type: 'cobro', day: addDays(x.due_on, -1), time: '23:59', cobro: x.due_on });
  return out.map(x => ({ ...x, tz, at: instant(x.day, x.time, tz) })).sort((a, b) => a.at - b.at);
}
/** El alojamiento del que se sale para tomar un transporte. Con dos reservas sin decidir todavía no se sabe. */
export function base(e, data) {
  const from = link(e, data.cities)?.from, l = from && data.lodgings.find(l => l.city_id === from.id && l.status === 'confirmado' && leaves(e, l));
  return l && !choices(data).some(g => g.opts.includes(l)) ? l : null;
}
/** Ingresos y salidas de cada alojamiento vigente, con lo oficial separado de lo recomendado. Una elección abierta es una sola fila, con sus opciones en `opts`. */
export function stays({ lodgings, events, cities }) {
  const legs = events.filter(e => !off(e)).map(e => ({ e, w: link(e, cities) })).filter(x => x.w).sort((a, b) => sortKey(a.e).localeCompare(sortKey(b.e))), out = [];
  for (const l of lodgings) {
    const c = cities.find(x => x.id === l.city_id); if (!c || l.status === 'cancelado' || dropped(l)) continue;
    // Salida: el primer tramo hacia cada destino. Puede haber dos si el grupo se separa.
    const first = new Map(); for (const { e, w } of legs) if (w.from === c && leaves(e, l) && !first.has(w.to?.id)) first.set(w.to?.id, e);
    const limit = times(l.checkout_time).at(-1) || null, end = limit && instant(l.checkout_date, limit === '00:00' ? '24:00' : limit, c.tz);
    const next = [...first.values()].map(e => { const x = exit(e, l); return { e, ...x, early: !!(e.starts && end && instant(e.day, e.starts, e.tz) < end), after: !!(x?.leave && end && x.leave > end) }; });
    const go = min(next.map(n => n.leave && localDay(c.tz, n.leave))), day = go && go < l.checkout_date ? go : l.checkout_date;
    out.push({ type: 'out', l, day, next, time: min([limit === '00:00' ? '23:59' : limit, ...next.flatMap(n => { const t = n.leave || n.be; return [t && localDay(c.tz, t) === day && localTime(c.tz, t), n.e.day === day && n.e.starts]; })]) || '12:00' });
    // Ingreso: después del último tramo que llega.
    const last = legs.filter(x => x.w.to === c && lands(x.e) >= l.checkin_date && lands(x.e) <= addDays(l.checkin_date, 1)).at(-1)?.e;
    const [open, shut] = times(l.checkin_time), at = last?.ends ? instant(lands(last), last.ends, last.end_tz || last.tz) : null;
    const from = open && instant(l.checkin_date, open, c.tz), to = shut && instant(shut <= open ? addDays(l.checkin_date, 1) : l.checkin_date, shut, c.tz);
    const when = !at ? null : to && at > to ? 'tarde' : to && +at + 36e5 > to ? 'justo' : from && +at + 36e5 <= from ? 'antes' : last.ends >= '21:00' || last.ends < '06:00' ? 'noche' : null;
    const d = last && lands(last) > l.checkin_date ? lands(last) : l.checkin_date;
    out.push({ type: 'in', l, day: d, arrival: last || null, when, time: max([d === l.checkin_date && (open || '14:00'), last && lands(last) === d && (last.ends || sortKey(last).slice(11).replace('23:58', ''))]) || '00:00' });
  }
  for (const { opts } of choices({ lodgings, cities })) for (const type of ['out', 'in']) {
    const rows = out.filter(s => s.type === type && opts.includes(s.l)), a = rows.find(s => s.l.status !== 'alternativa') || rows[0], same = rows.filter(s => s.day === a?.day); if (same.length < 2) continue;
    a.opts = opts.filter(l => same.some(s => s.l === l)); a.time = (type === 'in' ? max : min)(same.map(s => s.time));
    // Lo que depende de cuál se elija no se afirma: ni desde dónde salir, ni cómo cae la llegada si no es igual en todas.
    if (type === 'in') a.when = same.every(s => s.when === a.when) ? a.when : null; else a.next = a.next.map(n => ({ ...n, ...exit(n.e, null), early: same.every(s => s.next.find(x => x.e === n.e)?.early), after: false }));
    for (const s of same) if (s !== a) out.splice(out.indexOf(s), 1);
  }
  return out;
}
/**
 * Lista ordenada de lo que pasa en un día (todo el viaje) o en una ciudad (todos sus días).
 * Cada transporte aparece una sola vez; en un día se suma, además, la llegada del que salió el día anterior.
 */
export function agenda(data, { day, city }) {
  const { events, cities } = data, st = stays(data), rows = [];
  for (const e of events) {
    const w = link(e, cities);
    if (day ? e.day === day : e.city_id === city || w?.from?.id === city || w?.to?.id === city) {
      // Sin hora cargada, el transporte va entre la salida de un alojamiento y el ingreso al otro.
      const free = w && !e.starts && !e.part && st.find(s => s.type === 'out' && s.l.city_id === w.from?.id && s.day === e.day);
      rows.push({ e, day: e.day, key: free ? `${e.day} ${free.time} 1` : `${sortKey(e)} 1` });
    } else if (day && w && !off(e) && e.ends && lands(e) === day) rows.push({ e, lands: true, day, key: `${day} ${e.ends} 1` });
  }
  for (const s of st) if (day ? s.day === day : s.l.city_id === city) rows.push({ s, day: s.day, key: `${s.day} ${s.time} ${s.type === 'out' ? 0 : 2}` });
  return rows.sort((a, b) => a.key.localeCompare(b.key));
}

// Indicaciones para moverse: el formato está en indicaciones.js.
const vigente = (x, lodgings) => !x.alojamiento || lodgings.some(l => l.id === x.alojamiento && l.status !== 'cancelado' && !dropped(l));
export const caminos = (e, parte, lodgings) => [e.details?.indicaciones?.[parte] || []].flat().filter(x => x && vigente(x, lodgings));
/** Los transportes que explican cómo llegar a un alojamiento o cómo salir de él. */
export const deAlojamiento = (l, parte, events) => l.status === 'cancelado' || dropped(l) ? [] : events.filter(e => e.status !== 'cancelado').map(e => ({ e, l: caminos(e, parte, [l]).filter(x => x.alojamiento === l.id) })).filter(x => x.l.length).sort((a, b) => (a.e.day + (a.e.starts || '')).localeCompare(b.e.day + (b.e.starts || '')));
