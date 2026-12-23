import { test } from 'node:test'; import assert from 'node:assert/strict';
import * as D from '../js/dates.js'; import * as L from '../js/logic.js'; import { html } from '../js/ui.js';
const cities = [{ id: 'a', tz: 'Europe/London', arrives: '2040-03-02', departs: '2040-03-05' }, { id: 'b', tz: 'Europe/Madrid', arrives: '2040-03-05', departs: '2040-03-08' }], set = { start: '2040-03-01' };
test('hora local a instante, con horario de verano', () => {
  assert.equal(D.instant('2040-01-10', '12:00', 'Europe/London').toISOString(), '2040-01-10T12:00:00.000Z');
  assert.equal(D.instant('2040-06-10', '12:00', 'Europe/London').toISOString(), '2040-06-10T11:00:00.000Z');
  assert.equal(D.instant('2040-06-10', '21:40', D.HOME_TZ).toISOString(), '2040-06-11T00:40:00.000Z');
});
test('duración real entre husos', () => assert.equal(D.duration(D.instant('2040-06-10', '17:45', 'Europe/Madrid'), D.instant('2040-06-10', '19:10', 'Europe/London')), '2 h 25 min'));
test('el día cambia con la zona del lugar', () => { const n = new Date('2040-03-05T23:30:00Z'); assert.equal(D.localDay('Europe/Madrid', n), '2040-03-06'); assert.equal(D.localDay(D.HOME_TZ, n), '2040-03-05'); });
test('fases del viaje', () => {
  const p = s => L.phase(set, cities, new Date(s));
  assert.deepEqual([p('2040-02-29T15:00:00Z').name, p('2040-02-29T15:00:00Z').days], ['antes', 1]);
  assert.equal(p('2040-03-01T15:00:00Z').city, null); assert.equal(p('2040-03-04T12:00:00Z').city.id, 'a');
  assert.equal(p('2040-03-05T12:00:00Z').city.id, 'b'); assert.equal(p('2040-03-08T12:00:00Z').name, 'durante'); assert.equal(p('2040-03-09T12:00:00Z').name, 'despues');
});
test('próximo evento ignora cancelados y libres', () => { const e = (id, starts, status) => ({ id, starts, status, day: '2040-03-03', tz: 'UTC' }); assert.equal(L.nextEvent([e(1, '09:00', 'confirmado'), e(2, '11:00', 'cancelado'), e(3, '12:00', 'libre'), e(4, '13:00', 'confirmado')], new Date('2040-03-03T10:00:00Z')).e.id, 4); });
test('totales: separa monedas, descuenta reintegros y excluye alternativas', () => { const x = (status, amount, currency, o) => ({ status, amount, currency, ...o }); assert.deepEqual(L.totals([x('pagado', 10, 'EUR'), x('pagado', 5, 'EUR', { refunded: 2 }), x('pagado', 7, 'GBP'), x('pendiente', 9, 'EUR', { alternative: true })]), { pagado: { EUR: 13, GBP: 7 }, pendiente: {}, estimado: {} }); });
test('conversión: usa el débito real y no inventa monedas', () => { const r = { EUR: 0.5, ARS: 1000 }; assert.equal(L.convert(10, 'EUR', 'ARS', r), 20000); assert.equal(L.convert(10, 'CHF', 'USD', r), null); assert.equal(L.usd({ amount: 10, currency: 'EUR', usd_charged: 21 }, r), 21); });
test('funciones por persona', () => { assert.equal(L.feature({ role: 'family', flags: { x: false } }, { flags: { x: true } }, 'x'), false); assert.equal(L.feature({ role: 'family', flags: {} }, { flags: { x: true } }, 'x'), true); assert.equal(L.feature({ role: 'family' }, {}, 'x'), false); });
test('las plantillas escapan todo', () => assert.equal(String(html`<b title="${'"x'}">${'<img onerror=1>'}</b>`), '<b title="&quot;x">&lt;img onerror=1&gt;</b>'));
test('la copia sin importes solo aparece para quien no ve el original', async () => {
  const { withoutCopies, COPY } = await import('../js/logic.js');
  const original = { id: 'o', event_id: 'e', passenger: 'Uno', has_prices: true, source: 'x' }, copia = { id: 'c', event_id: 'e', passenger: 'Uno', has_prices: false, source: COPY }, otra = { ...copia, id: 'd', passenger: 'Dos' };
  assert.deepEqual(withoutCopies([original, copia, otra]).map(d => d.id), ['o', 'd']);
  assert.deepEqual(withoutCopies([copia, otra]).map(d => d.id), ['c', 'd']);
});

test('documentos: un billete cubre varios vuelos y respeta quién viaja', () => {
  const ev = (id, day, starts, ends, details = {}) => ({ id, day, starts, ends, tz: 'UTC', title: id, status: 'confirmado', details, city_id: 'a' });
  const events = [ev('v3', '2040-03-09', '12:00', '19:00', { pasaje_de: 'v1', viajan: ['Ana'] }), ev('v1', '2040-03-01', '10:00', '12:00'), ev('v2', '2040-03-02', '10:00', '12:00', { pasaje_de: 'v1' })];
  const docs = [{ id: 'd1', kind: 'pasaje', event_id: 'v1', passenger: 'Ana', title: 'T', city_id: 'a' }, { id: 'd2', kind: 'pasaje', event_id: 'v1', passenger: 'Beto', title: 'T', city_id: 'a' }, { id: 'd3', kind: 'asistencia', title: 'Póliza', city_id: null }];
  const n = s => { const x = L.nextTicket(events, docs, new Date(s)); return x && [x.e.id, ...x.docs.map(d => d.id)]; };
  assert.deepEqual(n('2040-02-01T00:00:00Z'), ['v1', 'd1', 'd2']); assert.deepEqual(n('2040-03-01T11:00:00Z'), ['v1', 'd1', 'd2']); assert.deepEqual(n('2040-03-01T13:00:00Z'), ['v2', 'd1', 'd2']); assert.deepEqual(n('2040-03-03T00:00:00Z'), ['v3', 'd1']); assert.equal(n('2040-03-10T00:00:00Z'), null);
  assert.deepEqual(L.docGroups(docs, events, [{ id: 'a', name: 'A' }]).map(g => [g.name, g.items.map(i => i.docs.length)]), [['A', [2]], ['Generales', [1]]]); assert.equal(L.norm('Dublín'), 'dublin');
});
test('estado de vuelos: toma el tramo del día, conserva la hora local y marca demoras y datos viejos', async () => {
  const { parse, url } = await import('../supabase/functions/vuelos/aviationstack.js'), { flightView } = await import('../js/logic.js');
  const leg = (d, h, x = {}) => ({ flight_status: 'scheduled', flight: { iata: 'XX123' }, departure: { scheduled: `${d}T${h}:00+00:00`, estimated: `${d}T09:25:00+00:00`, delay: 25, terminal: '4S', gate: null }, arrival: { scheduled: `${d}T18:00:00+00:00`, baggage: 7 }, ...x });
  const f = { code: 'XX123', day: '2040-03-02', starts: '09:00' }, r = parse({ data: [leg('2040-03-01', '09:00'), leg('2040-03-02', '09:00')] }, f);
  assert.deepEqual(r.dep, { scheduled: '2040-03-02T09:00', estimated: '2040-03-02T09:25', actual: null, delay: 25, terminal: '4S', gate: null }); assert.equal(r.arr.belt, '7');
  assert.equal(parse({ data: [leg('2040-03-01', '09:00')] }, f), null); assert.equal(parse({ error: {} }, f), null); assert.equal(parse({ data: [leg('2040-03-02', '09:00', { flight: { iata: 'YY1' } })] }, f), null);
  assert.match(url('k', 'XX123'), /^https:.*flight_iata=XX123/);
  const v = flightView({ data: r, checked_at: '2040-03-02T08:00Z' }, new Date('2040-03-02T12:00Z')); assert.deepEqual([v.label, v.dep.time, v.dep.was, v.arr.was, v.old], ['Demorado 25 min', '09:25', '09:00', null, true]);
});
