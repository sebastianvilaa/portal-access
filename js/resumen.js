// Resumen de la noche anterior: qué día viene, a qué hora salir, qué tiene horario, cómo va a estar el tiempo y qué llevar.
// Todo se calcula en el momento con lo que hay en el itinerario, así que un cambio de último minuto ya sale corregido.
// Lo usan la app (la pantalla completa y el ensayo) y la función «resumen» del servidor (el aviso): los dos dicen lo mismo.
import { addDays, instant, localDay, localTime, HOME_TZ } from './dates.js';
import { norm, docsFor } from './logic.js';
import { agenda, base, choices, dropped, exit, link } from './flow.js';

const H = 36e5, activo = e => e.status !== 'cancelado';
/** Quién viaja, si el vuelo lo aclara. Solo separa a alguien que figura con su nombre en otro vuelo: ante la duda, no se oculta nada. */
export function mio(data, nombre) {
  const yo = norm(nombre), va = e => Array.isArray(e.details?.viajan) ? e.details.viajan.map(norm) : null;
  if (!data.events.some(e => va(e)?.includes(yo))) return { ...data, ajenos: [] };
  const ajeno = e => !!va(e) && !va(e).includes(yo);
  return { ...data, events: data.events.filter(e => !ajeno(e)), ajenos: data.events.filter(e => ajeno(e) && activo(e)) };
}
/** Solo lo del grupo: así lo ve la familia. */
export const familiar = data => ({ ...data, ...Object.fromEntries(['cities', 'lodgings', 'events', 'guides', 'documents'].map(t => [t, (data[t] || []).filter(x => x.scope !== 'solo')])) });

/** Primer y último día con resumen: del primer viaje a la vuelta a casa. */
export function limites(data) {
  const l = [...data.cities.flatMap(c => [c.arrives, c.departs]), ...data.events.filter(e => activo(e) && link(e, data.cities)).map(e => e.day)].sort();
  return l.length ? { desde: l[0], hasta: l.at(-1) } : null;
}
export const dias = data => { const l = limites(data), out = []; if (l) for (let d = l.desde; d <= l.hasta; d = addDays(d, 1)) out.push(d); return out; };
const ciudadDe = (data, day) => data.cities.filter(c => c.arrives <= day).at(-1) || null;
const vuelos = data => data.events.filter(e => e.kind === 'vuelo' && activo(e) && e.starts && e.ends).map(e => ({ e, sale: instant(e.day, e.starts, e.tz), llega: instant(e.end_day || e.day, e.ends, e.end_tz || e.tz) }));
/** Cuándo sale el aviso: a las 22 de donde se duerme esa noche. Si a esa hora están volando, media hora después de aterrizar; y si se aterriza otro día, dos horas antes de despegar. */
export function cuando(data, day, home = HOME_TZ) {
  const prev = addDays(day, -1), at = instant(prev, '22:00', ciudadDe(data, prev)?.tz || home);
  const v = vuelos(data).find(v => v.sale <= at && +v.llega + H / 2 > at); if (!v) return at;
  return localDay(v.e.end_tz || v.e.tz, v.llega) === prev ? new Date(+v.llega + H / 2) : new Date(v.sale - 2 * H);
}
/** El resumen que corresponde mandar ahora. Pasado un rato ya no sirve: a la medianoche «mañana» dejaría de ser cierto. */
export const toca = (data, now = new Date(), home) => dias(data).map(day => ({ day, at: cuando(data, day, home) })).find(x => now >= x.at && now - x.at < 1.75 * H) || null;

// ---------- Clima ----------
/** Dónde y entre qué horas interesa el pronóstico. En un día de traslado, el lugar de salida hasta que se sale y el de llegada desde que se llega. */
export function lugares(data, day) {
  const tramos = data.events.filter(e => activo(e) && e.day === day).map(e => ({ e, w: link(e, data.cities) })).filter(x => x.w).sort((a, b) => (a.e.starts || '99').localeCompare(b.e.starts || '99'));
  const de = tramos[0]?.w.from, a = tramos.find(x => x.w.to)?.w.to, sale = tramos[0]?.e.starts, fin = tramos.filter(x => x.w.to === a).at(-1)?.e;
  const lugar = (c, desde, hasta, d = day) => c && c.lat != null && desde <= hasta ? [{ id: c.id, name: c.name, tz: c.tz, lat: Math.round(c.lat * 100) / 100, lng: Math.round(c.lng * 100) / 100, day: d, desde, hasta }] : [];
  const hora = t => +t.slice(0, 2);
  if (tramos.length) {
    const llega = !fin?.ends ? 13 : (fin.end_day || fin.day) > day ? 24 : hora(fin.ends);
    const l = [...(de ? lugar(de, 7, sale ? Math.max(7, hora(sale)) : 13) : []), ...(a ? lugar(a, Math.max(7, llega), 23) : [])];
    return l.length || !a || llega < 24 ? l : lugar(a, 8, 23, addDays(day, 1)).map(x => ({ ...x, alLlegar: true }));
  }
  return lugar(ciudadDe(data, day), 8, 23);
}
export const pronosticoUrl = l => `https://api.open-meteo.com/v1/forecast?latitude=${l.lat}&longitude=${l.lng}&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_gusts_10m,uv_index&start_date=${l.day}&end_date=${l.day}&timezone=${encodeURIComponent(l.tz)}`;
const TRAMOS = [['manana', 'a la mañana', 6, 12], ['tarde', 'a la tarde', 12, 19], ['noche', 'a la noche', 19, 24]];
/** Resume las horas que interesan. Null si el servicio no trae datos para ese día. */
export function leer(j, l) {
  const h = j?.hourly, horas = (h?.time || []).map((t, i) => ({ dia: t.slice(0, 10), h: +t.slice(11, 13), t: h.temperature_2m?.[i], p: h.precipitation_probability?.[i], mm: h.precipitation?.[i], code: h.weather_code?.[i], viento: h.wind_gusts_10m?.[i], uv: h.uv_index?.[i] })).filter(x => x.dia === l.day && x.h >= l.desde && x.h <= l.hasta && Number.isFinite(x.t));
  if (!horas.length) return null;
  const max = k => Math.max(0, ...horas.map(x => x[k]).filter(Number.isFinite)), lluvia = [];
  for (const [id, texto, a, b] of TRAMOS) {
    const x = horas.filter(o => o.h >= a && o.h < b), p = Math.max(0, ...x.map(o => o.p || 0)), mm = x.reduce((s, o) => s + (o.mm || 0), 0);
    if (p >= 55 && mm >= 0.3 || p >= 75 || mm >= 2) lluvia.push({ id, texto, nivel: 'si', p }); else if (p >= 35) lluvia.push({ id, texto, nivel: 'quizas', p });
  }
  const codes = horas.map(x => x.code).filter(Number.isFinite).sort((a, b) => a - b), mid = codes[Math.floor(codes.length / 2)] ?? 2, si = lluvia.some(x => x.nivel === 'si'), nieve = codes.some(c => c >= 71 && c <= 77 || c === 85 || c === 86);
  return { ...l, min: Math.round(Math.min(...horas.map(x => x.t))), max: Math.round(Math.max(...horas.map(x => x.t))), lluvia, nieve, viento: Math.round(max('viento')), uv: Math.round(max('uv')), cielo: nieve ? 'snow' : si ? 'rain' : mid <= 1 ? 'sun' : 'cloud' };
}
const y = l => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`;
const momentos = l => l.length === 3 ? 'durante el día' : y(l.map(x => x.texto));
/** «13° a 18°, lluvia probable a la tarde» */
export function cielo(c) {
  const si = c.lluvia.filter(x => x.nivel === 'si'), q = c.lluvia.filter(x => x.nivel === 'quizas');
  const agua = c.nieve ? 'puede nevar' : si.length ? `lluvia probable ${momentos(si)}` : q.length ? `alguna lluvia posible ${momentos(q)}` : c.cielo === 'sun' ? 'con sol' : 'sin lluvia a la vista';
  return `${c.min === c.max ? `${c.max}°` : `${c.min}° a ${c.max}°`}, ${agua}${c.viento >= 55 ? ' y mucho viento' : ''}`;
}
/** Qué llevar por el tiempo, de lo más a lo menos importante. */
export function ropa(l) {
  if (!l.length) return [];
  const agua = l.flatMap(c => c.lluvia), si = l.some(c => c.nieve) || agua.some(x => x.nivel === 'si'), min = Math.min(...l.map(c => c.min)), max = Math.max(...l.map(c => c.max)), viento = Math.max(...l.map(c => c.viento)), uv = Math.max(...l.map(c => c.uv));
  return [si ? viento >= 55 ? 'campera impermeable (con ese viento, el paraguas no sirve)' : 'paraguas' : agua.length ? 'paraguas chico, por las dudas' : '', min <= 9 ? 'abrigo' : min <= 15 ? 'una campera' : '', max >= 27 ? 'agua' : '', uv >= 6 ? 'protector solar' : ''].filter(Boolean);
}
/** Tiempo de ejemplo para ensayar: a meses del viaje no hay pronóstico. */
export const EJEMPLOS = { sol: 'Con sol', lluvia: 'Con lluvia', frio: 'Con frío y viento' };
export function ejemplo(tipo, l) {
  const [base, p, mm, code, viento, uv] = { sol: [15, () => 5, 0, 1, 20, 7], lluvia: [12, h => h >= 12 && h < 19 ? 80 : 20, 0.8, 61, 30, 2], frio: [5, () => 70, 0.6, 63, 65, 1] }[tipo] || [15, () => 5, 0, 1, 20, 6], hs = [...Array(24).keys()];
  return leer({ hourly: { time: hs.map(h => `${l.day}T${String(h).padStart(2, '0')}:00`), temperature_2m: hs.map(h => base + 6 * Math.max(0, Math.sin((h - 7) / 14 * Math.PI))), precipitation_probability: hs.map(p), precipitation: hs.map(h => p(h) >= 55 ? mm : 0), weather_code: hs.map(h => p(h) >= 55 ? code : Math.min(code, 2)), wind_gusts_10m: hs.map(() => viento), uv_index: hs.map(h => h > 10 && h < 17 ? uv : 0) } }, l);
}

// ---------- El día ----------
const PARTE = { 'Mañana': 'manana', 'Mediodía': 'tarde', 'Tarde': 'tarde', 'Atardecer': 'noche', 'Noche': 'noche' };
const NOMBRE = { vuelo: 'vuelo', tren: 'tren', traslado: 'traslado' };
/** Título sin lo que sobra en un aviso. */
const corto = t => t.split(/ [–-] /)[0];
const pendienteDe = e => ['pendiente', 'planificado', 'opcional'].includes(e.status);
/**
 * El resumen de un día para una persona. `data` ya viene filtrada con lo que esa persona puede ver; `clima` es lo que devolvió leer(), o vacío.
 * Lo confirmado con hora va aparte de lo que todavía no está confirmado y de lo flexible: nunca se presentan igual.
 */
export function resumen(todo, day, { nombre = '', clima = [] } = {}) {
  const data = mio(todo, nombre), lim = limites(data); if (!lim || day < lim.desde || day > lim.hasta) return null;
  const filas = agenda(data, { day }), evs = filas.filter(r => r.e && activo(r.e) && r.e.status !== 'libre'), propios = evs.filter(r => !r.lands).map(r => r.e);
  const fijos = evs.filter(r => r.lands || r.e.starts && r.e.status === 'confirmado').map(r => ({ e: r.e, llega: !!r.lands, hora: r.lands ? r.e.ends : r.e.starts }));
  const sinConfirmar = propios.filter(e => e.starts && pendienteDe(e)), sinHora = propios.filter(e => !e.starts && NOMBRE[e.kind]), flexible = propios.filter(e => !e.starts && !NOMBRE[e.kind]);
  const camas = filas.filter(r => r.s).map(r => r.s), tramos = propios.map(e => ({ e, w: link(e, data.cities) })).filter(x => x.w), c = ciudadDe(data, day), antes = ciudadDe(data, addDays(day, -1));
  const guias = data.guides.filter(g => g.kind === 'dia' && g.body?.dia === day && !g.body.oculto), guia = guias.find(g => g.body.ciudad === c?.id) || guias[0] || null;

  // A qué hora salir: del primer compromiso con hora confirmada, y solo si hay con qué calcularlo.
  const primero = fijos.find(f => !f.llega)?.e, dormir = data.lodgings.filter(l => l.status === 'confirmado' && !dropped(l) && l.checkin_date < day && l.checkout_date >= day && !choices(data).some(g => g.opts.includes(l)));
  const x = primero && exit(primero, base(primero, data) || (dormir.length === 1 ? dormir[0] : null)), hoy = t => t && localDay(primero.tz, t) === day, salir = !x ? null
    : hoy(x.leave) ? { hora: localTime(primero.tz, x.leave), e: primero, aprox: !!x.min } : hoy(x.be) ? { hora: localTime(primero.tz, x.be), e: primero, estar: { vuelo: 'el aeropuerto', tren: 'la estación' }[primero.kind] || 'el punto de encuentro' } : null;

  // Título
  const t = tramos[0], destino = tramos.find(q => q.w.to)?.w.to; let titulo;
  if (day === lim.desde) titulo = 'Mañana empieza el viaje';
  else if (t && !destino) titulo = 'Mañana, vuelta a casa';
  else if (t && destino !== antes) titulo = t.w.from ? `Mañana, ${NOMBRE[t.e.kind]} a ${t.e.kind === 'vuelo' && / → (.+)$/.exec(t.e.title)?.[1] || destino.name}` : `Mañana, llegada a ${destino.name}`;
  else titulo = guia ? `Mañana: ${guia.title}` : c ? `Mañana en ${c.name}` : 'Mañana';

  // Texto del aviso: lo que hay que saber sin abrir la app.
  const partes = [], linea = f => f.llega ? `${f.hora} llega el vuelo ${f.e.title}` : `${f.hora} ${NOMBRE[f.e.kind] && link(f.e, data.cities) ? `${NOMBRE[f.e.kind]} ` : ''}${corto(f.e.title)}`;
  if (salir) partes.push(salir.estar ? `Estar ${salir.hora} en ${salir.estar}` : `Salir ${salir.aprox ? 'cerca de las ' : ''}${salir.hora}`);
  if (fijos.length) partes.push(fijos.slice(0, 3).map(linea).join(', ') + (fijos.length > 3 ? ` y ${fijos.length - 3} más` : ''));
  if (sinHora.length) partes.push(sinHora.map(e => `${corto(e.title)}, ${e.status === 'confirmado' ? 'sin hora fija' : 'horario a confirmar'}`).join('. '));
  if (!fijos.length && !sinHora.length) partes.push(sinConfirmar.length ? `Por confirmar: ${sinConfirmar.map(e => `${e.starts} ${corto(e.title)}`).join(', ')}` : flexible.length ? `Sin horarios. Para ir con calma: ${flexible.slice(0, 3).map(e => corto(e.title)).join(', ')}` : 'Sin horarios: día libre para disfrutar');
  const prendas = ropa(clima); if (clima.length) partes.push(clima.map(k => `${k.alLlegar ? `${k.name}, al llegar: ` : clima.length > 1 || t ? `${k.name}: ` : ''}${cielo(k)}`).join('. '));
  if (prendas.length) partes.push(`Llevar ${y(prendas.map(p => p.replace(/ \(.*\)|, por las dudas/, '')))}`);

  // Qué llevar
  const docs = (data.documents || []), llevar = [];
  if (propios.some(e => e.kind === 'vuelo')) llevar.push({ icon: 'user', texto: 'Pasaporte, a mano' });
  for (const e of propios.filter(e => e.status === 'confirmado')) { const l = docsFor(e, docs).filter(d => ['pasaje', 'entrada', 'reserva'].includes(d.kind)); if (l.length) llevar.push({ icon: 'ticket', texto: `${NOMBRE[e.kind] ? 'Pasajes' : 'Entradas o reserva'}: ${corto(e.title)}`, href: `#/docs?evento=${e.id}` }); }
  if (day === lim.desde || tramos.some(q => q.w.from) || camas.some(s => s.type === 'out')) llevar.push({ icon: 'case', texto: 'Valijas armadas desde esta noche', href: '#/mas/valija' });
  for (const p of prendas) llevar.push({ icon: /paraguas|impermeable/.test(p) ? 'rain' : /solar|agua/.test(p) ? 'sun' : 'mark', texto: p[0].toUpperCase() + p.slice(1) });

  // Si llueve en un momento sin nada fijo bajo techo, lo que ya está pensado para el viaje y sirve igual.
  let techo = null; const local = clima.find(k => k.id === c?.id && !k.alLlegar), moja = local?.lluvia.filter(q => q.nivel === 'si') || [];
  if (moja.length && !(t && !t.w.to)) {
    const ids = new Set(moja.map(q => q.id)), afuera = flexible.some(e => !e.details?.techo && (!e.part || ids.has(PARTE[e.part]))), libre = !filas.some(r => r.e && activo(r.e) && r.e.starts && ids.has(r.e.starts < '12' ? 'manana' : r.e.starts < '19' ? 'tarde' : 'noche'));
    const l = [...flexible.filter(e => e.details?.techo).map(e => ({ texto: corto(e.title), href: '#/evento/' + e.id })), ...data.guides.filter(g => g.kind === 'idea' && g.body?.techo && g.body.ciudad === c.id && !g.body.oculto).map(g => ({ texto: g.title, href: '#/idea/' + g.id }))].slice(0, 3);
    if ((afuera || libre) && l.length) techo = { cuando: momentos(moja), l };
  }
  return { day, ciudad: c, titulo, texto: partes.map(p => /[.)]$/.test(p) ? p : p + '.').join(' '), salir, fijos, sinConfirmar, sinHora, flexible, camas, guia, clima, llevar, techo, ajenos: data.ajenos.filter(e => e.day === day) };
}
