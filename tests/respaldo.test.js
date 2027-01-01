// Respaldo de punta a punta contra el Postgres de prueba y un Dropbox simulado, y restauración en otra base vacía.
import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createHash } from 'node:crypto'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
import pg from 'pg'; import { as, ids, pool } from './support/pg.js'; import { destino, handle, huella } from '../supabase/functions/respaldo/manejar.js';
const run = promisify(execFile), root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'respaldo-')), nube = new Map(), files = new Map(); let hook = null;
const md5 = b => createHash('md5').update(b).digest('hex'), json = (b, status = 200) => Response.json(b, { status });
const put = async (name, text) => {
  const b = Buffer.from(text); files.set(name, b); await pool.query(`insert into storage.objects(bucket_id,name) values('trip',$1) on conflict do nothing`, [name]);
  await pool.query('update storage.objects set metadata=$2 where name=$1', [name, { size: b.length, eTag: `"${md5(b)}"`, mimetype: 'image/jpeg' }]);
};
let scope = 'files.content.write files.content.read files.metadata.read', damaged = false, secret;
async function base(f, o) {
  const b = JSON.parse(o.body), k = Object.keys(b), v = Object.values(b).map(x => x && typeof x === 'object' && !Array.isArray(x) ? JSON.stringify(x) : x), q = `select public.${f}(${k.map((n, i) => `${n}=>$${i + 1}`)}) v`;
  try {
    if (hook) await hook(f); if (o.headers.Authorization !== 'Bearer service') return json((await as(o.headers.Authorization, q, v)).rows[0].v);
    const c = await pool.connect(); try { await c.query('begin'); await c.query('set local role service_role'); const r = await c.query(q, v); await c.query('commit'); return json(r.rows[0].v); } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  } catch (e) { return json({ message: e.message }, 400); }
}
async function net(u, o = {}) {
  u = new URL(u); const p = u.pathname;
  if (u.hostname === 'base') { if (p.startsWith('/rest/v1/rpc/')) return base(p.split('/').pop(), o); const b = files.get(decodeURIComponent(p.split('/trip/')[1])); return b ? new Response(b) : json({}, 400); }
  if (p === '/oauth2/token') {
    const f = new URLSearchParams(o.body); if (f.get('grant_type') === 'refresh_token') return f.get('refresh_token') === 'rt' ? json({ access_token: 'at' }) : json({}, 400);
    return f.get('code') === 'bueno' && f.get('code_verifier')?.length === 64 ? json({ access_token: 'at', refresh_token: 'rt', scope }) : json({}, 400);
  }
  if (p === '/2/users/get_current_account') return json({ name: { display_name: 'Admin' } });
  if (p === '/2/files/upload') { const b = Buffer.from(o.body); nube.set(JSON.parse(o.headers['Dropbox-API-Arg']).path, b); return json({ content_hash: damaged ? 'x' : await huella(b) }); }
  if (p === '/2/files/list_folder') return json({ has_more: false, entries: await Promise.all([...nube].filter(([k]) => k.startsWith('/archivos/')).map(async ([k, b]) => ({ '.tag': 'file', path_lower: k.toLowerCase(), content_hash: await huella(b) }))) });
  if (u.hostname === 'api.github.com') return new Response('a'.repeat(40)); if (u.hostname === 'codeload.github.com') return new Response('zip'); return json({}, 500);
}
const ask = async (headers, body = {}) => { const r = await handle(new Request('http://x', { method: 'POST', headers, body: JSON.stringify(body) }), { url: 'http://base', service: 'service', anon: 'anon', fetch: net }); return { status: r.status, body: await r.json() }; };
const cron = () => ask({ 'x-cron-secret': secret }).then(r => r.body), state = async () => (await as(ids.admin, 'select respaldo_estado() v')).rows[0].v, due = async () => (await pool.query('select private.respaldo_toca() v')).rows[0].v;
const config = s => pool.query('update private.respaldo_config set ' + s);
const cli = (orden, env = {}) => run('node', ['scripts/respaldo.mjs', orden, dir], { cwd: root, env: { ...process.env, ...env } }).then(r => r.stdout, e => { throw Error(e.stderr); });
before(async () => { secret = (await pool.query('select cron_secret s from private.push_config')).rows[0].s; for (const { name } of (await pool.query('select name from storage.objects')).rows) await put(name, 'contenido de ' + name); });
after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await pool.query('drop database if exists restaurada'); await pool.end(); });

test('huella: igual a la que define Dropbox, con uno y con varios bloques', async () => {
  const b = Buffer.alloc(9e6, 7), s = x => createHash('sha256').update(x).digest();
  assert.equal(await huella(b.subarray(0, 9)), s(s(b.subarray(0, 9))).toString('hex')); assert.equal(await huella(b), s(Buffer.concat([s(b.subarray(0, 4194304)), s(b.subarray(4194304, 8388608)), s(b.subarray(8388608))])).toString('hex'));
  assert.equal(destino({ name: 'docs/a.pdf', etag: '"abcdef0123456"', otra: true }), '/archivos/docs/a~abcdef0123.pdf');
});
test('nadie más que quien administra puede verlo, conectarlo ni dispararlo', async () => {
  for (const u of [ids.family, ids.budget, ids.later, null]) for (const f of ['respaldo_estado()', 'respaldo_datos()', 'respaldo_abrir()', 'respaldo_clave_app()', 'respaldo_copias()']) await assert.rejects(as(u, `select public.${f}`), { code: '42501' }, f);
  for (const f of ['respaldo_datos()', 'respaldo_clave_app()']) await assert.rejects(as(ids.admin, `select public.${f}`), { code: '42501' });
  for (const h of [{ authorization: ids.family }, { 'x-cron-secret': 'malo' }, { 'x-respaldo-llave': 'mala' }, {}]) assert.equal((await ask(h, { accion: 'ahora' })).status, 403);
  await config(`llave_hash = encode(sha256('buena'),'hex'), llave_hasta = now() - interval '1 minute'`); assert.equal((await ask({ 'x-respaldo-llave': 'buena' })).status, 403); // vencida
  await config(`llave_hasta = now() + interval '1 minute'`); assert.equal((await ask({ 'x-respaldo-llave': 'buena' })).body.formato, 2);
});
test('conexión: código incorrecto, permisos faltantes y alta correcta', async () => {
  const h = { authorization: ids.admin }; assert.equal(await due(), false); assert.match((await ask(h, { accion: 'conectar', app_key: 'no!' })).body.error, /App key/);
  assert.match((await ask(h, { accion: 'conectar', app_key: 'abcdefghij12345' })).body.url, /^https:\/\/www\.dropbox\.com\/oauth2\/authorize\?.*token_access_type=offline.*code_challenge=/);
  assert.match((await ask(h, { accion: 'codigo', codigo: 'malo' })).body.error, /no aceptó/); const s = scope; scope = 'account_info.read'; assert.match((await ask(h, { accion: 'codigo', codigo: 'bueno' })).body.error, /permisos/); scope = s;
  assert.equal((await state()).conectado, false); assert.deepEqual((await ask(h, { accion: 'codigo', codigo: ' bueno ' })).body, { ok: true }); assert.equal((await state()).conectado, true); assert.equal(await due(), true);
});
test('respaldo completo, sin credenciales, una vez por día o cada seis horas durante el viaje', async () => {
  const r = await cron(); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.archivos, files.size); assert.equal(await due(), false); assert.ok(nube.has('/LEEME.txt') && nube.has('/codigo/portal-access-aaaaaaaaaa.zip'));
  const text = (await pool.query('select respaldo_datos()::text t')).rows[0].t; assert.ok(!text.includes(secret)); assert.doesNotMatch(text, /"rt"|encrypted_password/); const t = JSON.parse(text).tablas; for (const x of ['private.push_config', 'private.respaldo_config', 'private.meets', 'public.push_subscriptions']) assert.ok(!(x in t), x);
  const { n } = (await pool.query(`select count(*)::int n from pg_class where relkind='r' and relnamespace in ('public'::regnamespace,'private'::regnamespace)`)).rows[0]; assert.equal(Object.keys(t).length, n - 6);
  await config(`ultimo_ok = now() - interval '7 hours'`); assert.equal(await due(), false);
  const c = await pool.connect(); await c.query('begin'); await c.query('update cities set arrives = current_date, departs = current_date'); assert.equal((await c.query('select private.respaldo_toca() v')).rows[0].v, true); await c.query('rollback'); c.release();
  await config(`ultimo_ok = now() - interval '25 hours'`); assert.equal(await due(), true);
});
test('si un archivo cambia o entra a mitad de camino, no mezcla ni pisa', async () => {
  await put('docs/a.pdf', 'otra versión'); let once = true; hook = async f => { if (f === 'respaldo_datos' && once) { once = false; await put('photos/nueva.jpg', 'recién llegada'); } };
  assert.deepEqual(await cron(), { sigue: 1 }); hook = null; assert.equal(await due(), true); assert.equal((await cron()).ok, true);
  assert.equal(nube.get('/archivos/docs/a.pdf').toString(), 'contenido de docs/a.pdf'); assert.ok([...nube.values()].some(b => b.toString() === 'otra versión')); assert.ok(nube.has('/archivos/photos/nueva.jpg'));
});
test('repone lo que falte en Dropbox e informa los errores', async () => {
  nube.delete('/archivos/docs/b.pdf'); assert.deepEqual(await cron(), { sigue: 1 }); assert.equal((await cron()).ok, true); assert.ok(nube.has('/archivos/docs/b.pdf'));
  damaged = true; assert.match((await cron()).error, /dañada/); damaged = false; assert.match((await state()).error, /dañada/); assert.equal(await due(), false); // espera una hora
  await config(`ultimo_intento = now() - interval '2 hours'`); assert.equal(await due(), true); assert.equal((await cron()).ok, true); assert.equal((await state()).error, null);
  await config(`ocupado_hasta = now() + interval '1 minute'`); assert.deepEqual(await cron(), { ocupado: true }); await config('ocupado_hasta = null');
});
test('lo pesado de una presentación va aparte, una sola vez, y no entra en la foto', async () => {
  const p0 = 'ñ"\\' + 'x'.repeat(3e5), cambia = v => pool.query(`insert into stage(id,data) values('v',$1) on conflict (id) do update set data=excluded.data`, [{ titulo: 'Prueba', p0: v, p1: 'corta' }]);
  await cambia(p0); const r = await cron(); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.nuevos, 1); assert.equal(nube.get('/archivos/_stage/v/p0').toString(), p0);
  const foto = (await pool.query('select respaldo_datos() d')).rows[0].d; assert.deepEqual(foto.tablas['public.stage'].find(x => x.id === 'v').data, { titulo: 'Prueba', p1: 'corta' }); assert.equal(foto.bloques.length, 1);
  assert.equal((await cron()).nuevos, 0); await cambia(p0 + 'y'); assert.equal((await cron()).nuevos, 1); assert.equal(nube.get('/archivos/_stage/v/p0').toString(), p0); // la versión anterior se conserva
  await assert.rejects(as(ids.admin, `select public.respaldo_bloque('_stage/v/p0')`), { code: '42501' });
});
test('avisa una sola vez, y solo a quien administra, si pasan tres días sin respaldo', async () => {
  const n = async () => (await pool.query(`select count(*)::int n from reminders where title = 'Copia de seguridad frenada' and body like '%no se perdió nada%avisale a Claude%' and scope = 'solo'`)).rows[0].n, control = () => pool.query('select private.respaldo_control()');
  await control(); assert.equal(await n(), 0); await config(`ultimo_ok = now() - interval '4 days'`); await control(); await control(); assert.equal(await n(), 1); assert.equal((await cron()).ok, true);
});
test('restauración en una base vacía: datos, archivos, cuentas y permisos iguales', async () => {
  for (const [k, b] of nube) { fs.mkdirSync(path.dirname(dir + k), { recursive: true }); fs.writeFileSync(dir + k, b); }
  assert.match(await cli('verificar'), /Integridad correcta/);
  await pool.query('drop database if exists restaurada'); await pool.query('create database restaurada');
  const url = 'postgres://postgres@localhost/restaurada?host=/tmp&port=55432', sql = f => run('psql', ['-h', '/tmp', '-p', '55432', '-U', 'postgres', '-d', 'restaurada', '-v', 'ON_ERROR_STOP=1', '-q', '-f', f]);
  const stub = path.join(dir, 'stub.sql'); fs.writeFileSync(stub, fs.readFileSync(path.join(root, 'tests/support/supabase-stub.sql'), 'utf8').replace(/^create role.*$/m, '')); await sql(stub);
  for (const m of fs.readdirSync(path.join(root, 'supabase/migrations')).sort()) if (!m.endsWith('_cron.sql')) await sql(path.join(root, 'supabase/migrations', m));
  assert.match(await cli('restaurar', { DESTINO_DB: url }), /Restauración comprobada/); await assert.rejects(cli('restaurar', { DESTINO_DB: url }), /ya tiene un viaje/);
  await assert.rejects(cli('restaurar', { DESTINO_DB: 'postgres://x@db.arbzbofcidjbadjoyrfp.supabase.co/postgres' }), /base en uso/);
  const c = new pg.Client({ connectionString: url }); await c.connect(); assert.equal((await c.query(`select md5(data::text) m from stage where id='v'`)).rows[0].m, (await pool.query(`select md5(data::text) m from stage where id='v'`)).rows[0].m); // la restaurada sigue numerando y protegiendo
  await c.query(`insert into change_log(tbl,row_id,action) values('x','x','x')`); await c.query('begin; set local role authenticated'); await c.query(`select set_config('request.jwt.claim.sub',$1,true)`, [ids.family]);
  assert.equal((await c.query('select count(*)::int n from expenses')).rows[0].n, 0); assert.ok((await c.query('select count(*)::int n from events')).rows[0].n > 0); await c.query('rollback'); await c.end();
});
test('un respaldo dañado se detecta', async () => { fs.writeFileSync(dir + '/archivos/docs/b.pdf', 'roto'); fs.rmSync(dir + '/archivos/docs/c.pdf'); await assert.rejects(cli('verificar'), /2 problemas:[\s\S]*docs\/b\.pdf[\s\S]*falta docs\/c\.pdf/); });
