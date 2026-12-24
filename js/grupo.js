import { html, icon, raw, toast } from './ui.js';
import { db, auth, Offline } from './api.js';
import { S, me } from './store.js';
// Encontrarse: cada persona manda su ubicación del momento, solo cuando toca el botón. No hay seguimiento ni historial.
// Nada de esto se guarda en el teléfono: se pide a la base cada vez y vence solo.
let list = [], read = 0, whose = null;
const EVERY = 8e3;
const mine = () => list.find(p => p.user_id === auth.user?.id) || {};
const name = p => S.members.find(m => m.user_id === p.user_id)?.display_name || 'Alguien';
const live = iso => iso && new Date(iso) > new Date();
const shared = p => live(p.shared_until);
export const ago = (iso, now = Date.now()) => { const m = Math.max(0, Math.round((now - new Date(iso)) / 6e4)); return m < 1 ? 'recién' : m < 60 ? `hace ${m} min` : 'hace una hora'; };
const others = () => list.filter(p => p.user_id !== auth.user?.id);
/** Quién busca al grupo y todavía no recibió una respuesta de esta persona. */
export const seekers = () => whose === auth.user?.id ? others().filter(p => live(p.seeking_until) && !(shared(mine()) && mine().shared_at >= p.seeking_at)) : [];
const take = l => { list = l || []; read = Date.now(); whose = auth.user?.id; };
/** Devuelve true si algo cambió. Con `force` no espera el intervalo. */
export async function load(force = false) {
  if (whose !== auth.user?.id) { list = []; read = 0; } if (!force && Date.now() - read < EVERY) return false;
  const before = JSON.stringify(list); read = Date.now(); take(await db.rpc('meet_state', {})); return JSON.stringify(list) !== before;
}
const position = () => new Promise((ok, no) => {
  if (!navigator.geolocation) return no(new Error('Este teléfono no informa la ubicación.'));
  navigator.geolocation.getCurrentPosition(p => ok(p.coords), e => no(new Error(e.code === 1 ? 'La ubicación está bloqueada para esta app. Activala en los ajustes del teléfono y probá de nuevo.' : 'No se pudo obtener la ubicación. Probá cerca de una ventana o al aire libre.')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
});
export async function share() { if (!navigator.onLine) throw new Offline(); toast('Buscando tu ubicación…', { label: 'Cerrar', run() {}, ms: 20000 }); const c = await position(); take(await db.rpc('meet_share', { p_lat: c.latitude, p_lng: c.longitude, p_accuracy: Math.round(c.accuracy || 0) })); toast('Listo: el grupo ya puede ver dónde estás.'); }
export async function seek() { take(await db.rpc('meet_seek', {})); toast('Aviso enviado. Las respuestas van a aparecer acá.'); }
export async function stop(what) { take(await db.rpc('meet_stop', { p_what: what })); toast(what === 'ubicacion' ? 'Tu ubicación se borró.' : 'Búsqueda terminada.'); }
export const spots = () => list.filter(shared).map(p => ({ id: p.user_id + p.shared_at, name: p.user_id === auth.user?.id ? 'Vos' : name(p), lat: p.lat, lng: p.lng, to: `${p.lat},${p.lng}`, solo: true }));

/** Aviso en Inicio, para quien no tiene notificaciones o no las vio. */
export const banner = () => { const l = seekers(); return l.length ? html`<a class="sos seek" href="#/grupo">${icon('pin')}<span><b>${l.map(name).join(' y ')} ${l.length > 1 ? 'los están' : 'los está'} buscando</b><small>Tocá para avisar dónde estás</small></span>${icon('next')}</a>` : ''; };
// La dirección la abre Google Maps recién al tocarla.
const line = (p, since) => {
  const here = shared(p), far = p.accuracy > 150 ? ` · aproximada, a unos ${Math.round(p.accuracy / 50) * 50} m` : '', answered = here && (!since || p.shared_at >= since), who = html`${p.face}<span><b>${name(p)}</b><small${raw(answered ? ' class="lime"' : '')}>`;
  return here ? html`<a class="line" href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}" target="_blank" rel="noopener">${who}${since && !answered ? 'No respondió. Su última ubicación es de ' : 'Estaba acá '}${ago(p.shared_at)}${far}</small></span><em class="go">${icon('nav')}<span>Ir</span></em></a>`
    : html`<div class="line">${who}${since ? 'Todavía no respondió' : 'No compartió dónde está'}${p.push || !since ? '' : html`. <span class="hot">No tiene las notificaciones activadas</span>`}</small></span></div>`;
};
export function view(head, face) {
  const I = mine(), looking = live(I.seeking_until), l = others().map(p => ({ ...p, face: face(S.members.find(m => m.user_id === p.user_id)) })), s = seekers(), on = spots();
  return html`${head}<div class="pad">${s.length ? html`<section class="alert" role="status"><strong>${s.map(name).join(' y ')} ${s.length > 1 ? 'los están' : 'los está'} buscando</strong><p>Avisá dónde estás con el botón de abajo.</p></section>` : ''}
  <button class="btn wide" data-act="meet-share">${icon('pin')} ${shared(I) ? 'Actualizar dónde estoy' : 'Compartir dónde estoy'}</button>
  ${shared(I) ? html`<p class="dim">Compartiste tu ubicación ${ago(I.shared_at)}. Se borra sola una hora después. <button class="link" data-act="meet-stop" data-v="ubicacion">Dejar de compartir</button></p>` : html`<p class="dim">Manda tu ubicación de este momento y avisa al grupo. Se borra sola en una hora. Nadie te sigue.</p>`}
  ${looking ? html`<p class="soon">Avisaste <b>${ago(I.seeking_at)}</b> que los estás buscando. <button class="link" data-act="meet-stop" data-v="busqueda">Ya los encontré</button></p>` : html`<button class="btn ghost wide" data-act="meet-seek">${icon('bell')} Los estoy buscando</button>`}
  ${on.length ? html`<div id="map" data-city="grupo" data-grupo="1" role="region" aria-label="Mapa del grupo"></div>` : ''}
  <section><h2 class="h">${looking ? 'RESPUESTAS' : 'EL GRUPO'}</h2>${l.length ? l.map(p => line(p, looking && I.seeking_at)) : html`<p class="dim">Acá van a aparecer las demás personas con acceso al viaje.</p>`}</section>
  <p class="dim">Los avisos llegan a los teléfonos con las notificaciones activadas. Quien no las tenga ve el pedido al abrir la app.</p></div>`;
}
