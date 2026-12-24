// deno-lint-ignore-file no-explicit-any
// Estado de los trenes que la base indica. Solo la invoca la base, con su secreto. Las claves de cada red viven en los secretos de Supabase.
import { REDES } from './redes.js';
const url = Deno.env.get('SUPABASE_URL')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const reply = (body: unknown, status = 200) => Response.json(body, { status });
const rpc = async (f: string, body: unknown) => {
  const r = await fetch(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${f}: ${r.status}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
const keyOf = (red: string) => Deno.env.get(`RAIL_${red.toUpperCase()}_KEY`);
/** Los errores van sin dirección ni encabezados, que pueden llevar la clave. */
async function ask(t: any) {
  const net = (REDES as any)[t.red], key = keyOf(t.red); if (!net || (!key && !net.libre)) return { error: 'sin clave' };
  const { url: to, ...opt } = net.pedir(t, key, new Date(), Deno.env.get(`RAIL_${t.red.toUpperCase()}_URL`));
  const r = await fetch(to, { ...opt, signal: AbortSignal.timeout(20000) }).catch(() => null); if (!r) return { error: 'sin respuesta' };
  const body = await r.text(); if (!r.ok) return { error: `código ${r.status}`, body };
  try { return { data: net.leer(body, t), body }; } catch { return { error: 'respuesta inesperada', body }; }
}
Deno.serve(async (req) => {
  const secret = req.headers.get('x-cron-secret') ?? '', test = await req.json().catch(() => ({}));
  try {
    if (test.probar) { // muestra qué entiende la app de un tren cualquiera. No guarda nada.
      if (!await rpc('rail_probe', { p_secret: secret, p_red: test.probar.red })) return reply({ error: 'Se alcanzó el tope de consultas' });
      const r = await ask(test.probar); if (r.data) await rpc('rail_ready', { p_red: test.probar.red });
      return reply({ error: r.error, leido: r.data, crudo: r.body?.slice(0, 30000) });
    }
    const have = Object.keys(REDES).filter((k) => keyOf(k) || (REDES as any)[k].libre), out = [];
    for (const t of (await rpc('rail_claim', { p_secret: secret, p_redes: have })) ?? []) {
      const r = await ask(t); if (r.data) await rpc('rail_save', { p_secret: secret, p_event: t.event_id, p_data: r.data, p_source: (REDES as any)[t.red].source });
      out.push(r.error ?? (r.data ? 'guardado' : 'sin datos de ese tren'));
    }
    return reply({ consultas: out });
  } catch { return reply({ error: 'No autorizado' }, 401); }
});
