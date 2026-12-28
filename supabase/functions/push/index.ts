// La invoca pg_cron cada cinco minutos, y la base en el momento cuando alguien busca al grupo, con un secreto que solo conoce la base.
import webpush from 'npm:web-push@3.6.7';
const url = Deno.env.get('SUPABASE_URL')!, key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const rpc = async (f: string, body: unknown) => {
  const r = await fetch(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${f}: ${r.status}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
Deno.serve(async (req) => {
  const secret = req.headers.get('x-cron-secret') ?? '';
  let vapid = secret ? await rpc('push_setup', { p_secret: secret }) : null;
  if (!vapid) return new Response('No autorizado', { status: 401 });
  if (!vapid.publicKey) vapid = await rpc('push_setup', { p_secret: secret, p_vapid: webpush.generateVAPIDKeys() });
  webpush.setVapidDetails('https://sebastianvilaa.github.io/portal-access/', vapid.publicKey, vapid.privateKey);
  let sent = 0, failed = 0;
  const group = (await rpc('push_claim_group', {}) ?? []).map((d: Record<string, string>) => ({ ...d, now: true }));
  const events = (await rpc('push_claim_event', {}) ?? []).map((d: Record<string, string>) => ({ ...d, now: true }));
  for (const d of [...group, ...events, ...await rpc('push_claim', {}) ?? []]) {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify({ title: d.title, body: d.body, url: d.url, tag: d.tag ?? d.reminder }), d.now ? { TTL: d.ttl ?? 1200, urgency: 'high' } : { TTL: 3600 });
      sent++;
    } catch (e) {
      failed++;
      if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) await rpc('push_drop', { p_endpoint: d.endpoint });
    }
  }
  return Response.json({ sent, failed });
});
