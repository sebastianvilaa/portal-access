import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/plan.js';

const cities = [{ id: 'uno', scope: 'family', arrives: '2040-03-02', departs: '2040-03-05', tz: 'Europe/London' }, { id: 'dos', scope: 'family', arrives: '2040-03-05', departs: '2040-03-08', tz: 'Europe/Madrid' }];
const ev = (id, o) => ({ id, city_id: 'uno', kind: 'actividad', status: 'planificado', day: '2040-03-03', title: id, tz: 'Europe/London', details: {}, ...o });
const base = (events, guides = []) => ({ cities, events, guides, lodgings: [{ id: 'l1', city_id: 'uno', name: 'Casa', status: 'confirmado', checkin_date: '2040-03-02', checkin_time: '15:00', checkout_date: '2040-03-05', checkout_time: '11:00', details: {} }], documents: [], settings: {} });
const dia = (bloques, o = {}) => ({ id: 'g', kind: 'dia', title: 'G', body: { ciudad: 'uno', dia: '2040-03-03', resumen: 'r', bloques, ...o } });
const ids = b => b.items.map(i => i.row ? i.row.e?.id || i.row.s.type : i.x.nombre);

test('momentos del día', () => assert.deepEqual(['08:00', '12:00', '15:00', '19:00', '21:00', '23:59'].map(P.momentoDe), ['manana', 'mediodia', 'tarde', 'atardecer', 'noche', 'noche']));
test('lo que la guía no nombra aparece igual, en su momento', () => {
  const d = base([ev('museo', { starts: '10:00' }), ev('cena', { starts: '21:30' }), ev('sin hora', {})], [dia([{ momento: 'manana', lugares: [{ nombre: 'Café' }] }])]), { blocks } = P.armar(d, { day: '2040-03-03', city: 'uno' });
  assert.equal(blocks.flatMap(ids).filter(x => x === 'museo').length, 1); assert.deepEqual(ids(blocks.find(b => b.momento === 'manana')).sort(), ['Café', 'museo']); assert.deepEqual(ids(blocks.find(b => b.momento === 'noche')), ['cena']); assert.ok(blocks.flatMap(ids).includes('sin hora'));
});
test('un evento citado no se repite y uno borrado no deja hueco', () => {
  const d = base([ev('museo', { starts: '10:00' })], [dia([{ momento: 'manana', lugares: [{ evento: 'museo' }, { evento: 'museo' }, { evento: 'ya no está' }] }])]);
  assert.deepEqual(P.armar(d, { day: '2040-03-03', city: 'uno' }).blocks.map(ids), [['museo']]);
});
test('ingreso y salida se citan desde el alojamiento', () => {
  const d = base([], [dia([{ momento: 'manana', lugares: [{ nombre: 'Desayuno' }, { alojamiento: 'salida' }] }], { dia: '2040-03-05' })]);
  assert.deepEqual(P.armar(d, { day: '2040-03-05', city: 'uno' }).blocks.map(ids), [['Desayuno', 'out']]);
});
test('ocultar un día o una alternativa la saca de la vista', () => {
  const i = { id: 'i', kind: 'idea', body: { ciudad: 'uno' } }, d = base([], [dia([], { oculto: true }), i, { ...i, id: 'j', body: { ciudad: 'uno', oculto: true } }]);
  assert.equal(P.guiaDe(d, 'uno', '2040-03-03'), null); assert.deepEqual(P.ideas(d, 'uno').map(x => x.id), ['i']);
});
test('una visita con horario en otro momento deja su lugar previsto', () => {
  const g = [dia([{ momento: 'manana', lugares: [{ evento: 'castillo' }] }, { momento: 'tarde', lugares: [{ nombre: 'Paseo' }] }])], donde = e => P.armar(base([e], g), { day: '2040-03-03', city: 'uno' }).blocks.filter(b => ids(b).includes('castillo')).map(b => b.momento);
  assert.deepEqual(donde(ev('castillo', { part: 'Mañana' })), ['manana']); assert.deepEqual(donde(ev('castillo', { starts: '15:00' })), ['tarde']);
});
test('todas las fechas de la estadía', () => {
  const d = base([]); assert.deepEqual(P.fechas(d, cities[0]), ['2040-03-02', '2040-03-03', '2040-03-04', '2040-03-05']);
});
test('recorrido en Google Maps, con las paradas del medio', () => {
  assert.equal(P.ruta(['Una'], 'X'), null); const q = new URL(P.ruta(['A', 'B', 'C'], 'X')).searchParams; assert.deepEqual([q.get('origin'), q.get('waypoints'), q.get('destination')], ['A, X', 'B, X', 'C, X']);
});
test('destacados: en orden, con la ficha que ya existe, y sin repetirse entre las otras ideas', () => {
  const g = (id, position, body, kind = 'destacado') => ({ id, position, kind, title: id, body: { ciudad: 'uno', ...body } }), l = [g('torre', 1, { resumen: 'La torre.', fotos: [{ path: 't' }] }, 'idea'), g('isla', 2, { resumen: 'La isla.' }, 'idea'), g('vieja', 3, { resumen: 'x', oculto: true }, 'idea')];
  const d = base([ev('museo', { description: 'Un museo.', details: { fotos: [{ path: 'm' }] } })], [...l, g('d3', 3, { evento: 'museo', resumen: 'Otra bajada.' }), g('d1', 1, { resumen: 'Propio.', especial: 'e', fotos: [{ path: 'p' }] }), g('d2', 2, { idea: 'torre' }), g('d4', 4, { idea: 'vieja' }), g('d5', 5, { evento: 'no está' }), g('d6', 6, { resumen: 'x', especial: 'e', oculto: true }), g('d7', 7, { ciudad: 'dos', resumen: 'x', especial: 'e' })]);
  assert.deepEqual(P.destacados(d, 'uno').map(x => [x.id, x.href, x.resumen, x.foto?.path]), [['d1', '#/idea/d1', 'Propio.', 'p'], ['d2', '#/idea/torre', 'La torre.', 't'], ['d3', '#/evento/museo', 'Otra bajada.', 'm']]);
  assert.deepEqual(P.otras(d, 'uno').map(x => x.id), ['isla']); assert.deepEqual(P.ideas(d, 'uno').map(x => x.id), ['torre', 'isla']);
});
test('comer: respeta el orden cargado, filtra por día y saca lo oculto', () => {
  const g = (id, position, body) => ({ id, position, kind: 'comer', body: { ciudad: 'uno', ...body } }), d = base([], [g('b', 2, { dias: ['2040-03-03'] }), g('a', 1), g('c', 3, { oculto: true, dias: ['2040-03-03'] }), g('d', 4, { ciudad: 'dos' })]);
  assert.deepEqual(P.comida(d, 'uno').map(x => x.id), ['a', 'b']); assert.deepEqual(P.comida(d, 'uno', '2040-03-03').map(x => x.id), ['b']); assert.deepEqual(P.comida(d, 'uno', '2040-03-04'), []);
});
