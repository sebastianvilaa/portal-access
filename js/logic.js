import { localDay, daysBetween, instant, HOME_TZ } from './dates.js';

/** Fase del viaje según las ciudades que esta persona puede ver. */
export function phase(settings, cities, now = new Date(), forcedDay = null) {
  const start = settings.start || cities[0]?.arrives, last = cities.at(-1);
  if (!start || !last) return { name: 'vacio' };
  const home = forcedDay || localDay(settings.home_tz || HOME_TZ, now);
  if (home < start) return { name: 'antes', days: daysBetween(home, start), start };
  const today = forcedDay || localDay(last.tz, now);
  if (today > (settings.end && settings.end > last.departs ? settings.end : last.departs)) return { name: 'despues', start };
  let current = null, day = home;
  for (const c of cities) { const d = forcedDay || localDay(c.tz, now); if (c.arrives <= d) { current = c; day = d; } }
  return { name: 'durante', city: current, day: current ? day : home, start };
}
export const cityDays = c => daysBetween(c.arrives, c.departs) + 1;
const partOrder = { 'Mañana': '08:59', 'Mediodía': '12:59', 'Tarde': '15:59', 'Noche': '20:59' };
export const sortKey = e => `${e.day} ${e.starts || partOrder[e.part] || '23:58'}`;
export const byTime = (a, b) => sortKey(a).localeCompare(sortKey(b));
export function nextEvent(events, now = new Date()) {
  return events.filter(e => e.starts && !['cancelado', 'libre'].includes(e.status))
    .map(e => ({ e, at: instant(e.day, e.starts, e.tz) })).filter(x => x.at > now).sort((a, b) => a.at - b.at)[0] || null;
}
export function km(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
export const showKm = d => d < 1 ? `${Math.round(d * 100) * 10} m` : `${d.toFixed(1).replace('.', ',')} km`;
/** Totales por estado y moneda. Las alternativas y los reintegros no inflan el total. */
export function totals(expenses) {
  const out = { pagado: {}, pendiente: {}, estimado: {} };
  for (const x of expenses) if (!x.alternative) {
    const v = Number(x.amount) - Number(x.refunded || 0);
    out[x.status][x.currency] = Math.round(((out[x.status][x.currency] || 0) + v) * 100) / 100;
  }
  return out;
}
/** Convierte con un tipo de referencia; null si falta la moneda. rates: unidades por 1 USD. */
export function convert(amount, from, to, rates) {
  const a = from === 'USD' ? 1 : rates?.[from], b = to === 'USD' ? 1 : rates?.[to];
  return a && b ? amount / a * b : null;
}
/** Valor de referencia en USD: usa el débito real si existe. */
export function usd(x, rates) {
  if (x.usd_charged != null) return Number(x.usd_charged) - (convert(Number(x.refunded || 0), x.currency, 'USD', rates) || 0);
  return convert(Number(x.amount) - Number(x.refunded || 0), x.currency, 'USD', rates);
}
export const feature = (me, settings, name) => me?.role === 'admin' || (me?.flags?.[name] ?? settings?.flags?.[name] ?? false);
export const money = role => role === 'admin' || role === 'budget';
/** Quien ve el original de un pasaje no necesita además su copia sin importes. */
export const COPY = 'Copia sin importes';
export const withoutCopies = docs => docs.filter(d => d.source !== COPY || !docs.some(o => o.has_prices && o.event_id === d.event_id && o.passenger === d.passenger));
