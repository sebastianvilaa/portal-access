import { test } from 'node:test'; import assert from 'node:assert/strict';
import * as D from '../js/dates.js'; import * as L from '../js/logic.js'; import { html } from '../js/ui.js'; import { importe, entender, monedaDe, rubro } from '../js/ticket.js'; import { filas } from '../js/lector.js'; import * as W from '../js/pase.js'; import { revisar } from '../supabase/functions/contenido/pase.js'; import { pkpass } from './support/pase.js';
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
test('fases: la noche de la salida y la de la vuelta siguen en el día que corresponde', () => {
  const p = s => { const r = L.phase(set, cities, new Date(s)); return [r.name, r.city?.id, r.day]; };
  // 21:30 en Argentina del día anterior a la llegada: en el destino ya es el día 2, pero el vuelo todavía no salió.
  assert.deepEqual(p('2040-03-02T00:30:00Z'), ['durante', undefined, '2040-03-01']); assert.deepEqual(p('2040-03-02T03:30:00Z'), ['durante', 'a', '2040-03-02']);
  // Entre ciudades: medianoche en la segunda, todavía 23:30 en la primera.
  assert.deepEqual(p('2040-03-04T23:30:00Z'), ['durante', 'a', '2040-03-04']); assert.deepEqual(p('2040-03-05T00:30:00Z'), ['durante', 'b', '2040-03-05']);
  // En vuelo de regreso: ya es el día siguiente en la última ciudad y todavía el último día en casa.
  assert.deepEqual(p('2040-03-09T01:00:00Z'), ['durante', 'b', '2040-03-08']); assert.equal(p('2040-03-09T04:00:00Z')[0], 'despues');
});
test('plan en curso: ni el que ya terminó ni el que está cancelado', () => {
  const e = (id, starts, ends, o) => ({ id, starts, ends, status: 'confirmado', day: '2040-03-03', tz: 'Europe/London', ...o }), l = [e(1, '09:00', '10:00'), e(2, '11:00', null, { status: 'cancelado' }), e(3, '12:00'), e(4, null, null, { part: 'Noche' })], at = t => L.current(l, new Date(`2040-03-03T${t}:00Z`)).id;
  assert.deepEqual(['08:00', '09:30', '10:30', '12:30', '13:30'].map(at), [1, 1, 3, 3, 4]); assert.equal(L.current(l.slice(0, 1), new Date('2040-03-04T00:00:00Z')).id, 1); assert.equal(L.current([]), null);
});
test('próximo evento ignora cancelados y libres', () => { const e = (id, starts, status) => ({ id, starts, status, day: '2040-03-03', tz: 'UTC' }); assert.equal(L.nextEvent([e(1, '09:00', 'confirmado'), e(2, '11:00', 'cancelado'), e(3, '12:00', 'libre'), e(4, '13:00', 'confirmado')], new Date('2040-03-03T10:00:00Z')).e.id, 4); });
test('gastos en dólares: el débito real manda, lo convertido es aproximado y nada se inventa', () => {
  const r = { EUR: 0.5, GBP: 0.8, ARS: 1000 }, v = (o, x = r) => L.value({ amount: 10, currency: 'EUR', status: 'pagado', ...o }, x);
  assert.equal(L.convert(10, 'EUR', 'ARS', r), 20000); assert.equal(L.convert(10, 'CHF', 'USD', r), null);
  assert.deepEqual([v({}).usd, v({}).approx], [20, true]); assert.deepEqual([v({ usd_charged: 21 }).usd, v({ usd_charged: 21 }).approx, v({ usd_charged: 21 }, null).usd], [21, false, 21]);
  assert.deepEqual([v({ currency: 'USD' }, null).usd, v({ currency: 'USD' }).approx, v({ currency: 'USD', status: 'estimado' }).approx], [10, false, true]);
  assert.equal(v({ refunded: 4 }).usd, 12); assert.deepEqual([v({ usd_charged: 20, refunded: 5 }).usd, v({ usd_charged: 20, refunded: 5 }).approx], [10, true]); assert.deepEqual([v({ usd_charged: 20, refunded: 10 }).usd, v({ usd_charged: 20, refunded: 10 }).approx], [0, false]);
  assert.equal(v({ currency: 'CHF' }).usd, null); assert.equal(v({}, null).usd, null); assert.deepEqual(v({ amount: null }), { usd: null, falta: true });
});
test('totales del presupuesto: conserva monedas, descuenta reintegros, excluye alternativas y dice qué falta', () => {
  const x = (concept, amount, currency, o) => ({ concept, status: 'pagado', amount, currency, ...o }), r = { EUR: 0.5, GBP: 0.8 };
  const s = L.sum([x('a', 10, 'EUR', { refunded: 2 }), x('b', 8, 'GBP', { usd_charged: 11 }), x('c', 100, 'EUR', { alternative: true }), x('d', null, 'EUR'), x('e', 5, 'CHF'), x('f', 7, 'USD')], r);
  assert.deepEqual([s.usd, s.approx, s.own, s.n, s.faltan.map(e => e.concept), s.sinCotizacion.map(e => e.concept)], [34, true, { EUR: 8, GBP: 8, CHF: 5, USD: 7 }, 5, ['d'], ['e']]);
  assert.deepEqual([L.sum([], r).usd, L.sum([x('b', 8, 'GBP', { usd_charged: 11 })], null).approx], [0, false]);
});
test('pagado y falta pagar de un grupo: enteros que suman el total, sin contar como cero lo que no tiene importe', () => {
  const x = (concept, amount, status, o) => ({ concept, status, amount, currency: 'USD', ...o }), s = L.split([x('a', 10.5, 'pagado'), x('b', 20.4, 'pendiente'), x('c', 5.5, 'estimado'), x('d', null, 'estimado'), x('e', 900, 'pendiente', { alternative: true }), x('f', 5, 'pagado', { currency: 'CHF' })], {});
  assert.deepEqual([s.total, s.paid.usd + s.left.usd, s.all.usd, s.paid.exact + s.left.exact], [36, 36, 36.4, 36.4]); assert.deepEqual([s.paid.n, s.paid.known, s.paid.sinCotizacion, s.left.n, s.left.known, s.left.faltan, s.left.approx], [2, 1, 1, 3, 2, 1, true]);
  const r = { EUR: 0.937, GBP: 0.783 }, l = Array.from({ length: 40 }, (_, i) => x('g' + i, 3.33 + i, i % 3 ? 'pagado' : 'pendiente', { currency: i % 2 ? 'EUR' : 'GBP' })), y = L.split(l, r);
  assert.equal(Math.round(l.reduce((a, e) => a + L.value(e, r).usd * 100, 0)), Math.round(y.all.usd * 100)); assert.equal(y.paid.usd + y.left.usd, y.total); assert.deepEqual([L.split([x('z', 7, 'pagado')], {}).left.n, L.split([x('z', 7, 'pagado')], {}).left.usd], [0, 0]);
});
test('funciones por persona', () => { assert.equal(L.feature({ role: 'family', flags: { x: false } }, { flags: { x: true } }, 'x'), false); assert.equal(L.feature({ role: 'family', flags: {} }, { flags: { x: true } }, 'x'), true); assert.equal(L.feature({ role: 'family' }, {}, 'x'), false); });
test('las plantillas escapan todo', () => assert.equal(String(html`<b title="${'"x'}">${'<img onerror=1>'}</b>`), '<b title="&quot;x">&lt;img onerror=1&gt;</b>'));
test('las copias sin importes no se ofrecen: queda solo el original', () => {
  const o = { id: 'o', source: 'Dropbox, original' }, n = { id: 'n', source: null }; assert.deepEqual(L.originals([o, { id: 'c', source: L.COPY }, n]).map(d => d.id), ['o', 'n']);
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
  assert.deepEqual(r.dep, { iata: null, scheduled: '2040-03-02T09:00', estimated: '2040-03-02T09:25', actual: null, delay: 25, terminal: '4S', gate: null }); assert.equal(r.arr.belt, '7');
  assert.equal(parse({ data: [leg('2040-03-01', '09:00')] }, f), null); assert.equal(parse({ error: {} }, f), null); assert.equal(parse({ data: [leg('2040-03-02', '09:00', { flight: { iata: 'YY1' } })] }, f), null);
  assert.match(url('k', 'XX123'), /^https:.*flight_iata=XX123/);
  const v = flightView({ data: r, checked_at: '2040-03-02T08:00Z' }, new Date('2040-03-02T12:00Z')); assert.deepEqual([v.label, v.dep.time, v.dep.was, v.arr.was, v.old], ['Demorado 25 min', '09:25', '09:00', null, true]);
});

test('trenes: cada red se lee igual, con andén, demora y cancelación, y nunca otro tren', async () => {
  const { REDES } = await import('../supabase/functions/trenes/redes.js'), { flightView } = await import('../js/logic.js');
  const uk = { red: 'uk', desde: 'AAA', hasta: 'BBB', day: '2040-07-02', starts: '10:41', tz: 'Europe/London', at: '2040-07-02T09:41:00Z' };
  const board = (etd, x = {}) => JSON.stringify({ generatedAt: '2040-07-02T08:41:00Z', trainServices: [{ std: '10:11', etd: 'Cancelled' }, { std: '10:41', etd, platform: '4', subsequentCallingPoints: [{ callingPoint: [{ crs: 'BBB', st: '13:04', et: 'On time' }] }], ...x }] });
  const now = new Date('2040-07-02T08:41:00Z'), req = REDES.uk.pedir(uk, 'clave', now); assert.match(req.url, /GetArrDepBoardWithDetails\/AAA\?.*filterCrs=BBB&filterType=to&timeOffset=40&timeWindow=120/); assert.doesNotMatch(req.url, /clave/); assert.equal(req.headers['x-apikey'], 'clave');
  let r = REDES.uk.leer(board('10:55', { delayReason: 'This service has been delayed by a signalling fault' }), uk); assert.deepEqual([r.status, r.dep.estimated, r.dep.delay, r.dep.platform, r.arr.scheduled], ['scheduled', '2040-07-02T10:55', 14, '4', '2040-07-02T13:04']);
  const v = flightView({ data: r, checked_at: '2040-07-02T08:41:00Z' }, new Date('2040-07-02T08:45:00Z'), true); assert.deepEqual([v.label, v.why.es], ['Demorado 14 min', 'falla de señalización']); for (const x of [{}, { subsequentCallingPoints: undefined }]) assert.equal(REDES.uk.leer(board('Cancelled', x), uk).status, 'cancelled'); assert.equal(REDES.uk.leer(board('Delayed'), uk).unknown, true);
  assert.equal(REDES.uk.leer(board('On time', { delayReason: 'x' }), uk).motivo, undefined); assert.equal(REDES.uk.leer(board('On time'), { ...uk, starts: '11:41' }), null); assert.equal(REDES.uk.leer(board('On time'), { ...uk, day: '2040-07-03', at: '2040-07-03T09:41:00Z' }), null); assert.throws(() => REDES.uk.leer('{}', uk));
  // Otra empresa, otro destino o dos trenes a la misma hora: nada, nunca uno parecido.
  const gr = board('On time', { operatorCode: 'GR', rsid: 'GR123400' }), dos = JSON.parse(board('On time')); dos.trainServices.push(dos.trainServices[1]); for (const [b, t] of [[gr, { ...uk, numero: 'VT' }], [gr, { ...uk, hasta: 'CCC' }], [JSON.stringify(dos), uk]]) assert.equal(REDES.uk.leer(b, t), null); assert.ok(REDES.uk.leer(gr, { ...uk, numero: 'GR' })); assert.ok(REDES.uk.leer(gr, { ...uk, numero: 'GR1234' }));
  // Cancelación parcial: sale, pero no llega a nuestro destino.
  r = REDES.uk.leer(board('On time', { filterLocationCancelled: true, subsequentCallingPoints: [{ callingPoint: [{ crs: 'BBB', st: '13:04', et: 'Cancelled', isCancelled: true, cancelReason: 'This service has been cancelled because of a shortage of train crew' }] }] }), uk); assert.deepEqual([r.corta, r.arr.estimated, r.motivo.slice(-10)], [true, null, 'train crew']); assert.equal(flightView({ data: r }, now, true).label, 'No llega a destino');
  // Ya en viaje se consulta la estación de destino.
  const near = { ...uk, at: '2040-07-02T12:04:00Z' }, back = (x = {}) => JSON.stringify({ generatedAt: '2040-07-02T11:40:00Z', trainServices: [{ sta: '13:04', eta: '13:21', platform: '9E', previousCallingPoints: [{ callingPoint: [{ crs: 'AAA', st: '10:41', at: '10:43' }] }], ...x }] });
  assert.match(REDES.uk.pedir(near, 'k', new Date('2040-07-02T11:40:00Z')).url, /\/BBB\?.*filterCrs=AAA&filterType=from&timeOffset=-36&/); r = REDES.uk.leer(back(), near); assert.deepEqual([r.tramo, r.dep.actual, r.dep.platform, r.arr.delay, r.arr.platform], ['arr', '2040-07-02T10:43', null, 17, '9E']); assert.equal(REDES.uk.leer(back({ sta: '12:04', previousCallingPoints: [{ callingPoint: [{ crs: 'AAA', st: '09:41', at: 'On time' }] }] }), near), null);
  const ch = { red: 'ch', desde: '8500001', hasta: 'Destino', day: '2040-07-02', starts: '23:50', tz: 'Europe/Zurich', at: '2040-07-02T21:50:00Z' };
  const ev = (to, cancelled = '') => `<ojp:StopEvent><ThisCall><CallAtStop><siri:StopPointRef>8500001</siri:StopPointRef><PlannedQuay><Text xml:lang="de">2</Text></PlannedQuay><EstimatedQuay><Text>5</Text></EstimatedQuay><ServiceDeparture><TimetabledTime>2040-07-02T21:50:00Z</TimetabledTime><EstimatedTime>2040-07-02T21:58:00Z</EstimatedTime></ServiceDeparture></CallAtStop></ThisCall><OnwardCall><CallAtStop><StopPointName><Text>${to}</Text></StopPointName><ServiceArrival><TimetabledTime>2040-07-02T22:20:00Z</TimetabledTime></ServiceArrival></CallAtStop></OnwardCall><Service>${cancelled}</Service></ojp:StopEvent>`;
  assert.match(REDES.ch.pedir(ch, 'k', new Date('2040-07-02T20:00:00Z')).body, /<siri:StopPointRef>8500001<[\s\S]*<DepArrTime>2040-07-02T21:49:00/); r = REDES.ch.leer(ev('Otro') + ev('Destino Ost'), ch); assert.deepEqual([r.dep.platform, r.dep.delay, r.dep.estimated, r.arr.scheduled], ['5', 8, '2040-07-02T23:58', '2040-07-03T00:20']);
  assert.equal(REDES.ch.leer(ev('Destino', '<Cancelled>true</Cancelled>'), ch).status, 'cancelled'); assert.equal(REDES.ch.leer(ev('Otro'), ch), null);
  const fr = { red: 'fr', desde: 'Origén', hasta: 'Destino', numero: '123', day: '2040-07-02', starts: '11:24', tz: 'Europe/Paris', at: '2040-07-02T09:24:00Z' }, siri = (day, { dep = '11:24', arr = '14:15', off = '', q = '7' } = {}, n = '0123') => `<Siri><EstimatedTimetableDelivery><EstimatedVehicleJourney><TrainNumbers><TrainNumberRef>9</TrainNumberRef></TrainNumbers></EstimatedVehicleJourney><EstimatedVehicleJourney><OriginName>Otro</OriginName><TrainNumbers><TrainNumberRef>${n}</TrainNumberRef></TrainNumbers><RecordedCalls><RecordedCall><StopPointName>Origen</StopPointName>${off}<AimedDepartureTime>${day}T11:24:00+02:00</AimedDepartureTime><ExpectedDepartureTime>${day}T${dep}:00+02:00</ExpectedDepartureTime><DeparturePlatformName>${q}</DeparturePlatformName></RecordedCall></RecordedCalls><EstimatedCalls><EstimatedCall><StopPointName>Destino Central</StopPointName><AimedArrivalTime>${day}T14:15:00+02:00</AimedArrivalTime><ExpectedArrivalTime>${day}T${arr}:00+02:00</ExpectedArrivalTime></EstimatedCall></EstimatedCalls></EstimatedVehicleJourney></EstimatedTimetableDelivery></Siri>`;
  r = REDES.fr.leer(siri('2040-07-02', { dep: '11:39', arr: '14:25' }), fr); assert.deepEqual([r.dep.delay, r.dep.platform, r.arr.estimated, r.status], [15, '7', '2040-07-02T14:25', 'scheduled']); assert.equal(REDES.fr.leer(siri('2040-07-02', { q: '0' }), fr).dep.platform, null); assert.equal(REDES.fr.leer(siri('2040-07-02', { off: '<Cancellation>true</Cancellation>' }), fr).status, 'cancelled');
  assert.equal(REDES.fr.leer(siri('2040-07-01'), fr), null); assert.equal(REDES.fr.leer(siri('2040-07-02', {}, '1234'), fr), null); assert.equal(REDES.fr.leer(siri('2040-07-02'), { ...fr, desde: 'Destino', hasta: 'Origen' }), null); assert.throws(() => REDES.fr.leer('<html>', fr));
});
test('portada: no repite la anterior, reparte entre ciudades y rota todas', () => {
  const l = ['a1', 'a2', 'b1', 'b2', 'c1'].map(p => ({ path: p, city: p[0] })); let seen = []; const out = new Set();
  for (let i = 0; i < 300; i++) { const p = L.choose(l, seen); assert.notEqual(p.path, seen[0]); if (seen[0]) assert.notEqual(p.city, seen[0][0]); out.add(p.path); seen = [p.path, ...seen.filter(x => x !== p.path)]; }
  assert.equal(out.size, 5); assert.equal(L.choose([], []), null); assert.equal(L.choose([l[0]], ['a1']).path, 'a1'); assert.equal(L.choose(l.slice(0, 2), ['a1']).path, 'a2');
});
test('portada: los textos se leen sobre cualquier foto', () => {
  const plain = g => new Uint8ClampedArray(64 * 76 * 4).fill(g), zones = [[0.05, 0.05, 0.5, 0.2], [0.05, 0.4, 0.6, 0.95], [0.6, 0.85, 0.95, 0.95]], lum = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  assert.equal(L.legible(plain(10), 64, 76, zones), 0); const white = L.legible(plain(255), 64, 76, zones); assert.ok(white > 0.5 && white <= 0.8, white);
  const bare = L.legible(plain(255), 64, 76, [[0.6, 0.28, 0.95, 0.4]]); assert.ok((lum(0.94) + 0.05) / (lum(1 - bare) + 0.05) >= 4.5); // donde no hay sombra fija
  assert.ok(L.legible(plain(120), 64, 76, zones) < white);
});
test('puerta, cinta y andén: qué vale entre lo cargado a mano y lo informado, y cuándo se ofrece', () => {
  const v = (valor, at, campo = 'puerta') => ({ event_id: 'e', campo, valor, seen_at: at }), f = (gate, at, cambio) => ({ data: { dep: { gate }, desde: { puerta: { v: gate, at, cambio } } } }), d = (s, l) => { const x = L.dato('e', 'puerta', s, l); return x && [x.valor, x.otro?.valor ?? x.otro ?? null, !!x.visto]; };
  assert.equal(d(null, []), null); assert.deepEqual(d(f('B1', '2040-03-02T10:00Z'), []), ['B1', null, false]); assert.deepEqual(d(null, [v('A1', '2040-03-02T09:00Z'), v('A2', '2040-03-02T09:30Z')]), ['A2', null, true]);
  assert.deepEqual(d(f('B1', '2040-03-02T10:00Z', false), [v('A1', '2040-03-02T09:50Z')]), ['A1', 'B1', true]); assert.deepEqual(d(f('B1', '2040-03-02T10:00Z', true), [v('A1', '2040-03-02T09:50Z')]), ['B1', 'A1', false]);
  assert.deepEqual(d(f('B1', '2040-03-02T10:00Z', false), [v('A1', '2040-03-02T08:50Z')]), ['B1', 'A1', false]); assert.deepEqual(d(f('b1', '2040-03-02T10:00Z', true), [v('B1', '2040-03-02T08:50Z')]), ['B1', null, true]);
  const e = { kind: 'vuelo', status: 'confirmado', day: '2040-03-02', starts: '09:00', tz: D.HOME_TZ, ends: '18:00', end_tz: 'Europe/London', details: { servicio: 'XX 12', desde: 'Uno (AAA)' } }, c = (t, cerca, s) => L.cargables(e, s, new Date(t), cerca).join(); // 12:00 a 18:00 UTC
  assert.deepEqual(['2040-03-01T11:00Z', '2040-03-02T07:00Z', '2040-03-02T09:00Z', '2040-03-02T12:15Z', '2040-03-02T19:00Z', '2040-03-02T20:30Z'].map(t => c(t, true)), ['', '', 'puerta', 'puerta,cinta', 'cinta', '']); assert.equal(c('2040-03-02T13:00Z', true, { data: { status: 'scheduled', dep: { estimated: '2040-03-02T11:00', delay: 120 } } }), 'puerta'); assert.equal(c('2040-03-01T13:00Z'), 'puerta,cinta');
  const r = { XX: { nombre: 'A', checkin_h: 24, checkin_cierra_min: 60, mostrador_min: 45, puerta_min: 20, por_salida: { AAA: { mostrador_min: 75 } } } }, x = L.embarque(e, r), h = t => t.toISOString().slice(5, 16); assert.deepEqual([x.abre, x.fin, x.valijas, x.ir, x.cierra].map(h), ['03-01T12:00', '03-02T11:00', '03-02T10:45', '03-02T11:00', '03-02T11:40']);
  const y = L.embarque(e, r, { data: { status: 'scheduled', dep: { estimated: '2040-03-02T10:00' } } }); assert.deepEqual([h(y.cierra), h(y.fin), y.demora], ['03-02T12:40', '03-02T11:00', true]); assert.equal(L.embarque({ ...e, details: {} }, r), null);
});
test('volver: cada pantalla sabe desde qué sección se entró', async () => {
  const N = await import('../js/volver.js'), S = { events: [{ id: 'e1', city_id: 'uno' }], lodgings: [{ id: 'l1', city_id: 'uno' }], guides: [{ id: 'g1', body: { ciudad: 'uno' } }] };
  /** Recorre pantallas como lo haría una persona y devuelve el camino final. */
  const walk = (...l) => { let c = null, i = 0; for (const h of l) { const how = N.step(c, h).how; c = { h, i: how === 'push' && c ? ++i : i, up: N.path(c, h, S) }; } return c.up.map(x => x.h); };
  assert.deepEqual(walk('#/mas', '#/mas/frases'), ['#/mas']);
  assert.deepEqual(walk('#/docs', '#/doc/a', '#/doc/b', '#/doc/c'), ['#/docs']);
  assert.deepEqual(walk('#/mas', '#/mas/presupuesto', '#/mas/presupuesto?tramo=solo', '#/mas/presupuesto'), ['#/mas']);
  assert.deepEqual(walk('#/viaje', '#/ciudad/uno', '#/dia/uno/1', '#/dia/uno/2', '#/evento/e1'), ['#/viaje', '#/ciudad/uno', '#/dia/uno/2']);
  assert.deepEqual(walk('#/viaje', '#/ciudad/uno', '#/evento/e1', '#/dia/uno/1', '#/evento/e1'), ['#/viaje', '#/ciudad/uno']); // sin vueltas en círculo
  assert.deepEqual(walk('#/inicio', '#/evento/e1', '#/doc/a'), ['#/inicio', '#/evento/e1']); assert.deepEqual(walk('#/inicio', '#/pendientes', '#/pendientes?tipo=pago', '#/mas/presupuesto'), ['#/inicio', '#/pendientes?tipo=pago']);
  assert.deepEqual(walk('#/mas', '#/mas/frases', '#/docs', '#/doc/a'), ['#/docs']);
  const direct = h => N.above(h, S).map(x => x.h);
  assert.deepEqual(direct('#/evento/e1'), ['#/viaje', '#/ciudad/uno']); assert.deepEqual(direct('#/idea/g1'), ['#/viaje', '#/ciudad/uno']); assert.deepEqual(direct('#/evento/borrado'), ['#/viaje']); assert.deepEqual(direct('#/doc/a'), ['#/docs']); assert.deepEqual(direct('#/mas/escena/x'), ['#/mas', '#/mas/admin']); assert.deepEqual(direct('#/mas'), []); assert.deepEqual(direct('#/mas/ayuda'), ['#/mas']); assert.deepEqual(direct('#/mas/ayuda/vuelo?ref=e1'), ['#/mas', '#/mas/ayuda']); assert.deepEqual(direct('#/pendientes'), ['#/inicio']);
  assert.deepEqual(N.step({ h: '#/evento/e1', i: 2, up: [{ h: '#/viaje', i: 0 }, { h: '#/ciudad/uno', i: 1 }] }, '#/viaje'), { how: 'go', by: -2 });
});
test('algo salió mal: números, empresa, vuelo del que se habla y conexiones', async () => {
  const I = await import('../js/imprevistos.js'), n = t => I.urgencias(t).map(x => x.tel + ':' + x.nombre);
  assert.deepEqual(n('999 o 112'), ['999:', '112:']); assert.deepEqual(n('112, y 113 policía'), ['112:', '113:policía']); assert.deepEqual(n('112 general, 1414 rescate aéreo Rega'), ['112:general', '1414:rescate aéreo Rega']); assert.deepEqual(n(null), []); assert.equal(I.marcar('+44 (20) 1-2'), 'tel:+442012');
  const g = ['SNCF', 'SNCF Fluo', 'Ibérica'].map(empresa => ({ body: { empresa } })), de = p => I.empresa({ provider: p }, g)?.body.empresa; assert.deepEqual(['SNCF Fluo', 'SNCF', 'Iberica, operado por Otra', 'Nadie', null].map(de), ['SNCF Fluo', 'SNCF', 'Ibérica', undefined, undefined]);
  const v = (id, day, starts, ends, x = {}) => ({ id, kind: 'vuelo', day, starts, ends, tz: 'UTC', status: 'confirmado', details: {}, ...x }), a = v('a', '2040-03-01', '08:00', '12:00'), b = v('b', '2040-03-01', '15:00', '17:00', { details: { pasaje_de: 'a' } }), c = v('c', '2040-03-20', '10:00', '12:00', { details: { pasaje_de: 'a' } }), d = v('d', '2040-03-10', '10:00', '12:00'), l = [c, d, b, a], q = (t, at) => I.cual(l, 'vuelo', new Date(t), at)?.id;
  assert.deepEqual([q('2040-01-01T00:00Z'), q('2040-03-01T09:00Z'), q('2040-03-02T09:00Z'), q('2040-03-02T09:00Z', true), q('2040-03-09T09:00Z', true), q('2040-04-09T09:00Z')], ['a', 'a', 'd', 'b', 'd', 'c']); assert.equal(I.cual([], 'vuelo', new Date()), null);
  assert.deepEqual([a, b, c, d].map(e => I.mismo(e, l)).map(m => [m.otros, m.conexion]), [[true, false], [true, true], [true, false], [false, false]]);
});
test('venta: lo confirmado, lo estimado y lo que no se sabe, sin apurar lo que no se puede comprar', () => {
  const s = (v, d = '2040-01-10') => { const x = L.sale(v, d); return x && [x.espera, x.texto, x.cuando]; }, c = (desde, hasta, x = {}) => ({ estado: 'cerrada', desde, hasta, ...x });
  assert.equal(s(null), null); assert.equal(s({ estado: 'otra' }), null); assert.deepEqual(s({ estado: 'abierta', accion: 'reservar' }), [false, 'Ya se puede reservar', '']);
  const dia = c('2040-03-27', undefined, { confirmada: true, accion: 'reservar' }); assert.deepEqual(s(dia), [true, 'Todavía no se puede reservar', 'Se habilita el 27 de marzo']); assert.deepEqual(s(dia, '2040-03-27'), [false, 'Ya se puede reservar', '']);
  assert.deepEqual(s({ estado: 'cerrada' }), [true, 'Todavía no se puede comprar', 'Sin fecha anunciada']);
  for (const [a, b, t] of [['2040-02-01', '2040-02-29', 'en febrero'], ['2040-03-01', '2040-04-30', 'entre marzo y abril'], ['2040-04-26', '2040-05-03', 'entre el 26 de abril y el 3 de mayo'], ['2040-05-02', '2040-05-09', 'entre el 2 y el 9 de mayo'], ['2040-05-02', undefined, 'cerca del 2 de mayo'], [undefined, '2040-04-30', 'antes del 30 de abril']]) { const x = L.sale(c(a, b), '2040-01-10'); assert.equal(x.cuando, 'Estimado: ' + t); assert.equal(x.estimada, true); }
  assert.deepEqual(s(c('2040-03-01', '2040-03-31'), '2040-03-05'), [true, 'Todavía no se puede comprar', 'Se habilitaría en estos días']); assert.deepEqual(s(c('2040-03-01', '2040-03-31'), '2040-04-01'), [false, 'Ya se debería poder comprar', 'Falta comprobarlo']);
});
test('importe escrito de cualquier manera; lo que no se entiende es null, nunca 0', () => {
  for (const [t, n] of [['12,50', 12.5], ['12.50', 12.5], ['1.234,50', 1234.5], ['1,234.50', 1234.5], ["1'234.50", 1234.5], ['1.500', 1500], ['12', 12], ['€ 7,9', 7.9], ['', null], ['0', null], ['doce', null], ['1,2,3', null]]) assert.equal(importe(t), n, t);
});
const ticket = t => t.trim().split('\n').map(x => ({ t: x.trim().replace(/ {3,}/g, '  '), alto: 20, fe: 0.98 })), lee = (t, o) => entender(ticket(t), { hoy: '2040-03-06', ...o });
test('ticket: el total y no el subtotal, el IVA, lo entregado ni el vuelto', () => {
  const r = lee(`BAR LOS CUATRO
    Mesa 4   05/03/2040 21:10
    Tapas variadas   18,00
    Cañas   12,00
    Subtotal   27,27
    IVA 10%   2,73
    TOTAL   30,00 €
    Efectivo   50,00
    Cambio   20,00`); assert.deepEqual(r, { importe: 30, seguro: true, moneda: 'EUR', fecha: '2040-03-05', nombre: 'Bar Los Cuatro', rubro: 'Comidas' });
  assert.equal(lee('THE CROWN PUB\nFish & Chips   £14.50\nPint   £6.20\nAmount due   £20.70\nVisa   £20.70\nVAT 20%   £3.45').importe, 20.7);
});
test('ticket: moneda del lugar, fecha imposible y total dudoso', () => {
  assert.equal(lee('BERGBAHN\nTotal CHF   37.80\nTotal EUR   39.90', { local: 'CHF' }).moneda, 'CHF'); assert.equal(lee('KIOSK\nTotal   4.50').moneda, null); assert.equal(lee('KIOSK\n05/03/2019\nTotal   4.50').fecha, null);
  const r = lee('ALGO\nUna cosa   4,50\nOtra   9,00'); assert.deepEqual([r.importe, r.seguro], [9, false]); assert.deepEqual([lee('GRACIAS').importe, lee('GRACIAS').seguro], [null, false]);
  assert.equal(monedaDe({ country_code: 'GB' }), 'GBP'); assert.equal(monedaDe({}), null); for (const [t, r] of [['taxi al hotel', 'Traslados'], ['Uber', 'Traslados'], ['Subte', 'Traslados'], ['Tren al aeropuerto', 'Traslados'], ['Tren a York', 'Transporte'], ['Vuelo', 'Transporte'], ['Cena', 'Comidas'], ['Excursión al castillo', 'Actividades']]) assert.equal(rubro('', t), r, t); assert.equal(rubro('', 'zzz'), null);
});
test('renglones de una foto torcida: cada importe queda con su texto', () => {
  const a = Math.tan(6 * Math.PI / 180), k = Math.cos(6 * Math.PI / 180), caja = (t, x, y, w) => ({ t, x, y: y + x * a, w, h: 20, ux: k, uy: Math.sin(6 * Math.PI / 180), fe: 0.95 });
  assert.deepEqual(filas([caja('Café', 60, 100, 60), caja('2,10', 420, 100, 50), caja('Torta', 65, 130, 70), caja('4,30', 420, 130, 50), caja('TOTAL', 65, 160, 70), caja('6,40', 420, 160, 50)]).map(f => f.t), ['Café  2,10', 'Torta  4,30', 'TOTAL  6,40']);
});
test('presentación por actos: plano vigente, vuelta del audio y textos con hora y días', async () => {
  const { plano, enAudio, texto, medios } = await import('../js/actos.js'); const a = { planos: [{ en: 0 }, { en: 2 }, { en: 5.5 }], bucle: [4, 6] };
  assert.deepEqual([0, 1.9, 2, 9].map(t => plano(a, t)), [0, 0, 1, 2]); assert.deepEqual([3, 6, 7, 9.5].map(t => enAudio(a, t)), [3, 6, 5, 5.5]); assert.equal(enAudio({}, 99), 99);
  assert.equal(texto('{{x}} {hora} {faltan:2040-01-31} {{no}}', { x: 'Hola' }, new Date(2040, 0, 1, 9, 5)), 'Hola 9:05 30 '); assert.equal(texto('{faltan:2020-01-01}', {}, new Date(2040, 0, 1)), '0');
  assert.deepEqual(medios({ piezas: { z: '<img data-m="media/solo/a.jpg">' }, actos: [{ audio: 'media/solo/b.mp3', planos: [{ html: '<img data-m="media/solo/a.jpg"><img data-m="media/family/c-1.png">' }] }] }), ['media/solo/a.jpg', 'media/family/c-1.png']);
});
test('pases de Wallet: el propio primero, sin los vencidos, y el nombre se reconoce sin tilde', () => {
  const docs = [{ passenger: 'Agustín', title: 'Entrada 1', pases: [{ path: 'docs/1.pkpass', vence: '2040-03-03T22:30:00Z' }] }, { passenger: 'María Rosa', title: 'Entrada 2', pases: [{ path: 'docs/2.pkpass' }] }, { passenger: null, title: 'Cuatro entradas', pases: [{ path: 'docs/3.pkpass', para: 'Bea' }] }, { title: 'Sin pase', pases: null }], antes = Date.parse('2040-01-01'), despues = Date.parse('2040-04-01');
  assert.deepEqual(W.vigentes(docs, antes).map(p => p.titulo), ['Agustín', 'María Rosa', 'Bea']); assert.deepEqual(W.vigentes(docs, despues).map(p => p.titulo), ['María Rosa', 'Bea']);
  const r = W.repartir(W.vigentes(docs, antes), 'Agustin'); assert.deepEqual([r.mios.length, r.otros.length, r.mios[0].path], [1, 2, 'docs/1.pkpass']); assert.equal(W.repartir(W.vigentes(docs, antes), undefined).mios.length, 0);
  assert.equal(W.billetera('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0)'), 'Apple Wallet'); assert.equal(W.billetera('Mozilla/5.0 (Linux; Android 16; Pixel 9)'), 'Google Wallet'); assert.equal(W.billetera('Mozilla/5.0 (Macintosh)'), null);
});
test('un pase se acepta solo si es el original firmado, completo y con código', async () => {
  assert.deepEqual(await revisar(pkpass()), { emisor: 'Vendedor de prueba', vence: '2040-03-03T22:30:00.000Z' });
  for (const [d, o, m] of [[{}, { sinFirma: true }, /firmado/], [{}, { tocar: true }, /modificado/], [{ barcodes: [] }, {}, /código/], [{ voided: true }, {}, /anuló/]]) await assert.rejects(revisar(pkpass(d, o)), m);
  await assert.rejects(revisar(pkpass().subarray(0, 200)), /incompleto/);
});
