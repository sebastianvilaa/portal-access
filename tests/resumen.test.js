// Resumen de la noche anterior: cálculo, permisos y envío, con la base de prueba y un servicio de avisos simulado.
import { test, after } from 'node:test'; import assert from 'node:assert/strict';
import * as R from '../js/resumen.js'; import { handle } from '../supabase/functions/resumen/manejar.js'; import { pool, ids, as } from './support/pg.js';
after(() => pool.end());
const L = 'Europe/London', A = 'America/Argentina/Buenos_Aires', M = 'Europe/Madrid';
const c = (id, arrives, departs, tz, scope = 'family') => ({ id, name: id, scope, tz, lat: 51.50333, lng: -0.11955, arrives, departs });
const e = (id, day, starts, x = {}) => ({ id, title: id, day, starts, kind: 'actividad', status: 'confirmado', scope: 'family', tz: L, city_id: 'Uno', details: {}, ...x });
const base = { cities: [c('Uno', '2040-06-02', '2040-06-05', L), c('Dos', '2040-06-05', '2040-06-07', M)], lodgings: [], guides: [], documents: [], events: [
  e('Casa → Uno', '2040-06-01', '21:40', { kind: 'vuelo', tz: A, end_day: '2040-06-02', ends: '14:30', end_tz: L, details: { anticipacion_min: 180 } }), e('Museo', '2040-06-03', '11:00', { details: { salida_alojamiento: '09:15' } }),
  e('Uno → Dos', '2040-06-05', '18:20', { kind: 'vuelo', city_id: 'Dos', ends: '22:00', end_tz: M }), e('Dos → Casa', '2040-06-07', '12:00', { kind: 'vuelo', city_id: null, tz: M, ends: '20:00', end_tz: A })] };
const iso = d => d.toISOString().slice(0, 16);

test('sale a las 22 de donde se duerme, y se corre si a esa hora están volando', () => {
  assert.equal(iso(R.cuando(base, '2040-06-01')), '2040-06-01T01:00'); // víspera de salir: 22 de Argentina
  assert.equal(iso(R.cuando(base, '2040-06-02')), '2040-06-01T22:40'); // vuelo nocturno: dos horas antes de despegar
  assert.equal(iso(R.cuando(base, '2040-06-04')), '2040-06-03T21:00'); // 22 de Londres en verano
  assert.equal(iso(R.cuando(base, '2040-06-06')), '2040-06-05T20:30'); // aterrizan a las 22 de Madrid: media hora después
  assert.equal(iso(R.cuando(base, '2040-06-07')), '2040-06-06T20:00');
});
test('se manda solo en su rato y nunca cuando «mañana» ya es hoy', () => {
  const at = R.cuando(base, '2040-06-04'); assert.equal(R.toca(base, new Date(at - 1)), null); assert.equal(R.toca(base, at).day, '2040-06-04');
  assert.equal(R.toca(base, new Date(+at + 1.8 * 36e5)), null); assert.equal(R.toca(base, new Date('2040-06-07T20:00:00Z')), null, 'después de volver no hay más resúmenes');
});
test('cuenta a qué hora salir y lo reservado; lo no confirmado y lo flexible van aparte', () => {
  let r = R.resumen(base, '2040-06-03'); assert.match(r.texto, /^Salir 09:15\. 11:00 Museo\./);
  const d = { ...base, events: [...base.events, e('Abadía', '2040-06-04', '10:00', { status: 'pendiente' }), e('Mercado', '2040-06-04', null, { status: 'planificado' })] };
  r = R.resumen(d, '2040-06-04'); assert.equal(r.texto, 'Por confirmar: 10:00 Abadía.'); assert.equal(r.fijos.length, 0); assert.equal(r.salir, null); assert.deepEqual(r.flexible.map(x => x.id), ['Mercado']);
  assert.match(R.resumen(base, '2040-06-04').texto, /día libre/); assert.equal(R.resumen(base, '2040-06-04').titulo, 'Mañana en Uno');
  assert.equal(R.resumen(base, '2040-06-01').titulo, 'Mañana empieza el viaje'); assert.equal(R.resumen(base, '2040-06-05').titulo, 'Mañana, vuelo a Dos'); assert.equal(R.resumen(base, '2040-06-07').titulo, 'Mañana, vuelta a casa'); assert.equal(R.resumen(base, '2040-06-08'), null);
  const x = { ...base, events: base.events.map(o => o.id === 'Museo' ? { ...o, status: 'cancelado' } : o) }; assert.doesNotMatch(R.resumen(x, '2040-06-03').texto, /Museo/);
});
test('un vuelo de otras personas no se presenta como propio', () => {
  const d = { ...base, events: [...base.events.slice(0, 3), { ...base.events[3], details: { viajan: ['Bea'] } }, e('Dos → Tres', '2040-06-07', '09:00', { kind: 'vuelo', city_id: null, tz: M, ends: '10:00', details: { viajan: ['José'] } })] };
  const r = R.resumen(d, '2040-06-07', { nombre: 'Jose' }); assert.match(r.texto, /09:00/); assert.doesNotMatch(r.texto, /12:00/); assert.deepEqual(r.ajenos.map(x => x.id), ['Dos → Casa']);
  assert.match(R.resumen(d, '2040-06-07', { nombre: 'Desconocido' }).texto, /12:00/, 'ante la duda no se oculta nada');
});
test('el tiempo se mira donde están y a las horas que importan, y recomienda', () => {
  const l = R.lugares(base, '2040-06-05'); assert.deepEqual(l.map(x => [x.id, x.desde, x.hasta]), [['Uno', 7, 18], ['Dos', 22, 23]]);
  assert.deepEqual([l[0].lat, l[0].lng], [51.5, -0.12]); assert.doesNotMatch(R.pronosticoUrl(l[0]), /Uno/); assert.equal(R.lugares(base, '2040-06-01')[0].day, '2040-06-02');
  const d = { ...base, guides: [{ id: 'i', kind: 'idea', scope: 'family', title: 'Galería', body: { ciudad: 'Uno', techo: true } }] }, [u] = R.lugares(d, '2040-06-04');
  const r = R.resumen(d, '2040-06-04', { clima: [R.ejemplo('lluvia', u)] }); assert.match(r.texto, /lluvia probable a la tarde\. Llevar paraguas y una campera\.$/); assert.equal(r.techo.l[0].texto, 'Galería');
  assert.match(R.resumen(d, '2040-06-04', { clima: [R.ejemplo('frio', u)] }).texto, /impermeable y abrigo/); assert.equal(R.resumen(d, '2040-06-04', { clima: [R.ejemplo('sol', u)] }).techo, null);
  assert.equal(R.leer({ error: true }, u), null); assert.equal(R.leer({ hourly: { time: ['2040-06-09T10:00'], temperature_2m: [9] } }, u), null);
});

// ---------- Envío ----------
const secreto = async () => (await pool.query('select cron_secret s from private.push_config')).rows[0].s;
function mundo({ hora, clima = true, falla = null }) {
  const envios = [], pedidos = [], tareas = [];
  const push = { setVapidDetails() {}, async sendNotification(s, d, o) { if (falla?.(s)) throw Object.assign(new Error('x'), { statusCode: falla(s) }); envios.push({ a: s.endpoint, ...JSON.parse(d), ttl: o.TTL }); } };
  const go = async (u, o) => {
    if (u.includes('open-meteo')) { pedidos.push(u); if (!clima) throw new Error('caído'); const q = new URL(u).searchParams.get('start_date'), h = [...Array(24).keys()]; return Response.json({ hourly: { time: h.map(x => `${q}T${String(x).padStart(2, '0')}:00`), temperature_2m: h.map(() => 11), precipitation_probability: h.map(() => 90), precipitation: h.map(() => 1), weather_code: h.map(() => 61), wind_gusts_10m: h.map(() => 10), uv_index: h.map(() => 1) } }); }
    const f = u.split('/').pop(), b = JSON.parse(o.body), k = Object.keys(b), sub = /^Bearer x\.(.+)\.x$/.exec(o.headers.Authorization);
    const sql = `select public.${f}(${k.map((n, i) => `${n}=>$${i + 1}`)}) v`, x = sub ? await as(JSON.parse(atob(sub[1])).sub, sql, Object.values(b)) : await pool.query(sql, Object.values(b)); return Response.json(x.rows[0].v);
  };
  const pedir = async (headers, body = {}) => (await handle(new Request('http://x', { method: 'POST', headers, body: JSON.stringify(body) }), { url: 'http://base', service: 's', anon: 'a', push, fetch: go, now: () => new Date(hora), luego: p => tareas.push(p), pausa: 0 })).json();
  return { envios, pedidos, tareas, cron: async b => pedir({ 'x-cron-secret': await secreto() }, b), pedir };
}
const limpiar = async () => { await pool.query('delete from private.resumenes'); await pool.query('delete from push_subscriptions'); await pool.query(`update private.push_config set vapid = '{"publicKey":"p","privateKey":"k"}'`); for (const n of ['admin', 'family']) await pool.query('insert into push_subscriptions(endpoint,user_id,p256dh,auth) values($1,$2,$3,$3)', ['https://t/' + n, ids[n], 'k']); };

test('un solo aviso por persona, sin repetirse, y solo con lo que cada una puede ver', async () => {
  await limpiar(); let m = mundo({ hora: '2040-03-02T21:58:00Z' }); await m.cron(); assert.equal(m.envios.length, 0, 'antes de las 22 no sale');
  m = mundo({ hora: '2040-03-02T22:00:00Z' }); await Promise.all([m.cron(), m.cron()]); await m.cron();
  assert.deepEqual(m.envios.map(x => x.a).sort(), ['https://t/admin', 'https://t/family']); assert.match(m.envios[0].body, /10:30 Paseo guiado.*Llevar paraguas/); assert.equal(m.envios[0].url, './#/resumen/2040-03-03');
  assert.ok(m.pedidos.every(u => !/Ciudad|example|Fede/.test(u)));
  m = mundo({ hora: '2040-03-08T21:00:00Z' }); await m.cron(); assert.deepEqual(m.envios.map(x => x.a), ['https://t/admin'], 'el tramo individual no le llega a la familia');
});
test('si el clima no responde insiste un rato y después sale igual', async () => {
  await limpiar(); let m = mundo({ hora: '2040-03-02T22:00:00Z', clima: false }); assert.equal((await m.cron()).esperando, 2); assert.equal(m.envios.length, 0);
  m = mundo({ hora: '2040-03-02T22:10:00Z', clima: false }); await m.cron(); assert.equal(m.envios.length, 2); assert.doesNotMatch(m.envios[0].body, /°/);
});
test('si no llegó a ningún teléfono se vuelve a intentar; un teléfono dado de baja se borra', async () => {
  await limpiar(); let m = mundo({ hora: '2040-03-02T22:00:00Z', falla: s => s.endpoint.endsWith('admin') ? 410 : 500 }); assert.equal((await m.cron()).fallidos, 2);
  assert.equal((await pool.query('select 1 from push_subscriptions')).rowCount, 1); m = mundo({ hora: '2040-03-02T22:05:00Z' }); await m.cron(); assert.deepEqual(m.envios.map(x => x.a), ['https://t/family']);
});
test('el ensayo llega solo a quien administra, marcado, y no gasta el aviso real', async () => {
  await limpiar(); const m = mundo({ hora: '2039-12-01T12:00:00Z' }), yo = n => ({ authorization: `Bearer x.${btoa(JSON.stringify({ sub: ids[n] }))}.x` });
  for (const n of ['family', 'budget', 'outsider']) assert.equal((await m.pedir(yo(n), { dia: '2040-03-03' })).error, 'No autorizado.'); assert.equal((await m.pedir({ 'x-cron-secret': 'malo' })).error, 'No autorizado.');
  assert.equal((await m.pedir(yo('admin'), { dia: '2040-03-03', clima: 'lluvia', vista: 'familia', id: 7 })).ok, true); await Promise.all(m.tareas); assert.deepEqual([m.envios[0].tag, m.envios[0].prueba], ['ensayo-7', 7]); assert.deepEqual(m.envios.map(x => x.a), ['https://t/admin']); assert.match(m.envios[0].title, /^Ensayo · /); assert.match(m.envios[0].body, /Clima de ejemplo/);
  assert.equal(m.pedidos.length, 0); assert.equal((await pool.query('select 1 from private.resumenes')).rowCount, 0); assert.match((await m.pedir(yo('admin'), { dia: '2041-01-01' })).error, /no es del viaje/);
});
test('nadie llama a las funciones del servidor desde la app, y lo que ya cuenta el resumen no sale aparte', async () => {
  for (const q of ['select resumen_abrir(null, $1)', 'select resumen_tomar($1, current_date)']) await assert.rejects(as(ids.admin, q, [ids.admin]), /permission denied/); await assert.rejects(as(ids.admin, 'select * from private.resumenes'), /permission denied/);
  const d = (await pool.query('select private.resumen_datos(false) v')).rows[0].v; assert.ok(['cities', 'lodgings', 'events', 'guides'].every(t => d[t].length && d[t].every(x => x.scope === 'family'))); assert.doesNotMatch(JSON.stringify(d), /precio|amount/);
  await pool.query('update reminders set sent_at = now()'); await pool.query(`insert into reminders(title,fires_at,en_resumen) values('Mañana, tren',now(),true),('Otro',now(),false)`);
  assert.deepEqual([...new Set((await pool.query('select title from push_claim()')).rows.map(x => x.title))], ['Otro']);
});
