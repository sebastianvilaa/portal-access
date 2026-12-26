// Fechas y horas siempre en la zona horaria de cada lugar (IANA), nunca en la del teléfono.
export const HOME_TZ = 'America/Argentina/Buenos_Aires';
const parts = (d, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
}).formatToParts(d).map(p => [p.type, p.value]));
export function localDay(tz = HOME_TZ, now = new Date()) { const p = parts(now, tz); return `${p.year}-${p.month}-${p.day}`; }
export function localTime(tz = HOME_TZ, now = new Date()) { const p = parts(now, tz); return `${p.hour}:${p.minute}`; }
/** Minutos que la zona está adelantada respecto de UTC en ese instante. */
export function offset(tz, at = new Date()) {
  const p = parts(at, tz);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000) / 60000);
}
/** Instante real de una hora local; contempla horario de verano. */
export function instant(day, time, tz) {
  const [y, m, d] = day.split('-').map(Number), [h, i] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, i);
  let t = guess - offset(tz, new Date(guess)) * 60000;
  t = guess - offset(tz, new Date(t)) * 60000;
  return new Date(t);
}
const noon = day => new Date(day + 'T12:00:00Z');
export const daysBetween = (a, b) => Math.round((noon(b) - noon(a)) / 864e5);
export const addDays = (day, n) => new Date(noon(day).getTime() + n * 864e5).toISOString().slice(0, 10);
const WD = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'], MO = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
export const weekday = day => WD[noon(day).getUTCDay()];
export const dayMonth = day => `${String(noon(day).getUTCDate()).padStart(2, '0')} ${MO[noon(day).getUTCMonth()]}`;
export function range(a, b) {
  const [da, ma] = dayMonth(a).split(' '), [db, mb] = dayMonth(b).split(' ');
  return ma === mb ? `${da} — ${db} ${mb}` : `${da} ${ma} — ${db} ${mb}`;
}
export const longDay = day => new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(noon(day));
/** «4 de junio», para leer una fecha dentro de una frase. */
export const dateText = day => new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(noon(day));
export const stamp = iso => new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
export function duration(from, to) {
  const m = Math.round((to - from) / 60000), h = Math.floor(m / 60);
  return m <= 0 ? '' : h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}
