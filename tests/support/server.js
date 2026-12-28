// Sirve la app y emula lo que usa de Supabase sobre el Postgres de prueba, con RLS real.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { as, ids, pool } from './pg.js'; import { handle } from '../../supabase/functions/cuentas/manejar.js';
export const ensayos = []; // avisos de prueba pedidos desde Laboratorio
export const keys = new Map(); // claves que recibió el alta de cuentas
const firmados = new Map(); // enlaces temporales de archivos
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), PORT = +(process.env.PORT || 4173);
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', png: 'image/png', webmanifest: 'application/manifest+json', wasm: 'application/wasm' };
export const blobs = new Map(); let ttl = 3600; export const setTtl = n => { ttl = n; };
const who = r => { const t = (r.headers.authorization || '').replace('Bearer ', ''); const [u, exp] = t.split('|'); return Object.values(ids).includes(u) ? (+exp > Date.now() / 1000 ? u : 'expired') : null; };
const session = u => ({ access_token: `${u}|${Math.floor(Date.now() / 1000) + ttl}`, refresh_token: 'r-' + u, expires_in: ttl, user: { id: u, email: 'family@example.test' } });
const id = s => { if (!/^[a-z_0-9]+$/.test(s)) throw Error('id'); return s; };
export const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), send = (c, b) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(b === undefined ? '' : JSON.stringify(b)); };
  const body = await new Promise(ok => { const c = []; q.on('data', x => c.push(x)); q.on('end', () => ok(Buffer.concat(c))); });
  try {
    if (u.pathname.startsWith('/api')) {
      const p = u.pathname.slice(4), j = () => JSON.parse(body.toString() || '{}');
      if (p === '/auth/v1/token') { const b = j(), n = b.email?.split('@')[0]; if (b.email ? !(ids[n] && b.password === 'clave-de-prueba') : !Object.values(ids).includes((b.refresh_token || '').slice(2))) return send(400, { error: 'invalid_grant' }); return send(200, session(b.email ? ids[n] : b.refresh_token.slice(2))); }
      if (p === '/auth/v1/logout') return send(204);
      if (q.method === 'GET' && p.startsWith('/storage/v1/object/sign/')) { const n = firmados.get(u.searchParams.get('token')), b = n && blobs.get(n); if (!b) return send(400, {}); r.writeHead(200, { 'content-type': b.type }); return r.end(b.data); }
      const uid = who(q); if (uid === 'expired') return send(401, { message: 'JWT expired' });
      if (p === '/functions/v1/cuentas') { const x = await handle(new Request('http://x', { method: q.method, headers: { authorization: q.headers.authorization || '' }, body }), { url: `http://localhost:${PORT}/api`, service: 'service', anon: 'anon' }); return send(x.status, await x.json()); }
      if (p === '/functions/v1/resumen') { ensayos.push(j()); return send(200, { ok: true, telefonos: 1 }); }
      if (p.startsWith('/auth/v1/admin/users')) {
        if (q.headers.authorization !== 'Bearer service') return send(403, {}); const k = p.split('/')[5], b = j();
        if (q.method === 'POST') { if (!b.email_confirm) return send(500, {}); const x = await pool.query('insert into auth.users(email) values($1) on conflict do nothing returning id,email', [b.email]); if (!x.rowCount) return send(422, { error_code: 'email_exists' }); keys.set(x.rows[0].id, b.password); return send(200, x.rows[0]); }
        if (q.method === 'PUT') { keys.set(k, b.password); return send(200, {}); } await pool.query('delete from auth.users where id=$1', [k]); return send(200, {});
      }
      if (p.startsWith('/storage/v1/object/sign/')) { const name = decodeURIComponent(p.replace('/storage/v1/object/sign/trip/', '')), x = await as(uid, 'select 1 from storage.objects where name=$1', [name]); if (!x.rowCount) return send(400, { error: 'not_found' }); const t = crypto.randomUUID(); firmados.set(t, name); return send(200, { signedURL: `/object/sign/trip/${name}?token=${t}` }); }
      if (p.startsWith('/storage/v1/object/')) {
        const name = decodeURIComponent(p.replace(/^\/storage\/v1\/object\/(authenticated\/)?trip\//, ''));
        if (q.method === 'GET') { const x = await as(uid, 'select 1 from storage.objects where name=$1', [name]); if (!x.rowCount || !blobs.has(name)) return send(400, { error: 'not_found', message: 'Object not found' }); const b = blobs.get(name); r.writeHead(200, { 'content-type': b.type }); return r.end(b.data); }
        if (q.method === 'POST') { await as(uid, `insert into storage.objects(bucket_id,name) values('trip',$1)`, [name], { keep: true }); blobs.set(name, { type: q.headers['content-type'], data: body }); return send(200, {}); }
        if (q.method === 'DELETE') { const x = await as(uid, 'delete from storage.objects where name=$1', [name], { keep: true }); if (x.rowCount) blobs.delete(name); return send(x.rowCount ? 200 : 400, {}); }
      }
      if (p.startsWith('/rest/v1/rpc/')) { const f = id(p.split('/').pop()), b = j(), k = Object.keys(b); const x = await as(uid, `select ${f}(${k.map((n, i) => `${id(n)}=>$${i + 1}`)}) v`, Object.values(b).map(v => v && typeof v === 'object' ? JSON.stringify(v) : v), { keep: true }); return send(200, x.rows[0].v); }
      const t = id(p.split('/').pop()), args = [], cond = [];
      for (const [k, v] of u.searchParams) if (!['select', 'order', 'limit'].includes(k)) { if (v === 'is.null') cond.push(`${id(k)} is null`); else { args.push(v.replace(/^eq\./, '')); cond.push(`${id(k)}::text=$${args.length}`); } }
      const w = cond.length ? ' where ' + cond.join(' and ') : '', js = (v, k) => v && typeof v === 'object' && k !== 'covers' ? JSON.stringify(v) : v; // covers es uuid[], no jsonb
      if (q.method === 'GET') { const o = (u.searchParams.get('order') || '').split(',').filter(Boolean).map(s => { const [c, d, n] = s.split('.'); return `${id(c)} ${d === 'desc' ? 'desc' : 'asc'}${n ? ' nulls last' : ''}`; }).join(','); const x = await as(uid, `select ${u.searchParams.get('select') === '*' ? '*' : u.searchParams.get('select').split(',').map(id)} from ${t}${w}${o ? ' order by ' + o : ''}`, args); return send(200, x.rows); }
      if (q.method === 'POST') { const b = j(), k = Object.keys(b); await as(uid, `insert into ${t}(${k.map(id)}) values(${k.map((_, i) => '$' + (i + 1))}) on conflict do nothing`, k.map(c => js(b[c], c)), { keep: true }); return send(201); }
      if (q.method === 'PATCH') { const b = j(), k = Object.keys(b), n = args.length; const x = await as(uid, `update ${t} set ${k.map((c, i) => `${id(c)}=$${n + i + 1}`)}${w} returning *`, [...args, ...k.map(c => js(b[c], c))], { keep: true }); return send(200, x.rows); }
      if (q.method === 'DELETE') { await as(uid, `delete from ${t}${w}`, args, { keep: true }); return send(204); }
    }
    let f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root)) return send(403); if (u.pathname.endsWith('/')) f += 'index.html'; let d = fs.readFileSync(f); const ext = f.split('.').pop();
    if (f.endsWith('js/config.js')) d = d.toString().replace(/https:\/\/[a-z]+\.supabase\.co/, `http://localhost:${PORT}/api`);
    r.writeHead(200, { 'content-type': mime[ext] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(d);
  } catch (e) { send(e.code === 'ENOENT' ? 404 : e.code === '42501' ? (who(q) ? 403 : 401) : e.code === '42P01' ? 404 : 400, { code: e.code, message: e.message }); }
});
export const start = () => new Promise(ok => server.listen(PORT, ok));
if (process.argv[1] === fileURLToPath(import.meta.url)) { await start(); console.log(`http://localhost:${PORT}/  usuarios: admin|budget|family@example.test`); }
export { pool };
