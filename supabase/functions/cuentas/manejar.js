// Alta de cuentas y cambio de clave, solo para quien administra. La base decide si quien llama puede hacerlo; esta función no guarda nada por su lado.
// La cuenta nace confirmada, así que no sale ningún correo, y sin acceso: verla o no depende de que la habiliten después.
const ORIGIN = 'https://sebastianvilaa.github.io';
const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST' };
const str = (v, max = 200) => typeof v === 'string' ? v.trim().slice(0, max) : '';
/** Devuelve el problema que ve la persona, o null. */
export function problem(d) {
  const key = typeof d.clave === 'string' ? d.clave : '';
  if (key.length < 8) return 'La clave necesita al menos 8 caracteres.';
  if (new TextEncoder().encode(key).length > 72) return 'La clave es demasiado larga.';
  if (d.accion === 'clave') return /^[0-9a-f-]{36}$/.test(str(d.persona)) ? null : 'Falta la persona.';
  if (d.accion !== 'crear') return 'Pedido no admitido.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(d.correo))) return 'Revisá el correo.';
  if (!str(d.nombre)) return 'Falta el nombre.';
  if (!/^.{1,3}$/u.test(str(d.iniciales))) return 'Las iniciales llevan entre 1 y 3 letras.';
  if (!['family', 'budget'].includes(d.permiso)) return 'Permiso no admitido.';
  if (d.desde && !/^\d{4}-\d\d-\d\d$/.test(d.desde)) return 'Revisá la fecha.';
  return null;
}
export async function handle(req, { url, service, anon }) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: cors });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const token = req.headers.get('authorization') ?? '', call = (path, { method = 'POST', body, own = false } = {}) => fetch(url + path, { method, headers: { apikey: own ? anon : service, Authorization: own ? token : `Bearer ${service}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  try {
    const who = await call('/rest/v1/rpc/am_admin', { body: {}, own: true }); if (!who.ok || await who.json() !== true) return reply({ error: 'No autorizado.' }, 403);
    const d = await req.json().catch(() => ({})) ?? {}, bad = problem(d); if (bad) return reply({ error: bad });
    if (d.accion === 'clave') {
      // Se consulta con los permisos de quien llama. La clave de quien administra no se cambia desde acá.
      const [m] = await (await call(`/rest/v1/members?select=user_id,role&user_id=eq.${str(d.persona)}`, { method: 'GET', own: true })).json(); if (!m || m.role === 'admin') return reply({ error: 'Esa clave no se cambia desde acá.' });
      const r = await call(`/auth/v1/admin/users/${m.user_id}`, { method: 'PUT', body: { password: d.clave } }); return r.ok ? reply({ ok: true }) : reply({ error: (await r.json().catch(() => ({}))).error_code === 'weak_password' ? 'Esa clave es muy débil. Probá otra.' : 'No se pudo cambiar la clave.' });
    }
    const made = await call('/auth/v1/admin/users', { body: { email: str(d.correo).toLowerCase(), password: d.clave, email_confirm: true } }), user = await made.json().catch(() => ({}));
    if (!made.ok) return reply({ error: user.error_code === 'email_exists' ? 'Ya existe una cuenta con ese correo. Usá “Vincular una cuenta que ya existe”.' : user.error_code === 'weak_password' ? 'Esa clave es muy débil. Probá otra.' : 'No se pudo crear la cuenta.' });
    const link = await call('/rest/v1/rpc/link_member', { own: true, body: { p_email: user.email, p_name: str(d.nombre), p_initials: str(d.iniciales), p_role: d.permiso, p_from: d.desde || null } }).catch(() => null);
    if (!link?.ok) { await call(`/auth/v1/admin/users/${user.id}`, { method: 'DELETE' }); return reply({ error: 'No se pudo completar el alta. No quedó ninguna cuenta creada.' }); } // solo la que se acaba de crear
    return reply({ ok: true, persona: await link.json() });
  } catch { return reply({ error: 'El servicio no responde. Probá de nuevo.' }, 502); }
}
