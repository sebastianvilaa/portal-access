// Consulta el estado de los vuelos que la base indica. La invoca pg_cron con un secreto que solo conoce la base,
// o el administrador desde Laboratorio para probar el servicio. La clave del proveedor vive solo en los secretos de Supabase.
import { parse, SOURCE, url as provider } from './aviationstack.js';
const url = Deno.env.get('SUPABASE_URL')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!;
const cors = { 'Access-Control-Allow-Origin': 'https://sebastianvilaa.github.io', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST' };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const rpc = async (f: string, body: unknown, token = `Bearer ${service}`, apikey = service) => {
  const r = await fetch(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: { apikey, Authorization: token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${f}: ${r.status}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
/** Los errores se informan por código: la dirección lleva la clave y no debe aparecer en ningún registro. */
const ask = async (key: string, code?: string) => {
  const r = await fetch(provider(key, code), { signal: AbortSignal.timeout(20000) }).catch(() => null);
  if (!r) return { error: 'sin respuesta' };
  const b = await r.json().catch(() => null);
  return r.ok && Array.isArray(b?.data) ? b : { error: b?.error?.code ?? r.status };
};
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const key = Deno.env.get('AVIATIONSTACK_KEY'), secret = req.headers.get('x-cron-secret');
  if (!key) return reply({ error: 'Falta la clave del servicio' }, secret ? 503 : 200);
  if (!secret) {
    const ok = await rpc('flight_test', {}, req.headers.get('authorization') ?? '', anon).catch(() => null);
    if (ok === null) return reply({ error: 'No autorizado' }, 401);
    if (!ok) return reply({ error: 'Se alcanzó el tope de consultas' });
    const b = await ask(key); if (b.error) return reply({ error: `El servicio respondió: ${b.error}` });
    await rpc('flight_ready', {}); return reply({ ok: true });
  }
  // Prueba manual desde la base, con el mismo secreto: muestra qué entiende la app de un vuelo cualquiera. No guarda nada.
  const test = await req.json().catch(() => ({}));
  if (test.probar) {
    let ok; try { ok = await rpc('flight_probe', { p_secret: secret }); } catch { return reply({ error: 'No autorizado' }, 401); }
    if (!ok) return reply({ error: 'Se alcanzó el tope de consultas' });
    const b = await ask(key, test.probar.code); if (b.error) return reply({ error: b.error });
    await rpc('flight_ready', {}); return reply({ filas: b.data.length, crudo: b.data.slice(0, 2), leido: test.probar.code ? parse(b, test.probar) : null });
  }
  let due; try { due = await rpc('flight_claim', { p_secret: secret }); } catch { return reply({ error: 'No autorizado' }, 401); }
  const out = [];
  for (const f of due ?? []) {
    const b = await ask(key, f.code), data = b.error ? null : parse(b, f);
    if (data) await rpc('flight_save', { p_secret: secret, p_event: f.event_id, p_data: data, p_source: SOURCE });
    out.push(b.error ? `error ${b.error}` : data ? 'guardado' : 'sin datos de ese día');
  }
  return reply({ consultas: out });
});
