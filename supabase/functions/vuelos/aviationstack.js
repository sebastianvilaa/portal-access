// Adaptador del proveedor. Para cambiarlo alcanza con otro archivo que exporte lo mismo.
export const SOURCE = 'Aviationstack';
export const url = (key, code) => `https://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(key)}&${code ? `flight_iata=${encodeURIComponent(code)}&` : ''}limit=${code ? 100 : 1}`;
const text = v => v == null || v === '' ? null : String(v).slice(0, 20);
// El proveedor agrega "+00:00", pero la hora es la local del aeropuerto: se guarda sin zona.
const local = v => /^\d{4}-\d\d-\d\dT\d\d:\d\d/.exec(v ?? '')?.[0] ?? null;
const status = v => ['scheduled', 'active', 'landed', 'cancelled', 'diverted', 'incident'].includes(v) ? v : null;
/** Elige el tramo que sale ese día y más cerca de esa hora. Devuelve null si no está: nunca otro día. */
export function parse(body, { code, day, starts }) {
  const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const f = (Array.isArray(body?.data) ? body.data : [])
    .filter(x => x?.flight?.iata?.toUpperCase() === code && local(x.departure?.scheduled)?.slice(0, 10) === day)
    .map(x => ({ x, d: Math.abs(mins(x.departure.scheduled.slice(11, 16)) - mins(starts)) })).sort((a, b) => a.d - b.d)[0];
  if (!f || f.d > 360) return null;
  const side = p => ({ iata: text(p?.iata), scheduled: local(p?.scheduled), estimated: local(p?.estimated), actual: local(p?.actual), delay: Number.isFinite(p?.delay) ? p.delay : null, terminal: text(p?.terminal), gate: text(p?.gate) });
  return { status: status(f.x.flight_status), dep: side(f.x.departure), arr: { ...side(f.x.arrival), belt: text(f.x.arrival?.baggage) } };
}
