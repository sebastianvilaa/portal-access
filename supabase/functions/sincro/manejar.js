// Lee el documento maestro de Dropbox, lo compara con la app y guarda lo que no coincide. Nunca escribe en el maestro.
// La llama pg_cron con un secreto que solo conoce la base, o quien administra desde Laboratorio.
import { comparar } from './comparar.js';
const cors = { 'Access-Control-Allow-Origin': 'https://sebastianvilaa.github.io', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST' };
class Fallo extends Error {}

export async function handle(req, { url, service, anon, fetch: go = fetch, espera = 1500 }) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: cors });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const rpc = async (f, body = {}, own) => {
    const r = await go(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: { apikey: own ? anon : service, Authorization: own ?? `Bearer ${service}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Fallo(`La base no respondió (${f}, ${r.status}).`); const t = await r.text(); return t ? JSON.parse(t) : null;
  };
  let abierto = false;
  try {
    const cron = req.headers.get('x-cron-secret');
    if (cron ? await rpc('flight_secret', { p_secret: cron }) !== true : await rpc('am_admin', {}, req.headers.get('authorization') ?? '').catch(() => false) !== true) return reply({ error: 'No autorizado.' }, 403);
    const a = await rpc('sincro_abrir'); if (!a) return reply({ ocupado: true }); abierto = true;
    const { md, rev } = await maestro(go, a, espera), r = comparar(md, a.app, a.base, a.descartadas);
    return reply(await rpc('sincro_cerrar', { p_datos: { ...r, rev } }));
  } catch (e) {
    const error = e instanceof Fallo || /^No reconozco/.test(e.message) ? e.message : 'Algo falló al comparar.'; if (error === 'Algo falló al comparar.') console.error(e);
    if (abierto) await rpc('sincro_cerrar', { p_datos: { error } }).catch(() => {}); return reply({ error });
  }
}
/** Baja el texto completo. Un corte pasajero se reintenta una vez; si no, queda anotado y se vuelve a probar en la próxima. */
async function maestro(go, { clave, file_id }, espera) {
  if (!clave?.refresh_token) throw new Fallo('Dropbox no está conectado.');
  const pedir = async (u, o) => { let r; for (let i = 0; i < 2; i++) { r = await go(u, o).catch(() => null); if (r && r.status < 500 && r.status !== 429) return r; if (!i) await new Promise(s => setTimeout(s, espera)); } throw new Fallo('Dropbox no respondió.'); };
  const t = await pedir('https://api.dropbox.com/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: clave.refresh_token, client_id: clave.app_key }).toString() }).then(r => r.ok ? r.json() : null);
  if (!t?.access_token) throw new Fallo('Dropbox ya no acepta la conexión. Hay que volver a conectarlo desde Respaldo.');
  const r = await pedir('https://content.dropboxapi.com/2/files/export', { method: 'POST', headers: { Authorization: `Bearer ${t.access_token}`, 'Dropbox-API-Arg': JSON.stringify({ path: file_id, export_format: 'markdown' }) } });
  if (!r.ok) throw new Fallo(/not_found/.test(await r.text()) ? 'No encuentro el documento maestro en la carpeta que la app puede leer.' : `Dropbox no entregó el documento maestro (${r.status}).`);
  const md = await r.text(); let rev = null; try { rev = JSON.parse(r.headers.get('dropbox-api-result') ?? '{}').file_metadata?.rev ?? null; } catch { /* sin revisión, igual se compara */ }
  return { md, rev };
}
