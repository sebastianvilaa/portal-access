import { localDay, daysBetween, addDays, dateText, instant, HOME_TZ } from './dates.js';

/** Fase del viaje según las ciudades que esta persona puede ver. */
export function phase(settings, cities, now = new Date(), forcedDay = null) {
  const start = settings.start || cities[0]?.arrives, last = cities.at(-1);
  if (!start || !last) return { name: 'vacio' };
  const home = forcedDay || localDay(settings.home_tz || HOME_TZ, now);
  if (home < start) return { name: 'antes', days: daysBetween(home, start), start };
  const today = forcedDay || localDay(last.tz, now), end = settings.end && settings.end > last.departs ? settings.end : last.departs;
  // El viaje termina cuando el último día pasó también en casa: la vuelta se vuela con el reloj de allá ya en el día siguiente.
  if (today > end && home > end) return { name: 'despues', start };
  // Se cambia de ciudad cuando el día de llegada empezó también en el lugar de donde se viene. Si no, a la noche de la salida
  // la pantalla ya mostraría el día siguiente del destino, sin el vuelo que falta tomar.
  let current = null, day = home, from = home;
  for (const c of cities) { const d = forcedDay || localDay(c.tz, now); if (c.arrives > d || c.arrives > from) break; current = c; day = d; from = d; }
  return { name: 'durante', city: current, day: current && day > end ? end : day, start };
}
export const cityDays = c => daysBetween(c.arrives, c.departs) + 1;
const partOrder = { 'Mañana': '08:59', 'Mediodía': '12:59', 'Tarde': '15:59', 'Atardecer': '19:59', 'Noche': '20:59' };
export const sortKey = e => `${e.day} ${e.starts || partOrder[e.part] || '23:58'}`;
export const byTime = (a, b) => sortKey(a).localeCompare(sortKey(b));
export function nextEvent(events, now = new Date()) {
  return events.filter(e => e.starts && !['cancelado', 'libre'].includes(e.status))
    .map(e => ({ e, at: instant(e.day, e.starts, e.tz) })).filter(x => x.at > now).sort((a, b) => a.at - b.at)[0] || null;
}
/** De los planes de un día, el que está en curso o el próximo. Si ya pasaron todos, el último. */
export function current(list, now = new Date()) {
  const l = list.filter(e => !['cancelado', 'libre'].includes(e.status));
  const until = e => e.ends ? instant(e.end_day || e.day, e.ends, e.end_tz || e.tz) : e.starts ? new Date(+instant(e.day, e.starts, e.tz) + 36e5) : instant(e.day, { 'Mañana': '12:00', 'Mediodía': '15:00', 'Tarde': '20:00', 'Atardecer': '21:00' }[e.part] || '23:59', e.tz);
  return l.find(e => until(e) > now) || l.at(-1) || null;
}
export function km(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
export const showKm = d => d < 1 ? `${Math.round(d * 100) * 10} m` : `${d.toFixed(1).replace('.', ',')} km`;
/** Convierte con un tipo de referencia; null si falta la moneda. rates: unidades por 1 USD. */
export function convert(amount, from, to, rates) {
  const a = from === 'USD' ? 1 : rates?.[from], b = to === 'USD' ? 1 : rates?.[to];
  return a && b ? amount / a * b : null;
}
/** Cuánto vale un gasto en USD, ya descontado lo reintegrado. El débito real manda; lo convertido y lo estimado es aproximado.
 *  usd es null si falta el importe (falta: true) o la cotización de su moneda. */
export function value(x, rates) { const v = worth(x, rates); return v.usd == null ? v : { ...v, usd: Math.round(v.usd * 100) / 100 }; } // al centavo: así lo que se ve en cada gasto suma justo el total
function worth(x, rates) {
  const real = x.usd_charged != null, back = Number(x.refunded || 0), amount = Number(x.amount || 0);
  if (!real && x.amount == null) return { usd: null, falta: true };
  // Del débito se descuenta la misma proporción que se reintegró: no depende de la cotización de hoy.
  if (real) return { usd: Number(x.usd_charged) * (amount ? Math.max(0, 1 - back / amount) : 1), real, approx: x.currency !== 'USD' && back > 0 && back < amount };
  return { usd: convert(amount - back, x.currency, 'USD', rates), approx: x.currency !== 'USD' || x.status === 'estimado' };
}
/** Suma en USD y en cada moneda original. Las alternativas no cuentan; lo que no se puede sumar queda aparte. */
export function sum(expenses, rates) {
  const out = { usd: 0, approx: false, own: {}, n: 0, faltan: [], sinCotizacion: [] };
  for (const x of expenses) if (!x.alternative) {
    const v = value(x, rates); out.n++;
    if (v.falta) { out.faltan.push(x); continue; }
    if (x.amount != null) out.own[x.currency] = Math.round(((out.own[x.currency] || 0) + Number(x.amount) - Number(x.refunded || 0)) * 100) / 100;
    if (v.usd == null) { out.sinCotizacion.push(x); continue; }
    out.usd += v.usd; out.approx ||= v.approx;
  }
  out.usd = Math.round(out.usd * 100) / 100; return out;
}
/** Lo pagado y lo que falta de un grupo, en dólares enteros que suman justo el total que se muestra. Lo que no tiene importe se cuenta aparte, nunca como cero. */
export function split(expenses, rates) {
  const of = f => sum(expenses.filter(f), rates), all = of(() => true), paid = of(x => x.status === 'pagado'), left = of(x => x.status !== 'pagado'), total = Math.round(all.usd), p = left.usd ? Math.round(paid.usd) : total;
  const part = (s, usd) => ({ usd, exact: s.usd, approx: s.approx, n: s.n, known: s.n - s.faltan.length - s.sinCotizacion.length, faltan: s.faltan.length, sinCotizacion: s.sinCotizacion.length });
  return { all, total, paid: part(paid, p), left: part(left, total - p) };
}
export const feature = (me, settings, name) => me?.role === 'admin' || (me?.flags?.[name] ?? settings?.flags?.[name] ?? false);
export const money = role => role === 'admin' || role === 'budget';
/** Las viejas copias sin importes siguen guardadas en la base, pero la app ofrece solo el original. */
export const COPY = 'Copia sin importes';
export const originals = docs => docs.filter(d => d.source !== COPY);

/** Primero lo que vence antes; lo que no tiene fecha límite va por el día de la visita. */
export const sortTasks = l => { const k = t => `${t.due_on || '9999'} ${t.kind === 'opcional' ? 1 : 0} ${t.day || '9999'} ${t.title}`; return [...l].sort((a, b) => k(a).localeCompare(k(b))); };

// ---------- Documentos ----------
export const norm = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Documentos que sirven para un evento. Un mismo billete puede cubrir varios vuelos: details.pasaje_de apunta al primero. */
export function docsFor(e, docs) {
  const d = e.details || {};
  return docs.filter(x => x.event_id && (x.event_id === e.id || x.event_id === d.pasaje_de) && !(d.viajan && x.passenger && !d.viajan.includes(x.passenger)));
}
/** Próximo traslado con pasaje cargado. Se mantiene hasta la hora de llegada. */
export function nextTicket(events, docs, now = new Date()) {
  const tickets = docs.filter(d => d.kind === 'pasaje');
  return [...events].filter(e => e.status !== 'cancelado').sort(byTime).map(e => ({ e, docs: docsFor(e, tickets), until: e.ends ? instant(e.end_day || e.day, e.ends, e.end_tz || e.tz) : instant(e.end_day || e.day, '23:59', e.end_tz || e.tz) }))
    .find(x => x.docs.length && x.until > now) || null;
}
/** Agrupa por ciudad y en orden cronológico. Los pasajes de un mismo viaje forman una sola fila. */
export function docGroups(docs, events, cities) {
  const ev = new Map(events.map(e => [e.id, e])), rows = new Map();
  for (const d of docs) {
    const e = ev.get(d.event_id), k = e && d.kind === 'pasaje' ? `${e.id} ${norm(d.title)}` : d.id;
    if (!rows.has(k)) rows.set(k, { key: k, kind: d.kind, title: d.title, event: e || null, city: d.city_id || e?.city_id || '', docs: [] });
    rows.get(k).docs.push(d);
  }
  const at = r => r.event ? sortKey(r.event) : '9999', order = [...cities.map(c => c.id), ''];
  return order.map(id => ({ id, name: cities.find(c => c.id === id)?.name || 'Generales', items: [...rows.values()].filter(r => (order.includes(r.city) ? r.city : '') === id).sort((a, b) => at(a).localeCompare(at(b)) || a.title.localeCompare(b.title)).map(r => ({ ...r, docs: r.docs.sort((a, b) => String(a.passenger || '').localeCompare(String(b.passenger || ''))) })) })).filter(g => g.items.length);
}

// ---------- Estado de vuelos ----------
// National Rail da los motivos en inglés y en frases fijas. Se resume la causa, y la frase original queda al lado.
const CAUSE = [[/strike|industrial action/, 'medida de fuerza'], [/hit by a train|casualty|emergency services|police|ambulance|taken ill/, 'incidente con personas o emergencia'], [/trespass|people on the (line|railway|track)/, 'personas en la vía'], [/animal|cattle|sheep|deer|bird/, 'animales en la vía'], [/train crew|driver|guard|conductor|staff/, 'falta de personal'], [/signal/, 'falla de señalización'], [/points/, 'falla en un cambio de vías'], [/level crossing/, 'problema en un paso a nivel'],
  [/overhead|electric|power/, 'problema eléctrico'], [/snow|\bice\b|flood|wind|storm|rain|weather|heat|high temperature|fog|leaves|tree|landslip/, 'clima u obstáculos en la vía'], [/engineering work|track|rail\b|bridge/, 'problema u obras en la vía'], [/late[- ]running|another train|in front of|earlier|extra stops|late arrival|congestion/, 'demora de otro tren'], [/fault (on|with) (this|a) train|broken down|train fault|technical|repair/, 'avería del tren']];
export const reason = t => { if (!t) return null; const s = t.toLowerCase().replace(/^.*?\b(delayed|cancelled)\b/, ''); return { es: CAUSE.find(([r]) => r.test(s))?.[1] || null, en: t }; };
const FLIGHT = { scheduled: 'Programado', active: 'En vuelo', landed: 'Aterrizó', cancelled: 'Cancelado', diverted: 'Desviado', incident: 'Con novedades' };
/** Las horas llegan como hora local de cada aeropuerto. "was" es la programada, si cambió. */
/** Lo que se muestra de un vuelo o de un tren. */
export function flightView(f, now = new Date(), train = false) {
  const d = f.data, hour = t => t?.slice(11, 16) || null;
  const side = p => { const t = p?.actual || p?.estimated || p?.scheduled; return { time: hour(t), was: p?.scheduled && t !== p.scheduled ? hour(p.scheduled) : null, real: !!p?.actual, terminal: p?.terminal, gate: p?.gate, belt: p?.belt, platform: p?.platform }; };
  const late = d.dep?.delay >= (train ? 3 : 15) && d.status === 'scheduled', bad = ['cancelled', 'diverted', 'incident'].includes(d.status);
  return { label: d.corta ? 'No llega a destino' : d.unknown ? 'Demorado, sin hora' : late ? `Demorado ${d.dep.delay} min` : train && d.status === 'scheduled' ? 'En horario' : FLIGHT[d.status] || 'Sin estado informado', tone: bad ? 'bad' : late || d.unknown ? 'late' : '', why: reason(d.motivo), dep: side(d.dep), arr: side(d.arr), old: d.status !== 'landed' && now - new Date(f.checked_at) > (train ? 0.5 : 3) * 36e5 };
}
/** Lo que se puede cargar a mano al verlo en una pantalla: de dónde sale en el estado informado y cómo se nombra. */
export const CAMPOS = {
  puerta: { name: 'Puerta', title: '¿Qué puerta es?', eg: 'B24', what: 'la puerta', of: d => d?.dep?.gate }, cinta: { name: 'Cinta de valijas', title: '¿Qué cinta es?', eg: '7', what: 'la cinta', of: d => d?.arr?.belt },
  anden: { name: 'Andén', title: '¿Qué andén es?', eg: '4', what: 'el andén', of: d => d?.dep?.platform },
};
export const clean = v => String(v ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
/** El dato que vale. Misma regla que private.dato() en la base: lo cargado a mano cede si el servicio informa un cambio posterior;
 *  si el servicio recién empieza a informarlo, solo le gana a una carga de más de una hora. `otro` es lo que dice la otra fuente, si no coincide. */
export function dato(id, campo, status, vistos) {
  const v = CAMPOS[campo].of(status?.data) || null, d = status?.data?.desde?.[campo], m = vistos.filter(x => x.event_id === id && x.campo === campo).sort((a, b) => new Date(b.seen_at) - new Date(a.seen_at))[0];
  if (!m) return v ? { valor: v } : null;
  if (!v || clean(v) === m.valor) return { valor: m.valor, visto: m, igual: !!v };
  return d && new Date(d.at) > +new Date(m.seen_at) + (d.cambio ? 0 : 36e5) ? { valor: v, otro: m } : { valor: m.valor, visto: m, otro: v };
}
/** Hora de salida y de llegada corridas por la demora informada. */
export function legTimes(e, status) {
  if (!e.starts) return null; const d = status?.data, prog = instant(e.day, e.starts, e.tz), t = (d?.status || 'scheduled') === 'scheduled' && d?.dep?.estimated;
  const est = t ? instant(t.slice(0, 10), t.slice(11, 16), e.tz) : prog, late = Math.min(Math.max(d?.dep?.delay || 0, 0), 1440) * 6e4;
  return { prog, sale: Math.abs(est - prog) <= 864e5 ? est : prog, llega: new Date(+(e.ends ? instant(e.end_day || e.day, e.ends, e.end_tz || e.tz) : +prog + 6 * 36e5) + late), late };
}
/** Qué tiene sentido cargar ahora. `cerca`: solo en el rato en que esa pantalla está a la vista, para Inicio. */
export function cargables(e, status, now = new Date(), cerca = false) {
  if (!['vuelo', 'tren'].includes(e.kind) || e.status !== 'confirmado' || !e.starts || ['cancelled'].includes(status?.data?.status)) return [];
  const { prog, sale, llega, late } = legTimes(e, status), t = +now, H = 36e5, out = Math.max(+sale, +prog + late);
  const salida = t >= prog - (cerca ? 4 : 24) * H && t < out + (cerca ? 0.5 : 1) * H, vuelta = t >= (cerca ? out : prog - 24 * H) && t < +llega + (cerca ? 2 : 4) * H;
  return e.kind === 'tren' ? (salida ? ['anden'] : []) : [salida && 'puerta', vuelta && 'cinta'].filter(Boolean);
}
/** Horarios de check-in y embarque según la regla de la aerolínea, o null si no está cargada. Los de embarque siguen a la demora informada. */
export function embarque(e, reglas, status) {
  if (e.kind !== 'vuelo' || e.status !== 'confirmado' || !e.starts) return null;
  const all = reglas?.[String(e.details?.servicio || '').toUpperCase().replace(/\s/g, '').slice(0, 2)]; if (!all) return null;
  const r = { ...all, ...all.por_salida?.[/\(([A-Z]{3})\)/.exec(e.details?.desde || '')?.[1]] }, { prog, sale } = legTimes(e, status), at = (t, min) => min == null ? null : new Date(t - min * 6e4), cierra = at(sale, r.puerta_min);
  return { r, abre: at(prog, r.checkin_h * 60), fin: at(prog, r.checkin_cierra_min), valijas: /sin valija/i.test(e.details?.equipaje || '') ? null : at(prog, r.mostrador_min), ir: at(cierra, r.ir_min ?? 40), cierra, demora: sale - prog > 9 * 6e4 };
}
/** Foto al azar entre las que hace más tiempo que no salen. Nunca repite la anterior y, si puede, cambia de ciudad. */
export function choose(list, seen = [], rnd = Math.random) {
  if (!list.length) return null;
  const last = list.find(p => p.path === seen[0]), recent = new Set(seen.slice(0, Math.floor(list.length / 2)));
  const pool = [p => !recent.has(p.path) && p.path !== seen[0] && p.city !== last?.city, p => !recent.has(p.path) && p.path !== seen[0], p => p.path !== seen[0], () => true].map(f => list.filter(f)).find(l => l.length);
  return pool[Math.floor(rnd() * pool.length)];
}
// Las sombras de css/app.css (.cover .shade y .hero .shade): [posición, opacidad] de arriba abajo y de izquierda a derecha.
const SHADE = { cover: [[[0, 0.8], [0.24, 0], [0.42, 0], [0.8, 0.733], [1, 1]], [[0, 0.6], [0.58, 0]]], hero: [[[0, 0.2], [0.3, 0], [0.78, 0.733], [1, 1]], [[0, 0.6], [0.65, 0]]] };
const ramp = (s, t) => { const i = s.findIndex(([p]) => p >= t); if (i < 0) return s.at(-1)[1]; if (!i) return s[0][1]; const [a, x] = s[i - 1], [b, y] = s[i]; return x + (y - x) * (t - a) / (b - a); };
/** Cuánto negro sumar (0 a 0,8) para que los textos claros tengan contraste 4,5:1 sobre lo más luminoso de su fondo. */
export function legible(px, w, h, texts, kind = 'cover') {
  const LIMIT = 0.41, INK = 17 / 255, [v, z] = SHADE[kind]; let need = 0, sum = 0;
  for (let i = 0; i < w * h; i++) sum += 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
  for (const [x0, y0, x1, y1] of texts) {
    const l = [];
    for (let y = Math.max(0, Math.floor(y0 * h)); y < Math.min(h, Math.ceil(y1 * h)); y++) for (let x = Math.max(0, Math.floor(x0 * w)); x < Math.min(w, Math.ceil(x1 * w)); x++) {
      const i = (y * w + x) * 4, g = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255, a = 1 - (1 - ramp(v, (y + 0.5) / h)) * (1 - ramp(z, (x + 0.5) / w)), light = g * (1 - a);
      l.push(light <= 0 ? 0 : 1 - Math.max(0, LIMIT - INK * a) / light);
    }
    l.sort((a, b) => a - b); need = Math.max(need, l[Math.floor(l.length * 0.95)] || 0);
  }
  return Math.min(0.8, Math.max(need, sum / (w * h) / 255 > 0.3 ? 0.14 : 0)); // las fotos de día se bajan un poco para conservar el clima de la portada
}

/** Cuándo se abre una venta, en palabras. Un mes entero se nombra por el mes. */
function ventana(a, b) {
  const mes = d => dateText(d).split(' de ')[1], entero = a && b && a.endsWith('-01') && addDays(b, 1).endsWith('-01');
  if (entero) return a.slice(0, 7) === b.slice(0, 7) ? `en ${mes(a)}` : `entre ${mes(a)} y ${mes(b)}`;
  if (a && b && a !== b) return a.slice(0, 7) === b.slice(0, 7) ? `entre el ${Number(a.slice(8))} y el ${dateText(b)}` : `entre el ${dateText(a)} y el ${dateText(b)}`;
  return a ? `cerca del ${dateText(a)}` : `antes del ${dateText(b)}`;
}
/**
 * Si una compra ya se puede hacer. `espera`: todavía no, así que no hay apuro. `cuando`: la fecha, aclarando si es una estimación.
 * Sin dato cargado devuelve null y no se muestra nada.
 */
export function sale(v, today) {
  if (!['abierta', 'cerrada'].includes(v?.estado)) return null;
  const day = d => /^\d{4}-\d\d-\d\d$/.test(d || '') ? d : null, a = day(v.desde), b = day(v.hasta), verb = ['reservar', 'pedir'].includes(v.accion) ? v.accion : 'comprar', ya = { espera: false, texto: `Ya se puede ${verb}`, cuando: '' };
  if (v.estado === 'abierta' || v.confirmada && a && a <= today) return ya;
  const no = `Todavía no se puede ${verb}`; if (!a && !b) return { espera: true, texto: no, cuando: 'Sin fecha anunciada' };
  if (v.confirmada && a) return { espera: true, texto: no, cuando: `Se habilita el ${dateText(a)}` };
  if ((b || a) < today) return { espera: false, texto: `Ya se debería poder ${verb}`, cuando: 'Falta comprobarlo' };
  return { espera: true, estimada: true, texto: no, cuando: a && a <= today ? 'Se habilitaría en estos días' : `Estimado: ${ventana(a, b)}` };
}
