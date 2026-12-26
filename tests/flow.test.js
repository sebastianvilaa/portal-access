import { test } from 'node:test'; import assert from 'node:assert/strict';
import * as F from '../js/flow.js'; import { localTime, localDay } from '../js/dates.js';
// Recorrido ficticio: casa → A → B (tren nocturno) → C (tramo personal) → casa.
const city = (id, scope, tz, arrives, departs) => ({ id, name: 'Ciudad ' + id, scope, tz, arrives, departs });
const cities = [city('A', 'family', 'Europe/London', '2040-06-02', '2040-06-05'), city('B', 'family', 'Europe/Madrid', '2040-06-05', '2040-06-08'), city('C', 'solo', 'Europe/Zurich', '2040-06-08', '2040-06-10')];
const ev = (id, city_id, kind, day, starts, x = {}) => ({ id, city_id, scope: 'family', kind, title: id, status: 'confirmado', day, starts, tz: 'Europe/London', details: {}, ...x });
const bed = (id, city_id, a, inn, b, out, x = {}) => ({ id, city_id, scope: 'family', name: id, status: 'confirmado', checkin_date: a, checkin_time: inn, checkout_date: b, checkout_time: out, details: { lat: 51.5, lng: -0.1 }, ...x });
const events = [
  ev('ida', 'A', 'vuelo', '2040-06-01', '21:40', { tz: 'America/Argentina/Buenos_Aires', end_day: '2040-06-02', ends: '14:30', end_tz: 'Europe/London' }),
  ev('museo', 'A', 'actividad', '2040-06-03', '10:00'),
  ev('A-B', 'B', 'tren', '2040-06-05', '10:41', { ends: '14:04', end_tz: 'Europe/Madrid', details: { anticipacion_min: 30, lat: 51.53, lng: -0.13 } }),
  ev('valija', 'B', 'traslado', '2040-06-05', '20:00'),
  ev('B-C', 'C', 'vuelo', '2040-06-08', '10:05', { scope: 'solo', tz: 'Europe/Madrid', ends: '12:20', details: { anticipacion_min: 120 } }),
  ev('vuelta', null, 'vuelo', '2040-06-08', '12:10', { tz: 'Europe/Madrid', ends: '19:55', end_tz: 'America/Argentina/Buenos_Aires', details: { anticipacion_min: 180 } }),
  ev('vuelta sola', null, 'vuelo', '2040-06-10', '23:50', { scope: 'solo', tz: 'Europe/Zurich' })];
const lodgings = [bed('casa A', 'A', '2040-06-02', '15:00–18:00', '2040-06-05', '10:00'), bed('casa B', 'B', '2040-06-05', '15:00–00:00', '2040-06-08', '10:30–11:00'), bed('casa C', 'C', '2040-06-08', '16:00', '2040-06-10', null, { scope: 'solo', details: {} }), bed('otra C', 'C', '2040-06-08', '14:00', '2040-06-10', '09:00', { scope: 'solo', status: 'alternativa', details: {} }), bed('vieja', 'B', '2040-06-05', '15:00', '2040-06-08', '11:00', { status: 'cancelado' })];
const all = { cities, events, lodgings }, own = f => ({ cities: f(cities), events: f(events), lodgings: f(lodgings) }), family = own(l => l.filter(x => x.scope === 'family'));
const names = l => l.map(r => r.s ? `${r.s.type} ${r.s.l.id}` : (r.lands ? 'llega ' : '') + r.e.id), change = (id, x) => ({ ...all, events: events.map(e => e.id === id ? { ...e, ...x } : e) }), stay = (d, type, id) => F.stays(d).find(s => s.type === type && s.l.id === id);

test('cada ciudad muestra llegada, ingreso, planes, salida y transporte siguiente', () => {
  assert.deepEqual(names(F.agenda(all, { city: 'A' })), ['ida', 'in casa A', 'museo', 'out casa A', 'A-B']);
  assert.deepEqual(names(F.agenda(all, { city: 'B' })), ['A-B', 'in casa B', 'valija', 'out casa B', 'B-C', 'vuelta']);
  assert.deepEqual(names(F.agenda(all, { city: 'C' })), ['B-C', 'in casa C', 'out casa C', 'vuelta sola']);
});
test('el transporte es el mismo registro en las dos ciudades y una sola vez por día', () => {
  const at = c => F.agenda(all, { city: c }).find(r => r.e?.id === 'A-B').e; assert.equal(at('A'), at('B'));
  for (let d = 1; d <= 11; d++) { const l = names(F.agenda(all, { day: `2040-06-${String(d).padStart(2, '0')}` })); assert.equal(new Set(l).size, l.length); }
  assert.deepEqual(names(F.agenda(all, { day: '2040-06-05' })), ['out casa A', 'A-B', 'in casa B', 'valija']);
});
test('la familia no recibe nada del tramo personal', () => {
  assert.deepEqual(names(F.agenda(family, { city: 'B' })), ['A-B', 'in casa B', 'valija', 'out casa B', 'vuelta']); assert.deepEqual(stay(family, 'out', 'casa B').next.map(n => n.e.id), ['vuelta']);
  assert.deepEqual(stay(all, 'out', 'casa B').next.map(n => n.e.id), ['B-C', 'vuelta']); // quien administra ve las dos salidas del grupo
});
test('vuelo nocturno: el día siguiente muestra la llegada, sin repetir la salida', () => {
  assert.deepEqual(names(F.agenda(all, { day: '2040-06-01' })), ['ida']); assert.deepEqual(names(F.agenda(all, { day: '2040-06-02' })), ['llega ida', 'in casa A']);
});
test('salida recomendada: sale del transporte, se mueve con él y no se inventa', () => {
  const n = d => stay(d, 'out', 'casa A').next[0], t = x => x && localTime('Europe/London', x); assert.equal(t(n(all).be), '10:11'); assert.equal(t(n(all).leave), '09:30'); assert.equal(n(all).min, 40);
  assert.equal(t(n(change('A-B', { starts: '12:41' })).leave), '11:30'); assert.equal(n(change('A-B', { starts: '12:41' })).after, true);
  assert.equal(n(change('A-B', { details: {} })).leave, null); assert.equal(n(change('A-B', { details: { anticipacion_min: 30 } })).leave, null); assert.equal(n(change('A-B', { starts: null })).leave, undefined);
  assert.equal(t(n(change('A-B', { details: { salida_alojamiento: '09:00' } })).leave), '09:00'); assert.equal(n(change('A-B', { starts: '07:01', details: {} })).early, true);
  assert.deepEqual(names(F.agenda(change('A-B', { starts: '07:01', details: {} }), { day: '2040-06-05' })).slice(0, 2), ['out casa A', 'A-B']);
  const early = change('A-B', { starts: '00:40', details: { anticipacion_min: 120, lat: 51.53, lng: -0.13 } }), s = stay(early, 'out', 'casa A'); assert.equal(s.day, '2040-06-04'); assert.equal(localDay('Europe/London', s.next[0].leave), '2040-06-04');
  const late = change('A-B', { day: '2040-06-06', starts: '00:40' }); assert.equal(stay({ ...late, cities: cities.map(c => c.id === 'B' ? { ...c, arrives: '2040-06-06' } : c) }, 'out', 'casa A').next.length, 1);
});
test('ingreso: antes de hora, de noche, justo, fuera de horario y después de medianoche', () => {
  const at = (ends, x = {}) => stay(change('A-B', { ends, ...x }), 'in', 'casa B'), A = ends => stay(change('ida', { ends }), 'in', 'casa A');
  assert.equal(at('14:00').when, 'antes'); assert.equal(at('14:30').when, null); assert.equal(at('22:00').when, 'noche'); assert.equal(at('23:30').when, 'justo'); assert.equal(at(null).when, null);
  assert.equal(A('19:10').when, 'tarde'); assert.equal(A('19:10').time, '19:10'); assert.equal(A('17:30').when, 'justo');
  const s = at('00:30', { end_day: '2040-06-06' }); assert.deepEqual([s.when, s.day, s.time], ['tarde', '2040-06-06', '00:30']);
});
test('sin hora de salida, el transporte queda entre la salida y el ingreso', () => assert.deepEqual(names(F.agenda(change('A-B', { starts: null, ends: null }), { day: '2040-06-05' })), ['out casa A', 'A-B', 'in casa B', 'valija']));
test('un transporte cancelado no genera recomendaciones y uno cargado en la ciudad de origen también llega al destino', () => {
  assert.deepEqual(stay(change('A-B', { status: 'cancelado' }), 'out', 'casa A').next, []);
  const o = change('A-B', { city_id: 'A', title: 'Tren a Ciudad B' }); assert.ok(names(F.agenda(o, { city: 'A' })).includes('A-B')); assert.ok(names(F.agenda(o, { city: 'B' })).includes('A-B'));
  assert.equal(F.link(ev('paseo', 'A', 'tren', '2040-06-03', '09:00'), cities), null);
});
test('indicaciones: valen mientras el alojamiento siga vigente y llegan a su ficha', () => {
  const e = ev('x', 'B', 'tren', '2040-06-05', '10:00', { details: { indicaciones: { ida: { alojamiento: 'casa A', resumen: 'uno' }, llegada: [{ alojamiento: 'casa B', resumen: 'dos' }, { alojamiento: 'vieja', resumen: 'tres' }, { resumen: 'general' }] } } }), que = l => l.map(x => x.resumen);
  assert.deepEqual(que(F.caminos(e, 'ida', lodgings)), ['uno']); assert.deepEqual(que(F.caminos(e, 'llegada', lodgings)), ['dos', 'general']); assert.deepEqual(F.caminos(e, 'viaje', lodgings), []); assert.deepEqual(F.caminos(events[0], 'ida', lodgings), []);
  const casa = id => lodgings.find(l => l.id === id), en = (id, p, l = [e]) => F.deAlojamiento(casa(id), p, l).map(x => que(x.l));
  assert.deepEqual(en('casa B', 'llegada'), [['dos']]); assert.deepEqual(en('casa A', 'ida'), [['uno']]); assert.deepEqual(en('vieja', 'llegada'), []); assert.deepEqual(F.caminos(e, 'llegada', [{ ...casa('casa B'), status: 'alternativa', details: { descartada: {} } }]).length, 1); assert.deepEqual(en('casa B', 'llegada', [{ ...e, status: 'cancelado' }]), []);
});
test('dos reservas para las mismas noches: una fila con las dos opciones, y ninguna salida calculada', () => {
  const put = f => ({ ...all, lodgings: lodgings.map(f) }), g = F.choices(all); assert.deepEqual(g.map(x => [x.city.id, x.opts.map(l => l.id)]), [['C', ['casa C', 'otra C']]]); assert.deepEqual(F.choices(family), []);
  const inn = stay(all, 'in', 'casa C'), out = stay(all, 'out', 'casa C'); assert.deepEqual([inn.opts.length, inn.time, out.opts.length], [2, '16:00', 2]); assert.equal(stay(all, 'in', 'otra C'), undefined);
  assert.equal(F.base(events.at(-1), all), null); assert.ok(out.next.every(n => n.leave === null));
  // Elegida una, la otra sale del itinerario aunque su reserva siga activa.
  const done = put(l => l.id === 'otra C' ? { ...l, details: { descartada: { por: 'casa C' } } } : l); assert.deepEqual(F.choices(done), []); assert.equal(stay(done, 'in', 'casa C').opts, undefined); assert.equal(stay(done, 'in', 'otra C'), undefined); assert.equal(F.base(events.at(-1), done).id, 'casa C');
  // Noches seguidas en dos lugares no son una elección.
  assert.deepEqual(F.choices(put(l => l.id === 'casa C' ? { ...l, checkout_date: '2040-06-09' } : l.id === 'otra C' ? { ...l, checkin_date: '2040-06-09' } : l)), []);
});
test('plazo: manda lo que vence primero, en hora del lugar; sin dato no se inventa', () => {
  const l = { id: 'x', details: { cancela_gratis: '2040-05-18T15:00' } }, cobro = { covers: ['x'], due_on: '2040-05-10', status: 'pendiente' };
  assert.equal(F.limits(l, 'Europe/Madrid')[0].at.toISOString(), '2040-05-18T13:00:00.000Z'); assert.deepEqual(F.limits(l, 'Europe/Madrid', [cobro]).map(x => [x.type, x.day]), [['cobro', '2040-05-09'], ['cancela', '2040-05-18']]);
  assert.equal(F.limits(l, 'Europe/Madrid', [{ ...cobro, status: 'pagado' }]).length, 1); assert.equal(F.limits({ id: 'x', details: { cancela_gratis: '2040-05-18' } }, 'Europe/Madrid')[0].time, '23:59'); assert.deepEqual(F.limits({ id: 'y' }, 'Europe/Madrid', [cobro]), []);
});
