import { BASE, KEY, BUCKET } from './config.js';
export class ApiError extends Error { constructor(status, code, message) { super(message || 'Error ' + status); this.status = status; this.code = code; } }
export class Offline extends Error { constructor() { super('Sin conexión'); } }
const SK = 'portal-access-session-v1';
let session = null, refreshing = null, onExpire = () => {};
export const auth = {
  get user() { return session?.user || null; },
  onExpire(f) { onExpire = f; },
  load() { try { session = JSON.parse(localStorage.getItem(SK) || 'null'); } catch { session = null; } return session; },
  async login(email, password) { save(await raw('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } })); },
  async logout() { const t = session?.access_token; drop(); if (t) try { await raw('/auth/v1/logout', { method: 'POST', body: {}, token: t }); } catch { /* la sesión local ya se borró */ } },
};
function save(s) { session = { ...s, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600) }; try { localStorage.setItem(SK, JSON.stringify(session)); } catch { /* modo privado */ } }
function drop() { session = null; try { localStorage.removeItem(SK); } catch { /* sin almacenamiento */ } }
/** Con señal muy mala un pedido puede quedar colgado sin fallar: pasado el límite cuenta como falta de conexión. */
const LIMIT = 25e3, FILE_LIMIT = 12e4;
async function raw(path, { method = 'GET', body, token, headers = {}, blob = false, slow = false } = {}) {
  const h = { apikey: KEY, ...headers }; if (token) h.Authorization = 'Bearer ' + token;
  const isFile = body instanceof Blob; if (body !== undefined && !isFile) h['Content-Type'] = 'application/json';
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), blob || isFile || slow ? FILE_LIMIT : LIMIT); let r;
  try {
    r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : isFile ? body : JSON.stringify(body), cache: 'no-store', referrerPolicy: 'no-referrer', signal: stop.signal });
    if (!r.ok) { let e = {}; try { e = await r.json(); } catch { /* sin cuerpo */ } throw new ApiError(r.status, e.code || e.error_code || e.error, e.message || e.msg); }
    if (blob) return await r.blob();
    const t = await r.text(); return t ? JSON.parse(t) : null;
  } catch (e) { if (e instanceof ApiError || e instanceof SyntaxError) throw e; throw new Offline(); } // también si se corta a mitad de la respuesta
  finally { clearTimeout(timer); }
}
/** Renueva una sola vez aunque haya varios pedidos. Solo un rechazo real cierra la sesión; la falta de red, no. */
function refresh() {
  return refreshing ||= raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session?.refresh_token } })
    .then(save).catch(e => { if (e instanceof ApiError && [400, 401, 403].includes(e.status)) { drop(); onExpire(); throw new ApiError(401, 'expired', 'Tu sesión venció.'); } throw e; }) // 401: lo que se estaba enviando no fue rechazado, queda pendiente
    .finally(() => { refreshing = null; });
}
export async function call(path, opt = {}) {
  if (!session) throw new ApiError(401);
  if (session.expires_at - 60 < Date.now() / 1000) await refresh();
  try { return await raw(path, { ...opt, token: session.access_token }); }
  catch (e) { if (e.status !== 401) throw e; await refresh(); return raw(path, { ...opt, token: session.access_token }); }
}
const q = s => encodeURIComponent(s), enc = p => p.split('/').map(q).join('/');
const match = m => Object.entries(m).map(([k, v]) => `${k}=eq.${q(v)}`).join('&');
export const db = {
  list: (t, query = 'select=*') => call(`/rest/v1/${t}?${query}`),
  insert: (t, row) => call(`/rest/v1/${t}`, { method: 'POST', body: row, headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' } }),
  update: (t, m, patch) => call(`/rest/v1/${t}?${match(m)}`, { method: 'PATCH', body: patch, headers: { Prefer: 'return=representation' } }),
  remove: (t, m) => call(`/rest/v1/${t}?${match(m)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }),
  rpc: (f, args) => call(`/rest/v1/rpc/${f}`, { method: 'POST', body: args }),
};
/** Aviso de un código impreso: no necesita cuenta y solo devuelve sí o no. */
export const signal = key => raw('/rest/v1/rpc/stage_signal', { method: 'POST', body: { p_key: key } });
export const files = {
  get: path => call(`/storage/v1/object/authenticated/${BUCKET}/${enc(path)}`, { blob: true }),
  async put(path, blob) {
    try { await call(`/storage/v1/object/${BUCKET}/${enc(path)}`, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type, 'x-upsert': 'false' } }); }
    catch (e) { if (e.status !== 409 && !/exists|duplicate/i.test(e.message + e.code)) throw e; } // reintento de una carga ya completada
  },
  /** Enlace directo que vence solo. Lo necesita la billetera del teléfono, que abre el pase sin la sesión de la app. */
  sign: async (path, seconds) => BASE + '/storage/v1' + (await call(`/storage/v1/object/sign/${BUCKET}/${enc(path)}`, { method: 'POST', body: { expiresIn: seconds } })).signedURL,
  remove: path => call(`/storage/v1/object/${BUCKET}/${enc(path)}`, { method: 'DELETE' }),
};
