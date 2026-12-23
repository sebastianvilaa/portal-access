// Carga de contenido con una clave propia, que se genera y revoca en Laboratorio. Los permisos los aplica la base.
const url = Deno.env.get('SUPABASE_URL')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const head = { apikey: service, Authorization: `Bearer ${service}` };
const rpc = async (f: string, body: unknown) => {
  const r = await fetch(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: { ...head, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const b = await r.json().catch(() => null);
  return r.ok ? b : { ok: false, error: b?.message ?? `Error ${r.status}` };
};
const answer = (b: { ok?: boolean; error?: string }) => Response.json(b, { status: b?.ok ? 200 : b?.error === 'clave' ? 401 : 422 });
const no = (error: string) => answer({ ok: false, error });
const TYPES: Record<string, [string, number[]]> = { 'application/pdf': ['pdf', [0x25, 0x50, 0x44, 0x46]], 'image/jpeg': ['jpg', [0xff, 0xd8, 0xff]], 'image/png': ['png', [0x89, 0x50, 0x4e, 0x47]] };
const MAX = 15 * 1024 * 1024;

/** El archivo llega como referencia de ChatGPT o en base64. Solo se descarga desde el almacenamiento de OpenAI. */
async function bytes(b: Record<string, any>) {
  const ref = b.openaiFileIdRefs?.[0];
  if (ref?.download_link) {
    const u = new URL(ref.download_link);
    if (u.protocol !== 'https:' || !u.hostname.endsWith('.oaiusercontent.com')) throw new Error('Origen de archivo no admitido');
    const r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error('No se pudo descargar el archivo');
    if (+(r.headers.get('content-length') ?? 0) > MAX) throw new Error('El archivo supera 15 MB');
    return new Uint8Array(await r.arrayBuffer());
  }
  if (typeof b.archivo_base64 === 'string') return Uint8Array.from(atob(b.archivo_base64), c => c.charCodeAt(0));
  throw new Error('Falta el archivo');
}
async function upload(key: string, b: Record<string, any>) {
  if (typeof b.datos !== 'object' || !b.datos) return no('Faltan los datos del documento');
  const data = await bytes(b); if (!data.length || data.length > MAX) return no('El archivo está vacío o supera 15 MB');
  const type = Object.entries(TYPES).find(([, [, m]]) => m.every((x, i) => data[i] === x)); if (!type) return no('Solo se admiten PDF, JPG y PNG');
  const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(x => x.toString(16).padStart(2, '0')).join('');
  if (b.sha256 && b.sha256.toLowerCase() !== sha256) return no('La huella no coincide: el archivo llegó incompleto');
  const first = await rpc('content_document', { p_key: key, p_doc: { id: b.id ?? null, sha256 } });
  if (first?.accion !== 'subir') return answer({ ...first, ...(first?.ok ? { sha256 } : {}) });
  const path = `docs/${crypto.randomUUID()}.${type[1][0]}`;
  const r = await fetch(`${url}/storage/v1/object/trip/${path}`, { method: 'POST', headers: { ...head, 'Content-Type': type[0], 'x-upsert': 'false' }, body: data });
  if (!r.ok) return no('No se pudo guardar el archivo');
  const doc = await rpc('content_document', { p_key: key, p_doc: { id: first.id, sha256, path, mime: type[0], size: data.length, datos: b.datos, sin_importes_verificado: b.sin_importes_verificado === true } });
  // Si la ficha no se guardó, el archivo recién subido no queda suelto.
  if (!doc?.ok) await fetch(`${url}/storage/v1/object/trip/${path}`, { method: 'DELETE', headers: head });
  return answer(doc?.ok ? { ...doc, sha256 } : doc);
}
Deno.serve(async (req) => {
  const key = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''; if (!/^viaje_[0-9a-f]{64}$/.test(key)) return answer({ ok: false, error: 'clave' });
  try {
    if (req.method === 'GET') {
      const t = new URL(req.url).searchParams.get('tabla'), r = await rpc('content_call', { p_key: key, p_action: 'leer' });
      if (!r.ok || !t) return answer(r);
      return t in r.contenido ? answer({ ok: true, [t]: r.contenido[t] ?? [] } as { ok: boolean }) : no('Tabla no admitida');
    }
    if (req.method !== 'POST') return no('Método no admitido');
    const b = await req.json();
    if (b.accion === 'archivo') return await upload(key, b);
    if (b.accion === 'conciliar') return answer(await rpc('content_reconcile', { p_key: key, p_ids: b.cambios ?? [] }));
    if (['simular', 'aplicar', 'validar'].includes(b.accion)) return answer(await rpc('content_call', { p_key: key, p_action: b.accion, p_ops: b.operaciones ?? null }));
    return no('Acción desconocida');
  } catch (e) { return no((e as Error).message); }
});
