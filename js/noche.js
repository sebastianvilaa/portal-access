import { html, raw, icon, prefs } from './ui.js';
import * as D from './dates.js';
import * as R from './resumen.js';
import { S, me, settings } from './store.js';
import { head, empty, admin, chip, gone } from './views.js';

// Pantalla del resumen del día siguiente. El contenido sale de resumen.js, igual que el aviso que llega al celular.
const nombre = familia => familia ? '' : me()?.display_name || '';
const datos = familia => familia ? R.familiar(S) : S;
const hora = (h, cuerpo, cls = '') => html`<li class="${cls}"><time>${h || '—'}</time><i></i>${cuerpo}</li>`;
const cama = s => { const t = s.type === 'in' ? s.l.checkin_time : s.l.checkout_time; return s.opts ? html`<a class="line" href="#/elegir/${s.l.city_id}">${icon('bed')}<span><b>Alojamiento por elegir</b></span>${icon('next')}</a>`
  : html`<a class="line" href="#/alojamiento/${s.l.id}">${icon('bed')}<span><b>${s.type === 'in' ? 'Ingreso a' : 'Salida de'} ${s.l.name}</b>${t ? html`<small>${s.type === 'in' ? 'Desde las ' : 'Hasta las '}${s.type === 'in' ? t.replace('–', ' hasta las ') : t.split('–').at(-1)}</small>` : ''}</span>${icon('next')}</a>`; };
/** Los días que se pueden ensayar. */
export const dias = () => R.dias(R.mio(S, nombre(false)));
/** `buscar` trae el pronóstico guardado o nuevo; sin conexión o a meses del viaje no hay, y el resumen sale igual. */
export async function page(day, q, buscar) {
  const ensayo = admin() && q.has('ensayo') ? (R.EJEMPLOS[q.get('ensayo')] ? q.get('ensayo') : 'sol') : null, familia = !!ensayo && q.get('vista') === 'familia', data = datos(familia), l = R.mio(data, nombre(familia));
  if (!/^\d{4}-\d\d-\d\d$/.test(day || '')) return gone();
  const lug = R.lugares(l, day), falta = D.daysBetween(D.localDay(), day), clima = (ensayo ? lug.map(x => R.ejemplo(ensayo, x)) : falta >= -1 && falta <= 14 ? await Promise.all(lug.map(x => buscar(x).then(j => j && R.leer(j, x)))) : []).filter(Boolean);
  const r = R.resumen(data, day, { nombre: nombre(familia), clima });
  if (!r) return html`${head('RESUMEN')}<div class="pad">${empty('Ese día no es del viaje')}</div>`;
  return html`${head(r.titulo.replace(/^Mañana(:|,| en)? ?/, '').toUpperCase() || 'MAÑANA', D.longDay(day).toUpperCase())}<div class="pad resumen">${ensayo ? prueba(r, day, ensayo, familia, l, await ultima()) : ''}
  ${r.guia?.body.resumen ? html`<p class="lead">${r.guia.body.resumen}</p>` : ''}
  ${r.salir ? html`<div class="salir"><strong>${r.salir.hora}</strong><span><b>${r.salir.estar ? `Conviene estar en ${r.salir.estar}` : 'Conviene salir del alojamiento'}</b><small>Para ${r.salir.e.title}${r.salir.aprox ? '. Viaje estimado por distancia' : ''}</small></span></div>` : ''}
  ${r.clima.map(c => html`<div class="tiempo">${icon(c.cielo)}<span><b>${c.name}${c.alLlegar ? ', al llegar' : ''}</b><small>${R.cielo(c)}</small></span></div>`)}${r.clima.length ? html`<p class="credit">${ensayo ? 'Clima de ejemplo, no es un pronóstico.' : html`Pronóstico: <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>`}</p>` : ''}
  ${r.techo ? html`<div class="tip"><small>SI LLUEVE ${r.techo.cuando.toUpperCase()}</small><p>Bajo techo quedan bien ${r.techo.l.map((x, i, a) => html`${i ? i === a.length - 1 ? ' o ' : ', ' : ''}<a href="${x.href}">${x.texto}</a>`)}.</p></div>` : ''}
  ${r.fijos.length ? html`<h2 class="h">CON HORARIO</h2><ol class="tl">${r.fijos.map(f => hora(f.hora, html`<a href="#/evento/${f.e.id}"><span><b>${f.llega ? 'Llega: ' : ''}${f.e.title}</b>${f.e.place && !f.llega ? html`<small>${f.e.place}</small>` : ''}</span>${icon('next')}</a>`, 'confirmado'))}</ol>` : ''}
  ${r.sinHora.length || r.sinConfirmar.length ? html`<h2 class="h">POR CONFIRMAR</h2><ol class="tl">${[...r.sinHora, ...r.sinConfirmar].map(e => hora(e.starts, html`<a href="#/evento/${e.id}"><span><b>${e.title}</b>${e.starts ? chip(e.status) : html`<small>${e.status === 'confirmado' ? 'Sin hora fija' : 'Falta el horario'}</small>`}</span>${icon('next')}</a>`, e.status))}</ol>` : ''}
  ${r.flexible.length ? html`<h2 class="h">SIN HORARIO, CON CALMA</h2>${r.flexible.map(e => html`<a class="line" href="#/evento/${e.id}">${icon('mark')}<span><b>${e.title}</b>${e.part || e.status === 'opcional' ? html`<small>${[e.part, e.status === 'opcional' && 'opcional'].filter(Boolean).join(' · ')}</small>` : ''}</span>${icon('next')}</a>`)}` : ''}
  ${!r.fijos.length && !r.sinHora.length && !r.sinConfirmar.length && !r.flexible.length ? html`<p>No hay nada con horario: un día libre para disfrutar.</p>` : ''}
  ${r.camas.length ? html`<h2 class="h">ALOJAMIENTO</h2>${r.camas.map(cama)}` : ''}
  ${r.ajenos.length ? html`<h2 class="h">LOS DEMÁS</h2>${r.ajenos.map(e => html`<a class="line" href="#/evento/${e.id}">${icon('plane')}<span><b>${e.starts || ''} ${e.title}</b><small>${e.details.viajan.join(', ')}</small></span>${icon('next')}</a>`)}` : ''}
  ${r.llevar.length ? html`<h2 class="h">PARA LLEVAR</h2>${r.llevar.map(x => html`<${raw(x.href ? `a href="${x.href.replace(/[^\w#/?=-]/g, '')}"` : 'div')} class="line">${icon(x.icon)}<span><b>${x.texto}</b></span>${x.href ? icon('next') : ''}</${raw(x.href ? 'a' : 'div')}>`)}` : ''}
  ${r.guia && r.ciudad ? html`<a class="btn ghost wide" href="#/dia/${r.guia.body.ciudad}/${day}">Ver la guía del día</a>` : ''}</div>`;
}
const reloj = t => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
/** Última prueba pedida desde este teléfono y si llegó. Nada, si este teléfono no recibe avisos. */
export async function ultima() {
  if (!('PushManager' in window && 'Notification' in window && 'caches' in window) || Notification.permission !== 'granted') return null;
  const id = prefs.get().prueba, x = await (await (await caches.open('avisos')).match('prueba'))?.json(); return { id, llego: id && x?.id === id ? x.at : null };
}
const enlace = (day, clima, familia) => `#/resumen/${day}?ensayo=${clima}${familia ? '&vista=familia' : ''}`;
/** Barra del ensayo: elegir el día, el tiempo y quién mira. */
function prueba(r, day, clima, familia, data, u) {
  const all = R.dias(data), tz = data.cities.filter(c => c.arrives < day).at(-1)?.tz || settings().home_tz || D.HOME_TZ, at = R.cuando(data, day, settings().home_tz);
  const cerca = f => { const l = R.dias(R.mio(datos(f), nombre(f))); return l.includes(day) ? day : l.at(-1); }; // el viaje de la familia termina antes
  return html`<section class="ensayo"><h2 class="h">ENSAYO <small>solo lo ves vos</small></h2>
  <label class="sel">Día del viaje<select data-ensayo data-clima="${clima}" data-vista="${familia ? 'familia' : ''}">${all.map(d => html`<option value="${d}" ${d === day ? raw('selected') : ''}>${D.longDay(d)}</option>`)}</select></label>
  <div class="pills">${Object.entries(R.EJEMPLOS).map(([k, t]) => html`<a href="${enlace(day, k, familia)}" aria-current="${String(k === clima)}">${t}</a>`)}</div>
  <div class="pills">${[[false, 'Como lo ves vos'], [true, 'Como lo ve la familia']].map(([f, t]) => html`<a href="${enlace(cerca(f), clima, f)}" aria-current="${String(f === familia)}">${t}</a>`)}</div>
  <div class="globo"><small>AVISO · ${D.longDay(D.localDay(tz, at))}, ${D.localTime(tz, at)}</small><b>${r.titulo}</b><p>${r.texto}</p></div>
  <div class="row"><button class="btn" data-act="noche-prueba" data-dia="${day}" data-clima="${clima}" data-vista="${familia ? 'familia' : ''}">${icon('bell')} Mandarme este aviso</button><button class="btn ghost" data-act="ensayar" data-dia="${day}">Ver Inicio ese día</button></div>
  <p class="dim">El aviso de prueba te llega solo a vos. Sale a los 10 segundos, para que puedas bloquear el teléfono. Al tocarlo se abre esto que sigue.</p>
  ${u?.id ? html`<p class="dim" id="prueba-estado">${u.llego ? `La prueba de las ${reloj(u.id)} llegó a este teléfono a las ${reloj(u.llego)}. Si no la viste, está en el centro de notificaciones: el modo Sueño o No molestar la guarda sin sonar.` : Date.now() - u.id < 3e4 ? 'Prueba en camino…' : `La prueba de las ${reloj(u.id)} todavía no llegó a este teléfono. Tocá otra vez: se renueva la conexión y se manda de nuevo.`}</p><button class="btn ghost" data-act="prueba-local">Probar solo este teléfono</button>` : ''}</section>`;
}
/** Acceso desde Laboratorio. */
export const acceso = () => { const l = dias(); return l.length ? html`<h2 class="h">RESUMEN DE LA NOCHE ANTERIOR</h2><p class="dim">Elegí un día del viaje y mirá qué aviso llegaría a las 22 de la noche anterior.</p><a class="btn ghost" href="${enlace(l[Math.min(6, l.length - 1)], 'sol')}">Ensayar el resumen</a>` : ''; };
