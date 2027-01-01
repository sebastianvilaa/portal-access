#!/usr/bin/env node
// Trabaja con una carpeta de respaldo (datos/, archivos/). No contiene datos ni claves: todo llega por argumentos o variables de entorno.
//   node scripts/respaldo.mjs descargar <carpeta>                    RESPALDO_URL y RESPALDO_LLAVE (llave temporal creada en la base)
//   node scripts/respaldo.mjs verificar <carpeta> [archivo de datos]
//   node scripts/respaldo.mjs restaurar <carpeta> [archivo de datos]  DESTINO_DB; y para un Supabase nuevo, DESTINO_URL y DESTINO_SERVICE_KEY
// Restaurar solo escribe en una base sin viaje cargado: si encuentra actividades, se detiene.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { createHash, randomBytes } from 'node:crypto';
import { huella } from '../supabase/functions/respaldo/manejar.js';
const VIEJA = 'https://arbzbofcidjbadjoyrfp.supabase.co', { env } = process, [, , orden, carpeta, elegido] = process.argv;
const md5 = b => createHash('md5').update(b).digest('hex'), dentro = p => { const f = path.resolve(carpeta, './' + p); if (!f.startsWith(path.resolve(carpeta) + path.sep)) throw Error('Ruta fuera de la carpeta: ' + p); return f; };
const todo = s => [...s.archivos, ...s.bloques ?? []]; // bloques: partes pesadas de las presentaciones, desde el formato 2
const ruta = f => f.copia ?? '/archivos/' + f.name, cuenta = o => Object.values(o).reduce((n, l) => n + l.length, 0);

async function descargar() {
  const pedir = async body => { const r = await fetch(`${env.RESPALDO_URL ?? VIEJA}/functions/v1/respaldo`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-respaldo-llave': env.RESPALDO_LLAVE }, body: JSON.stringify(body) }); if (!r.ok) throw Error(`El servicio respondió ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
  for (let vuelta = 1; vuelta <= 3; vuelta++) {
    const crudo = await pedir({}), s = JSON.parse(crudo); let nuevos = 0, fue = false;
    const cola = todo(s); await Promise.all(Array.from({ length: 8 }, async () => {
      for (let f; !fue && (f = cola.shift());) {
        const a = dentro(ruta(f)); if (fs.existsSync(a) && fs.statSync(a).size === f.size && md5(fs.readFileSync(a)) === f.etag.replace(/"/g, '')) continue;
        const b = await pedir({ archivo: f.name }).catch(() => null); if (!b) { fue = true; break; } fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, b); nuevos++;
      }
    }));
    if (fue) continue; // un archivo cambió mientras tanto: se saca otra foto
    const a = dentro(`datos/${s.en.slice(0, 4)}/europa2027-${s.en.slice(0, 16).replace(':', '')}Z.json.gz`); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, zlib.gzipSync(crudo));
    console.log(`Descargado: ${path.basename(a)}, ${nuevos} archivos nuevos.`); return;
  }
  throw Error('No se pudo completar la descarga.');
}
async function verificar() {
  const todos = fs.readdirSync(dentro('datos'), { recursive: true }).map(String).filter(x => x.endsWith('.json.gz')).sort((a, b) => path.basename(a) < path.basename(b) ? -1 : 1);
  const usar = elegido ? path.resolve(elegido) : dentro('datos/' + todos.at(-1)), crudo = zlib.gunzipSync(fs.readFileSync(usar)).toString(), s = JSON.parse(crudo), mal = [];
  for (const f of todo(s)) {
    const a = dentro(ruta(f)); if (!fs.existsSync(a)) { mal.push(`falta ${f.name}`); continue; }
    const b = fs.readFileSync(a); if (b.length !== f.size) mal.push(`tamaño ${f.name}`); else if (md5(b) !== f.etag.replace(/"/g, '') || f.hash && await huella(b) !== f.hash) mal.push(`contenido ${f.name}`);
  }
  // Todo lo que las fichas nombran tiene que estar entre los archivos.
  const hay = new Set(s.archivos.map(f => f.name)), rutas = [...crudo.matchAll(/"(?:path|photo_path|cover_path|hero_path)": ?"([^"]+)"/g)].map(x => x[1]), sueltas = [...new Set(rutas)].filter(x => !hay.has(x));
  console.log(`${path.basename(usar)}: ${Object.keys(s.tablas).length} tablas, ${cuenta(s.tablas)} filas, ${s.archivos.length} archivos (${(s.archivos.reduce((n, f) => n + f.size, 0) / 1e6).toFixed(1)} MB), ${s.cuentas.length} cuentas, ${s.migraciones?.length ?? 0} migraciones.`);
  if (sueltas.length) console.log(`Aviso: ${sueltas.length} rutas mencionadas ya no existían en la app al respaldar.`);
  if (mal.length) throw Error(`Respaldo con ${mal.length} problemas:\n  ${mal.join('\n  ')}`); console.log('Integridad correcta: todos los archivos están completos.'); return { s, crudo };
}
async function restaurar() {
  const { s, crudo } = await verificar(), { default: pg } = await import('pg'), nueva = env.DESTINO_URL?.replace(/\/$/, ''), clave = env.DESTINO_SERVICE_KEY;
  if (!env.DESTINO_DB) throw Error('Falta DESTINO_DB.'); if (env.DESTINO_DB.includes(new URL(VIEJA).hostname.split('.')[0]) || nueva === VIEJA) throw Error('El destino es la base en uso. Para recuperar algo puntual ahí, ver Central.md.');
  const db = new pg.Client({ connectionString: env.DESTINO_DB }), uno = async (q, a) => (await db.query(q, a)).rows[0]; await db.connect();
  const api = (p, o) => fetch(nueva + p, { ...o, headers: { apikey: clave, Authorization: `Bearer ${clave}`, ...o.headers } });
  try {
    if ((await uno(`select to_regclass('public.events') t`)).t && (await uno('select exists (select 1 from public.events) x')).x) throw Error('El destino ya tiene un viaje cargado. No se tocó nada.');
    if (!(await uno(`select to_regclass('public.events') t`)).t) {
      // Fuera de Supabase no hay tareas programadas: se aceptan los pedidos, pero no corre ninguna. En uno nuevo apuntan al proyecto nuevo.
      if (!nueva) await db.query(`create schema if not exists cron; create or replace function cron.schedule(text,text,text) returns bigint language sql as 'select 0::bigint'`);
      for (const m of s.migraciones) { await db.query('begin'); for (const q of m.statements) await db.query(nueva ? q.replaceAll(VIEJA, nueva) : q.replace(/create extension if not exists pg_(net|cron)[^;]*;/g, '')); await db.query('commit'); }
    }
    for (const u of s.cuentas) if (nueva) { // con una clave al azar: después se pone una nueva
      const r = await api('/auth/v1/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: u.id, email: u.email, email_confirm: true, password: randomBytes(24).toString('base64url') }) }); if (!r.ok && !(await uno('select 1 x from auth.users where id=$1', [u.id]))) throw Error(`No se pudo crear una cuenta (${r.status}).`);
    } else await db.query('insert into auth.users(id,email) values($1,$2) on conflict do nothing', [u.id, u.email]);
    // Los datos entran juntos o no entra ninguno, sin disparar automatismos. Postgres lee el texto original, así no se pierde precisión.
    await db.query('begin'); await db.query('set local session_replication_role = replica'); await db.query('create temp table respaldo_crudo on commit drop as select $1::jsonb d', [crudo]);
    for (const t of Object.keys(s.tablas)) {
      const cols = (await db.query(`select quote_ident(attname) c from pg_attribute where attrelid=$1::regclass and attnum>0 and not attisdropped and attgenerated=''`, [t])).rows.map(x => x.c).join();
      await db.query(`delete from ${t}`); await db.query(`insert into ${t}(${cols}) overriding system value select ${cols} from jsonb_populate_recordset(null::${t}, (select d->'tablas'->'${t}' from respaldo_crudo))`);
      const { rows } = await db.query(`select attname from pg_attribute where attrelid=$1::regclass and attidentity<>''`, [t]); for (const { attname: c } of rows) await db.query(`select setval(pg_get_serial_sequence('${t}','${c}'), coalesce((select max(${c}) from ${t}),0)+1, false)`);
    }
    for (const f of s.bloques ?? []) await db.query('update public.stage set data = data || jsonb_build_object($2::text, $3::text) where id = $1', [f.id, f.clave, fs.readFileSync(dentro(ruta(f)), 'utf8')]);
    await db.query('commit');
    for (const f of s.archivos) {
      const b = fs.readFileSync(dentro(ruta(f)));
      if (nueva) { const r = await api('/storage/v1/object/trip/' + f.name.split('/').map(encodeURIComponent).join('/'), { method: 'POST', headers: { 'Content-Type': f.mime, 'x-upsert': 'true' }, body: b }); if (!r.ok) throw Error(`No se pudo subir ${f.name} (${r.status}).`); }
      else await db.query(`insert into storage.objects(bucket_id,name,metadata) values('trip',$1,$2) on conflict do nothing`, [f.name, { size: b.length, eTag: `"${md5(b)}"`, mimetype: f.mime }]);
    }
    // Comparación final contra el respaldo: fila por fila, archivos, cuentas y permisos. rls_auto_enable la pone Supabase, no la app.
    const r = await uno(`with a as (select $1::jsonb d), b as (select public.respaldo_datos() d) select
      (select json_agg(k) from a, jsonb_object_keys(a.d->'tablas') k where (select coalesce(jsonb_agg(x order by x),'[]') from jsonb_array_elements(a.d->'tablas'->k) x) is distinct from (select coalesce(jsonb_agg(x order by x),'[]') from b, jsonb_array_elements(b.d->'tablas'->k) x)) tablas,
      (select json_agg(x->>'name') from a, jsonb_array_elements(a.d->'archivos') x where not exists (select 1 from b, jsonb_array_elements(b.d->'archivos') y where y->>'name'=x->>'name' and y->>'size'=x->>'size' and y->>'etag'=x->>'etag')) archivos,
      (select json_agg(x->>'name') from a, jsonb_array_elements(a.d->'bloques') x where not exists (select 1 from b, jsonb_array_elements(b.d->'bloques') y where y->>'name'=x->>'name' and y->>'etag'=x->>'etag')) bloques,
      (select json_agg(p||'.'||k) from a, b, unnest(array['funciones','reglas','tablas']) p, jsonb_object_keys((a.d->'estructura'->p)||(b.d->'estructura'->p)) k where k <> 'public.rls_auto_enable()' and a.d->'estructura'->p->k is distinct from b.d->'estructura'->p->k) permisos,
      (select a.d->'estructura'->'disparadores' = b.d->'estructura'->'disparadores' from a, b) disparadores,
      (select jsonb_array_length(a.d->'cuentas') = jsonb_array_length(b.d->'cuentas') from a, b) cuentas`, [crudo]);
    const dif = Object.entries(r).filter(([, v]) => v !== true && v !== null); if (dif.length) throw Error('Restauración con diferencias: ' + JSON.stringify(Object.fromEntries(dif)));
    console.log(`Restauración comprobada: ${cuenta(s.tablas)} filas, ${s.archivos.length} archivos, ${s.cuentas.length} cuentas y permisos iguales al respaldo.`);
  } finally { await db.end(); }
}
const ordenes = { descargar, verificar, restaurar }; if (!ordenes[orden] || !carpeta) { console.error('Uso: respaldo.mjs descargar|verificar|restaurar <carpeta> [archivo de datos]'); process.exit(2); }
ordenes[orden]().catch(e => { console.error(e.message); process.exit(1); });
