// Manda el resumen del día siguiente. La llama pg_cron cada cinco minutos durante el viaje, o quien administra para probarlo en su propio teléfono.
// El texto sale de js/resumen.js, el mismo que usa la app. Al servicio del clima solo le llega la ubicación aproximada de la ciudad.
import * as R from '../../../js/resumen.js';
const cors = { 'Access-Control-Allow-Origin': 'https://sebastianvilaa.github.io', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST' };
const PACIENCIA = 9 * 6e4; // si el clima no responde, se insiste en la corrida siguiente; después, el resumen sale igual

export async function handle(req, { url, service, anon, push, fetch: go = fetch, now = () => new Date(), luego = p => p, pausa = 1e4 }) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: cors });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const rpc = async (f, body = {}, own) => {
    const r = await go(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: { apikey: own ? anon : service, Authorization: own ?? `Bearer ${service}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${f}: ${r.status}`); const t = await r.text(); return t ? JSON.parse(t) : null;
  };
  const cache = new Map();
  const clima = l => { const k = R.pronosticoUrl(l); if (!cache.has(k)) cache.set(k, go(k, { signal: AbortSignal.timeout(6000) }).then(r => r.ok ? r.json() : null).catch(() => null)); return cache.get(k).then(j => j && R.leer(j, l)); };
  /** Devuelve a cuántos teléfonos llegó. Los que ya no existen se dan de baja. Un teléfono apagado no lo recibe de madrugada, cuando «mañana» ya es hoy. */
  const mandar = async (telefonos, aviso) => {
    let n = 0;
    for (const t of telefonos) try { await push.sendNotification(t, JSON.stringify(aviso), { TTL: 2 * 3600, urgency: 'high' }); n++; }
    catch (e) { console.error(`aviso: ${e.statusCode ?? e.message} ${new URL(t.endpoint).host}`); if ([404, 410].includes(e.statusCode)) await rpc('push_drop', { p_endpoint: t.endpoint }); }
    return n;
  };
  try {
    const cron = req.headers.get('x-cron-secret'), d = await req.json().catch(() => ({})) ?? {};
    if (cron) {
      const a = await rpc('resumen_abrir', { p_secret: cron }); if (!a) return reply({ error: 'No autorizado.' }, 403);
      if (d.revisar) return reply(await revisar(a, clima, d.revisar));
      if (!a.vapid?.publicKey) return reply({ enviados: 0 }); push.setVapidDetails('https://sebastianvilaa.github.io/portal-access/', a.vapid.publicKey, a.vapid.privateKey);
      const out = { enviados: 0, esperando: 0, fallidos: 0 };
      for (const p of a.personas) try {
        const data = p.todo ? a.todo : a.familia, mio = R.mio(data, p.nombre), x = R.toca(mio, now(), a.home || undefined); if (!x || p.enviados.includes(x.day)) continue;
        const l = R.lugares(mio, x.day), c = (await Promise.all(l.map(clima))).filter(Boolean); if (c.length < l.length && now() - x.at < PACIENCIA) { out.esperando++; continue; }
        const r = R.resumen(data, x.day, { nombre: p.nombre, clima: c }); if (!r || !await rpc('resumen_tomar', { p_persona: p.id, p_dia: x.day })) continue;
        if (await mandar(p.telefonos, { title: r.titulo, body: r.texto, url: `./#/resumen/${x.day}`, tag: `resumen-${x.day}` })) out.enviados++;
        else { out.fallidos++; await rpc('resumen_tomar', { p_persona: p.id, p_dia: x.day, p_soltar: true }); }
      } catch (e) { out.fallidos++; console.error(e.message); } // el problema de una persona no deja sin aviso a las demás
      return reply(out);
    }
    // Aviso de prueba: solo a los teléfonos de quien lo pide, y solo si administra.
    const token = req.headers.get('authorization') ?? ''; if (await rpc('am_admin', {}, token).catch(() => false) !== true) return reply({ error: 'No autorizado.' }, 403);
    const yo = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub, a = await rpc('resumen_abrir', { p_persona: yo }), p = a?.personas[0];
    if (!p || !a.vapid?.publicKey) return reply({ error: 'Tu cuenta no tiene ningún teléfono con notificaciones activadas. Se activan en Más › Avisos.' });
    const familia = d.vista === 'familia', data = familia ? a.familia : a.todo, nombre = familia ? '' : p.nombre, tipo = R.EJEMPLOS[d.clima] ? d.clima : 'sol';
    const r = R.resumen(data, String(d.dia), { nombre, clima: R.lugares(R.mio(data, nombre), String(d.dia)).map(l => R.ejemplo(tipo, l)).filter(Boolean) }); if (!r) return reply({ error: 'Ese día no es del viaje.' });
    push.setVapidDetails('https://sebastianvilaa.github.io/portal-access/', a.vapid.publicKey, a.vapid.privateKey);
    // Sale unos segundos después, para dar tiempo a bloquear el teléfono. Cada prueba lleva su etiqueta: iOS no vuelve a sonar cuando una reemplaza a otra.
    const id = Number(d.id) || now().getTime(), aviso = { title: `Ensayo · ${r.titulo}`, body: `${r.texto} (Clima de ejemplo)`, url: `./#/resumen/${r.day}?ensayo=${tipo}${familia ? '&vista=familia' : ''}`, tag: `ensayo-${id}`, prueba: id };
    luego(new Promise(f => setTimeout(f, pausa)).then(() => mandar(p.telefonos, aviso)).then(n => console.log(`ensayo: ${n} de ${p.telefonos.length}`)).catch(e => console.error(e.message)));
    return reply({ ok: true, telefonos: p.telefonos.length });
  } catch (e) { console.error(e.message); return reply({ error: 'El servicio no responde. Probá de nuevo.' }, 502); }
}
/** Control interno: qué diría cada día y a qué hora, sin mandar nada. Con una fecha cercana, prueba también el servicio del clima. */
async function revisar(a, clima, dia) {
  const uno = (data, nombre) => { const m = R.mio(data, nombre); return R.dias(m).map(day => { const r = R.resumen(data, day, { nombre }); return [day, R.cuando(m, day, a.home || undefined).toISOString().slice(0, 16), r.titulo, r.texto]; }); };
  const c = a.familia.cities[0], l = { ...c, day: String(dia), desde: 7, hasta: 23 };
  return { familia: uno(a.familia, ''), todo: a.personas.filter(p => p.todo).map(p => uno(a.todo, p.nombre)), clima: await clima(l) };
}
