import { auth, db, files, Offline, ApiError } from './api.js';
import { fotos } from './plan.js';
import { originals } from './logic.js';
// Todo lo privado vive en IndexedDB, separado por usuario, y se borra al salir. El service worker no lo toca.
const NAME = 'portal-private';
let conn;
const open = () => conn ||= new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('blobs'); r.result.createObjectStore('outbox', { keyPath: 'n', autoIncrement: true }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => { conn = null; no(r.error); };
});
async function tx(store, mode, f) {
  const d = await open();
  return new Promise((ok, no) => { const t = d.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); });
}
const k = n => `${auth.user?.id}:${n}`;
export const kv = { get: n => tx('kv', 'readonly', s => s.get(k(n))), set: (n, v) => tx('kv', 'readwrite', s => s.put(v, k(n))) };
// Cada borrado abre una era nueva: una descarga que venía de antes no puede volver a escribir después de salir.
let era = 0;
const still = e => { if (e !== era) throw new Error('La sesión cambió.'); };
export async function wipe() {
  era++;
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear(); S = blank();
  for (const s of ['kv', 'blobs', 'outbox']) await tx(s, 'readwrite', o => o.clear());
}
/** La sesión venció sola: se borra todo lo del viaje, salvo lo que esta persona hizo y todavía no se envió. */
export async function lock() {
  const mine = await tx('outbox', 'readonly', s => s.getAll()), keep = new Set(mine.filter(o => o.path).map(o => `${o.uid}:${o.path}`));
  era++; for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); S = blank();
  await tx('kv', 'readwrite', o => o.clear());
  for (const key of await tx('blobs', 'readonly', s => s.getAllKeys())) if (!keep.has(key)) await tx('blobs', 'readwrite', s => s.delete(key));
  return mine.length;
}
/** Al volver a entrar: si es la misma persona, lo pendiente se envía; si es otra, no queda nada de la anterior. */
export async function claim() { if ((await tx('outbox', 'readonly', s => s.getAll())).some(o => o.uid !== auth.user?.id)) await wipe(); }
const TABLES = {
  settings: 'select=data', cities: 'select=*&order=position', lodgings: 'select=*&order=checkin_date', events: 'select=*&order=day,starts',
  guides: 'select=*&order=position', documents: 'select=*&order=title', places: 'select=*&order=name', place_votes: 'select=*',
  missions: 'select=*&order=position', journal: 'select=*&order=day.desc,created_at.desc', reminders: 'select=*&order=fires_at',
  members: 'select=*&order=display_name', expenses: 'select=*&order=paid_on.desc.nullslast', budgets: 'select=*', tasks: 'select=*&order=title', pagos: 'select=*', flight_status: 'select=*', vistos: 'select=*&order=seen_at', valija: 'select=*&order=orden',
};
const blank = () => ({ ...Object.fromEntries(Object.keys(TABLES).map(t => [t, []])), at: null, legacy: null, marcas: {} });
export let S = blank();
export const me = () => S.members.find(m => m.user_id === auth.user?.id) || null;
export const settings = () => S.settings[0]?.data || {};
export const loadCache = async () => { const c = await kv.get('snap'), at = await kv.get('at'); if (c) S = { ...blank(), ...c, at: at > c.at ? at : c.at }; return !!c; };
export class NoAccess extends Error {}
const missing = e => e instanceof ApiError && (e.status === 404 || ['42P01', 'PGRST205'].includes(e.code));

// Una sincronización por vez: un cambio hecho mientras se lee la base sigue en la cola y no se pierde de vista.
let line = Promise.resolve();
export const sync = () => line = line.catch(() => {}).then(pull);
/** Qué cambió desde la última vez. Las bases anteriores no lo informan: ahí se baja todo. */
const news = () => db.rpc('novedades', {}).catch(e => { if (missing(e)) return null; throw e; });
async function pull() {
  const e0 = era; let marks = await news(), members = S.members; still(e0);
  const changed = t => !marks || marks[t] !== S.marcas[t];
  if (changed('members') || !members.length) {
    try { members = await db.list('members', TABLES.members); }
    catch (e) {
      still(e0); if (!missing(e)) throw e;
      const rows = await db.list('portal_content', 'select=id,title,body&order=id'); // base todavía sin migrar
      if (!rows.length) throw new NoAccess();
      S = { ...blank(), legacy: rows, at: new Date().toISOString() }; await kv.set('snap', S); return;
    }
  }
  if (!members.some(m => m.user_id === auth.user.id)) { await wipe(); throw new NoAccess(); } // acceso revocado: no queda copia local
  if ((await queued()).length) { await flush(); marks = marks && await news(); }
  // Las huellas se leyeron antes que las filas: un cambio que entre en el medio se vuelve a bajar en la próxima, nunca se pierde.
  const names = Object.keys(TABLES).filter(t => t !== 'members' && changed(t)), fresh = names.length || changed('members');
  if (!fresh) { still(e0); S.at = new Date().toISOString(); await kv.set('at', S.at); return; }
  const got = await Promise.all(names.map(t => db.list(t, TABLES[t]))); still(e0);
  const wait = await queued(); still(e0);
  const old = S, next = { ...S, members, legacy: null, at: new Date().toISOString(), marcas: { ...marks } };
  names.forEach((t, i) => { next[t] = got[i]; }); next.documents = originals(next.documents);
  // Un documento que dejó de estar permitido tampoco queda en el teléfono.
  const allowed = new Set(paths(next)), gone = new Set();
  S = next; for (const o of wait) apply(o);
  for (const key of await tx('blobs', 'readonly', s => s.getAllKeys())) {
    const p = key.slice(key.indexOf(':') + 1);
    if (!key.startsWith(auth.user.id + ':') || (!allowed.has(p) && !(await queued()).some(o => o.path === p))) { await tx('blobs', 'readwrite', s => s.delete(key)); URL.revokeObjectURL(urls.get(p)); urls.delete(p); gone.add(p); }
  }
  still(e0); await kv.set('snap', S);
  // Si se reemplazó un archivo que estaba guardado, el nuevo ocupa su lugar sin esperar otra descarga.
  for (const d of S.documents) if (d.path && gone.has(old.documents.find(o => o.id === d.id)?.path)) file(d.path).catch(() => {});
}
export const paths = s => [...new Set([
  ...s.cities.flatMap(c => [c.cover_path, c.hero_path, ...[...(c.editorial?.photos || []), ...(c.editorial?.portada || [])].map(p => p?.path)]), ...(s.settings[0]?.data?.media || []), ...s.lodgings.map(l => l.photo_path), ...[...s.lodgings.filter(l => l.status !== 'cancelado'), ...s.events].flatMap(r => [r.details?.foto, r.details?.ilustrativa?.path, ...(r.details?.fotos || []).map(p => p?.path)]), ...s.guides.filter(g => ['dia', 'idea', 'comer', 'destacado'].includes(g.kind)).flatMap(g => fotos(g.body).map(p => p.path)), ...s.documents.map(d => d.path),
  ...s.places.map(p => p.photo_path), ...s.journal.map(j => j.photo_path), ...s.expenses.map(e => e.photo_path), ...s.members.map(m => m.photo_path),
].filter(Boolean))];

// ---------- Archivos ----------
const urls = new Map();
export async function file(path) {
  const hit = await tx('blobs', 'readonly', s => s.get(k(path))); if (hit) return hit;
  const e0 = era, b = await files.get(path); still(e0); await tx('blobs', 'readwrite', s => s.put(b, k(path))).catch(() => {}); return b;
}
export async function fileUrl(path) { if (!urls.has(path)) urls.set(path, URL.createObjectURL(await file(path))); return urls.get(path); }
/** Archivos de esta persona que ya están en el teléfono. */
export const saved = async () => { const own = k(''); return new Set((await tx('blobs', 'readonly', s => s.getAllKeys())).filter(x => x.startsWith(own)).map(x => x.slice(own.length))); };
export async function offlineState() {
  const got = await saved(), all = paths(S), size = await weights(all, got), have = all.filter(p => got.has(p)), sum = l => l.reduce((n, p) => n + size.of(p), 0);
  return { total: all.length, have: have.length, bytes: sum(all), haveBytes: sum(have), docBytes: sum(all.filter(p => p.startsWith('docs/'))), approx: size.approx };
}
/** Cuánto pesa cada archivo permitido, según el depósito. No cambia: un archivo reemplazado lleva otro nombre. */
export async function learnSizes() {
  const known = await kv.get('pesos') || {}; if (paths(S).every(p => p in known)) return false;
  const e0 = era, v = { ...Object.fromEntries(paths(S).map(p => [p, null])), ...await db.rpc('pesos', {}) }; still(e0); await kv.set('pesos', v); // null: ya se preguntó y no figura return JSON.stringify(v) !== JSON.stringify(known);
}
/** Lo que el depósito no informó se mide en el teléfono; si tampoco está bajado, se estima con el promedio y se avisa. */
async function weights(all, got) {
  const m = new Map(Object.entries(await kv.get('pesos') || {}).filter(([, n]) => n > 0)); for (const d of S.documents) if (d.path && d.size > 0 && !m.has(d.path)) m.set(d.path, d.size);
  for (const p of all) if (!m.has(p) && got.has(p)) { const b = await tx('blobs', 'readonly', s => s.get(k(p))); if (b) m.set(p, b.size); }
  const l = all.filter(p => m.has(p)).map(p => m.get(p)), mean = l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0;
  return { of: p => m.get(p) ?? mean, approx: l.length < all.length };
}
/** Baja solo lo que falta. Los archivos ya guardados no se vuelven a pedir. */
export async function downloadAll(progress = () => {}) {
  const all = paths(S), e0 = era, size = await weights(all, await saved()); let done = 0, failed = 0, bytes = 0;
  await navigator.storage?.persist?.();
  for (const p of all) { try { await file(p); bytes += size.of(p); } catch (e) { if (e instanceof Offline) throw e; still(e0); failed++; } progress(++done, all.length, bytes); }
  return { total: all.length, failed };
}

// ---------- Cola de cambios ----------
const keyOf = { place_votes: ['place_id', 'user_id'], push_subscriptions: ['endpoint'], budgets: ['scope'], settings: ['id'], members: ['user_id'] };
const same = (t, a, b) => (keyOf[t] || ['id']).every(c => a[c] === b[c]);
export const queued = async () => (await tx('outbox', 'readonly', s => s.getAll())).filter(o => o.uid === auth.user?.id);
function apply(o) {
  const l = S[o.table]; if (!l) return; S.marcas = { ...S.marcas, [o.table]: null }; // hasta que la base lo confirme, esta tabla se vuelve a leer
  const i = l.findIndex(r => same(o.table, r, o.match || o.row));
  if (o.op === 'insert' && i < 0) l.push({ ...o.row, _local: true });
  if (o.op === 'update' && i >= 0) l[i] = { ...l[i], ...o.patch, _local: true, ...(o.version && { version: o.version + 1 }) }; // así un segundo cambio seguido no choca con el primero
  if (o.op === 'delete' && i >= 0) l.splice(i, 1);
}
/** Anota el cambio en el teléfono. */
async function note(o) {
  const rec = { ...o, uid: auth.user.id, at: new Date().toISOString() }; delete rec.blob;
  // La foto y su registro se guardan juntos: una sincronización en curso no puede borrar una foto que todavía no figura en la cola.
  const n = await new Promise((ok, no) => { open().then(d => { const t = d.transaction(['blobs', 'outbox'], 'readwrite'); if (o.blob) t.objectStore('blobs').put(o.blob, k(o.path)); const r = t.objectStore('outbox').add(rec); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }).catch(no); });
  apply(rec); await kv.set('snap', S); return n;
}
/** Registra el cambio y espera a que la base lo reciba. Devuelve false si quedó en el teléfono por falta de conexión y
 *  'conflicto' si otra persona lo cambió antes. Si la base lo rechaza, lo saca de la cola y avisa el motivo. */
export async function change(o) {
  const n = await note(o);
  try { await sync(); } catch (e) { if (e instanceof Offline || (e instanceof ApiError && (e.status === 429 || e.status >= 500))) return false; throw e; }
  const mine = (await queued()).find(x => x.n === n); if (!mine?.error) return true;
  if (mine.error === 'conflicto') return 'conflicto';
  await discard(n); await sync().catch(() => {}); throw new Error(mine.error);
}
/** Registra el cambio y sigue: la base se entera en segundo plano. Para los botones que tienen que responder al instante. */
export async function quick(o, settled = () => {}, failed = () => {}) {
  const n = await note(o), before = shape();
  sync().then(async () => { if (shape() !== before) settled(); if ((await queued()).some(x => x.n === n && x.error)) failed(); }, () => {});
}
const MINOR = ['at', 'marcas', '_local', 'version', 'updated_at', 'created_at'];
/** Resumen de lo cargado, para saber si algo cambió. Con `all` cuenta también lo que no altera el contenido. */
export const shape = (all, s = S) => JSON.stringify(s, (key, v) => (all ? key === 'at' || key === 'marcas' : MINOR.includes(key)) ? undefined : v);
/** Se cortó la conexión justo después de guardar: la base ya tiene el cambio y no es un conflicto. */
const flat = v => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().filter(x => v[x] != null).map(x => [x, flat(v[x])])) : Array.isArray(v) ? v.map(flat) : v ?? null;
const equal = (a, b) => JSON.stringify(flat(a)) === JSON.stringify(flat(b)) || (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d\d-\d\dT/.test(a) && +new Date(a) === +new Date(b));
async function arrived(o) {
  if (!o.version || !o.match.id) return false;
  const [r] = await db.list(o.table, `select=*&id=eq.${encodeURIComponent(o.match.id)}`); return !!r && r.version === o.version + 1 && Object.keys(o.patch).every(x => equal(o.patch[x], r[x]));
}
let flushing = null;
export const flush = () => flushing ||= run().finally(() => { flushing = null; });
async function run() {
  for (const o of await queued()) {
    if (o.error) continue; // espera una decisión de la persona
    try {
      if (o.path) {
        const b = await tx('blobs', 'readonly', s => s.get(k(o.path)));
        if (b) await files.put(o.path, b); else { await tx('outbox', 'readwrite', s => s.put({ ...o, error: 'El teléfono borró esta foto antes de enviarla.' })); continue; } // no frena lo demás
      }
      if (o.op === 'insert') await db.insert(o.table, o.row);
      if (o.op === 'delete') await db.remove(o.table, o.match);
      if (o.op === 'update') {
        const r = await db.update(o.table, o.version ? { ...o.match, version: o.version } : o.match, o.patch);
        if (!r?.length && o.table !== 'valija' && !await arrived(o)) { // lo que otro ya quitó de la valija no es un conflicto
          await tx('outbox', 'readwrite', s => s.put({ ...o, error: 'conflicto' })); continue; }
      }
      await tx('outbox', 'readwrite', s => s.delete(o.n));
    } catch (e) {
      if (!(e instanceof ApiError) || e.status === 401 || e.status === 429 || e.status >= 500) throw e;
      await tx('outbox', 'readwrite', s => s.put({ ...o, error: e.message }));
    }
  }
}
export const discard = n => tx('outbox', 'readwrite', s => s.delete(n));
/** Reaplica un cambio en conflicto sobre la versión actual, después de que la persona lo decidió. */
export async function retry(n) {
  const o = (await queued()).find(x => x.n === n); if (!o) return; delete o.error;
  if (o.op === 'update' && o.version) { const r = await db.list(o.table, `select=version&id=eq.${encodeURIComponent(o.match.id)}`); if (r[0]) o.version = r[0].version; }
  await tx('outbox', 'readwrite', s => s.put(o)); await sync();
}
