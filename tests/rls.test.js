import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, ids, pool } from './support/pg.js';
after(() => pool.end());
const tables = ['members', 'settings', 'cities', 'lodgings', 'events', 'guides', 'documents', 'expenses', 'budgets', 'places',
  'place_votes', 'missions', 'journal', 'reminders', 'push_subscriptions', 'change_log'];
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
test('familia: sin importes, sin extensión individual', async () => {
  const u = ids.family;
  for (const t of ['expenses', 'budgets', 'change_log']) assert.equal(await count(u, t), 0, t);
  for (const t of ['cities', 'events', 'lodgings', 'places', 'documents', 'reminders']) assert.equal(await count(u, t, `scope='solo'`), 0, t);
  assert.equal(await count(u, 'cities'), 2);
  assert.equal(await count(u, 'documents'), 1);
  assert.equal(await count(u, 'reminders', 'money'), 0);
  assert.deepEqual((await as(u, 'select name from storage.objects order by 1')).rows.map(r => r.name), ['docs/a.pdf', 'media/family/x.jpg']);
});
test('presupuesto: ve el familiar, no el individual', async () => {
  const u = ids.budget;
  assert.equal(await count(u, 'expenses'), 2);
  assert.equal(await count(u, 'budgets'), 1);
  assert.equal(await count(u, 'documents'), 2);
  assert.equal(await count(u, 'cities', `scope='solo'`), 0);
  await denied(as(u, `insert into expenses(scope,category,concept,status,amount,currency) values('solo','x','x','pagado',1,'EUR')`));
});
test('administrador ve todo', async () => {
  for (const [t, n] of [['cities', 3], ['expenses', 3], ['documents', 3], ['budgets', 2], ['storage.objects', 5]]) assert.equal(await count(ids.admin, t), n, t);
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
