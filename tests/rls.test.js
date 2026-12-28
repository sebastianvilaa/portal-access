import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, ids, pool } from './support/pg.js';
after(() => pool.end());
const tables = ['members', 'settings', 'cities', 'lodgings', 'events', 'guides', 'documents', 'expenses', 'budgets', 'places',
  'place_votes', 'missions', 'journal', 'reminders', 'push_subscriptions', 'change_log', 'flight_status', 'pagos', 'vistos', 'valija'];
const count = async (u, t, w = 'true') => Number((await as(u, `select count(*) n from ${t} where ${w}`)).rows[0].n);
const denied = p => assert.rejects(p, e => ['42501'].includes(e.code));

test('todas las tablas públicas nuevas tienen RLS', async () => {
  const r = await pool.query(`select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity`);
  assert.deepEqual(r.rows.map(x => x.relname), ['portal_content']); // tabla previa simulada
});
test('anónimo: denegado en todo', async () => { for (const t of tables) await denied(as(null, `select * from ${t}`)); });
test('sin membresía o antes de la fecha habilitada: cero filas', async () => {
  for (const u of [ids.outsider, ids.later]) {
    for (const t of tables) assert.equal(await count(u, t), 0, t);
    assert.equal(await count(u, 'storage.objects'), 0);
    await denied(as(u, `insert into places(city_id,category,name) values('uno','x','x')`));
    await denied(as(u, `insert into storage.objects(bucket_id,name) values('trip','photos/${u}/x.jpg')`));
  }
});
test('miembro desactivado pierde el acceso', async () => {
  await pool.query('update members set active=false where user_id=$1', [ids.family]);
  for (const t of tables) assert.equal(await count(ids.family, t), 0, t);
  await pool.query('update members set active=true where user_id=$1', [ids.family]);
});
test('familia: sin presupuesto ni extensión individual, con todos los documentos familiares aunque muestren importes', async () => {
  const u = ids.family;
  for (const t of ['expenses', 'budgets', 'change_log']) assert.equal(await count(u, t), 0, t);
  for (const t of ['cities', 'events', 'lodgings', 'places', 'documents', 'reminders']) assert.equal(await count(u, t, `scope='solo'`), 0, t);
  assert.equal(await count(u, 'cities'), 2);
  assert.equal(await count(u, 'documents'), 3); assert.equal(await count(u, 'documents', 'has_prices'), 1);
  assert.equal(await count(u, 'reminders', 'money'), 0); assert.equal(await count(u, 'tasks', 'money'), 0);
  for (const q of [`insert into expenses(category,concept,status,amount,currency) values('x','x','pagado',1,'EUR')`, `insert into budgets(scope,initial) values('family',1)`]) await denied(as(u, q));
  assert.equal((await as(u, 'update expenses set amount=1')).rowCount, 0);
  assert.deepEqual((await as(u, 'select name from storage.objects order by 1')).rows.map(r => r.name), ['docs/a.pdf', 'docs/b.pdf', 'docs/d.pdf', 'media/family/casa-1.jpg', 'media/family/casa-2.jpg', 'media/family/dia-1.jpg', 'media/family/idea-1.jpg', 'media/family/tour-1.jpg', 'media/family/x.jpg']);
});
test('presupuesto: ve el familiar, no el individual', async () => {
  const u = ids.budget;
  assert.equal(await count(u, 'expenses'), 2);
  assert.equal(await count(u, 'budgets'), 1);
  assert.equal(await count(u, 'documents'), 3);
  assert.equal(await count(u, 'cities', `scope='solo'`), 0);
  await denied(as(u, `insert into expenses(scope,category,concept,status,amount,currency) values('solo','x','x','pagado',1,'EUR')`));
});
test('un documento individual o una copia sin importes no llega a nadie más, ni su archivo', async () => {
  const D = '30000000-0000-4000-8000-000000000002', ve = async u => [await count(u, 'documents', `id='${D}'`), await count(u, 'storage.objects', `name='docs/b.pdf'`)];
  try {
    for (const [scope, source] of [['solo', null], ['family', 'Copia sin importes']]) { await pool.query('update documents set scope=$2, source=$3 where id=$1', [D, scope, source]); assert.deepEqual([await ve(ids.family), await ve(ids.budget), await ve(ids.outsider), await ve(ids.admin)], [[0, 0], [0, 0], [0, 0], [1, 1]], scope); }
  } finally { await pool.query(`update documents set scope='family', source=null where id=$1`, [D]); }
  assert.deepEqual([await ve(ids.family), await ve(ids.budget)], [[1, 1], [1, 1]]);
});
test('un gasto sin importe se guarda como desconocido y no genera un pago', async () => {
  const E = '40000000-0000-4000-8000-0000000000bb', op = d => pool.query('select private.cargar($1,false) v', [JSON.stringify([{ tabla: 'expenses', id: E, datos: d }])]).then(r => r.rows[0].v), pago = async u => count(u, 'tasks', `key='gasto:${E}' and state='abierta'`);
  assert.equal((await op({ scope: 'family', category: 'Transporte', concept: 'Tren sin precio', status: 'pendiente', currency: 'GBP' })).ok, true); assert.equal(await pago(ids.admin), 0);
  await op({ amount: 80 }); assert.deepEqual([await pago(ids.admin), await pago(ids.budget), await pago(ids.family)], [1, 1, 0]);
  await op({ scope: 'solo' }); assert.deepEqual([await pago(ids.admin), await pago(ids.budget), await pago(ids.family)], [1, 0, 0]);
  await pool.query(`update tasks set remind_at=now() where key='gasto:${E}'`); await pool.query(`insert into push_subscriptions values('https://push.test/b',$1,'k','a'),('https://push.test/f',$2,'k','a'),('https://push.test/a',$3,'k','a')`, [ids.budget, ids.family, ids.admin]);
  const avisa = async () => (await pool.query(`select endpoint from push_claim() where title like 'Pagar Tren%' order by 1`)).rows.map(x => x.endpoint.at(-1)); assert.deepEqual(await avisa(), ['a']);
  await op({ scope: 'family' }); await pool.query(`update tasks set reminded_at=null, remind_at=now() where key='gasto:${E}'`); assert.deepEqual(await avisa(), ['a', 'b']);
  await pool.query('delete from push_subscriptions'); await pool.query('delete from expenses where id=$1', [E]); await pool.query('select private.tareas_sync()'); await pool.query(`delete from tasks where key='gasto:${E}'`);
});
test('administrador ve todo', async () => {
  for (const [t, n] of [['cities', 3], ['expenses', 3], ['documents', 4], ['budgets', 2], ['storage.objects', 12]]) assert.equal(await count(ids.admin, t), n, t);
});
test('solo el administrador edita itinerario, permisos y ajustes', async () => {
  for (const u of [ids.family, ids.budget]) {
    assert.equal((await as(u, `update events set title='x'`)).rowCount, 0);
    assert.equal((await as(u, `update members set role='admin' where user_id='${u}'`)).rowCount, 0);
    assert.equal((await as(u, `update settings set data='{}'`)).rowCount, 0);
    assert.equal((await as(u, 'delete from events')).rowCount, 0);
    await denied(as(u, `insert into events(title,day,tz) values('x','2040-03-03','UTC')`));
    await denied(as(u, `insert into members(user_id,display_name,initials) values('${ids.outsider}','x','x')`));
    await denied(as(u, `select link_member('outsider@example.test','x','x','admin')`));
    await denied(as(u, `insert into storage.objects(bucket_id,name) values('trip','docs/z.pdf')`));
    await denied(as(u, `insert into storage.objects(bucket_id,name) values('trip','photos/${ids.admin}/z.jpg')`));
  }
});
test('vincular una cuenta la deja inactiva', async () => {
  const r = await as(ids.admin, `with x as (select link_member('outsider@example.test','O','O','family') id) select id from x`);
  assert.equal(r.rows[0].id, ids.outsider);
});
test('no se puede quitar el último administrador', async () => {
  await assert.rejects(as(ids.admin, `update members set active=false where user_id='${ids.admin}'`), /administrador/);
});
test('un recibo de la familia nunca se guarda como documento sin importes', async () => {
  const u = ids.family, p = `photos/${u}/r.jpg`;
  await as(u, `insert into documents(kind,title,path) values('recibo','r','${p}')`);
  await denied(as(u, `insert into documents(kind,title,path,has_prices) values('recibo','r','${p}',false)`));
  await denied(as(u, `insert into documents(kind,title,path) values('recibo','r','docs/a2.pdf')`));
});
test('aportes: cada persona solo escribe y borra lo propio', async () => {
  await denied(as(ids.family, `insert into journal(user_id,kind,day,body) values('${ids.admin}','recuerdo','2040-03-03','x')`));
  await denied(as(ids.family, `insert into place_votes(place_id,user_id) values('50000000-0000-4000-8000-000000000001','${ids.admin}')`));
  await denied(as(ids.family, `insert into place_votes(place_id) values('50000000-0000-4000-8000-000000000002')`));
  await denied(as(ids.family, `insert into journal(scope,kind,day,body) values('solo','recuerdo','2040-03-03','x')`));
  await denied(as(ids.family, `insert into journal(kind,day,photo_path) values('recuerdo','2040-03-03','docs/b.pdf')`));
  assert.equal((await as(ids.family, 'delete from places')).rowCount, 0);
});
test('misión secreta oculta hasta la llegada', async () => {
  assert.equal(await count(ids.family, 'missions'), 1);
  assert.equal(await count(ids.admin, 'missions'), 2);
});
test('editar sube la versión, queda pendiente de conciliar y se registra', async () => {
  const id = '20000000-0000-4000-8000-000000000002';
  const r = await as(ids.admin, `update events set starts='11:00' where id=$1 and version=1 returning version,sync_state,updated_by`, [id], { keep: true });
  assert.deepEqual(r.rows[0], { version: 2, sync_state: 'pendiente', updated_by: ids.admin });
  assert.equal((await as(ids.admin, `update events set starts='12:00' where id=$1 and version=1`, [id])).rowCount, 0);
  const l = await as(ids.admin, `select before->>'starts' b, after->>'starts' a, by_user from change_log where row_id=$1`, [id]);
  assert.deepEqual(l.rows[0], { b: '10:30', a: '11:00', by_user: ids.admin });
  const c = await as(ids.admin, `update events set sync_state='conciliado' where id=$1 returning sync_state`, [id]);
  assert.equal(c.rows[0].sync_state, 'conciliado');
});
test('avisos push: solo a quien puede verlos, una sola vez, y nadie los dispara desde la app', async () => {
  for (const u of [ids.admin, ids.budget, ids.family, ids.later]) await pool.query(`insert into push_subscriptions values($1,$2,'k','a')`, ['https://push.test/' + u, u]);
  await pool.query(`insert into reminders(scope,money,title,fires_at) values('family',false,'F',now()),('family',true,'M',now()),('solo',false,'S',now()),('family',false,'Vieja',now()-interval '2 days')`);
  const r = (await pool.query('select title, endpoint from push_claim()')).rows, to = t => r.filter(x => x.title === t).map(x => x.endpoint.split('/').pop()).sort();
  assert.deepEqual([to('F'), to('M'), to('S'), to('Vieja')], [[ids.admin, ids.budget, ids.family], [ids.admin, ids.budget], [ids.admin], []]);
  assert.equal((await pool.query('select 1 from push_claim()')).rowCount, 0);
  for (const f of ['push_claim()', `push_setup('x')`, `push_drop('x')`]) await denied(as(ids.admin, `select ${f}`));
  assert.equal((await pool.query(`select push_setup('incorrecto') v`)).rows[0].v, null);
});
test('la foto de un lugar la ve la familia; la de un gasto, solo quien ve importes', async () => {
  const p = `photos/${ids.admin}/lugar.jpg`, g = `photos/${ids.admin}/gasto.jpg`, see = async (u, n) => (await as(u, 'select 1 from storage.objects where name=$1', [n])).rowCount;
  await pool.query(`insert into storage.objects(bucket_id,name) values('trip',$1),('trip',$2)`, [p, g]);
  await pool.query(`update places set photo_path=$1 where id='50000000-0000-4000-8000-000000000001'`, [p]);
  await pool.query(`update expenses set photo_path=$1 where id='40000000-0000-4000-8000-000000000001'`, [g]);
  assert.deepEqual([await see(ids.family, p), await see(ids.budget, p), await see(ids.family, g), await see(ids.budget, g), await see(ids.outsider, p)], [1, 1, 0, 1, 0]);
});
const secret = async () => (await pool.query('select cron_secret s from private.push_config')).rows[0]?.s;
test('estado de vuelos: consulta solo cuando toca, respeta el tope y avisa cambios a quien puede verlos', async () => {
  const V = '20000000-0000-4000-8000-000000000001', due = async t => (await pool.query('select code from private.flight_due($1)', [t])).rows.map(x => x.code);
  await pool.query(`update events set details = details || '{"servicio":"XX 0123"}' where id=$1`, [V]); // sale a las 09:00 de Buenos Aires: 12:00 UTC
  assert.deepEqual([await due('2040-03-01T11:59Z'), await due('2040-03-01T12:01Z'), await due('2040-03-02T22:00Z')], [[], ['XX123'], []]);
  await pool.query(`insert into private.flight_polls(event_id,at) values($1,'2040-03-01T12:05Z')`, [V]);
  assert.deepEqual([await due('2040-03-01T20:00Z'), await due('2040-03-02T02:01Z')], [[], ['XX123']]);
  await pool.query('delete from private.flight_polls');
  const s = await secret(); assert.ok(s);
  await assert.rejects(pool.query(`select * from flight_claim('mal')`), { code: '42501' });
  for (const f of [`flight_claim('${s}')`, `flight_save('${s}','${V}','{}','x')`, 'flight_ready()']) for (const u of [ids.admin, null]) await denied(as(u, `select ${f}`));
  await denied(as(ids.family, 'select flight_test()'));
  // El vuelo pasa a mañana para probar la consulta real y el tope.
  await pool.query(`update events set day=((now()+interval '20 hours') at time zone tz)::date, starts=to_char((now()+interval '20 hours') at time zone tz,'HH24:MI'), end_day=((now()+interval '30 hours') at time zone tz)::date where id=$1`, [V]);
  const claim = async () => (await pool.query('select * from flight_claim($1)', [s])).rowCount;
  assert.deepEqual([await claim(), await claim()], [1, 0]);
  await pool.query('delete from private.flight_polls'); await pool.query('insert into private.flight_polls(event_id) select null from generate_series(1,90)');
  assert.equal(await claim(), 0); assert.equal((await as(ids.admin, 'select flight_test() v')).rows[0].v, false);
  await pool.query('delete from private.flight_polls'); for (let i = 0; i < 9; i++) assert.equal((await pool.query('select flight_probe($1) v', [s])).rows[0].v, i < 8); // las pruebas tienen su propio tope
  await assert.rejects(pool.query(`select flight_probe('mal')`), { code: '42501' }); await denied(as(ids.admin, `select flight_probe('${s}')`));
  const route = async (d, v) => (await pool.query('select private.same_route($1,$2) v', [d, v])).rows[0].v, eze = { desde: 'Uno (AAA)', hasta: 'Dos (BBB), terminal 2' };
  assert.deepEqual([await route(eze, { dep: { iata: 'AAA' }, arr: { iata: 'BBB' } }), await route(eze, { dep: { iata: 'AAA' }, arr: { iata: 'CCC' } }), await route({}, { dep: { iata: 'AAA' } }), await route(eze, {})], [true, false, true, true]);
  const { day, starts } = (await pool.query('select day,starts from events where id=$1', [V])).rows[0], save = async d => (await pool.query('select flight_save($1,$2,$3,$4) v', [s, V, d, 'Fuente'])).rows[0].v;
  const base = { status: 'scheduled', dep: { scheduled: `${day}T${starts}`, terminal: '1' }, arr: {} };
  assert.equal(await save(base), null); assert.equal(await save(base), null);
  assert.equal(await save({ ...base, dep: { ...base.dep, gate: 'B7', terminal: '2' } }), 'Terminal 2 · Puerta B7');
  assert.equal(await save({ ...base, dep: { ...base.dep, gate: 'B7', terminal: '2' }, status: 'cancelled' }), 'Figura cancelado');
  assert.equal(await count(ids.family, 'reminders', `title like 'Vuelo Vuelo de prueba:%'`), 2);
  assert.deepEqual([await count(ids.family, 'flight_status'), await count(ids.outsider, 'flight_status'), await count(ids.later, 'flight_status')], [1, 0, 0]);
  await pool.query(`update flight_status set scope='solo'`); assert.deepEqual([await count(ids.family, 'flight_status'), await count(ids.budget, 'flight_status'), await count(ids.admin, 'flight_status')], [0, 0, 1]);
  await denied(as(null, 'select * from flight_status'));
  for (const q of [`update flight_status set source='x'`, 'delete from flight_status', `insert into flight_status(event_id,scope,data,source) values('${V}','family','{}','x')`]) await denied(as(ids.admin, q));
});
const REGLAS = { XX: { nombre: 'Aerolínea', checkin_h: 24, checkin_cierra_min: 60, puerta_min: 20, por_salida: { AAA: { ir_min: 55 } } }, YY: { nombre: 'Otra', checkin_h: 1440, checkin_cierra_min: 120, puerta_min: 20 } };
const vuelo = async (scope, horas, x = {}) => (await pool.query(`insert into events(scope,city_id,kind,title,status,day,starts,tz,end_day,ends,end_tz,details) select $1,$2,'vuelo','Uno → Dos','confirmado',(t at time zone 'Asia/Tokyo')::date,to_char(t at time zone 'Asia/Tokyo','HH24:MI'),'Asia/Tokyo',((t+interval '2 hours') at time zone 'Europe/London')::date,to_char((t+interval '2 hours') at time zone 'Europe/London','HH24:MI'),'Europe/London',$4 from (select date_trunc('minute',now())+$3*interval '1 hour' t) z returning id,day,starts`, [scope, scope === 'solo' ? 'tres' : 'uno', horas, { servicio: 'XX 12', desde: 'Uno (AAA)', hasta: 'Dos (BBB)', ...x }])).rows[0];
const avisos = async id => Object.fromEntries((await pool.query(`select split_part(clave,':',1) k, round(extract(epoch from fires_at - (e.day+e.starts::time) at time zone e.tz)/60)::int m, r.title, r.body, r.scope, r.sent_at from reminders r join events e on e.id=r.event_id where r.event_id=$1 and clave is not null`, [id])).rows.map(r => [r.k, r]));
const estado = async (id, d) => (await pool.query('select flight_save($1,$2,$3,$4) v', [await secret(), id, d, 'Fuente'])).rows[0].v;
const locales = async (e, min) => (await pool.query(`select to_char(($1::date+$2::time)+$3*interval '1 minute','YYYY-MM-DD"T"HH24:MI') v`, [e.day, e.starts, min])).rows[0].v;
test('avisos de vuelo: calculados con la regla, en su huso, se corren con la demora y se quitan si no va', async () => {
  await pool.query(`update settings set data = data || $1`, [{ aerolineas: REGLAS }]);
  const e = await vuelo('family', 48, { viajan: ['Bea', 'Fede', 'Lara'] }); let a = await avisos(e.id);
  assert.deepEqual([Object.keys(a).sort(), a.checkin.m, a.puerta.m, a.cierre.m], [['checkin', 'cierre', 'puerta'], -1440, -75, -35]);
  assert.match(a.checkin.title, /^Ya podés hacer el check-in: Uno → Dos$/); assert.match(a.checkin.body, /^Viajan Bea, Fede y Lara\. Cierra el .* hora de Uno\. Calculado con la regla de Aerolínea/); assert.match(a.puerta.body, /Mirá en las pantallas[\s\S]*Mandan las pantallas/);
  const uno = await avisos((await vuelo('family', 48, { viajan: ['Bea'] })).id); assert.match(uno.checkin.body, /^Viaja Bea\. Cierra/);
  const cierra = (await locales(e, -20)).slice(11); assert.equal(a.cierre.title, `La puerta cierra a las ${cierra}: Uno → Dos`);
  // Demora: embarque se corre, check-in no. Y la puerta conocida pasa al texto.
  const base = { status: 'scheduled', dep: { scheduled: await locales(e, 0), estimated: await locales(e, 90), delay: 90, gate: 'B7' }, arr: {} }; await estado(e.id, base); a = await avisos(e.id);
  assert.deepEqual([a.checkin.m, a.puerta.m, a.cierre.m], [-1440, 15, 55]); assert.match(a.puerta.title, /^Hora de ir a la puerta B7: /); assert.match(a.puerta.body, /y la demora informada/);
  // Enviado y después demorado: se vuelve a programar solo si se corre media hora o más.
  await pool.query(`update reminders set sent_at=now() where event_id=$1 and clave is not null`, [e.id]); await estado(e.id, { ...base, dep: { ...base.dep, estimated: await locales(e, 100) } }); assert.ok((await avisos(e.id)).puerta.sent_at);
  await estado(e.id, { ...base, dep: { ...base.dep, estimated: await locales(e, 130) } }); a = await avisos(e.id); assert.deepEqual([a.puerta.sent_at, a.puerta.m, !!a.checkin.sent_at], [null, 55, true]);
  await estado(e.id, { ...base, status: 'cancelled' }); assert.deepEqual(Object.keys(await avisos(e.id)), ['checkin']); // queda solo lo ya enviado
  // Cambio de día, baja y regla rota: nunca traba el guardado.
  const f = await vuelo('solo', 72, { servicio: 'YY1' }); a = await avisos(f.id); assert.deepEqual([Object.keys(a).sort(), Math.abs(a.checkin.m + 72 * 60) < 3, a.checkin24.m, a.checkin.scope], [['checkin', 'checkin24', 'cierre', 'puerta'], true, -1440, 'solo']);
  assert.equal(await count(ids.family, 'reminders', `event_id='${f.id}'`), 0); assert.equal(await count(ids.admin, 'reminders', `event_id='${f.id}'`), 4);
  await pool.query(`update events set day=day+1 where id=$1`, [f.id]); assert.equal((await avisos(f.id)).puerta.m, -60);
  await pool.query(`update settings set data = jsonb_set(data,'{aerolineas,YY,puerta_min}','"x"')`); await pool.query(`update events set title='Otro nombre' where id=$1`, [f.id]); await pool.query(`update settings set data = data || $1`, [{ aerolineas: REGLAS }]); assert.match((await avisos(f.id)).cierre.title, /Otro nombre$/);
  await pool.query(`update events set status='cancelado' where id=$1`, [f.id]); assert.deepEqual(await avisos(f.id), {});
  const sin = await vuelo('family', 48, { servicio: 'ZZ9' }); assert.deepEqual(await avisos(sin.id), {});
  await pool.query('delete from events where id = any($1)', [[e.id, f.id, sin.id]]);
});
test('puerta, cinta y andén a mano: avisa a los demás, vale lo más nuevo y lo individual no sale', async () => {
  const e = await vuelo('family', 2), solo = await vuelo('solo', 2), nuevo = async (u, id, campo, valor, x = {}) => { const c = ['event_id', 'campo', 'valor', ...Object.keys(x)]; return as(u, `insert into vistos(${c}) values(${c.map((_, i) => '$' + (i + 1))})`, [id, campo, valor, ...Object.values(x)], { keep: true }); };
  const ult = async id => (await pool.query(`select title, body from reminders where event_id=$1 and by_user is not null order by created_at desc, ctid desc limit 1`, [id])).rows[0], n = async id => count(ids.admin, 'reminders', `event_id='${id}' and by_user is not null`), vale = async (id, c) => (await pool.query('select valor from private.dato($1,$2)', [id, c])).rows[0].valor;
  const antes = (await pool.query('delete from push_subscriptions returning *')).rows; await pool.query(`update reminders set sent_at=now() where fires_at<=now()`); await pool.query(`insert into push_subscriptions values('https://push.test/b',$1,'k','a'),('https://push.test/f',$2,'k','a'),('https://push.test/a',$3,'k','a')`, [ids.budget, ids.family, ids.admin]);
  const sale = async () => (await pool.query(`select * from push_claim_event() order by endpoint`)).rows;
  // Los avisos calculados que ya tocan salen con su ficha; push_claim no los repite.
  await sale(); await nuevo(ids.family, e.id, 'puerta', ' b24 '); assert.equal((await ult(e.id)).title, 'Fede cargó la puerta de embarque: B24'); assert.equal((await pool.query('select 1 from push_claim()')).rowCount, 0);
  const out = await sale(); assert.deepEqual(out.map(r => [r.endpoint.at(-1), r.url, r.ttl]), [['a', `./#/evento/${e.id}`, 3600], ['b', `./#/evento/${e.id}`, 3600]]); assert.match(out[0].body, /^Uno → Dos\. Confirmalo/); assert.equal((await sale()).length, 0);
  await nuevo(ids.budget, e.id, 'puerta', 'B24'); assert.equal(await n(e.id), 1); // confirmar lo mismo no repite el aviso
  await nuevo(ids.budget, e.id, 'puerta', 'B26'); assert.equal((await ult(e.id)).title, 'Bea cambió la puerta de embarque: B26 (antes, B24)'); assert.match((await avisos(e.id)).cierre.title, /^La puerta B26 cierra/);
  // Sin conexión: se avisa con su hora; si ya hay algo más nuevo, no molesta.
  await nuevo(ids.family, e.id, 'puerta', 'A1', { seen_at: new Date(Date.now() - 18e5).toISOString() }); assert.deepEqual([await vale(e.id, 'puerta'), await n(e.id)], ['B26', 2]);
  await nuevo(ids.family, e.id, 'cinta', '7', { seen_at: new Date(Date.now() - 18e5).toISOString() }); assert.match((await ult(e.id)).body, /Lo anotó a las \d\d:\d\d, sin conexión/);
  // El servicio: igual no repite; recién aparecido y distinto no pisa; si después cambia, vale el cambio.
  const base = { status: 'scheduled', dep: { scheduled: await locales(e, 0) }, arr: {} }, puerta = g => estado(e.id, { ...base, dep: { ...base.dep, gate: g } });
  assert.equal(await puerta('B20'), 'Puerta B20, pero Bea cargó B26'); assert.equal(await vale(e.id, 'puerta'), 'B26'); assert.equal(await puerta('B26'), null); assert.equal(await vale(e.id, 'puerta'), 'B26');
  assert.equal(await puerta('C5'), 'Puerta C5 (antes, B26)'); assert.equal(await vale(e.id, 'puerta'), 'C5'); assert.equal(await puerta('C5'), null);
  await nuevo(ids.family, e.id, 'puerta', 'C9'); assert.equal(await vale(e.id, 'puerta'), 'C9'); assert.equal((await ult(e.id)).title, 'Fede cambió la puerta de embarque: C9 (antes, C5)');
  assert.equal((await as(ids.budget, `delete from vistos where valor='C9'`, [], { keep: true })).rowCount, 0); await as(ids.family, `delete from vistos where valor='C9'`, [], { keep: true }); assert.equal((await ult(e.id)).title, 'Fede quitó la puerta de embarque: no era C9. Figura C5');
  // Una carga vieja no tapa un dato que el servicio empieza a informar bastante después.
  await pool.query(`update vistos set seen_at=now()-interval '2 hours' where event_id=$1 and campo='cinta'`, [e.id]); assert.equal(await estado(e.id, { ...base, dep: { ...base.dep, gate: 'C5' }, arr: { belt: '3' } }), 'Cinta 3 (antes, 7)'); assert.equal(await vale(e.id, 'cinta'), '3');
  // Permisos.
  await sale(); await nuevo(ids.admin, solo.id, 'puerta', 'D1'); assert.deepEqual((await sale()).map(r => r.endpoint.at(-1)), []); assert.deepEqual([await count(ids.family, 'vistos', `event_id='${solo.id}'`), await count(ids.budget, 'vistos', `event_id='${solo.id}'`), await count(ids.admin, 'vistos', `event_id='${solo.id}'`)], [0, 0, 1]); assert.equal(await count(ids.family, 'reminders', `event_id='${solo.id}'`), 0);
  for (const u of [ids.family, ids.budget, ids.outsider, ids.later]) await denied(nuevo(u, solo.id, 'puerta', 'X1')); for (const u of [ids.outsider, ids.later, null]) await denied(nuevo(u, e.id, 'puerta', 'X1')); await denied(nuevo(ids.family, e.id, 'puerta', 'X1', { user_id: ids.budget })); await denied(as(ids.family, `update vistos set valor='Z'`)); await denied(as(ids.admin, 'select * from push_claim_event()'));
  for (const [c, v] of [['anden', '4'], ['puerta', 'demasiado'], ['puerta', '<b>'], ['otra', '1']]) await assert.rejects(nuevo(ids.family, e.id, c, v)); const lejos = await vuelo('family', 100); await assert.rejects(nuevo(ids.family, lejos.id, 'puerta', 'B1'), /desde el día anterior/);
  await pool.query(`update events set scope='solo' where id=$1`, [e.id]); assert.equal(await count(ids.family, 'vistos'), 0);
  await pool.query('delete from events where id = any($1)', [[e.id, solo.id, lejos.id]]); assert.equal(await count(ids.admin, 'vistos'), 0); await pool.query('delete from push_subscriptions'); for (const x of antes) await pool.query('insert into push_subscriptions values($1,$2,$3,$4,$5)', [x.endpoint, x.user_id, x.p256dh, x.auth, x.created_at]); await pool.query(`update settings set data = data - 'aerolineas'`);
});
test('carga de contenido: solo desde la base o el administrador, con vista previa, todo o nada', async () => {
  const run = async (a, ops) => (await pool.query('select private.cargar($1,$2) v', [JSON.stringify(ops), a === 'simular'])).rows[0].v;
  for (const f of [`content_import('[]',true)`, `private.cargar('[]')`, 'private.conciliar(null)', `private.archivo('x','{}')`, `private.eliminar_documento('30000000-0000-4000-8000-000000000001','x','x')`, `private.reemplazar_documento('30000000-0000-4000-8000-000000000001','x','x','x')`, 'private.restaurar_documento(1)', 'private.ver_papelera()', `private.cancelar_alojamiento('10000000-0000-4000-8000-000000000001','x','x')`, `private.cambiar_alojamiento('10000000-0000-4000-8000-000000000001','x','x','{}')`]) for (const u of [ids.family, ids.budget, ids.outsider, null]) await denied(as(u, `select ${f}`));
  for (const f of [`content_key_create('x',current_date+10)`, 'content_key_list()', `content_call('x','leer')`, `private.cargar('[]')`, `flight_secret('x')`, `file_claim('x',null)`, `file_done('x',null,'x')`]) await denied(as(ids.admin, `select ${f}`));
  const T = '20000000-0000-4000-8000-000000000003', ev = async () => (await pool.query('select * from events where id=$1', [T])).rows[0];
  const alta = { tabla: 'events', ref: 'tour-x', datos: { scope: 'family', city_id: 'uno', kind: 'tour', title: 'Tour X', status: 'planificado', day: '2040-03-04', starts: '10:00', tz: 'Europe/London', details: { notas: 'Hola' } } };
  const n = async () => (await pool.query('select count(*)::int n from events')).rows[0].n, n0 = await n();
  const dry = await run('simular', [alta]); assert.equal(dry.ok, true, dry.error); assert.equal(dry.resultados[0].accion, 'alta'); assert.equal(await n(), n0);
  const a = await run('aplicar', [alta]); assert.equal(await n(), n0 + 1); assert.equal((await run('aplicar', [alta])).resultados[0].accion, 'sin cambios'); assert.equal(await n(), n0 + 1);
  const id = a.resultados[0].id, e = await run('aplicar', [{ tabla: 'events', id, version: 1, datos: { starts: '11:00', details: { terminal: '3' }, source: 'Correo' } }]); assert.equal(e.ok, true, e.error);
  const r = (await pool.query('select * from events where id=$1', [id])).rows[0];
  assert.deepEqual([r.starts, r.previous.starts, r.details, r.version, r.sync_state], ['11:00', '10:00', { notas: 'Hola', terminal: '3' }, 2, 'conciliado']);
  const bad = async (o, m) => { const x = await run('aplicar', [{ tabla: 'events', id: T, datos: { title: 'No debe quedar' } }, o]); assert.equal(x.ok, false); assert.match(x.error, m); assert.equal(x.indice, 1); assert.equal((await ev()).title, 'Tiempo libre'); };
  await bad({ tabla: 'members', id: ids.family, datos: { role: 'admin' } }, /Tabla no admitida/); await bad({ tabla: 'settings', id: '1', datos: { data: {} } }, /Tabla no admitida/);
  await bad({ tabla: 'documents', id: '30000000-0000-4000-8000-000000000001', datos: { path: 'docs/c.pdf' } }, /Campo no admitido/);
  await bad({ tabla: 'events', id, version: 1, datos: { title: 'Vieja' } }, /versión actual es 2/); await bad({ tabla: 'cities', id: 'nueva', datos: { country: 'X' } }, /No existe la ciudad/);
  await bad({ tabla: 'events', id: '20000000-0000-4000-8000-000000000002', datos: { title: 'Pisa' } }, /sin conciliar/); // editado en una prueba anterior desde la app
  const log = (await pool.query(`select id from change_log where reconciled_at is null and row_id='20000000-0000-4000-8000-000000000002'`)).rows.map(x => x.id); assert.ok(log.length);
  assert.equal((await pool.query('select private.conciliar($1) v', [log])).rows[0].v, log.length);
  assert.equal((await run('simular', [{ tabla: 'events', id: '20000000-0000-4000-8000-000000000002', datos: { title: 'Ya se puede' } }])).ok, true);
  assert.deepEqual((await pool.query('select distinct via from change_log where row_id=$1', [id])).rows, [{ via: 'ChatGPT' }]);
});
test('archivos por enlace temporal: origen limitado, un solo uso, y sin repetidos', async () => {
  const s = await secret(), go = async (url, d, t = 'documento') => (await pool.query('select private.archivo($1,$2,$3) v', [url, d, t])).rows[0].v, url = 'https://uc1.dl.dropboxusercontent.com/cd/0/get/x/file';
  const claim = async (j, k = s) => (await pool.query('select file_claim($1,$2) v', [k, j])).rows[0].v, done = async (j, sha, f = null) => (await pool.query('select file_done($1,$2,$3,$4) v', [s, j, sha, f])).rows[0].v, job = async j => (await pool.query('select state,url,result from private.file_jobs where id=$1', [j])).rows[0];
  const d = { scope: 'family', kind: 'reserva', title: 'Reserva Z' }, f = { path: 'docs/z.pdf', mime: 'application/pdf', size: 9 };
  for (const u of ['http://uc1.dl.dropboxusercontent.com/x', 'https://dl.dropboxusercontent.com.malo.test/x', 'https://malo.test/upload.wikimedia.org/']) await assert.rejects(go(u, d));
  await assert.rejects(go(url, { ...d, path: 'docs/a.pdf' }), /Campo no admitido/); await assert.rejects(go(url, { nombre: '../x', scope: 'family' }, 'foto'), /nombre/);
  const j = await go(url, d); await assert.rejects(claim(j, 'mal'), { code: '42501' }); assert.equal((await claim(j)).url, url); assert.equal(await claim(j), null); assert.equal((await job(j)).url, null);
  assert.equal((await done(j, 'd'.repeat(64))).seguir, true); assert.equal((await done(j, 'd'.repeat(64), f)).ok, true); const r = await job(j); assert.equal(r.state, 'listo');
  assert.deepEqual([await count(ids.family, 'documents', `id='${r.result.id}'`), await count(ids.budget, 'documents', `id='${r.result.id}'`)], [1, 1]);
  const k = await go(url, d); await claim(k); assert.equal((await done(k, 'a'.repeat(64))).seguir, false); assert.equal((await job(k)).state, 'repetido');
  const q = await go(url, { nombre: 'uno-9', scope: 'family' }, 'foto'); await claim(q); await done(q, 'e'.repeat(64)); await done(q, 'e'.repeat(64), { path: 'media/family/uno-9.jpg' }); assert.equal((await job(q)).result.path, 'media/family/uno-9.jpg');
});

test('trenes: se consultan cerca de la salida, con tope, avisan los cambios y respetan quién los ve', async () => {
  const s = (await pool.query('select cron_secret from private.push_config')).rows[0].cron_secret, T = '20000000-0000-4000-8000-0000000000aa', due = async t => (await pool.query('select event_id from private.rail_due($1)', [t])).rowCount;
  await pool.query(`insert into events(id,scope,kind,title,status,day,starts,tz,end_day,ends,end_tz,details) values($1,'solo','tren','A → B','confirmado','2040-07-02','10:41','Europe/London',null,'13:04',null,'{"tren":{"red":"uk","desde":"AAA","hasta":"BBB"}}')`, [T]);
  assert.deepEqual([await due('2040-07-01T10:00Z'), await due('2040-07-02T07:00Z'), await due('2040-07-02T08:00Z'), await due('2040-07-02T10:00Z'), await due('2040-07-02T12:30Z')], [0, 0, 1, 0, 0]);
  const at = async t => (await pool.query('select at from private.rail_due($1)', [t])).rows[0]?.at.toISOString(); assert.deepEqual([await at('2040-07-02T09:30Z'), await at('2040-07-02T11:40Z')], ['2040-07-02T09:41:00.000Z', '2040-07-02T12:04:00.000Z']); // salida y, ya en viaje, llegada
  await pool.query(`insert into private.rail_polls(red,event_id,at) values('uk',$1,'2040-07-02T08:00Z'),('uk',$1,'2040-07-02T09:20Z')`, [T]); assert.deepEqual([await due('2040-07-02T09:23Z'), await due('2040-07-02T09:25Z')], [0, 1]); await pool.query('delete from private.rail_polls where event_id=$1', [T]);
  await pool.query(`update events set details=jsonb_set(details,'{tren,red}','"fr"')`); assert.deepEqual([await due('2040-07-01T10:00Z'), await due('2040-07-02T08:30Z'), await due('2040-07-02T08:45Z')], [0, 0, 1]); await pool.query(`update events set details=jsonb_set(details,'{tren,red}','"ch"')`); assert.equal(await due('2040-07-01T10:00Z'), 1); await pool.query(`update events set details=jsonb_set(details,'{tren,red}','"uk"') where id=$1`, [T]);
  const save = async (d, id = T) => (await pool.query('select rail_save($1,$2,$3,$4) v', [s, id, d, 'Fuente'])).rows[0].v, dep = (estimated, platform, x = {}) => ({ status: 'scheduled', dep: { scheduled: '2040-07-02T10:41', estimated, platform }, ...x });
  assert.equal(await save(dep('2040-07-02T10:41', null)), null); assert.equal(await save(dep('2040-07-02T10:41', '4')), 'Andén 4'); assert.equal(await save(dep('2040-07-02T10:55', '5')), 'Sale 10:55 · Andén 5'); assert.equal(await save(dep('2040-07-02T10:55', '5')), null); assert.equal(await save(dep(null, '5', { status: 'cancelled' })), 'Figura cancelado');
  assert.equal(await save(dep('2040-07-02T10:55', '5', { arr: { scheduled: '2040-07-02T13:04', estimated: '2040-07-02T13:04' } })), 'Vuelve a figurar activo · Sale 10:55');
  for (const [t, r] of [['10:58', null], ['11:01', 'Sale 11:01'], ['11:04', null], ['11:07', 'Sale 11:07'], ['10:55', 'Sale 10:55']]) assert.equal(await save(dep('2040-07-02T' + t, '5', { arr: { scheduled: '2040-07-02T13:04', estimated: '2040-07-02T13:04' } })), r, t); // una demora que crece de a poco también avisa
  // El destino no sabe el andén de salida: se conserva.
  assert.equal(await save({ status: 'scheduled', tramo: 'arr', dep: { scheduled: '2040-07-02T10:41', estimated: null, actual: '2040-07-02T10:56', platform: null }, arr: { scheduled: '2040-07-02T13:04', estimated: '2040-07-02T13:20', platform: '9' } }), 'Llega 13:20'); assert.deepEqual((await pool.query(`select data->'dep'->>'platform' p, data->'dep'->>'actual' a from flight_status where event_id=$1`, [T])).rows[0], { p: '5', a: '2040-07-02T10:56' });
  assert.equal(await save(dep(null, null, { status: 'cancelled', corta: true })), 'No llega a destino');
  const mine = `flight_status where event_id='${T}'`; assert.deepEqual([(await as(ids.admin, `select 1 from ${mine}`)).rowCount, (await as(ids.family, `select 1 from ${mine}`)).rowCount], [1, 0]); assert.equal((await pool.query(`select count(*)::int n from reminders where event_id=$1 and scope='solo'`, [T])).rows[0].n, 9);
  await pool.query(`insert into private.rail_polls(red) select 'uk' from generate_series(1,59)`); assert.deepEqual([(await pool.query(`select rail_probe($1,'uk') v`, [s])).rows[0].v, (await pool.query(`select rail_probe($1,'uk') v`, [s])).rows[0].v, (await pool.query(`select rail_probe($1,'ch') v`, [s])).rows[0].v], [true, false, true]);
  await assert.rejects(pool.query(`select * from rail_claim('mal','{uk}')`), { code: '42501' }); for (const f of [`rail_claim('${s}','{uk}')`, `rail_probe('${s}','uk')`, `rail_ready('uk')`, `rail_save('${s}','${T}','{}','x')`]) await denied(as(ids.admin, `select ${f}`));
  await pool.query('delete from events where id=$1', [T]);
});

test('presentaciones: solo las lee quien administra y el código no abre nada', async () => {
  await pool.query(`insert into stage(id,data) values('x','{"titulo":"Privada"}')`); await pool.query(`insert into private.stage_keys values(encode(sha256('llave'),'hex'),'x')`);
  assert.equal((await as(ids.admin, 'select 1 from stage')).rowCount, 1); for (const u of [ids.budget, ids.family, ids.later, ids.outsider]) assert.equal((await as(u, 'select 1 from stage')).rowCount, 0); await denied(as(null, 'select 1 from stage'));
  await denied(as(ids.admin, `update stage set started_at=now()`)); await denied(as(ids.admin, 'select 1 from private.stage_keys')); await denied(as(ids.family, `select stage_arm('x',true)`)); await denied(as(null, `select stage_arm('x',true)`));
  const call = async k => (await as(null, 'select stage_signal($1) v', [k], { keep: true })).rows[0].v; assert.equal(await call('llave'), false);
  await as(ids.admin, `select stage_arm('x',true)`, [], { keep: true }); assert.deepEqual([await call('otra'), await call('llave'), await call('llave')], [false, true, true]); await as(ids.admin, `select stage_arm('x',false)`, [], { keep: true }); assert.equal(await call('llave'), false);
  await pool.query(`insert into stage(id,data) values('x2','{"titulo":"Otra versión","codigo":"x"}')`); await as(ids.admin, `select stage_arm('x2',true)`, [], { keep: true }); assert.deepEqual([await call('otra'), await call('llave')], [false, true]);
  assert.deepEqual((await pool.query('select id, started_at is not null s from stage order by id')).rows, [{ id: 'x', s: false }, { id: 'x2', s: true }]);
  await pool.query('delete from private.stage_keys'); await pool.query('delete from stage');
});
test('fichas: ámbito de las fotos, sin importes ni PIN, y galería desde un enlace', async () => {
  const L = '10000000-0000-4000-8000-000000000001', L2 = '10000000-0000-4000-8000-000000000002', run = async (id, details, extra = {}) => (await pool.query('select private.cargar($1,false) v', [JSON.stringify([{ tabla: 'lodgings', id, reemplazar_pendiente: true, datos: { details, ...extra } }])])).rows[0].v;
  assert.deepEqual([await count(ids.family, 'lodgings', `id='${L2}'`), await count(ids.budget, 'lodgings', `id='${L2}'`), await count(ids.later, 'lodgings'), await count(ids.outsider, 'lodgings'), await count(ids.admin, 'lodgings', `id='${L2}'`)], [0, 0, 0, 0, 1]);
  for (const u of [ids.family, ids.budget]) { assert.equal(await count(u, 'storage.objects', `name='media/solo/refugio.jpg'`), 0); assert.equal(await count(u, 'storage.objects', `name='media/family/casa-1.jpg'`), 1); } await denied(as(null, 'select * from lodgings')); await denied(as(ids.family, `select private.foto('x','lodgings','${L}')`));
  const bad = async (id, d, m, x) => { const r = await run(id, d, x); assert.equal(r.ok, false); assert.match(r.error, m); };
  for (const t of ['Depósito £150', 'Son 1.134 euros', 'USD 20', '€ 50 por día']) await bad(L, { condiciones: [t] }, /importes/); await bad(L, {}, /importes/, { instructions: 'Llevar GBP 100' });
  await bad(L, { condiciones: ['PIN: 4821'] }, /PIN/); await bad(L, { enlace: 'http://x.test' }, /https/); await bad(L, { fotos: [{ path: 'media/solo/refugio.jpg' }] }, /media\/family/); await bad(L2, { fotos: [{ path: 'media/family/casa-1.jpg' }] }, /media\/solo/); await bad(L, { fotos: [{ path: 'docs/b.pdf' }] }, /media/);
  assert.equal((await run(L2, { condiciones: ['Impuesto CHF 10'] })).ok, true); // el ámbito individual sí admite importes
  const fotos = async () => (await pool.query(`select details->'fotos' f from lodgings where id=$1`, [L])).rows[0].f, two = await fotos();
  assert.equal((await run(L, { fotos: [two[1], two[0]] })).resultados[0].accion, 'edición'); assert.equal((await run(L, { fotos: [two[0]] })).resultados[0].accion, 'edición'); assert.equal((await fotos()).length, 1); assert.equal((await run(L, { fotos: [two[0]] })).resultados[0].accion, 'sin cambios');
  const s = await secret(), traer = async sha => { const j = (await pool.query(`select private.foto('https://uc1.dl.dropboxusercontent.com/x','lodgings',$1,'Balcón','Booking') v`, [L])).rows[0].v; const c = (await pool.query('select file_claim($1,$2) v', [s, j])).rows[0].v; assert.match(c.data.nombre, /^ficha-/); assert.equal(c.data.scope, 'family'); await pool.query('select file_done($1,$2,$3,$4)', [s, j, sha, { path: `media/family/${c.data.nombre}.jpg` }]); return (await pool.query('select state from private.file_jobs where id=$1', [j])).rows[0].state; };
  assert.equal(await traer('e'.repeat(64)), 'listo'); assert.deepEqual((await fotos()).map(f => f.title), ['Living', 'Balcón']); assert.equal(await traer('e'.repeat(64)), 'repetido'); assert.equal((await fotos()).length, 2);
});

test('papelera: eliminar, reemplazar y restaurar documentos', async () => {
  const D1 = '30000000-0000-4000-8000-000000000009', q = async (t, a = []) => (await pool.query(t, a)).rows[0]?.v, fila = async id => q('select to_jsonb(d) v from documents d where id=$1', [id]), ve = (u, path) => count(u, 'storage.objects', `name='${path}'`);
  await pool.query(`update expenses set document_id=$1 where id=(select id from expenses order by id limit 1)`, [D1]); const antes = await fila(D1), total = await q('select count(*)::int v from documents');
  await assert.rejects(q('select private.eliminar_documento($1,$2,$3) v', [D1, 'Otro título', 'x']), /no coincide/); await assert.rejects(q('select private.eliminar_documento($1,$2,$3) v', [D1, antes.title, ' ']), /motivo/); assert.equal(await q('select count(*)::int v from documents'), total);
  assert.equal(await ve(ids.family, antes.path), 1); const r = await q('select private.eliminar_documento($1,$2,$3) v', [D1, antes.title, 'Duplicado']); assert.ok(r.ok && r.papelera);
  assert.equal(await q('select count(*)::int v from documents'), total - 1); assert.equal(await count(ids.family, 'documents', `id='${D1}'`), 0); assert.equal(await ve(ids.family, antes.path), 0); assert.equal(await ve(ids.budget, antes.path), 0);
  await denied(as(ids.family, 'select * from private.papelera')); await denied(as(ids.admin, 'select * from private.papelera')); await denied(as(null, 'select * from private.papelera'));
  const log = await q(`select to_jsonb(c) v from change_log c where tbl='documents' and row_id=$1 order by id desc limit 1`, [D1]); assert.deepEqual([log.action, log.via, log.before.title], ['DELETE', 'ChatGPT', antes.title]); assert.equal(await count(ids.family, 'change_log'), 0);
  assert.equal((await q('select to_jsonb(p) v from private.ver_papelera() p limit 1')).motivo, 'Duplicado');
  assert.ok((await q('select private.restaurar_documento($1) v', [r.papelera])).ok); const vuelta = await fila(D1); assert.deepEqual({ ...vuelta, version: 0, updated_at: 0 }, { ...antes, version: 0, updated_at: 0 }); assert.equal(vuelta.version, antes.version + 1); assert.equal(await ve(ids.family, antes.path), 1);
  assert.equal(await q('select count(*)::int v from expenses where document_id=$1', [D1]), 1); await assert.rejects(q('select private.restaurar_documento($1) v', [r.papelera]), /Ya se restauró/);
  // reemplazo: mismo documento, archivo nuevo
  const url = 'https://uc1.dl.dropboxusercontent.com/x', s = await secret();
  const cambia = async (sha, sin, path) => { const j = await q('select private.reemplazar_documento($1,$2,$3,$4,$5) v', [D1, antes.title, url, 'Original', sin]); await q('select file_claim($1,$2) v', [s, j]); const a = await q('select file_done($1,$2,$3) v', [s, j, sha]); if (a?.seguir) { await pool.query(`insert into storage.objects(bucket_id,name) values('trip',$1)`, [path]); await q('select file_done($1,$2,$3,$4) v', [s, j, sha, { path, mime: 'application/pdf', size: 9 }]); } return q('select to_jsonb(f) v from private.file_jobs f where id=$1', [j]); };
  const j1 = await cambia('1a'.repeat(32), false, 'docs/nuevo.pdf'); assert.equal(j1.state, 'listo'); let f = await fila(D1); assert.deepEqual([f.path, f.title, f.lodging_id, f.has_prices], ['docs/nuevo.pdf', antes.title, antes.lodging_id, true]);
  assert.equal(await count(ids.family, 'documents', `id='${D1}'`), 1); assert.equal(await count(ids.budget, 'documents', `id='${D1}'`), 1); for (const u of [ids.family, ids.budget]) assert.equal(await ve(u, antes.path), 0); assert.equal(await ve(ids.family, 'docs/nuevo.pdf'), 1);
  assert.equal((await cambia('1a'.repeat(32), true, 'docs/z.pdf')).state, 'repetido');
  assert.ok((await q('select private.restaurar_documento($1) v', [j1.result.papelera])).ok); f = await fila(D1); assert.deepEqual([f.path, f.has_prices], [antes.path, false]); assert.equal((await q('select to_jsonb(p) v from private.ver_papelera() p limit 1')).tipo, 'reemplazado');
  // un borrado hecho por otro camino también pasa por la papelera
  await pool.query('delete from documents where id=$1', [D1]); const p = await q('select to_jsonb(p) v from private.ver_papelera() p limit 1'); assert.deepEqual([p.tipo, p.via], ['eliminado', 'sql']); await q('select private.restaurar_documento($1) v', [p.papelera]); assert.ok(await fila(D1));
});
test('alojamientos: cancelar y cambiar sin perder ficha, comprobante ni historial', async () => {
  const L = '10000000-0000-4000-8000-000000000001', q = async (t, a = []) => (await pool.query(t, a)).rows[0]?.v; await pool.query(`update lodgings set sync_state='conciliado' where id=$1`, [L]); const l = await q('select to_jsonb(l) v from lodgings l where id=$1', [L]);
  await assert.rejects(q('select private.cambiar_alojamiento($1,$2,$3,$4) v', [L, 'Otro', 'x', { name: 'N' }]), /no coincide/); await assert.rejects(q('select private.cambiar_alojamiento($1,$2,$3,$4) v', [L, l.name, 'x', {}]), /Falta el nombre/); await assert.rejects(q('select private.cambiar_alojamiento($1,$2,$3,$4) v', [L, l.name, 'Costaba £200', { name: 'N' }]), /importes/); assert.equal(await q('select status v from lodgings where id=$1', [L]), 'confirmado');
  const r = await q('select private.cambiar_alojamiento($1,$2,$3,$4) v', [L, l.name, 'Mejor ubicación', { name: 'Casa Nueva', address: 'Plaza 1', details: { camas: '2' } }]); const v = await q('select to_jsonb(l) v from lodgings l where id=$1', [L]), n = await q('select to_jsonb(l) v from lodgings l where id=$1', [r.nuevo]);
  assert.deepEqual([v.status, v.details.cancelacion.reemplazo, v.details.camas, v.instructions], ['cancelado', r.nuevo, l.details.camas, l.instructions]); assert.deepEqual([n.scope, n.city_id, n.checkin_date, n.checkout_date, n.status, n.details.anterior, n.details.camas], [l.scope, l.city_id, l.checkin_date, l.checkout_date, 'confirmado', L, '2']);
  assert.equal(await q('select count(*)::int v from documents where lodging_id=$1', [L]), 1); assert.equal(await q(`select (before->>'status') || '>' || (after->>'status') v from change_log where row_id=$1 order by id desc limit 1`, [L]), 'confirmado>cancelado'); await assert.rejects(q('select private.cancelar_alojamiento($1,$2,$3) v', [L, l.name, 'x']), /Ya estaba/);
});
test('pendientes: salen de las fichas, se cierran solos, conservan historial y no repiten alternativas', async () => {
  const q = async (t, a = []) => (await pool.query(t, a)).rows[0]?.v, load = async ops => { const r = await q('select private.cargar($1,false) v', [JSON.stringify(ops)]); assert.equal(r.ok, true, r.error); return r; };
  const T = async w => (await pool.query(`select * from tasks where ${w} order by key`)).rows, E = 'a0000000-0000-4000-8000-000000000001', ev = datos => load([{ tabla: 'events', id: E, datos }]);
  await ev({ scope: 'family', city_id: 'uno', kind: 'actividad', title: 'Museo Prueba', status: 'planificado', day: '2040-03-04', tz: 'Europe/London', details: { pendientes: ['Comprar entradas', 'Decidir quiénes van', { texto: 'Confirmar el acceso', vence: '2040-02-20' }, 'Fotos autorizadas'] } });
  const of = () => T(`event_id='${E}'`); let l = await of(); assert.deepEqual(l.map(x => x.kind).sort(), ['compra', 'confirmacion', 'decision']); assert.equal(l.find(x => x.kind === 'confirmacion').due_on, '2040-02-20'); assert.ok(l.every(x => !x.shared && !x.money && x.area === 'excursiones'));
  // Fecha propia: no la pisa la sincronización, y el recordatorio sale una vez y solo a quien administra.
  const buy = l.find(x => x.kind === 'compra'); assert.equal((await as(ids.admin, `update tasks set due_on='2040-01-10', remind_at=now() where id=$1 and version=$2`, [buy.id, buy.version], { keep: true })).rowCount, 1);
  await ev({ description: 'Otra' }); assert.equal((await T(`id='${buy.id}'`))[0].due_on, '2040-01-10');
  const mine = (await pool.query('select title, endpoint from push_claim()')).rows.filter(x => /Museo Prueba/.test(x.title)); assert.deepEqual(mine.map(x => x.endpoint.split('/').pop()), [ids.admin]); assert.equal((await pool.query('select 1 from push_claim()')).rowCount, 0);
  // Resuelto a mano no se reabre; lo automático sí, si vuelve a estar pendiente.
  const dec = l.find(x => x.kind === 'decision'); await as(ids.admin, `update tasks set state='resuelta', resolution='Vamos todos' where id=$1`, [dec.id], { keep: true }); await ev({ description: 'Más' }); assert.deepEqual((({ state, resolved_via, resolution }) => [state, resolved_via, resolution])((await T(`id='${dec.id}'`))[0]), ['resuelta', 'app', 'Vamos todos']);
  await assert.rejects(pool.query(`select private.confirmar_compra($1,'Otro museo')`, [E]), /no coinciden/);
  const r = await q(`select private.confirmar_compra($1,'Museo Prueba','{"starts":"10:00"}') v`, [E]); assert.deepEqual(r.cerrados, ['Museo Prueba: comprar entradas']); assert.deepEqual(r.siguen_abiertos, ['Museo Prueba: confirmar el acceso']); assert.equal(await q('select status v from events where id=$1', [E]), 'confirmado');
  const shut = (await T(`id='${buy.id}'`))[0]; assert.deepEqual([shut.state, shut.resolved_via, shut.resolution], ['resuelta', 'automatico', 'Quedó confirmado en el itinerario.']);
  await ev({ status: 'pendiente' }); assert.equal((await T(`id='${buy.id}'`))[0].state, 'abierta');
  await ev({ details: { compra: 'en_destino' } }); assert.equal((await T(`id='${buy.id}'`))[0].on_site, true);
  await pool.query(`update tasks set remind_at=now() where id=$1`, [buy.id]); assert.equal((await pool.query('select 1 from push_claim()')).rowCount, 0);
  await ev({ status: 'cancelado' }); assert.ok((await of()).every(x => x.state === 'resuelta'));
  // Dos reservas para las mismas noches: una decisión, con el plazo más cercano, y un solo pendiente por dato repetido.
  const L = 'b0000000-0000-4000-8000-000000000001', base = { scope: 'solo', city_id: 'tres', checkin_date: '2040-03-08', checkout_date: '2040-03-10' };
  await load([{ tabla: 'lodgings', id: L, datos: { ...base, name: 'Albergue B', status: 'alternativa', details: { pendientes: ['Elegir alojamiento antes del 05/03', 'Confirmar camas'] } } }, { tabla: 'lodgings', id: '10000000-0000-4000-8000-000000000002', datos: { details: { pendientes: ['Elegir antes del 07/03', 'Confirmar camas'] } } }]);
  const pick = await T(`area='alojamientos' and scope='solo' and state='abierta'`); assert.deepEqual(pick.map(x => x.kind).sort(), ['confirmacion', 'decision']); const one = pick.find(x => x.kind === 'decision'); assert.equal(one.title, 'Elegir alojamiento en Ciudad Tres: Albergue B u Hotel Solo'); assert.equal(one.due_on, '2040-03-04');
  await load([{ tabla: 'lodgings', id: L, datos: { status: 'cancelado' } }]); assert.equal((await T(`id='${one.id}'`))[0].resolution, 'Quedó una sola reserva.');
  await pool.query(`update expenses set sync_state='conciliado'`); await load([{ tabla: 'expenses', id: '40000000-0000-4000-8000-000000000002', datos: { status: 'pagado' } }]); assert.equal((await T(`area='pagos'`))[0].resolution, 'Figura pagado.');
  await load([{ tabla: 'lodgings', id: '10000000-0000-4000-8000-000000000002', datos: { details: { pendientes: null } } }, { tabla: 'expenses', id: '40000000-0000-4000-8000-000000000002', datos: { status: 'pendiente' } }]);
});
test('elegir entre dos reservas: solo administra, no borra nada, avisa a tiempo y no suma las dos', async () => {
  const A = '10000000-0000-4000-8000-000000000002', B = 'b0000000-0000-4000-8000-000000000002', G = i => `b0000000-0000-4000-8000-00000000001${i}`, c = await pool.connect(), q = async (t, a = []) => (await c.query(t, a)).rows;
  const act = async (who, id, what) => { await q(`select set_config('request.jwt.claim.sub', $1, true)`, [who]); await q('savepoint x'); try { await q('select alojamiento_elegir($1,$2)', [id, what]); return 'ok'; } catch (e) { await q('rollback to x'); return e.message; } finally { await q(`select set_config('request.jwt.claim.sub', '', true)`); } };
  const task = async k => (await q('select state, resolution, due_on, remind_at, reminded_at from tasks where key=$1', [k]))[0], K = 'elegir:tres:2040-03-08', st = async id => (await q('select status, details from lodgings where id=$1', [id]))[0], alt = async () => (await q('select alternative a from expenses where id in ($1,$2) order by id', [G(1), G(2)])).map(x => x.a);
  try {
    await q('begin'); await q(`insert into lodgings(id,scope,city_id,name,status,checkin_date,checkout_date,details) values ($1,'solo','tres','Otro Refugio','alternativa','2040-03-08','2040-03-10','{"cancela_gratis":"2040-03-01T23:59"}')`, [B]);
    await q(`update lodgings set details = details || '{"cancela_gratis":"2040-02-20T15:00"}' where id=$1`, [A]);
    await q(`insert into expenses(id,scope,city_id,category,concept,status,amount,currency,due_on,covers,alternative) values ($1,'solo','tres','Alojamiento','A','pendiente',10,'EUR','2040-02-15',array[$3::uuid],false), ($2,'solo','tres','Alojamiento','B','pendiente',20,'EUR',null,array[$4::uuid],true)`, [G(1), G(2), A, B]);
    let t = await task(K); assert.deepEqual([t.state, t.due_on, t.remind_at.toISOString()], ['abierta', '2040-02-14', '2040-01-15T13:00:00.000Z'], 'la víspera del cobro llega antes; avisa un mes antes a las 10');
    assert.equal((await q(`select private.aviso_decision((now() + interval '5 days')::date) > now() v`))[0].v, true); assert.equal((await q(`select private.aviso_decision(current_date - 3) v`))[0].v, null);
    // El aviso dice hasta cuándo, sale una vez y deja programado el siguiente.
    await q(`update tasks set remind_at = now() where key=$1`, [K]); assert.match((await q('select title from push_claim()')).map(x => x.title).join(), /Hotel Solo u Otro Refugio \(hasta el 14\/2\)/); assert.equal((await q('select title from push_claim()')).length, 0);
    await q(`select set_config('portal.tareas','1',true)`); await q(`update tasks set remind_at = now() - interval '7 hours' where key=$1`, [K]); await q('select private.tareas_sync()'); t = await task(K); assert.deepEqual([t.remind_at.toISOString(), t.reminded_at], ['2040-01-15T13:00:00.000Z', null]);
    for (const u of [ids.family, ids.budget, ids.outsider]) assert.match(await act(u, A, 'elegir'), /administra/);
    assert.match(await act(ids.admin, B, 'cancelada'), /Primero/); assert.equal(await act(ids.admin, B, 'elegir'), 'ok');
    assert.deepEqual([(await st(B)).status, (await st(A)).status, (await st(A)).details.descartada.por], ['confirmado', 'alternativa', B]); assert.deepEqual(await alt(), [true, false]);
    assert.deepEqual([(await task(K)).state, (await task(K)).resolution], ['resuelta', 'Elegiste Otro Refugio.']); t = await task('cancelar:' + A); assert.deepEqual([t.state, t.due_on], ['abierta', '2040-02-14']);
    assert.equal(await act(ids.admin, A, 'reabrir'), 'ok'); assert.equal((await task(K)).state, 'abierta'); assert.equal((await task('cancelar:' + A)).state, 'resuelta');
    assert.equal(await act(ids.admin, A, 'elegir'), 'ok'); assert.deepEqual(await alt(), [false, true]); assert.equal(await act(ids.admin, B, 'cancelada'), 'ok');
    const b = await st(B); assert.deepEqual([b.status, b.details.descartada, b.details.cancelacion.reemplazo, b.details.cancela_gratis], ['cancelado', undefined, A, '2040-03-01T23:59']); assert.equal((await task('cancelar:' + B)).resolution, 'Se canceló el alojamiento.');
    assert.match(await act(ids.admin, A, 'elegir'), /Ya no hay otra/); assert.ok((await q(`select count(*)::int n from change_log where row_id=$1 and action='UPDATE'`, [B]))[0].n >= 3);
  } finally { await q('rollback'); c.release(); }
});
test('pendientes: quién los ve, quién los cambia y las funciones de carga', async () => {
  const seen = async u => (await as(u, `select title, money, shared, scope from tasks where state='abierta'`)).rows; assert.deepEqual((await seen(ids.family)).map(x => x.title), ['Revisar documentos']); assert.deepEqual((await seen(ids.budget)).map(x => x.title).sort(), ['Pagar Casa', 'Revisar documentos']); assert.ok((await seen(ids.admin)).some(x => x.money));
  for (const u of [ids.later, ids.outsider]) assert.equal((await seen(u)).length, 0);
  assert.equal((await as(ids.family, `update tasks set state='resuelta'`)).rowCount, 0); await denied(as(ids.family, `insert into tasks(area,kind,title) values('pagos','pago','x')`));
  await denied(as(ids.admin, `update tasks set title='Otro título'`)); await denied(as(ids.admin, `delete from tasks`)); await denied(as(ids.admin, `select private.ver_pendientes()`)); await denied(as(ids.admin, `select private.tareas_sync()`));
  const f = async (n, ...a) => (await pool.query(`select private.${n}(${a.map((x, i) => '$' + (i + 1)).join()}) v`, a)).rows[0].v;
  const n = await f('pendiente', { titulo: 'Avisar al banco', grupo: 'documentacion', vence: '2040-02-01' }); assert.equal(n.vence, '2040-02-01'); await f('pendiente', { recordar: '2040-01-30T12:00:00Z', titulo: 'Avisar a los bancos' }, n.id);
  await assert.rejects(f('pendiente', { titulo: 'Pagar 20 EUR', grupo: 'documentacion', compartido: true }), /importes/); const own = (await pool.query(`select id from tasks where key='preparativo:q1'`)).rows[0].id; await assert.rejects(f('pendiente', { titulo: 'Cambiado' }, own), /sale de una ficha/);
  await f('resolver_pendiente', n.id, 'Avisado'); await assert.rejects(f('resolver_pendiente', n.id, null), /abierto/); const h = (await pool.query(`select * from private.ver_pendientes(true) where id=$1`, [n.id])).rows[0]; assert.deepEqual([h.estado, h.resuelto_via, h.nota, h.propio], ['resuelta', 'ChatGPT', 'Avisado', true]);
  await f('reabrir_pendiente', n.id); assert.equal((await pool.query(`select state from tasks where id=$1`, [n.id])).rows[0].state, 'abierta');
});
test('venta: se escribe en la ficha, llega al pendiente, se valida y no toca reservas ni estados', async () => {
  const E = 'a0000000-0000-4000-8000-0000000000f1', val = async (t, p = []) => (await pool.query(t, p)).rows[0]?.v, venta = (id, v) => val('select private.venta($1,$2) v', [id, JSON.stringify(v)]);
  await val('select private.cargar($1,false) v', [JSON.stringify([{ tabla: 'events', id: E, datos: { scope: 'family', city_id: 'uno', kind: 'actividad', title: 'Torre Prueba', status: 'pendiente', day: '2040-03-04', tz: 'Europe/London', details: { pendientes: ['Comprar entradas', 'Confirmar el acceso'], horarios: 'De 10 a 17' } } }])]);
  const T = async k => (await pool.query(`select * from tasks where event_id=$1 and kind=$2`, [E, k])).rows[0], buy = await T('compra'), lista = async id => (await pool.query('select revisar from private.ver_ventas() where id=$1', [id])).rows[0];
  assert.deepEqual([buy.venta, (await lista(buy.id)).revisar], [null, true]);
  const r = await venta(buy.id, { estado: 'cerrada', desde: '2099-02-01', hasta: '2099-02-28', nota: 'Suelen abrir un mes antes.' }); assert.equal(r.venta.desde, '2099-02-01'); assert.match(r.venta.revisado, /^\d{4}-\d\d-\d\d$/);
  const e = (await pool.query('select status, details from events where id=$1', [E])).rows[0]; assert.deepEqual([e.status, e.details.horarios, e.details.venta], ['pendiente', 'De 10 a 17', r.venta]); assert.equal((await T('confirmacion')).venta, null); assert.equal((await lista(buy.id)).revisar, false);
  for (const [v, m] of [[{ estado: 'quizas' }, /abierta o cerrada/], [{ estado: 'cerrada', desde: '1/2' }, /AAAA-MM-DD/], [{ estado: 'cerrada', desde: '2040-02-02', hasta: '2040-02-01' }, /antes de empezar/], [{ estado: 'cerrada', confirmada: true }, /solo «desde»/], [{ estado: 'abierta', desde: '2040-02-02' }, /no lleva fechas/], [{ estado: 'abierta', precio: 3 }, /no admitido/], [{ estado: 'abierta', nota: 'Sale 30 GBP' }, /importes/]]) await assert.rejects(venta(buy.id, v), m);
  await assert.rejects(venta((await T('confirmacion')).id, { estado: 'abierta' }), /Solo las compras/);
  await venta(buy.id, { estado: 'cerrada', desde: '2020-01-01', confirmada: true }); assert.equal((await lista(buy.id)).revisar, true); await venta(buy.id, null); assert.equal((await T('compra')).venta, null);
  assert.equal(await val(`select details ? 'venta' v from events where id=$1`, [E]), false);
  // Avisos: a las 10 de Argentina, solo a quien administra; lo estimado no se da por hecho y no pisa un recordatorio propio.
  const rem = async () => { const x = (await T('compra')).remind_at; return x && x.toISOString(); }, push = async () => { await pool.query('update tasks set remind_at=now(), reminded_at=null where id=$1', [buy.id]); return (await pool.query('select title, endpoint from push_claim()')).rows.map(x => [x.title, x.endpoint.split('/').pop()]); };
  await venta(buy.id, { estado: 'cerrada', desde: '2099-02-01', hasta: '2099-02-28' }); assert.equal(await rem(), '2099-02-01T13:00:00.000Z'); await venta(buy.id, { estado: 'cerrada', hasta: '2099-04-30' }); assert.equal(await rem(), '2099-03-31T13:00:00.000Z');
  await venta(buy.id, { estado: 'cerrada', desde: '2020-02-01', hasta: '2099-02-28' }); assert.equal(await rem(), '2099-02-28T13:00:00.000Z', 'pasó el principio: sigue el final'); assert.deepEqual(await push(), [['Fijate si ya se puede comprar: Torre Prueba', ids.admin]]); assert.deepEqual((await pool.query('select title from push_claim()')).rows, []);
  await pool.query(`update tasks set remind_at=now() - interval '7 hours' where id=$1`, [buy.id]); await pool.query('select private.tareas_sync()'); assert.equal(await rem(), '2099-02-28T13:00:00.000Z');
  await venta(buy.id, { estado: 'cerrada', accion: 'reservar', desde: '2020-02-01', confirmada: true }); assert.equal((await push())[0][0], 'Ya se puede reservar: Torre Prueba');
  await pool.query(`update tasks set remind_at='2099-01-01T12:00:00Z' where id=$1`, [buy.id]); await venta(buy.id, { estado: 'cerrada', desde: '2099-02-01', confirmada: true }); assert.equal(await rem(), '2099-01-01T12:00:00.000Z', 'el propio se respeta'); assert.equal((await push())[0][0], 'Torre Prueba: comprar entradas');
  await venta(buy.id, { estado: 'cerrada', desde: '2099-02-01' }); await venta(buy.id, { estado: 'abierta' }); const pronto = new Date(await rem()) - Date.now(); assert.ok(pronto < 15 * 36e5 && pronto > -6e4, 'se abrió antes: avisa enseguida o a la mañana'); assert.equal((await push())[0][0], 'Ya se puede comprar: Torre Prueba'); await venta(buy.id, null); assert.equal(await rem(), null);
  // Un preparativo y un pendiente suelto.
  const g = (await pool.query(`select id from tasks where key='preparativo:q1'`)).rows[0].id; await venta(g, { estado: 'abierta', accion: 'pedir' }); assert.equal(await val(`select body->'venta'->>'accion' v from guides where id='q1'`), 'pedir'); await venta(g, null);
  const own = (await val('select private.pendiente($1) v', [JSON.stringify({ titulo: 'Tren suelto', grupo: 'transportes', tipo: 'compra' })])).id; await venta(own, { estado: 'abierta' }); await val('select private.tareas_sync() v'); assert.equal(await val(`select venta->>'estado' v from tasks where id=$1`, [own]), 'abierta');
  await denied(as(ids.admin, `select private.venta('${buy.id}', '{"estado":"abierta"}')`)); await denied(as(ids.admin, 'select * from private.ver_ventas()'));
  await pool.query(`update tasks set state='resuelta' where id=$1`, [own]); await pool.query(`update events set status='cancelado' where id=$1`, [E]);
});
test('portadas de Inicio: control de ámbito, archivo y crédito, y cada uno recibe solo las suyas', async () => {
  const run = async (id, portada) => (await pool.query('select private.cargar($1,false) v', [JSON.stringify([{ tabla: 'cities', id, datos: { editorial: { portada } } }])])).rows[0].v, foto = (path, o) => ({ path, credit: 'Alguien', ...o });
  const bad = async (id, p, m) => { const r = await run(id, p); assert.equal(r.ok, false); assert.match(r.error, m); }, before = (await pool.query(`select editorial from cities where id='uno'`)).rows[0].editorial;
  await bad('uno', [foto('media/solo/refugio.jpg')], /media\/family/); await bad('tres', [foto('media/family/casa-1.jpg')], /media\/solo/); await bad('uno', [foto('media/family/no-esta.jpg')], /No existe/); await bad('uno', [{ path: 'media/family/casa-1.jpg' }], /crédito/); await bad('uno', 'x', /lista/); await bad('uno', ['x'], /media/); await bad('uno', [foto('media/family/casa-1.jpg', { pos: 'abajo' })], /pos/); await bad('uno', Array(7).fill(foto('media/family/casa-1.jpg')), /seis/);
  assert.equal((await run('uno', [foto('media/family/casa-1.jpg', { pos: '50% 40%' })])).ok, true); assert.equal((await run('tres', [foto('media/solo/refugio.jpg')])).ok, true);
  const ve = async u => (await as(u, `select editorial->'portada'->0->>'path' p from cities where editorial ? 'portada' order by 1`)).rows.map(r => r.p); assert.deepEqual(await ve(ids.family), ['media/family/casa-1.jpg']); assert.deepEqual(await ve(ids.budget), ['media/family/casa-1.jpg']); assert.equal((await ve(ids.admin)).length, 2); assert.deepEqual(await ve(ids.outsider), []); await denied(as(null, 'select editorial from cities'));
  const now = (await pool.query(`select editorial from cities where id='uno'`)).rows[0].editorial; assert.equal(now.why, before.why); assert.equal((await run('uno', null)).ok, true); assert.equal((await run('tres', null)).ok, true); assert.deepEqual((await pool.query(`select editorial from cities where id='uno'`)).rows[0].editorial, before);
});
test('foto de perfil: cada uno solo la suya, y la ve solo quien tiene acceso', async () => {
  const own = `photos/${ids.family}/perfil-1.jpg`, set = (u, p) => as(u, 'select my_photo($1)', [p], { keep: true }), sees = async u => (await as(u, 'select 1 from storage.objects where name=$1', [own])).rowCount;
  await as(ids.family, `insert into storage.objects(bucket_id,name) values('trip',$1)`, [own], { keep: true }); assert.equal(await sees(ids.budget), 0); // recién subida no la ve nadie más
  await assert.rejects(set(ids.budget, own)); await assert.rejects(set(ids.family, `photos/${ids.family}/no-existe.jpg`), /no se subió/); await assert.rejects(set(ids.family, 'docs/a.pdf'));
  await set(ids.family, own); assert.equal(await sees(ids.budget), 1); for (const u of [ids.later, ids.outsider, null]) assert.equal(await sees(u), 0);
  await denied(as(ids.budget, `update members set photo_path=null where user_id='${ids.family}'`)); await denied(as(ids.admin, `update members set photo_path=null where user_id='${ids.family}'`)); await denied(set(ids.later, null)); await denied(set(null, null));
  assert.equal((await as(ids.budget, 'delete from storage.objects where name=$1', [own])).rowCount, 0); await set(ids.family, null); assert.equal(await sees(ids.budget), 0); await pool.query('delete from storage.objects where name=$1', [own]);
});
test('ubicación del grupo: puntual, solo para personas con acceso, vence y no deja historial', async () => {
  const call = async (u, f, ...a) => (await as(u, `select ${f}(${a.map((_, i) => '$' + (i + 1))}) v`, a, { keep: true })).rows[0].v, of = (l, u) => l.find(p => p.user_id === u);
  for (const u of [ids.later, ids.outsider, null]) { await denied(call(u, 'meet_state')); await denied(call(u, 'meet_share', 1, 2, 3)); await denied(call(u, 'meet_seek')); await denied(call(u, 'meet_stop', 'ubicacion')); }
  for (const u of Object.values(ids)) { await denied(as(u, 'select * from private.meets')); await denied(as(u, 'select * from push_claim_group()')); }
  let l = await call(ids.budget, 'meet_state'); assert.deepEqual(l.map(p => p.user_id).sort(), [ids.admin, ids.budget, ids.family]); // quien todavía no tiene acceso no figura
  await pool.query('delete from push_subscriptions'); await pool.query(`insert into push_subscriptions(user_id,endpoint,p256dh,auth) values($1,'https://a','k','a'),($2,'https://b','k','a'),($3,'https://c','k','a')`, [ids.admin, ids.budget, ids.later]);
  const sent = async () => (await pool.query('select * from push_claim_group()')).rows;
  await call(ids.budget, 'meet_seek'); let out = await sent(); assert.deepEqual(out.map(x => [x.endpoint, x.title, x.url]), [['https://a', 'Bea los está buscando', './#/grupo']]); assert.deepEqual(await sent(), []); // ni a quien busca ni a quien no tiene acceso, una sola vez
  await assert.rejects(call(ids.budget, 'meet_seek'), /ya salió/); assert.ok(of(await call(ids.family, 'meet_state'), ids.budget).seeking_until);
  l = await call(ids.admin, 'meet_share', 51.5, -0.12, 10); assert.equal(of(l, ids.admin).lat, 51.5); out = await sent(); assert.deepEqual(out.map(x => [x.endpoint, x.title]), [['https://b', 'Admin compartió dónde está']]); assert.doesNotMatch(JSON.stringify(out), /51\.5|-0\.12/);
  await call(ids.admin, 'meet_share', 51.6, -0.13, 10); assert.deepEqual(await sent(), []); const rows = await pool.query('select lat from private.meets where user_id=$1', [ids.admin]); assert.deepEqual(rows.rows, [{ lat: 51.6 }]); // se pisa y no repite el aviso
  await assert.rejects(call(ids.admin, 'meet_share', 200, 0, 1));
  await pool.query(`update private.meets set shared_until=now()-interval '1 second', seeking_until=now()-interval '1 second'`); l = await call(ids.family, 'meet_state'); assert.equal(of(l, ids.admin).lat, null); assert.equal(of(l, ids.budget).seeking_until, null); assert.equal((await pool.query('select count(*)::int n from private.meets where lat is not null or shared_at is not null')).rows[0].n, 0);
  await call(ids.admin, 'meet_share', 51.6, -0.13, 10); l = await call(ids.admin, 'meet_stop', 'ubicacion'); assert.equal(of(l, ids.admin).lat, null);
  await call(ids.family, 'meet_share', 1, 1, 1); await pool.query('update members set active=false where user_id=$1', [ids.family]); await denied(call(ids.family, 'meet_state')); assert.equal(of(await call(ids.admin, 'meet_state'), ids.family), undefined); await pool.query('update members set active=true where user_id=$1', [ids.family]);
  await pool.query('delete from private.meets'); await pool.query('delete from push_subscriptions');
});
test('guía: cada tramo ve lo suyo y nadie sin permiso la edita', async () => {
  for (const u of [ids.family, ids.budget]) assert.equal(await count(u, 'guides', `scope='solo'`), 0);
  assert.equal(await count(ids.family, 'guides', `kind in ('dia','idea')`), 3); assert.equal(await count(ids.admin, 'guides', `kind in ('dia','idea')`), 4);
  assert.equal((await as(ids.family, `update guides set title='x' where kind='idea'`)).rowCount, 0); await denied(as(ids.family, `insert into guides(id,kind,title,body) values('z','idea','z','{"ciudad":"uno","resumen":"r","encaja":"e","cambio":"libre"}')`));
});
test('guía: la base rechaza lo que no se puede sostener', async () => {
  const idea = { ciudad: 'uno', resumen: 'r', encaja: 'e', cambio: 'libre' }, dia = { ciudad: 'uno', dia: '2040-03-04', resumen: 'r' }, bloque = l => ({ ...dia, bloques: [{ momento: 'tarde', lugares: [l] }] });
  const put = (kind, body, scope = 'family') => as(ids.admin, `insert into guides(id,scope,kind,title,body) values('z',$1,$2,'Prueba',$3)`, [scope, kind, body]);
  await put('idea', idea); await put('dia', dia); await put('dia', bloque({ nombre: 'Plaza', estado: 'opcional' })); await put('dia', { ...dia, dia: '2040-03-03', oculto: true });
  for (const [k, b, r, s] of [['idea', { ...idea, precio: '€10' }, /verificado/], ['idea', { ...idea, resumen: 'Sale €10' }, /importes/i], ['idea', { ...idea, cambio: 'x' }, /cambio/], ['idea', { ...idea, otra: 1 }, /no admitida/], ['idea', idea, /ámbito/, 'solo'], ['idea', { ...idea, ciudad: 'zz' }, /No existe la ciudad/], ['idea', { ...idea, enlace: 'http://x' }, /https/],
    ['idea', { ...idea, fotos: [{ path: 'media/family/no.jpg', credit: 'x' }] }, /No existe la foto/], ['idea', { ...idea, fotos: [{ path: 'media/family/x.jpg' }] }, /crédito/], ['idea', { ...idea, fotos: [{ path: 'media/solo/y.jpg', credit: 'x' }] }, /media\/family/],
    ['dia', { ...dia, dia: '2041-01-01' }, /tiene que estar entre/], ['dia', { ...dia, dia: '2040-03-03' }, /ya tiene su guía/], ['dia', bloque({ nombre: 'x', estado: 'confirmado' }), /confirmado/], ['dia', bloque({ evento: '20000000-0000-4000-8000-000000000004' }), /No existe el evento/], ['dia', bloque({ idea: 'idea-tres' }), /No existe la alternativa/], ['dia', bloque({ nombre: 'x', foto: { path: 'media/family/x.jpg' } }), /crédito/], ['dia', { ...dia, bloques: [{ momento: 'siesta' }] }, /momento/]]) await assert.rejects(put(k, b, s), r, JSON.stringify(b));
});
test('destacados: cada tramo ve lo suyo; o cuentan qué es, o citan la ficha que ya lo cuenta', async () => {
  assert.equal(await count(ids.family, 'guides', `kind='destacado'`), 2); assert.equal(await count(ids.admin, 'guides', `kind='destacado'`), 3);
  const ok = { ciudad: 'uno', resumen: 'r', especial: 'e' }, put = (b, scope = 'family') => as(ids.admin, `insert into guides(id,scope,kind,title,body) values('z',$1,'destacado','Prueba',$2)`, [scope, b]), E1 = '20000000-0000-4000-8000-000000000002', E3 = '20000000-0000-4000-8000-000000000004';
  await put({ ...ok, ver: ['v'], lugar: 'l' }); await put({ ciudad: 'uno', idea: 'idea-uno' }); await put({ ciudad: 'uno', evento: E1, resumen: 'r' });
  for (const [b, r, s] of [[{ ciudad: 'uno', especial: 'e' }, /resumen/], [{ ciudad: 'uno', resumen: 'r' }, /especial/], [{ ...ok, encaja: 'x' }, /no admitida/], [{ ...ok, ver: 'x' }, /lista/], [ok, /ámbito/, 'solo'], [{ ciudad: 'uno', idea: 'idea-uno', especial: 'e' }, /no admitida/], [{ ciudad: 'uno', idea: 'idea-uno', evento: E1 }, /no los dos/],
    [{ ciudad: 'uno', idea: 'idea-tres' }, /No existe la alternativa/], [{ ciudad: 'uno', evento: E3 }, /No existe el evento/], [{ ...ok, especial: 'Sale €10' }, /importes/i], [{ ...ok, fotos: [{ path: 'media/family/x.jpg' }] }, /crédito/]]) await assert.rejects(put(b, s), r, JSON.stringify(b));
});
test('comer: cada tramo ve lo suyo y la base exige lo verificado', async () => {
  assert.equal(await count(ids.family, 'guides', `kind='comer'`), 2); assert.equal(await count(ids.admin, 'guides', `kind='comer'`), 3);
  const ok = { ciudad: 'uno', momento: 'comer', antojo: 'Pizza', resumen: 'r', lugar: 'Calle 1', verificado: '2040-01-02' }, put = (b, scope = 'family') => as(ids.admin, `insert into guides(id,scope,kind,title,body) values('z',$1,'comer','Prueba',$2)`, [scope, b]);
  await put(ok); await put({ ...ok, precio: '€10 a €20 por persona', puntaje: 4.5, resenas: 10, dias: ['2040-03-03'], oculto: true });
  for (const [b, r, s] of [[{ ...ok, momento: 'cena' }, /momento/], [{ ...ok, antojo: '' }, /antojo/], [{ ...ok, lugar: undefined }, /lugar/], [{ ...ok, verificado: undefined }, /verificado/], [{ ...ok, puntaje: 4.5 }, /resenas/], [{ ...ok, resenas: 4 }, /puntaje/], [{ ...ok, puntaje: '4,5', resenas: 3 }, /números/], [{ ...ok, puntaje: 9, resenas: 3 }, /1 a 5/],
    [{ ...ok, dias: ['2041-01-01'] }, /entre/], [{ ...ok, dias: 'hoy' }, /listas/], [{ ...ok, resumen: 'Sale €10' }, /importes/i], [{ ...ok, encaja: 'x' }, /no admitida/], [ok, /ámbito/, 'solo'], [{ ...ok, fotos: [{ path: 'media/family/x.jpg' }] }, /crédito/]]) await assert.rejects(put(b, s), r, JSON.stringify(b));
});

test('pagos: salen del gasto, cambian solos, no inventan y la familia no recibe nada más que el estado', async () => {
  const V = '20000000-0000-4000-8000-000000000001', T = '20000000-0000-4000-8000-000000000002', S3 = '20000000-0000-4000-8000-000000000004', CASA = '10000000-0000-4000-8000-000000000001', G = '40000000-0000-4000-8000-000000000001', GC = '40000000-0000-4000-8000-000000000002', GS = '40000000-0000-4000-8000-000000000003', DOC = '30000000-0000-4000-8000-000000000001';
  const c = await pool.connect(); // todo se deshace al final
  try {
    await c.query('begin'); await c.query("update lodgings set status='confirmado' where id=$1", [CASA]); for (const t of ['events', 'expenses']) await c.query(`update ${t} set sync_state='conciliado'`); const est = async id => (await c.query('select estado v from pagos where ref=$1', [id])).rows[0]?.v ?? null, load = async o => (await c.query('select private.cargar($1,false) v', [JSON.stringify(o)])).rows[0].v, ev = (id, datos) => load([{ tabla: 'events', id, datos }]), g = (id, datos) => load([{ tabla: 'expenses', id, datos }]);
    assert.equal(await est(V), null, 'confirmado sin gasto: no se sabe'); assert.equal(await est(T), null);
    assert.equal((await g(G, { covers: [V] })).ok, true); assert.equal(await est(V), 'pagado'); assert.equal((await g(GC, { covers: [CASA] })).ok, true); assert.equal(await est(CASA), 'falta');
    const antes = (await c.query(`select xmin::text x from pagos where ref=$1`, [V])).rows[0].x; await ev(T, { provider: 'Otro' }); assert.equal((await c.query(`select xmin::text x from pagos where ref=$1`, [V])).rows[0].x, antes);
    await g(GC, { status: 'pagado' }); assert.equal(await est(CASA), 'pagado'); await g(GC, { status: 'pendiente', covers: [CASA, V] }); assert.equal(await est(V), 'falta', 'un gasto pagado y otro no: falta'); await g(GC, { alternative: true }); assert.equal(await est(V), 'pagado');
    // Una compra con su comprobante queda marcada sin indicar nada más.
    await g(G, { covers: [] }); assert.equal(await est(V), null); await g(G, { document_id: DOC }); assert.equal(await est(V), 'pagado');
    for (const [datos, v] of [[{ status: 'pendiente', details: { pendientes: ['Comprar entradas'] } }, 'falta'], [{ status: 'opcional' }, null], [{ status: 'pendiente', details: { pendientes: ['Reservar la entrada gratuita'] } }, null], [{ details: { compra: 'anticipada' } }, 'falta'], [{ status: 'confirmado' }, null], [{ status: 'pendiente', details: { compra: 'no_necesita' } }, null], [{ status: 'cancelado' }, null]]) { assert.equal((await ev(T, datos)).ok, true); assert.equal(await est(T), v, JSON.stringify(datos)); }
    assert.match((await g(G, { covers: [S3] })).error, /mismo tramo/); assert.match((await g(G, { covers: ['99999999-0000-4000-8000-000000000001'] })).error, /mismo tramo/); await g(GS, { covers: [S3] }); assert.equal(await est(S3), 'pagado');
    assert.ok((await c.query('select * from private.ver_pagos()')).rows.some(r => r.pago === 'sin dato'));
    const ve = async u => { await c.query('savepoint s'); await c.query('set local role authenticated'); await c.query(`select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true)`, [u, JSON.stringify({ sub: u, role: 'authenticated' })]); const r = (await c.query('select * from pagos')).rows, n = (await c.query('select novedades() v')).rows[0].v; await c.query('rollback to s'); return { r, n }; };
    const f = await ve(ids.family); assert.deepEqual(Object.keys(f.r[0]).sort(), ['estado', 'ref', 'scope']); assert.ok(f.r.every(x => x.scope === 'family')); assert.ok(f.n.pagos); assert.ok((await ve(ids.admin)).r.some(x => x.ref === S3)); assert.equal((await ve(ids.outsider)).r.length, 0);
  } finally { await c.query('rollback'); c.release(); }
  await denied(as(ids.admin, `update pagos set estado='pagado'`)); await denied(as(ids.family, 'select * from private.ver_pagos()'));
});
test('el peso de los archivos: cada persona ve solo el de los que puede abrir', async () => {
  await pool.query(`update storage.objects set metadata='{"size":1500000}' where name in ('docs/a.pdf','docs/c.pdf','media/solo/y.jpg')`);
  const of = async id => (await as(id, 'select public.pesos() v')).rows[0].v;
  assert.equal((await of(ids.admin))['docs/c.pdf'], 1500000);
  const f = await of(ids.family); assert.equal(f['docs/a.pdf'], 1500000); assert.ok(!('docs/c.pdf' in f)); assert.ok(!('media/solo/y.jpg' in f)); assert.ok(!('docs/b.pdf' in f));
  assert.deepEqual(await of(ids.outsider), {}); await assert.rejects(as(null, 'select public.pesos()'), { code: '42501' });
  await pool.query('update storage.objects set metadata=null');
});
test('valija: lo personal es solo de su dueño, lo de la familia es de todos y la cuenta de los avisos es de cada uno', async () => {
  const una = async (u, w) => (await as(u, `select * from valija where ${w}`)).rows;
  for (const u of [ids.admin, ids.budget, ids.family]) assert.ok((await una(u, 'user_id is not null')).every(x => x.user_id === u));
  const f = await una(ids.family, 'true'); assert.deepEqual(f.map(x => x.clave).sort(), ['adaptadores', 'botiquin', 'campera', 'pasaporte', 'remedios']); assert.ok((await una(ids.admin, 'true')).some(x => x.clave === 'candado'));
  const suyo = f.find(x => x.clave === 'remedios').id, comun = f.find(x => x.clave === 'botiquin').id, w = x => `where id='${x}'`;
  for (const u of [ids.admin, ids.budget, ids.outsider]) { assert.equal((await as(u, `update valija set hecho=true ${w(suyo)} returning id`)).rowCount, 0); assert.equal((await as(u, `delete from valija ${w(suyo)}`)).rowCount, 0); await denied(as(u, `insert into valija(user_id,texto) values('${ids.family}','x')`)); }
  await denied(as(ids.outsider, `insert into valija(texto) values('x')`)); await denied(as(ids.family, `update valija set user_id=null ${w(suyo)}`)); await denied(as(ids.family, 'select * from private.valija_base')); await denied(as(ids.family, `select * from private.valija_aviso('${ids.admin}','valija:vispera')`));
  const r = (await as(ids.budget, `update valija set hecho=true, hecho_en=now() ${w(comun)} returning lleva`)).rows[0]; assert.equal(r.lleva, ids.budget, 'quien lo resuelve lo lleva');
  // Un tilde viejo que llega tarde no pisa uno más nuevo, y un reloj adelantado no bloquea los siguientes.
  const c = await pool.connect();
  try {
    await c.query('begin'); const set = async (h, t) => (await c.query(`update valija set hecho=$1, hecho_en=now()+$2::interval ${w(comun)} returning hecho`, [h, t])).rows[0].hecho;
    assert.equal(await set(true, '-1 minute'), true); assert.equal(await set(false, '-1 hour'), true); assert.equal(await set(false, '1 day'), false); assert.equal(await set(true, '0'), true);
    const aviso = async (u, k) => (await c.query('select * from private.valija_aviso($1,$2)', [u, k])).rows[0];
    assert.deepEqual(await aviso(ids.family, 'valija:vispera'), { titulo: 'Mañana salimos: te faltan 3 cosas', texto: 'Falta 1 cosa de la familia. Tocá para ver cuáles.' });
    await c.query(`insert into push_subscriptions(endpoint,user_id,p256dh,auth) values('https://p/f',$1,'x','x'),('https://p/a',$2,'x','x'),('https://p/o',$3,'x','x')`, [ids.family, ids.admin, ids.later]);
    await c.query(`update valija set hecho=true where user_id=$1 or user_id is null`, [ids.family]); await c.query(`update reminders set sent_at=now() where coalesce(clave,'') !~ '^valija:'`); await c.query(`update reminders set fires_at=now() where clave='valija:semana'`);
    assert.equal((await c.query('select * from push_claim()')).rowCount, 0); let l = (await c.query('select * from push_claim_event()')).rows;
    assert.deepEqual(l.map(x => [x.endpoint, x.title, x.url]), [['https://p/a', 'La valija, con tiempo: te faltan 4 cosas', './#/mas/valija']], 'a quien ya tiene todo no se le avisa');
    await c.query(`update reminders set fires_at=now() where clave='valija:vispera'`); l = (await c.query('select * from push_claim_event() order by endpoint')).rows; assert.equal(l.length, 2); assert.match(l[1].title, /está todo guardado/); assert.equal((await c.query('select * from push_claim_event()')).rowCount, 0);
    const b = (await c.query('select respaldo_datos() v')).rows[0].v.tablas['public.valija']; assert.ok(b.length && b.every(x => x.user_id === null), 'el respaldo no lleva lo personal');
  } finally { await c.query('rollback'); c.release(); }
});
test('un pase de Wallet cuelga de su documento, con los mismos permisos, y se quita si la entrada se reemplaza', async () => {
  const s = await secret(), D1 = '30000000-0000-4000-8000-000000000001', D3 = '30000000-0000-4000-8000-000000000003', q = async (t, a = []) => (await pool.query(t, a)).rows[0]?.v, url = 'https://uc1.dl.dropboxusercontent.com/x';
  const cargar = async (id, title, n, para = null) => { const j = await q('select private.pase($1,$2,$3,$4) v', [id, title, url, para]), c = await q('select file_claim($1,$2) v', [s, j]); assert.equal(c.data.pase, id); const sha = String(n).repeat(64), path = `docs/p${n}.pkpass`; if ((await q('select file_done($1,$2,$3) v', [s, j, sha]))?.seguir) { await pool.query(`insert into storage.objects(bucket_id,name) values('trip',$1) on conflict do nothing`, [path]); await q('select file_done($1,$2,$3,$4) v', [s, j, sha, { path, mime: 'application/vnd.apple.pkpass', size: 9, vence: '2040-03-03T22:30:00.000Z', emisor: 'Prueba' }]); } return q('select state v from private.file_jobs where id=$1', [j]); };
  const ve = async (u, n) => count(u, 'storage.objects', `name='docs/p${n}.pkpass'`), pases = id => q('select pases v from documents where id=$1', [id]), antes = (await pool.query('select path,sha256 from documents where id=$1', [D1])).rows[0];
  try {
    await assert.rejects(q('select private.pase($1,$2,$3) v', [D1, 'Otro título', url]), /título/);
    assert.equal(await cargar(D1, 'Pasaje sin importe', 4), 'listo'); assert.equal(await cargar(D1, 'Pasaje sin importe', 4), 'repetido'); assert.equal(await cargar(D3, 'Pasaje solo', 5), 'listo');
    assert.deepEqual([await ve(ids.family, 4), await ve(ids.budget, 4), await ve(ids.admin, 4), await ve(ids.outsider, 4)], [1, 1, 1, 0]); assert.deepEqual([await ve(ids.family, 5), await ve(ids.budget, 5), await ve(ids.admin, 5)], [0, 0, 1]);
    assert.equal(await cargar(D1, 'Pasaje sin importe', 6, 'Bea'), 'listo'); assert.equal((await pases(D1)).length, 2); assert.equal(await cargar(D1, 'Pasaje sin importe', 7, 'Bea'), 'listo'); assert.deepEqual((await pases(D1)).map(p => p.path), ['docs/p4.pkpass', 'docs/p7.pkpass']); assert.equal(await ve(ids.family, 6), 0);
    assert.equal(await q('select path v from documents where id=$1', [D1]), antes.path);
    await pool.query(`update documents set path='docs/z9.pdf' where id=$1`, [D1]); assert.equal(await pases(D1), null); assert.equal(await ve(ids.family, 4), 0);
    for (const u of [ids.family, ids.budget, ids.admin, null]) await denied(as(u, `select private.pase('${D1}','x','x')`)); assert.equal((await as(ids.family, `update documents set pases='[]'`)).rowCount, 0);
  } finally { await pool.query('update documents set path=$2, sha256=$3, pases=null where id=$1', [D1, antes.path, antes.sha256]); await pool.query('update documents set pases=null where id=$1', [D3]); await pool.query(`delete from storage.objects where name ~ '^docs/p[0-9].pkpass$'`); await pool.query(`delete from private.papelera where documento=$1`, [D1]); }
});
