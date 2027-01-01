// Copia la base y los archivos privados a una carpeta propia de Dropbox (permiso "App folder": no ve nada más de esa cuenta).
// La llama pg_cron con un secreto que solo conoce la base, o quien administra desde Laboratorio. Nunca borra copias.
// Con una llave temporal, creada en la base, también entrega una copia para bajarla a mano: sirve si Dropbox no está disponible.
const ORIGIN = 'https://sebastianvilaa.github.io', REPO = 'sebastianvilaa/portal-access';
const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST' };
const NEED = ['files.content.write', 'files.content.read', 'files.metadata.read'];
const MINE = 90e3, BYTES = 40e6; // lo que entra cómodo en una corrida; el resto sigue en la próxima
const LEEME = `Respaldo automático de la app Europa 2027.

datos/    una foto completa de la base por cada respaldo (JSON comprimido).
archivos/ documentos, fotos y recuerdos, con la misma ruta que en la app; en _stage, las presentaciones por partes. Lo que se borra en la app acá se conserva.
codigo/   el código publicado en cada versión.

No muevas ni borres nada de esta carpeta. Cómo recuperar: Central.md, sección "Respaldo y recuperación".
Contiene datos personales: no la compartas.
`;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = b => crypto.subtle.digest('SHA-256', b);
/** La misma huella que calcula Dropbox: bloques de 4 MB. Si coincide, llegó entero. */
export async function huella(bytes) {
  const parts = []; for (let i = 0; i < bytes.length; i += 4194304) parts.push(new Uint8Array(await sha(bytes.subarray(i, i + 4194304))));
  const all = new Uint8Array(parts.length * 32); parts.forEach((p, i) => all.set(p, i * 32)); return hex(await sha(all));
}
const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ascii = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
/** Dónde queda la copia. Si el archivo cambió con el mismo nombre, la versión anterior se conserva. */
export const destino = f => '/archivos/' + (f.otra ? f.name.replace(/(\.[^./]*)?$/, x => `~${f.etag.replace(/\W/g, '').slice(0, 10)}${x}`) : f.name);
class Fallo extends Error {}

export async function handle(req, { url, service, anon, fetch: go = fetch }) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: cors });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const call = async (f, body = {}, own) => {
    const r = await go(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: { apikey: own ? anon : service, Authorization: own ?? `Bearer ${service}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Fallo(`La base no respondió (${f}, ${r.status}).`); return r;
  };
  const rpc = async (...a) => { const t = await (await call(...a)).text(); return t ? JSON.parse(t) : null; };
  // Las partes pesadas de las presentaciones están en la base y se copian como un archivo más.
  const bloque = async name => { const t = await rpc('respaldo_bloque', { p_name: name }); return new Response(t, { status: t == null ? 404 : 200 }); };
  const file = name => name.startsWith('_stage/') ? bloque(name) : go(`${url}/storage/v1/object/authenticated/trip/${name.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: service, Authorization: `Bearer ${service}` } });
  try {
    const d = await req.json().catch(() => ({})) ?? {}, cron = req.headers.get('x-cron-secret'), llave = req.headers.get('x-respaldo-llave');
    if (llave) {
      if (await rpc('respaldo_llave', { p_llave: llave }) !== true) return reply({ error: 'No autorizado.' }, 403);
      const r = d.archivo ? await file(String(d.archivo)) : await call('respaldo_datos'); return new Response(r.body, { status: r.status });
    }
    if (cron) { if (await rpc('flight_secret', { p_secret: cron }) !== true) return reply({ error: 'No autorizado.' }, 403); return reply(await copiar(rpc, call, file, go)); }
    if (await rpc('am_admin', {}, req.headers.get('authorization') ?? '').catch(() => false) !== true) return reply({ error: 'No autorizado.' }, 403);
    if (d.accion === 'conectar') {
      const key = String(d.app_key ?? '').trim(); if (!/^[a-z0-9]{10,24}$/.test(key)) return reply({ error: 'Esa App key no parece correcta. Son unas 15 letras y números.' });
      const verifier = b64url(crypto.getRandomValues(new Uint8Array(48))); await rpc('respaldo_conectar', { p_datos: { app_key: key, verifier } });
      return reply({ url: 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ client_id: key, response_type: 'code', token_access_type: 'offline', code_challenge_method: 'S256', code_challenge: b64url(await sha(new TextEncoder().encode(verifier))) }) });
    }
    if (d.accion === 'codigo') {
      const { app_key, verifier } = await rpc('respaldo_clave_app'); if (!app_key || !verifier) return reply({ error: 'Empezá de nuevo desde Conectar Dropbox.' });
      const t = await token(go, { grant_type: 'authorization_code', code: String(d.codigo ?? '').trim(), client_id: app_key, code_verifier: verifier });
      if (!t?.refresh_token) return reply({ error: 'Dropbox no aceptó el código. Vence a los pocos minutos: pedí otro.' });
      if (NEED.some(s => !` ${t.scope} `.includes(` ${s} `))) return reply({ error: 'A la app de Dropbox le faltan permisos. Marcá los de archivos en la pestaña Permissions, tocá Submit y conectá de nuevo.' });
      const who = await box(go, t.access_token, 'users/get_current_account', null).catch(() => null);
      await rpc('respaldo_conectar', { p_datos: { refresh_token: t.refresh_token, cuenta: who?.name?.display_name ?? null } }); return reply({ ok: true });
    }
    if (d.accion === 'ahora') return reply(await copiar(rpc, call, file, go));
    return reply({ error: 'Pedido no admitido.' });
  } catch (e) { return reply({ error: e instanceof Fallo ? e.message : 'El servicio no responde. Probá de nuevo.' }, 502); }
}
async function token(go, form) {
  const r = await go('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams(form) }); return r.ok ? r.json() : null;
}
async function box(go, tok, path, body) {
  const r = await go(`https://api.dropboxapi.com/2/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (r.ok) return r.json(); if (r.status === 409) return null; throw new Fallo(`Dropbox no respondió (${path}, ${r.status}).`); // 409: no existe
}
async function copiar(rpc, call, file, go) {
  const t0 = Date.now(), c = await rpc('respaldo_abrir'); if (!c) return { ocupado: true };
  const end = async (o, out) => { await rpc('respaldo_cerrar', { p_datos: o }); return out; };
  try {
    const tok = (await token(go, { grant_type: 'refresh_token', refresh_token: c.refresh_token, client_id: c.app_key }))?.access_token;
    if (!tok) throw new Fallo('Dropbox no aceptó la conexión. Volvé a conectarlo.');
    const put = async (path, bytes) => {
      const r = await go('https://content.dropboxapi.com/2/files/upload', { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': ascii({ path, mode: 'overwrite', mute: true }) }, body: bytes });
      if (!r.ok) { const e = await r.text(); throw new Fallo(/insufficient_space/.test(e) ? 'Dropbox está lleno.' : `Dropbox no recibió una copia (${r.status}).`); }
      const mine = await huella(bytes); if ((await r.json()).content_hash !== mine) throw new Fallo('Una copia llegó dañada a Dropbox.'); return mine;
    };
    let bytes = 0, left = c.archivos.length;
    for (const f of c.archivos) {
      if (Date.now() - t0 > MINE || bytes + f.size > BYTES && bytes) break;
      const r = await file(f.name); if (!r.ok) { if ([400, 404].includes(r.status)) { left--; continue; } throw new Fallo(`No se pudo leer un archivo (${r.status}).`); } // borrado mientras tanto
      const b = new Uint8Array(await r.arrayBuffer()); if (b.length !== f.size) throw new Fallo('Un archivo se leyó incompleto.');
      const copia = destino(f); await rpc('respaldo_copiado', { p_datos: { name: f.name, etag: f.etag, size: f.size, copia, hash: await put(copia, b) } }); bytes += b.length; left--;
    }
    if (left > 0) return await end({ parcial: true }, { sigue: left });
    // Todo lo que figura copiado tiene que seguir en Dropbox, y entero.
    const there = new Map(); let page = await box(go, tok, 'files/list_folder', { path: '/archivos', recursive: true, limit: 2000 });
    while (page) { for (const e of page.entries) if (e['.tag'] === 'file') there.set(e.path_lower, e.content_hash); page = page.has_more ? await box(go, tok, 'files/list_folder/continue', { cursor: page.cursor }) : null; }
    const bad = Object.entries(await rpc('respaldo_copias')).filter(([k, h]) => there.get(k.toLowerCase()) !== h).map(x => x[0]);
    if (bad.length) { await rpc('respaldo_rehacer', { p_copias: bad }); return await end({ parcial: true }, { sigue: bad.length }); }
    const text = await (await call('respaldo_datos')).text(), s = JSON.parse(text), miss = [...s.archivos, ...s.bloques].filter(f => !f.copia).length;
    if (miss) return await end({ parcial: true }, { sigue: miss }); // entró un archivo recién: se copia y se saca otra foto
    const gz = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    const path = `/datos/${s.en.slice(0, 4)}/europa2027-${s.en.slice(0, 16).replace(':', '')}Z.json.gz`; await put(path, gz);
    await put('/LEEME.txt', new TextEncoder().encode(LEEME));
    const codigo = await codigoNuevo(go, put, c.codigo).catch(() => null); // el código también está en GitHub: si falla, no frena el respaldo
    const resumen = { archivo: path, filas: Object.values(s.tablas).reduce((n, l) => n + l.length, 0), archivos: s.archivos.length, bytes: s.archivos.reduce((n, f) => n + f.size, 0), nuevos: c.archivos.length };
    return await end({ resumen, codigo }, { ok: true, ...resumen });
  } catch (e) { const error = e instanceof Fallo ? e.message : 'Se cortó la conexión.'; return await end({ error }, { error }); }
}
async function codigoNuevo(go, put, last) {
  const r = await go(`https://api.github.com/repos/${REPO}/commits/main`, { headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'respaldo' } }); if (!r.ok) return null;
  const id = (await r.text()).trim(); if (!/^[0-9a-f]{40}$/.test(id) || id === last) return null;
  const z = await go(`https://codeload.github.com/${REPO}/zip/${id}`); if (!z.ok) return null;
  await put(`/codigo/portal-access-${id.slice(0, 10)}.zip`, new Uint8Array(await z.arrayBuffer())); return id;
}
