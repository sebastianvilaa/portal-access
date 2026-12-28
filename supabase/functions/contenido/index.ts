// Trae a la app un archivo que la base ya autorizó, desde un enlace temporal. La invoca solo la base, con su secreto.
import { revisar } from './pase.js';
const url = Deno.env.get('SUPABASE_URL')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, head = { apikey: service, Authorization: `Bearer ${service}` };
const rpc = async (f: string, body: unknown) => {
  const r = await fetch(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: { ...head, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${f}: ${r.status}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
const TYPES: [string, string, number[]][] = [['application/pdf', 'pdf', [0x25, 0x50, 0x44, 0x46]], ['image/jpeg', 'jpg', [0xff, 0xd8, 0xff]], ['image/png', 'png', [0x89, 0x50, 0x4e, 0x47]], ['audio/mpeg', 'mp3', [0x49, 0x44, 0x33]], ['application/vnd.apple.pkpass', 'pkpass', [0x50, 0x4b, 0x03, 0x04]]];
const HOSTS = /^([a-z0-9-]+\.dl\.dropboxusercontent\.com|upload\.wikimedia\.org)$/, MAX = 15 * 1024 * 1024, PHOTO = 1.5 * 1024 * 1024;
Deno.serve(async (req) => {
  const secret = req.headers.get('x-cron-secret') ?? '', { id } = await req.json().catch(() => ({}));
  let job; try { job = secret && id ? await rpc('file_claim', { p_secret: secret, p_id: id }) : null; } catch { job = null; }
  if (!job) return new Response('No autorizado', { status: 401 });
  const done = (p_sha: string | null, more = {}) => rpc('file_done', { p_secret: secret, p_id: id, p_sha, ...more });
  let path = '';
  try {
    const u = new URL(job.url); if (u.protocol !== 'https:' || !HOSTS.test(u.hostname)) throw new Error('Origen no admitido');
    const r = await fetch(u, { redirect: 'error', headers: { 'User-Agent': 'content-loader/1.0' }, signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error(`El enlace respondió ${r.status}`);
    if (+(r.headers.get('content-length') ?? 0) > MAX) throw new Error('El archivo supera 15 MB');
    const data = new Uint8Array(await r.arrayBuffer()), type = TYPES.find(([, , m]) => m.every((x, i) => data[i] === x));
    const music = type?.[1] === 'mp3', solo = job.kind === 'foto' && job.data.scope === 'solo', pase = type?.[1] === 'pkpass';
    if (job.data.pase && !pase) throw new Error('Tiene que ser el archivo .pkpass original');
    if (!type || (pase && !job.data.pase) || (music && !solo) || (job.kind === 'foto' && type[1] === 'pdf')) throw new Error(job.kind === 'foto' ? 'Tiene que ser JPG o PNG. El audio, MP3 y solo privado' : 'Solo se admiten PDF, JPG y PNG');
    if (data.length > MAX) throw new Error('El archivo supera 15 MB');
    if (job.kind === 'foto' && !music && data.length > PHOTO) throw new Error('La foto supera 1,5 MB: reducila a unos 1600 píxeles de lado');
    const extra = pase ? await revisar(data) : {};
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(x => x.toString(16).padStart(2, '0')).join('');
    if (!(await done(sha))?.seguir) return new Response('Listo');
    const to = job.kind === 'foto' ? `media/${job.data.scope}/${job.data.nombre}.${type[1]}` : `docs/${crypto.randomUUID()}.${type[1]}`;
    const s = await fetch(`${url}/storage/v1/object/trip/${to}`, { method: 'POST', headers: { ...head, 'Content-Type': type[0], 'x-upsert': 'false' }, body: data });
    if (!s.ok) throw new Error(s.status === 409 || s.status === 400 ? 'Ya existe un archivo con ese nombre' : `No se pudo guardar: ${s.status}`);
    path = to;
    const saved = await done(sha, { p_file: { path, mime: type[0], size: data.length, ...extra } });
    // Si la ficha se rechazó, el archivo recién subido no queda suelto.
    if (saved?.ok === false) await fetch(`${url}/storage/v1/object/trip/${path}`, { method: 'DELETE', headers: head });
  } catch (e) { await done(null, { p_error: (e as Error).message }).catch(() => {}); }
  return new Response('Listo');
});
