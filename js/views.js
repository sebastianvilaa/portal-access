import { html, icon, raw, prefs } from './ui.js';
import * as D from './dates.js';
import * as L from './logic.js';
import * as F from './flow.js';
import { S, me, settings } from './store.js';
import { pick } from './portada.js';
import { banner } from './grupo.js';
import { indicaciones, deEstadia } from './indicaciones.js';
import { alternativas, destacados, mesa, puerta } from './guia.js';
import { comida, fechas } from './plan.js';
import { actual } from './ticket.js';
import { bloque, deDocumento } from './pase.js';

export const gmap = q => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
export const gdir = q => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}`;
const tickets = () => L.originals(S.documents);
export const has = n => L.feature(me(), settings(), n);
export const admin = () => me()?.role === 'admin';
export const pays = () => L.money(me()?.role);
export const city = id => S.cities.find(c => c.id === id);
export const person = id => S.members.find(m => m.user_id === id);
export const forced = () => admin() ? sessionStorage.getItem('dia') : null;
export const now = () => L.phase(settings(), S.cities, new Date(), forced());
/** Cambia cuando la pantalla dibujada deja de corresponder al momento: otro día, otra ciudad u otro plan en curso. */
export const moment = () => { const n = now(), l = S.events.filter(e => e.day === n.day).sort(L.byTime); return [n.name, n.days, n.day, n.city?.id, n.name === 'durante' && !forced() && [L.current(l)?.id, L.nextEvent(S.events)?.e.id], enCurso().map(x => x.e.id + x.l)].join(); };
const LABEL = { confirmado: 'Confirmado', planificado: 'Planificado · flexible', opcional: 'Opcional', libre: 'Tiempo libre', pendiente: 'Pendiente', cancelado: 'Cancelado', alternativa: 'Alternativa' };
/** pos: qué parte de la foto conviene ver cuando se recorta, por ejemplo "70% 40%". */
export const pic = (path, cls = '', alt = '', pos = '') => path ? html`<img class="pic ${cls}" data-src="${path}" alt="${alt}"${/^\d{1,3}% \d{1,3}%$/.test(pos) ? raw(` style="object-position:${pos}"`) : ''}>` : '';
export const cover = c => pic(c?.cover_path, '', '', c?.editorial?.cover_pos);
export const dot = t => html`${t}<b class="dot">.</b>`;
export const empty = (t, d = '') => html`<div class="empty"><strong>${t}</strong><p>${d}</p></div>`;
export const head = (title, sub, back = true, act = '') => html`<header class="top">${back ? html`<button class="round" data-act="back" aria-label="Volver">${icon('back')}</button>` : html`<span class="gap"></span>`}<div><h1>${dot(title)}</h1>${sub ? html`<p>${sub}</p>` : ''}</div>${act || html`<span class="gap"></span>`}</header>`;
const add = (what, label) => html`<button class="round" data-act="${what}" aria-label="${label}">${icon('plus')}</button>`;
/** Pagado o por pagar. Sale del estado que informa la base, sin importes. Si no se sabe, no hay marca. */
const PAGO = { pagado: 'Pagado', falta: 'Falta pagar' };
const pago = id => { const s = S.pagos.find(p => p.ref === id)?.estado; return PAGO[s] ? s : null; };
const moneda = id => { const s = pago(id); return s ? html` <span class="pago ${s}" role="img" aria-label="${PAGO[s]}">${icon(s)}</span>` : ''; };
/** En la ficha va también con palabras. */
const pagoTag = id => { const s = pago(id); return s ? html`<span class="pago-t ${s}">${icon(s)} ${PAGO[s]}</span>` : ''; };
/** Qué significa cada ícono, solo con los que aparecen en esa lista. */
const pagoKey = rows => { const l = Object.keys(PAGO).filter(k => rows.some(r => pago(r.e?.id || r.s.type === 'in' && !r.s.opts && r.s.l.id) === k)); return l.length ? html`<p class="pago-key">${l.map(s => html`<span class="pago-t ${s}">${icon(s)} ${PAGO[s]}</span>`)}</p>` : ''; };
export const chip = s => html`<span class="chip ${s}">${LABEL[s] || s}</span>`;
/** El mismo texto que llega al celular. */
const saleAlert = t => {
  const s = saleOf(t), v = t.venta, from = s?.espera && (v.desde || v.hasta && D.addDays(v.hasta, -30)), n = t.title.split(': ')[0]; // antes de la ventana es un recordatorio propio
  return !s || s.espera && (!from || from > dayNow()) ? t.title : s.espera || s.cuando ? `Fijate si ya se puede ${v.accion || 'comprar'}: ${n}` : `${s.texto}: ${n}`;
};
/** Avisos ya vencidos: los recordatorios sueltos y los de pendientes que siguen abiertos. */
export const alerts = () => [...S.reminders, ...S.tasks.filter(t => t.remind_at && t.state === 'abierta' && !t.on_site).map(t => ({ title: saleAlert(t), fires_at: t.remind_at, task: t.id }))].filter(r => !r.en_resumen && new Date(r.fires_at) <= new Date() && !(r.by_user && r.by_user === me()?.user_id)).sort((a, b) => new Date(b.fires_at) - new Date(a.fires_at));
const unread = () => alerts().some(r => r.fires_at > (localStorage.getItem('avisos') || ''));
/** La foto de cada persona, o sus iniciales si no puso ninguna. */
export const face = (m, cls = '') => html`<span class="avatar ${cls}">${m?.initials}${pic(m?.photo_path)}</span>`;
// ---------- Puerta, cinta y andén ----------
const estado = e => S.flight_status.find(x => x.event_id === e.id);
/** Vuelos y trenes de este momento con lo que se puede ver en una pantalla: la puerta hasta que sale y la cinta al llegar. */
/** En un ensayo, los de ese día como se verían una hora antes de salir. */
const enCurso = () => S.events.filter(e => !forced() || e.day === forced() && e.starts).map(e => ({ e, l: L.cargables(e, estado(e), forced() ? new Date(D.instant(e.day, e.starts, e.tz) - 36e5) : new Date(), true) })).filter(x => x.l.length).sort((a, b) => L.byTime(a.e, b.e));
export const visto = (e, campo) => L.dato(e.id, campo, estado(e), S.vistos);
const quien = v => v.user_id === me()?.user_id ? 'vos' : person(v.user_id)?.display_name || 'alguien del grupo';
export const autoria = (e, campo, x = visto(e, campo)) => { if (!x) return ''; const tz = campo === 'cinta' ? e.end_tz || e.tz : e.tz, by = v => `${quien(v)} a las ${D.localTime(tz, new Date(v.seen_at))}`, src = estado(e)?.source;
  return x.visto ? `${campo === 'anden' ? 'Lo' : 'La'} ${x.visto.user_id === me()?.user_id ? 'cargaste' : 'cargó'} ${by(x.visto)}${x.visto._local ? ', falta enviar' : ''}${x.igual ? `. ${src} coincide` : x.otro ? `. ${src} dice ${x.otro}` : ''}` : `Según ${src}${x.otro ? `. Antes, ${quien(x.otro)} cargó ${x.otro.valor}` : ''}`; };
/** Un toque abre el campo para escribirlo. */
const casilla = (e, campo) => { const x = visto(e, campo), c = L.CAMPOS[campo]; return html`<button class="dato ${x ? 'on' : ''}" data-act="dato" data-id="${e.id}" data-campo="${campo}"><small>${c.name}</small>${x ? html`<strong>${x.valor}</strong><small>${autoria(e, campo, x)}</small>` : html`<b>${icon('plus')} Cargar</b>`}</button>`; };
const casillas = (e, l) => l.length ? html`<div class="datos">${l.map(k => casilla(e, k))}</div>` : '';
const pantalla = () => enCurso().map(({ e, l }) => { const t = L.legTimes(e, estado(e)), sale = D.localTime(e.tz, t.sale); return html`<section class="ahora"><a href="#/evento/${e.id}">${icon(e.kind === 'tren' ? 'train' : 'plane')}<span><b>${e.title}</b><small>${l.includes('puerta') || l.includes('anden') ? `Sale ${sale}` : `Llega ${D.localTime(e.end_tz || e.tz, t.llega)}`}</small></span>${icon('next')}</a>${casillas(e, l)}</section>`; });
/** Horarios que salen de la regla de la aerolínea. Se presentan siempre como calculados. */
function embarque(e) {
  const x = L.embarque(e, settings().aerolineas, estado(e)); if (!x || new Date() > L.legTimes(e, estado(e)).sale) return '';
  const h = t => t && html`${D.localTime(e.tz, t)}${D.localDay(e.tz, t) !== e.day ? html` <small>del ${D.dateText(D.localDay(e.tz, t))}</small>` : ''}`;
  return html`<div class="tip"><small>CHECK-IN Y EMBARQUE: HORARIOS CALCULADOS</small><dl>${fact('Abre el check-in online', h(x.abre))}${fact('Cierra el check-in online', h(x.fin))}${fact('Cierra el despacho de valijas', h(x.valijas))}${fact('Ir yendo a la puerta', h(x.ir))}${fact(x.r.aprox ? 'Cierra la puerta (aprox.)' : 'Cierra la puerta', h(x.cierra))}</dl>
  <p class="dim">Salen de las reglas de ${x.r.nombre}${x.r.revisado ? `, revisadas el ${D.dateText(x.r.revisado)}` : ''}${x.demora ? ', y de la demora informada' : ''}. No los informa el aeropuerto: mandan las pantallas y la tarjeta de embarque.${/^https:/.test(x.r.fuente || '') ? html` <a href="${x.r.fuente}" target="_blank" rel="noopener">Ver la regla</a>` : ''}</p></div>`;
}
const user = () => html`<div class="user"><a class="round bare" href="#/mas/avisos" aria-label="Avisos${unread() ? ', hay nuevos' : ''}">${icon('bell')}${unread() ? html`<i class="ping"></i>` : ''}</a><a href="#/mas" aria-label="Tu perfil">${face(me())}</a></div>`;
const brand = () => { const b = settings().brand || ['VIAJE', '']; return html`<div class="brand"><strong>${b[0]}<em>${b[1]}</em></strong><small>${settings().tagline || ''}</small></div>`; };

// ---------- Inicio ----------
export const home = () => html`${forced() ? html`<div class="modo"><span>Ensayo: ${D.longDay(forced())}</span><button class="link" data-act="ensayo-fin">Volver a hoy</button></div>` : ''}${inicio()}`;
function inicio() {
  const p = now();
  if (p.name === 'vacio') return html`<div class="pad">${head('Hola', '', false)}${empty('Todavía no hay un viaje cargado', admin() ? 'Cargá las ciudades desde Más › Administración.' : 'Va a aparecer acá apenas esté listo.')}</div>`;
  if (p.name === 'antes') return before(p);
  if (p.name === 'despues') return after();
  return p.city ? cityView(p.city, p.day, true) : cityView(S.cities[0], p.day, true);
}
const front = () => { const p = pick(); return pic(p?.path, 'par', '', p?.pos); };
function before(p) {
  const first = S.cities[0], rest = S.cities.slice(1), all = S.guides.filter(g => g.kind === 'curiosidad'), turn = p.days % (all.length || 1), facts = [...all.slice(turn), ...all.slice(0, turn)];
  const nights = D.daysBetween(first.arrives, first.departs);
  return html`<h1 class="vh">Inicio</h1><section class="cover">${front()}<div class="shade"></div>
    <div class="cover-top">${brand()}${user()}</div>
    <div class="count"><p>${p.days === 1 ? 'FALTA' : 'FALTAN'}</p><strong data-count="${p.days}">${p.days}</strong><em>${p.days === 1 ? 'DÍA' : 'DÍAS'}</em>
      <div class="start">${icon('plane', 'ring')}<span>INICIO DEL VIAJE<b>${D.dayMonth(p.start)} ${p.start.slice(0, 4)}</b></span></div></div></section>
  ${seeking()}${urgent()}<a class="first" href="#/ciudad/${first.id}"><span><small>PRIMER DESTINO</small><strong>${dot(first.name.toUpperCase())}</strong><small class="dates">${D.range(first.arrives, first.departs)} &nbsp;·&nbsp; ${nights} NOCHES</small></span>${icon('arrow', 'ring big')}</a>
  <div class="rail" tabindex="0" aria-label="Destinos">${rest.map(c => html`<a class="card" href="#/ciudad/${c.id}">${cover(c)}<span><strong>${c.short}</strong><small>${D.range(c.arrives, c.departs)}</small></span></a>`)}</div>
  <div class="pad">${facts.length ? html`<section class="facts" aria-label="Curiosidades"><div class="fact-row" tabindex="0">${facts.map(f => { const c = city(f.body.ciudad); return html`<article class="fact"><small>¿SABÍAS QUE…?${c ? ` · ${c.name.toUpperCase()}` : ''}</small><p>${f.body.texto}</p><div>${c ? html`<a href="#/ciudad/${c.id}">Conocer ${c.name}</a>` : ''}${f.source ? html`<a href="${f.source}" target="_blank" rel="noopener">Fuente</a>` : ''}</div></article>`; })}</div>${facts.length > 1 ? html`<div class="fact-nav"><button class="round bare" data-act="fact-pause" aria-label="Pausar">${icon('pause')}</button><span id="fact-n">1 de ${facts.length}</span></div>` : ''}</section>` : ''}${pending()}</div>`;
}
// ---------- Dos reservas, una elección ----------
/** «Casa o Hotel», y «u» delante de un nombre que suena con o. */
const either = l => l.map((x, i) => html`${i ? html` <em>${/^h?[oó]/i.test(x.name) ? 'u' : 'o'}</em> ` : ''}${x.name}`);
const where2 = l => { const t = `${l.details?.enlace || ''} ${l.name} ${l.details?.unidad || ''} ${l.contact || ''}`; return /airbnb/i.test(t) ? 'en Airbnb' : /booking\.com/i.test(t) ? 'en Booking' : 'donde la reservaste'; };
const limitsOf = l => F.limits(l, city(l.city_id)?.tz, S.expenses);
/** Una fecha límite, siempre en hora del lugar. Antes de viajar suma la de casa, que es donde se decide. */
const until = x => { const c = city(x.l.city_id), home = settings().home_tz || D.HOME_TZ, d = D.localDay(home, x.at); return x.type === 'cobro' ? D.dateText(x.day) : html`${D.dateText(x.day)} a las ${x.time}, hora de ${c.name}${now().name === 'antes' ? html` (${d === x.day ? '' : `${D.dateText(d)}, `}${D.localTime(home, x.at)} en Argentina)` : ''}`; };
/** El plazo de una elección es el primero que vence de cualquiera de las reservas, o la fecha anterior que se haya puesto a mano en Pendientes. */
function deadline(opts) {
  const key = opts.length > 1 ? `elegir:${opts[0].city_id}:${opts.map(l => l.checkin_date).sort()[0]}` : 'cancelar:' + opts[0].id, first = opts.flatMap(limitsOf).sort((a, b) => a.at - b.at)[0], t = S.tasks.find(t => t.key === key), own = t?.due_set && t.due_on && (!first || t.due_on < first.day);
  return own ? { day: t.due_on, text: D.dateText(t.due_on), why: 'Es la fecha que pusiste en Pendientes.' }
    : first ? { day: first.day, at: first.at, text: until(first), why: first.type === 'cobro' ? `El ${D.dateText(first.cobro)} se cobra ${first.l.name}.` : `Ahí vence la cancelación gratuita de ${first.l.name}.` } : null;
}
const daysLeft = end => { const n = D.daysBetween(dayNow(), end.day); return n < 0 || end.at && end.at < new Date() && !forced() ? 'Plazo vencido' : n === 0 ? 'Es hoy' : n === 1 ? 'Falta 1 día' : `Faltan ${n} días`; };
/** Inicio es la portada del viaje: solo avisa, en un renglón, lo que cuesta plata o lugar si no se resuelve esta semana. El resto está en su ciudad y en Pendientes. */
const URGENTE = 7;
function urgent() {
  if (!admin()) return ''; const l = tasks().filter(t => !t.on_site && t.due_on && !saleOf(t)?.espera && (isBed(t) || ['decision', 'compra', 'pago'].includes(t.kind)) && Math.abs(D.daysBetween(dayNow(), t.due_on)) <= URGENTE).sort((a, b) => a.due_on.localeCompare(b.due_on)), t = l[0]; if (!t) return '';
  return html`<a class="urge" href="${l.length === 1 && isBed(t) ? `#/elegir/${t.city_id}` : '#/pendientes'}">${icon('bell')}<span><b>${isBed(t) ? t.title.split(': ')[0] : t.title}</b> <small>${daysLeft({ day: t.due_on })}${l.length > 1 ? ` · y ${l.length - 1} más` : ''}</small></span>${icon('next')}</a>`;
}
/** Los alojamientos de una lista: los que están sin decidir van juntos, en una sola tarjeta. */
const undecided = l => F.choices(S).filter(g => g.opts.some(x => l.includes(x)));
const picks = l => undecided(l).map(({ city: c, opts }) => { const end = admin() && deadline(opts); return html`<a class="lodge pick" href="#/elegir/${c.id}"><i>${icon('bed')}</i><span><strong>${admin() ? 'Elegir alojamiento' : 'Alojamiento por definir'}</strong><small>${either(opts)}</small>${end ? html`<small class="hot">Hasta el ${D.dateText(end.day)}</small>` : ''}</span>${icon('next')}</a>`; });
const settled = l => { const g = undecided(l); return l.filter(x => !F.dropped(x) && !g.some(y => y.opts.includes(x))).map(lodgeCard); };
export const beds = l => html`${picks(l)}${settled(l)}`;
/** Todo lo que falta decidir de una ciudad, junto y después del itinerario. */
function toDecide(c, lodge) {
  const g = picks(lodge); if (!admin()) return g;
  const out = lodge.filter(F.dropped), l = tasks().filter(t => t.kind === 'decision' && !isBed(t) && t.city_id === c.id); if (!g.length && !out.length && !l.length) return '';
  return html`<section class="to-decide"><h2 class="h">PARA DECIDIR <small>solo lo ves vos</small></h2>${g}${out.map(x => { const end = deadline([x]); return html`<a class="line" href="#/elegir/${c.id}">${icon('bed')}<span><b>Falta cancelar: ${x.name}</b>${end ? html`<small class="hot">Hasta el ${D.dateText(end.day)}</small>` : ''}</span>${icon('next')}</a>`; })}${l.map(t => taskRow(t))}</section>`;
}
/** Las opciones, una debajo de la otra, con lo que cambia entre ellas. */
export function choicePage(id, r) {
  const c = city(id), g = c && F.choices(S).find(x => x.city === c), out = c ? S.lodgings.filter(l => l.city_id === id && F.dropped(l)) : []; if (!g && !out.length) return c ? cityPage(id) : gone();
  const card = l => { const d = l.details || {}, p = shots(l)[0] || stand(l), x = pays() && S.expenses.find(e => e.covers?.includes(l.id)), v = x && L.value(x, r?.rates), free = limitsOf(l).find(y => y.type === 'cancela');
    return html`<article class="opt"><a class="opt-top" href="#/alojamiento/${l.id}">${p ? pic(p.path, '', '', p.pos) : ''}<span><strong>${l.name}</strong><small>${d.unidad || ''}</small></span>${icon('next')}</a>
    <dl>${x ? fact('Precio', html`${usd(v)}${own(x) ? html` <span class="own">${own(x)}</span>` : ''}`) : ''}${x && x.due_on && x.status !== 'pagado' ? fact('Se cobra', `el ${D.dateText(x.due_on)}`) : x?.status === 'pagado' ? fact('Pago', 'Ya está pagado') : ''}${fact('Zona', d.zona)}${fact('Cama', d.camas)}${fact('Baño', d.banos)}${fact('Entrada', l.checkin_time)}${fact('Salida', l.checkout_time)}${admin() ? fact('Cancelar gratis', free ? html`Hasta el ${until(free)}` : 'No tengo cargado el límite de esta reserva') : ''}</dl>
    ${admin() ? html`<button class="btn" data-act="bed-pick" data-id="${l.id}">Me quedo con ${l.name}</button>` : ''}</article>`; };
  const end = g && admin() && deadline(g.opts);
  return html`${head(g ? 'ELEGIR ALOJAMIENTO' : 'FALTA CANCELAR', c.name)}<div class="pad">
  ${end ? html`<div class="alert"><b>Hay que decidir hasta el ${end.text}</b><p>${end.why} ${daysLeft(end)}.</p></div>` : ''}
  ${g ? html`<p>${g.opts.length} reservas para las mismas noches: va una sola.${admin() ? ' Al elegir, la otra sale del itinerario, pero la reserva la cancelás vos.' : ''}</p>${g.opts.map((l, i) => html`${i ? html`<p class="or" aria-hidden="true">O</p>` : ''}${card(l)}`)}` : ''}${out.map(dropNote)}</div>`;
}
/** La que no se eligió: qué falta hacer, y cómo volver atrás. */
const dropNote = l => { const end = deadline([l]), by = S.lodgings.find(x => x.id === l.details.descartada.por); return admin() ? html`<div class="alert"><b>La reserva de ${l.name} sigue activa</b><p>${by ? `Elegiste ${by.name}. ` : ''}Cancelala vos ${where2(l)}${end ? html` hasta el ${end.text}. ${end.why} ${daysLeft(end)}.` : '. No tengo cargada la fecha límite.'}</p>
  <div class="row">${/^https:/.test(l.details.enlace || '') ? site(l.details.enlace) : ''}<button class="btn" data-act="bed-done" data-id="${l.id}">Ya la cancelé</button><button class="btn ghost" data-act="bed-undo" data-id="${l.id}">Volver a decidir</button></div></div>` : ''; };

// ---------- Pendientes ----------
export const AREAS = { transportes: 'Transportes', excursiones: 'Excursiones', alojamientos: 'Alojamientos', documentacion: 'Documentación', pagos: 'Pagos' };
export const TIPO = { compra: 'Compra', decision: 'Decisión', confirmacion: 'A confirmar', pago: 'Pago', gestion: 'Trámite', opcional: 'Opcional' };
const TIPOS = { compra: 'Compras', decision: 'Decisiones', confirmacion: 'A confirmar', pago: 'Pagos', gestion: 'Trámites', opcional: 'Opcionales' };
const dayNow = () => forced() || D.localDay(settings().home_tz || D.HOME_TZ);
/** No se muestra lo que ya perdió su ficha ni lo recién confirmado sin conexión: la base lo cierra al sincronizar. */
const alive = t => (!t.event_id || S.events.some(e => e.id === t.event_id && !(e.status === 'confirmado' && ['compra', 'decision'].includes(t.kind)))) && (!t.lodging_id || S.lodgings.some(l => l.id === t.lodging_id)) && (!t.expense_id || S.expenses.some(e => e.id === t.expense_id));
export const tasks = () => L.sortTasks(S.tasks.filter(t => t.state === 'abierta' && alive(t)));
const isBed = t => /^(elegir|cancelar):/.test(t.key || '');
const due = t => { if (!t.due_on) return ''; const n = D.daysBetween(dayNow(), t.due_on), d = D.dayMonth(t.due_on).toLowerCase(); return n < 0 ? html`<em class="hot">Venció el ${d}</em>` : n === 0 ? html`<em class="hot">Vence hoy</em>` : html`<em class="${n <= 14 ? 'hot' : ''}">${isBed(t) ? 'Hasta el' : 'Antes del'} ${d}</em>`; };
/** Si ya se puede comprar. Todavía no habilitado no es atraso ni apuro. */
const saleOf = t => ['compra', 'opcional', 'gestion'].includes(t.kind) && !t.on_site ? L.sale(t.venta, dayNow()) : null;
const eventSale = e => ['confirmado', 'cancelado', 'libre'].includes(e.status) ? null : L.sale(e.details?.venta, dayNow());
const saleText = s => html`<em class="venta ${s.espera ? '' : 'ya'}">${s.texto}</em>${s.cuando ? html`<em>${s.cuando}</em>` : ''}`;
/** Con la explicación y cuándo se miró, para la ficha y el detalle del pendiente. */
const saleNote = (v, s) => s ? html`<div class="venta-n"><p><b class="${s.espera ? '' : 'lime'}">${s.texto}.</b>${s.cuando ? ` ${s.cuando}.` : ''}</p>${v.nota ? html`<p>${v.nota}</p>` : ''}${v.revisado ? html`<p class="dim">Revisado el ${D.dateText(v.revisado)}.${s.estimada ? ' La fecha es una estimación, no un anuncio oficial.' : ''}</p>` : ''}</div>` : '';
const taskRow = (t, sell = true) => { const done = t.state === 'resuelta', c = city(t.city_id), s = done ? null : saleOf(t); return html`<div class="line task ${done ? 'ok' : ''}">${admin() ? html`<button class="tick ${done ? 'on' : ''}" data-act="${done ? 'task-open' : 'task-done'}" data-id="${t.id}" aria-pressed="${String(done)}" aria-label="${done ? 'Volver a abrir' : 'Resolver'}: ${t.title}">${icon('check')}</button>` : html`<i class="pt"></i>`}
  <button class="body" ${admin() ? raw('data-act="task"') : raw('disabled')} data-id="${t.id}"><b>${t.title}</b><small>${done ? html`${t.resolution || 'Resuelto'} ${t.resolved_at ? D.stamp(t.resolved_at) : ''}` : html`<span class="kind ${s?.espera ? '' : t.kind}">${TIPO[t.kind]}</span>${s && sell ? saleText(s) : ''}${s?.espera ? '' : due(t)}${(!t.due_on || s?.espera) && c && t.day ? html`<em>${c.short} · ${D.dayMonth(t.day).toLowerCase()}</em>` : ''}${t.remind_at && new Date(t.remind_at) > new Date() ? html`<em>${icon('bell')} ${D.stamp(t.remind_at)}</em>` : ''}`}</small></button></div>`; };
/** Acceso discreto desde Inicio. El detalle está en Pendientes. */
const pending = () => { const n = tasks().filter(t => !t.on_site).length; return n ? html`<a class="line todo-home" href="#/pendientes">${icon('check', 'lime')}<span><b>Pendientes del viaje</b></span><small>${n}</small>${icon('next')}</a>` : ''; };
export function tasksPage(q) {
  const all = tasks(), open = all.filter(t => !t.on_site), kind = q.get('tipo') || '', l = open.filter(t => !kind || t.kind === kind), kinds = Object.keys(TIPOS).filter(k => open.some(t => t.kind === k));
  const there = all.filter(t => t.on_site), old = S.tasks.filter(t => t.state === 'resuelta').sort((a, b) => String(b.resolved_at).localeCompare(String(a.resolved_at)));
  return html`${head('PENDIENTES', open.length === 1 ? '1 POR RESOLVER' : `${open.length} POR RESOLVER`, true, admin() ? add('new-task', 'Agregar un pendiente') : '')}<div class="pad">
  ${kinds.length > 1 ? html`<div class="pills">${['', ...kinds].map(k => html`<a href="#/pendientes${k ? '?tipo=' + k : ''}" aria-current="${String(k === kind)}">${TIPOS[k] || 'Todo'} <small>${k ? open.filter(t => t.kind === k).length : open.length}</small></a>`)}</div>` : ''}
  ${l.length ? Object.entries(AREAS).map(([k, n]) => { const g = l.filter(t => t.area === k); return g.length ? html`<section><h2 class="h">${n.toUpperCase()} <small>${g.length}</small></h2>${[...g].sort((a, b) => !!saleOf(a)?.espera - !!saleOf(b)?.espera).map(t => taskRow(t))}</section>` : ''; }) : empty('Está todo resuelto', 'Lo nuevo aparece acá solo.')}
  ${there.length && !kind ? html`<details class="fold"><summary>Se resuelve en destino<small>${there.length}, sin compra anticipada ni avisos</small></summary>${there.map(t => taskRow(t))}</details>` : ''}
  ${old.length && !kind ? html`<details class="fold"><summary>Ya resueltos<small>${old.length}</small></summary>${old.map(t => taskRow(t))}</details>` : ''}</div>`;
}
/** Detalle de un pendiente, para la hoja que se abre al tocarlo. */
export function taskSheet(t, r) {
  const x = S.expenses.find(e => e.id === t.expense_id);
  return html`<p><span class="kind ${saleOf(t)?.espera ? '' : t.kind}">${TIPO[t.kind]}</span> ${AREAS[t.area]}</p>${x ? html`<p class="lead">${usd(L.value(x, r?.rates))}${own(x) ? html` <small class="dim">${own(x)}</small>` : ''}</p>` : ''}${t.state === 'abierta' ? saleNote(t.venta, saleOf(t)) : ''}${t.detail ? html`<p>${t.detail}</p>` : ''}${t.on_site ? html`<p class="dim">Se resuelve en destino. No genera avisos.</p>` : ''}
  <div class="row">${t.event_id ? html`<a class="btn ghost" href="#/evento/${t.event_id}">Ver la ficha</a>` : ''}${t.lodging_id ? html`<a class="btn ghost" href="#/alojamiento/${t.lodging_id}">Ver el alojamiento</a>` : ''}${isBed(t) ? html`<a class="btn" href="#/elegir/${t.city_id}">${t.key.startsWith('elegir:') ? 'Comparar y elegir' : 'Ver qué falta'}</a>` : ''}${x ? html`<a class="btn ghost" href="#/mas/presupuesto${x.scope === 'solo' ? '?tramo=solo' : ''}">Ver en Presupuesto</a>` : ''}</div>`;
}
/** Lo que falta de una ficha, para quien administra. */
const missing = (field, r) => { const l = admin() ? tasks().filter(t => t[field] === r.id) : []; return l.length ? html`<section><h2 class="h">PENDIENTE <small>solo lo ves vos</small></h2>${l.map(t => taskRow(t, field !== 'event_id'))}</section>` : ''; };

/** País o región debajo de la ciudad. Se omite si repite el nombre (Luxemburgo). */
const land = c => c.country === c.name ? '' : c.country;
const photos = c => c.editorial?.photos?.length ? c.editorial.photos : [{ path: c.hero_path || c.cover_path, credit: c.credit }].filter(p => p.path);
/** Fotos de la ciudad: se deslizan hacia el costado. */
/** En el viaje, la portada de la sesión va primero y después siguen las fotos de la ciudad. */
const gallery = (c, live) => { const p = live && pick(c), l = p ? [p, ...photos(c).filter(x => x.path !== p.path)] : photos(c); return html`<div class="slides" ${l.length > 1 ? raw('tabindex="0"') : ''} role="group" aria-label="Fotos de ${c.name}">${l.map(p => html`<figure>${pic(p.path, '', p.title || c.name, p.pos)}</figure>`)}</div><div class="shade"></div>${l.length > 1 ? html`<div class="dots" aria-hidden="true">${l.map((p, i) => html`<i class="${i ? '' : 'on'}" data-t="${p.title || ''}"></i>`)}</div>` : ''}`; };
const wx = c => html`<div class="wx" data-wx="${c.id}" hidden></div>`;
export const lodgeCard = l => html`<a class="lodge" href="#/alojamiento/${l.id}"><i>${icon('bed')}</i><span><strong>Nuestro alojamiento</strong><small>${l.name}</small></span>${shots(l)[0] || stand(l) ? pic((shots(l)[0] || stand(l)).path) : ''}</a>`;
function cityView(c, day, live) {
  const inside = day >= c.arrives && day <= c.departs, n = D.daysBetween(c.arrives, day) + 1, tab = sessionStorage.getItem('tab') || 'hoy';
  const show = !live ? 'todo' : tab, d = show === 'manana' ? D.addDays(day, 1) : day, list = S.events.filter(e => e.day === d).sort(L.byTime), rows = show === 'todo' ? [] : F.agenda(S, { day: d });
  const nx = live && !forced() ? L.nextEvent(S.events) : null, first = L.current(list, live && show === 'hoy' && !forced() ? new Date() : new Date(0));
  const lodge = S.lodgings.filter(l => l.status !== 'cancelado' && (live ? l.checkin_date <= d && l.checkout_date >= d && (l.city_id === c.id || show === 'manana') : l.city_id === c.id));
  return html`${live ? html`<header class="top"><a class="round" href="#/viaje" aria-label="Ver todo el viaje">${icon('back')}</a><div><h1>${dot(c.name.toUpperCase())}</h1><p>${land(c) ? `${land(c)} · ` : ''}${inside ? `DÍA ${String(n).padStart(2, '0')} DE ${String(L.cityDays(c)).padStart(2, '0')}` : 'EN CAMINO'}</p></div>${user()}</header>`
    : head(c.name.toUpperCase(), land(c))}
  <section class="hero ${live ? 'front' : ''}">${gallery(c, live)}<div class="when">${live ? html`<b>${D.weekday(d)}</b><strong>${D.dayMonth(d)}</strong>` : html`<b>${D.range(c.arrives, c.departs)}</b><small>${D.daysBetween(c.arrives, c.departs)} NOCHES</small>`}<span class="cap">${(live && pick(c) || photos(c)[0])?.title || ''}</span></div>${wx(c)}</section>
  ${live ? html`${seeking()}${pantalla()}${urgent()}` : ''}<div class="pad">${live ? html`<div class="tabs" role="tablist">${[['hoy', 'HOY'], ['manana', 'MAÑANA'], ['todo', 'ITINERARIO']].map(([k, l]) => html`<button role="tab" aria-selected="${String(tab === k)}" data-act="tab" data-v="${k}">${l}</button>`)}</div>` : ''}
    ${nx && show === 'hoy' ? html`<p class="soon" data-soon="${nx.at.toISOString()}">Próximo: <b>${nx.e.title}</b> en <span>${D.duration(Date.now(), nx.at)}</span></p>` : ''}
    ${show === 'todo' ? days(c) : html`<h2 class="h">LO QUE TENEMOS ${show === 'hoy' ? 'HOY' : 'MAÑANA'}</h2>${puerta(d)}${rows.length ? line(rows) : empty('Día sin planes fijos', 'Tiempo libre para recorrer.')}${show === 'manana' && !(S.cities.at(-1).departs < d) ? html`<a class="btn ghost wide" href="#/resumen/${d}">Resumen de mañana y qué llevar ${icon('arrow')}</a>` : ''}`}
    ${live && show !== 'todo' ? html`<div class="quick">${first ? html`<a href="${L.docsFor(first, tickets()).length ? '#/docs?evento=' + first.id : '#/evento/' + first.id}">${icon('ticket', 'hot')}Ver reserva</a><a href="${gdir(first.maps_query || first.place || c.name)}" target="_blank" rel="noopener">${icon('nav')}Cómo llegar</a><a href="#/evento/${first.id}">${icon('mark')}Detalles</a>` : html`<a href="#/docs">${icon('ticket', 'hot')}Pasajes</a><a href="#/explorar">${icon('compass')}Qué hacer</a><a href="#/ciudad/${c.id}">${icon('mark')}La ciudad</a>`}</div>${pays() ? html`<button class="anotar" data-act="new-expense">${icon('plus')}Anotar un gasto</button>` : ''}` : ''}
    ${show === 'todo' ? html`${toDecide(c, lodge)}${settled(lodge)}` : beds(lodge)}${mesa(c, live && show !== 'todo' ? d : null)}
    ${admin() && show === 'todo' ? S.lodgings.filter(l => l.status === 'cancelado' && l.city_id === c.id).map(l => other(l.id, 'Alojamiento cancelado')) : ''}
    ${live ? html`<a class="btn ghost" href="#/ciudad/${c.id}">Conocer ${c.name} ${icon('arrow')}</a>` : html`${story(c)}${alternativas(c)}`}</div>`;
}
function story(c) {
  const e = c.editorial || {}, sec = [['why', 'POR QUÉ ESTÁ EN EL VIAJE'], ['contrast', 'QUÉ CAMBIA'], ['history', 'HISTORIA'], ['culture', 'CULTURA'], ...(comida(S, c.id).length ? [] : [['food', 'PARA COMER Y TOMAR']]), ['photo', 'PARA LA FOTO']];
  const g = S.guides.find(x => x.kind === 'pais' && (x.body.cc || '') === c.country_code);
  return html`${e.lead ? html`<p class="lead">${e.lead}</p>` : ''}${sec.map(([k, t]) => e[k] ? html`<section><h2 class="h">${t}</h2><p>${e[k]}</p></section>` : '')}
    ${destacados(c)}
    <div class="row">${g ? html`<a class="btn ghost" href="#/mas/paises">Datos prácticos</a>` : ''}<a class="btn ghost" href="#/explorar?ciudad=${c.id}">Lugares guardados</a></div>${photos(c).some(p => p.credit) ? html`<p class="credit">${photos(c).length > 1 ? 'Fotos' : 'Foto'}: ${photos(c).filter(p => p.credit).map(p => p.title ? `${p.title}, ${p.credit}` : p.credit).join('; ')}</p>` : ''}`;
}
const where = e => e.place ? html`<small>${icon('pin')} ${e.place}</small>` : e.description ? html`<small>${e.description.slice(0, 90)}</small>` : '';
/** Tramo entre ciudades: estaciones, llegada y duración, sin tener que abrir la ficha. */
const hopOf = e => { const d = e.details || {}, to = e.ends && D.instant(e.end_day || e.day, e.ends, e.end_tz || e.tz); return html`${d.desde && d.hasta ? html`<small>${icon('pin')} ${d.desde} → ${d.hasta}</small>` : where(e)}${e.starts && to ? html`<small>Llega ${e.ends}${e.end_day && e.end_day !== e.day ? ` del ${D.dayMonth(e.end_day).toLowerCase()}` : ''} · ${D.duration(D.instant(e.day, e.starts, e.tz), to)}</small>` : ''}`; };
/** «Atardecer» tiene que entrar en la misma columna que «10:30». */
export const momento = t => t ? html`<span class="mom">${t}</span>` : '';
/** `en`: lo que va en la columna de la hora cuando no es la propia. `mas`: una frase en lugar de la dirección. */
export const planRow = ({ e, lands }, { en, mas } = {}) => lands ? html`<li class="${e.status}"><time>${en || html`<small>LLEGADA</small>${e.ends}`}</time><i></i><a href="#/evento/${e.id}"><span><b>${e.title}</b><small>${e.details?.hasta ? html`${icon('pin')} ${e.details.hasta} · ` : ''}salió el ${D.dayMonth(e.day).toLowerCase()} a las ${e.starts}</small></span>${icon('next')}</a></li>`
  : html`<li class="${e.status}"><time>${en ?? (e.starts || (e.part ? momento(e.part) : '—'))}</time><i></i><a href="#/evento/${e.id}"><span><b>${e.title}${moneda(e.id)}</b>${F.link(e, S.cities) ? hopOf(e) : mas ? html`<small>${mas}</small>` : where(e)}${e.previous ? html`<small class="changed">Horario modificado · antes ${e.previous.starts}</small>` : ''}${['confirmado', 'libre'].includes(e.status) ? '' : chip(e.status)}${admin() && eventSale(e) ? html`<small class="sale">${saleText(eventSale(e))}</small>` : ''}</span>${icon('next')}</a></li>`;
const RIDE = { vuelo: 'vuelo', tren: 'tren', traslado: 'traslado' }, tell = t => html`<small class="rec"><b>Recomendado:</b> ${t}</small>`;
/** Consejo para la salida según el próximo transporte. Se calcula acá: nunca reemplaza al horario oficial. */
function advice(n, tz, day, many) {
  const { e } = n, hour = t => `${D.localTime(tz, t)}${D.localDay(tz, t) !== day ? ` del ${D.dayMonth(D.localDay(tz, t)).toLowerCase()}` : ''}`, ride = `${RIDE[e.kind]} ${many ? `${e.title} ` : ''}de las ${e.starts}`, to = e.details?.desde || e.place;
  if (n.leave) return tell(html`salir ${n.after && to ? `hacia ${to} ` : ''}a las <strong>${hour(n.leave)}</strong> para el ${ride}.${n.min ? ` Calcula unos ${n.min} min de viaje, estimados por distancia.` : ''}`);
  if (n.be && to) return tell(html`estar en ${to} a las <strong>${hour(n.be)}</strong> para el ${ride}.`);
  return n.early ? html`<small class="rec"><b>Salida anticipada:</b> el ${ride} sale antes del horario límite.</small>` : '';
}
/** Cómo cae la llegada respecto del horario de ingreso. */
function arrival(s) {
  const a = s.arrival, d = a && s.day !== s.l.checkin_date ? ` del ${D.dayMonth(s.day).toLowerCase()}` : '', at = a && `${a.details?.hasta ? `a ${a.details.hasta} ` : ''}a las ${a.ends}${d}`;
  const t = { antes: ['Llegada anterior al ingreso:', `llegamos ${at}.`], noche: ['Llegada nocturna:', `llegamos ${at}.`], justo: ['Llegada muy justa:', `llegamos ${at}, cerca del cierre del ingreso. Hay que coordinarlo con el alojamiento.`], tarde: ['Fuera del horario de ingreso:', `llegamos ${at}. Hay que coordinarlo con el alojamiento.`] }[s.when];
  return t ? html`<small class="${['justo', 'tarde'].includes(s.when) ? 'changed' : 'rec'}"><b>${t[0]}</b> ${t[1]}</small>` : '';
}
/** Ingreso o salida cuando todavía no se eligió dónde: una fila, con el horario de cada opción. En la columna va el que sirve para todas. */
function pickRow(s) {
  const inn = s.type === 'in', h = l => { const t = String((inn ? l.checkin_time : l.checkout_time) || '').match(/\d\d:\d\d/g) || []; return inn ? t[0] : t.at(-1); }, all = s.opts.map(h).filter(Boolean).sort(), t = inn ? all.at(-1) : all[0];
  return html`<li class="cama alternativa"><time>${t ? html`<small>${inn ? 'DESDE' : 'HASTA'}</small>${t}` : '—'}</time><i></i><a href="#/elegir/${s.l.city_id}"><span><b>${inn ? 'Check-in' : 'Check-out'}</b><small>${icon('bed')} ${either(s.opts)}</small>${new Set(all).size > 1 || all.length && all.length < s.opts.length ? html`<small>${s.opts.map(l => `${l.name}: ${h(l) ? `${inn ? 'desde' : 'hasta'} las ${h(l)}` : 'horario sin confirmar'}`).join(' · ')}</small>` : ''}${inn ? arrival(s) : s.next.map(n => advice(n, city(s.l.city_id).tz, s.day, s.next.length > 1))}<span class="chip pendiente">Falta elegir uno</span></span>${icon('next')}</a></li>`;
}
export function stayRow(s) {
  if (s.opts) return pickRow(s); const { l } = s, inn = s.type === 'in', t = inn ? l.checkin_time : l.checkout_time, [a, b] = String(t || '').match(/\d\d:\d\d/g) || [], date = inn ? l.checkin_date : l.checkout_date;
  const official = a && `Horario oficial: ${b ? `de ${a} a ${b}` : inn ? `desde las ${a}` : `hasta las ${a}`}${s.day !== date ? ` del ${D.dayMonth(date).toLowerCase()}` : ''}`;
  return html`<li class="cama ${l.status}"><time>${a ? html`<small>${inn ? 'DESDE' : 'HASTA'}</small>${inn ? a : b || a}` : '—'}</time><i></i><a href="#/alojamiento/${l.id}?ver=${inn ? 'llegada' : 'ida'}"><span><b>${inn ? html`Check-in${moneda(l.id)}` : 'Check-out'}</b><small>${icon('bed')} ${l.name}</small>${official ? html`<small>${official}</small>` : ''}${inn ? arrival(s) : s.next.map(n => advice(n, city(l.city_id).tz, s.day, s.next.length > 1))}${l.status === 'confirmado' ? '' : chip(l.status)}</span>${icon('next')}</a></li>`;
}

const line = l => html`<ol class="tl">${l.map(r => r.s ? stayRow(r.s) : planRow(r))}</ol>`;
/** Cronología de una ciudad. Cada día lleva a su guía, que cuenta el resto. */
function days(c) {
  const l = F.agenda(S, { city: c.id });
  return html`${pagoKey(l)}${fechas(S, c).map(d => { const x = l.filter(r => r.day === d); return html`<section class="jornada"><h2 class="h day">${D.weekday(d)} <em>${D.dayMonth(d)}</em></h2>${puerta(d, c.id)}${x.length ? line(x) : html`<p class="dim">Sin planes fijos.</p>`}</section>`; })}`;
}

// ---------- Viaje ----------
export function trip(q) {
  const solo = S.cities.some(c => c.scope === 'solo'), sc = q.get('tramo') === 'solo' && solo ? 'solo' : 'family', cs = S.cities.filter(c => c.scope === sc);
  return html`${head('VIAJE', cs.length ? D.range(cs[0].arrives, cs.at(-1).departs) : '', false, admin() ? add('new-event', 'Agregar al itinerario') : '')}
  <div class="pad">${solo ? html`<div class="tabs two"><a href="#/viaje" aria-current="${String(sc === 'family')}">EN FAMILIA</a><a href="#/viaje?tramo=solo" aria-current="${String(sc === 'solo')}">SOLO</a></div>` : ''}
  ${cs.map(c => { const t = S.events.filter(e => (F.link(e, S.cities)?.to === c || e.city_id === c.id && ['vuelo', 'tren', 'traslado'].includes(e.kind) && e.day <= c.arrives) && e.status !== 'cancelado').sort(L.byTime); return html`${t.map(e => html`<a class="hop" href="#/evento/${e.id}">${icon(e.kind === 'vuelo' ? 'plane' : 'train')}<span><b>${e.title}</b><small>${D.dayMonth(e.day)} · ${e.starts ? `${e.starts}${e.ends ? ' → ' + e.ends : ''}` : 'horario por definir'}</small></span>${e.previous ? html`<em class="chip pendiente">Cambió</em>` : e.status !== 'confirmado' ? chip(e.status) : ''}</a>`)}
    <a class="stop" href="#/ciudad/${c.id}">${cover(c)}<span><strong>${dot(c.name.toUpperCase())}</strong><small>${D.range(c.arrives, c.departs)} · ${D.daysBetween(c.arrives, c.departs)} noches</small></span></a>`; })}
  ${S.events.filter(e => !e.city_id && e.scope === sc).sort(L.byTime).map(e => html`<a class="hop" href="#/evento/${e.id}">${icon('plane')}<span><b>${e.title}</b><small>${D.dayMonth(e.day)} · ${e.starts || ''}${e.ends ? ' → ' + e.ends : ''}</small></span>${e.previous ? html`<em class="chip pendiente">Cambió</em>` : ''}</a>`)}</div>`;
}
export const cityPage = id => { const c = city(id); return c ? cityView(c, c.arrives, false) : gone(); };
export const gone = () => html`${head('NO ESTÁ')}<div class="pad">${empty('No encontramos esto', 'Puede que se haya quitado o que tu cuenta no tenga acceso.')}</div>`;
const fact = (k, v) => v ? html`<div class="kv"><dt>${k}</dt><dd>${v}</dd></div>` : '';
const sync = r => r._local ? html`<p class="dim">Guardado en este teléfono, pendiente de enviar.</p>` : admin() && r.sync_state === 'pendiente' ? html`<p class="dim">Pendiente de conciliar con el documento maestro.</p>` : '';
/** Estado informado por el proveedor. Siempre con fuente y hora, y nunca en lugar del horario oficial. */
function live(e) {
  const f = S.flight_status.find(x => x.event_id === e.id), v = e.details?.en_vivo, link = v && /^https:/.test(v.enlace) ? html`<a class="btn ghost" href="${v.enlace}" target="_blank" rel="noopener">${v.nombre || 'Ver en vivo'}</a>` : '';
  const train = e.kind === 'tren', red = e.details?.tren?.red, on = train ? settings().trenes?.[red] : settings().vuelos, title = train ? 'ESTADO DEL TREN' : 'ESTADO DEL VUELO';
  if (e.status !== 'confirmado' || !(train ? red : e.kind === 'vuelo')) return link && html`<div class="row">${link}</div>`;
  if (!f) return on || link ? html`<section class="live"><small>${title}</small><p class="dim">${on ? `Aparece acá desde ${{ uk: '2 horas', fr: '1 hora' }[red] || '24 horas'} antes de salir.` : `Consultalo en el sitio oficial el día del ${train ? 'viaje' : 'vuelo'}.`}</p>${link}</section>` : '';
  const x = L.flightView(f, new Date(), train), tiles = L.cargables(e, f), side = (t, p) => html`<div><small>${t}</small><strong>${p.time || '—'}</strong><small>${p.was ? html`<s>${p.was}</s> ` : ''}${p.real ? 'real' : p.was ? 'estimada' : ''}</small></div>`;
  return html`<section class="live ${x.tone}"><small>${title}</small><b class="st">${x.label}</b><div class="clock">${side('SALIDA', x.dep)}${x.arr.time ? html`<i></i>${side('LLEGADA', x.arr)}` : ''}</div>${x.why ? html`<p>${x.why.es ? html`Motivo: ${x.why.es}. ` : 'Motivo informado: '}<span class="dim" lang="en">«${x.why.en}»</span></p>` : ''}
  <dl>${fact('Andén', tiles.includes('anden') ? '' : x.dep.platform)}${fact('Andén de llegada', x.arr.platform)}${fact('Terminal', x.dep.terminal)}${fact('Puerta', tiles.includes('puerta') ? '' : x.dep.gate)}${fact('Terminal de llegada', x.arr.terminal)}${fact('Puerta de llegada', x.arr.gate)}${fact('Cinta de equipaje', tiles.includes('cinta') ? '' : x.arr.belt)}</dl>
  <p class="dim">${f.source} · consultado el ${D.stamp(f.checked_at)}.${x.old ? ' Puede estar desactualizado.' : ''} Confirmalo en las pantallas ${train ? 'de la estación' : 'del aeropuerto'}.</p>${link}</section>`;
}
const changed = e => e.previous ? html`<div class="alert"><b>Cambió el horario</b><p><s>${e.previous.starts}${e.previous.ends ? ' → ' + e.previous.ends : ''}</s> &nbsp; <strong>${e.starts}${e.ends ? ' → ' + e.ends : ''}</strong></p><small>${e.previous.source || ''}</small></div>` : '';
export function eventPage(id) {
  const e = S.events.find(x => x.id === id); if (!e) return gone();
  if (['tour', 'actividad', 'comida'].includes(e.kind)) return activityPage(e);
  const d = e.details || {}, move = ['vuelo', 'tren', 'traslado'].includes(e.kind), at = e.starts && D.instant(e.day, e.starts, e.tz), to = e.ends && D.instant(e.end_day || e.day, e.ends, e.end_tz || e.tz), docs = L.docsFor(e, tickets()), c = city(e.city_id), guiado = F.caminos(e, 'ida', S.lodgings).length > 0;
  const lead = d.anticipacion_min, be = at && lead ? new Date(at - lead * 60000) : null, home = move && F.base(e, S), out = home && !d.salida_alojamiento ? F.exit(e, home) : null;
  return html`${head(e.kind.toUpperCase(), D.longDay(e.day), true, admin() ? html`<button class="round" data-act="edit-event" data-id="${e.id}" aria-label="Editar">${icon('edit')}</button>` : '')}
  <section class="hero low">${d.foto ? pic(d.foto) : cover(c)}<div class="shade"></div><div class="when"><strong class="t">${e.title}</strong></div></section>
  <div class="pad"><p class="states">${chip(e.status)}${pagoTag(e.id)}</p>${saleNote(e.details?.venta, eventSale(e))}
  ${changed(e)}
  ${e.starts ? html`<div class="clock"><div><small>${move ? 'SALIDA' : 'EMPIEZA'}</small><strong>${e.starts}</strong><small>${d.desde || ''}</small></div>${e.ends ? html`<i>${to && at ? D.duration(at, to) : ''}</i><div><small>${move ? 'LLEGADA' : 'TERMINA'}</small><strong>${e.ends}</strong><small>${d.hasta || ''}${e.end_day && e.end_day !== e.day ? ` · ${D.dayMonth(e.end_day)}` : ''}</small></div>` : ''}</div><p class="dim">Horario oficial, en hora local de cada lugar.</p>` : ''}
  ${move ? html`${casillas(e, L.cargables(e, estado(e)))}${live(e)}${embarque(e)}` : ''}
  ${be ? html`<div class="tip"><small>RECOMENDACIÓN DE LA APP, NO ES UN HORARIO OFICIAL</small><p>Estar en ${d.desde || e.place || 'el lugar'} a las <b>${D.localTime(e.tz, be)}</b>${D.localDay(e.tz, be) !== e.day ? ' del día anterior' : ''}.</p>${d.salida_alojamiento ? html`<p>Salir del alojamiento a las <b>${d.salida_alojamiento}</b>.</p>` : out?.leave ? html`<p>Salir de ${home.name} a las <b>${D.localTime(e.tz, out.leave)}</b>${D.localDay(e.tz, out.leave) !== e.day ? ' del día anterior' : ''}.${guiado ? '' : ` Calcula unos ${out.min} min de viaje, estimados por distancia.`}</p>` : ''}</div>` : ''}
  ${e.description ? html`<p>${e.description}</p>` : ''}
  ${indicaciones(e)}
  <dl>${fact('Lugar', e.place)}${fact('Proveedor', e.provider)}${fact('Servicio', d.servicio)}${fact('Terminal', d.terminal)}${fact('Asientos', d.asientos)}${fact('Equipaje', d.equipaje)}${fact('Duración', d.duracion)}${fact('Recorrido', d.recorrido)}${fact('Notas', d.notas)}</dl>
  ${bloque(docs)}<div class="row">${docs.map(x => html`<a class="btn" href="#/doc/${x.id}">${icon('ticket')} ${x.passenger || x.title}</a>`)}${e.maps_query || e.place ? html`<a class="btn ghost" href="${gdir(e.maps_query || e.place)}" target="_blank" rel="noopener">${icon('nav')} Cómo llegar</a>` : ''}${d.enlace && /^https:/.test(d.enlace) ? html`<a class="btn ghost" href="${d.enlace}" target="_blank" rel="noopener">Sitio oficial</a>` : ''}${has('bitacora') ? html`<button class="btn ghost" data-act="new-memory" data-event="${e.id}">${icon('cam')} Guardar recuerdo</button>` : ''}</div>${['vuelo', 'tren'].includes(e.kind) && e.status !== 'cancelado' && has('herramientas') ? html`<a class="line" href="#/mas/ayuda/${e.kind}?ref=${e.id}">${icon('ojo', 'hot')}<span><b>¿Algo salió mal?</b><small>Si lo perdiste, lo cancelaron o está demorado</small></span>${icon('next')}</a>` : ''}${missing('event_id', e)}${backstage(e, 'events')}</div>`;
}
// ---------- Fichas de alojamientos y actividades ----------
export const shots = r => { const f = (r.details?.fotos || []).filter(p => p?.path), one = r.photo_path || r.details?.foto; return f.length || !one ? f : [{ path: one }]; };
/** Imagen del barrio o la ciudad para un alojamiento sin fotos propias. En cuanto se carga una real, deja de usarse. */
const stand = r => !shots(r).length && r.details?.ilustrativa?.path ? r.details.ilustrativa : null;
/** Encabezado con las fotos propias. Sin fotos, una actividad muestra la ciudad y un alojamiento su imagen ilustrativa, siempre aclarado; sin ninguna, queda el nombre. */
function top(r, c, kind) {
  const l = shots(r), table = r.checkin_date ? 'lodgings' : 'events', like = table === 'lodgings' && stand(r);
  if (!l.length && !like && table === 'lodgings') return html`<section class="plain">${kind ? html`<small>${kind}</small>` : ''}<strong class="t">${r.name}</strong></section>`;
  return html`<section class="hero tall">${l.length ? html`<div class="slides" ${l.length > 1 ? raw('tabindex="0"') : ''} role="group" aria-label="Fotos de ${r.name || r.title}">${l.map((p, i) => html`<figure><button data-act="photo" data-t="${table}" data-id="${r.id}" data-n="${i}" aria-label="Ampliar la foto ${i + 1} de ${l.length}">${pic(p.path, '', p.title || '', p.pos)}</button></figure>`)}</div>` : like ? pic(like.path, '', '', like.pos) : cover(c)}<div class="shade"></div>
    ${l.length > 1 ? html`<div class="nth" aria-hidden="true">1 / ${l.length}</div><div class="dots" hidden>${l.map((p, i) => html`<i class="${i ? '' : 'on'}" data-t="${p.title || ''}"></i>`)}</div>` : ''}
    <div class="when"><small>${kind}</small><strong class="t">${r.name || r.title}</strong><span class="cap">${l.length ? l[0].title || '' : like ? `Imagen ilustrativa${like.title ? ` · ${like.title}` : ''}` : c ? `Foto de ${c.name}` : ''}</span></div></section>`;
}
const block = (t, v) => v ? html`<section><h2 class="h">${t}</h2>${v}</section>` : '';
export const bullets = l => l?.length ? html`<ul class="dots-l">${l.map(x => html`<li>${x}</li>`)}</ul>` : '';
export const specs = l => { const x = l.filter(([, v]) => v); return x.length ? html`<dl class="specs">${x.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : ''; };
const SITE = [[/(^|\.)booking\.com$/, 'Ver en Booking'], [/(^|\.)airbnb\.[a-z.]+$/, 'Ver en Airbnb'], [/(^|\.)civitatis\.com$/, 'Ver en Civitatis']];
export const site = u => { if (!/^https:/.test(u || '')) return ''; let h; try { h = new URL(u).hostname; } catch { return ''; } return html`<a class="btn ghost" href="${u}" target="_blank" rel="noopener">${SITE.find(([r]) => r.test(h))?.[1] || 'Sitio oficial'}</a>`; };
/** Mapa de un punto. `id` separa un mapa de otro al volver a dibujar. */
export const spot = (r, at, name, to) => has('mapa') && Number.isFinite(at?.lat) && Number.isFinite(at?.lng) ? html`<div id="map" class="one" data-city="ficha-${r.id}" data-lat="${at.lat}" data-lng="${at.lng}" data-name="${name}" data-to="${to || ''}" role="region" aria-label="Mapa: ${name}"></div>` : '';
const point = (r, name) => spot(r, r.details, name, r.maps_query || r.address || r.place);
/** Ícono de cada servicio según cómo está escrito. El orden importa: «lavavajillas» antes que «lava», «aire» antes que «cocina». */
const SERVICE = [[/wi-?fi|internet/i, 'wifi'], [/lavavajilla/i, 'dish'], [/lavarropa|lavander|secarropa/i, 'washer'], [/aire acond/i, 'air'], [/ventilador/i, 'fan'], [/calefac|estufa/i, 'heat'], [/ascensor/i, 'lift'], [/caja fuerte/i, 'safe'], [/locker|candado/i, 'lock'], [/equipaje|valija/i, 'case'],
  [/recepci|24 h/i, 'bell'], [/estacionamiento|cochera/i, 'parking'], [/balc[oó]n|terraza|patio|jard/i, 'balcony'], [/monta[nñ]a|vista/i, 'peak'], [/\btv\b|televis/i, 'tv'], [/juego/i, 'dice'], [/cafetera|pava|desayuno/i, 'cup'], [/heladera/i, 'fridge'], [/cocina|microondas/i, 'pot'], [/restaurante/i, 'fork'], [/\bbar\b/i, 'pint'], [/entrada|llave/i, 'door'], [/ba[nñ]o|ducha/i, 'bath']];
const services = l => html`<ul class="serv">${l.map(x => html`<li>${icon(SERVICE.find(([r]) => r.test(x))?.[1] || 'check')}<span>${x}</span></li>`)}</ul>`;
const papers = (l, none) => l.length ? l.map(x => html`<a class="btn ghost" href="#/doc/${x.id}">${icon('ticket')} ${x.passenger || x.title}</a>`) : admin() ? html`<p class="dim">${none}</p>` : '';
/** Procedencia y conciliación: solo para quien administra, plegadas al final. */
const backstage = (r, table) => admin() ? html`<details class="fold"><summary>Administración</summary><button class="btn ghost" data-act="add-photos" data-t="${table}" data-id="${r.id}">${icon('image')} Agregar fotos</button>${r.source ? html`<p class="dim">Fuente: ${r.source}</p>` : ''}${r.details?.por_completar?.length ? html`<p class="dim">Datos por completar:</p>${bullets(r.details.por_completar)}` : ''}${sync(r)}</details>` : r._local ? sync(r) : '';
export const credit = l => l.map(p => p.title ? `${p.title}, ${p.credit}` : p.credit).join('; ');
const credits = r => { const l = shots(r).filter(p => p.credit), like = stand(r); if (like?.credit) return html`<p class="credit">Imagen ilustrativa: ${like.title ? `${like.title}, ` : ''}${like.credit}</p>`; return l.length ? html`<p class="credit">Fotos: ${credit(l)}</p>` : ''; };
const RESERVE = { confirmado: 'Reserva confirmada', alternativa: 'Alternativa', pendiente: 'Por confirmar', cancelado: 'Cancelada' };
/** Horario tal como lo informa el alojamiento, con su ventana. Sin horario queda solo el día. */
const hour = (t, v, day) => html`<div><small>${t}</small>${v ? html`<strong class="${v.length > 5 ? 'span' : ''}">${v}</strong>` : ''}<small>${D.weekday(day)} ${D.dayMonth(day)}</small></div>`;
const phone = t => { const m = /\+\d[\d ()-]{6,}\d/.exec(t || ''); return m ? html`<a class="btn ghost" href="tel:${m[0].replace(/[^+\d]/g, '')}">${icon('chat')} Llamar</a>` : ''; };

const other = (id, t) => { const x = S.lodgings.find(l => l.id === id); return x ? html`<a class="link" href="#/alojamiento/${x.id}">${t}: ${x.name}</a>` : ''; };
/** Primero lo que se disfruta y se consulta en viaje. Lo que falta averiguar queda en Administración y las gestiones, en Pendientes. */
export function lodgingPage(id, ver) {
  const l = S.lodgings.find(x => x.id === id); if (!l) return gone();
  const open = F.choices(S).find(g => g.opts.includes(l)), end = open && admin() && deadline(open.opts), c = city(l.city_id), d = l.details || {}, n = D.daysBetween(l.checkin_date, l.checkout_date), docs = tickets().filter(x => x.lodging_id === l.id), link = site(d.enlace);
  return html`${head('ALOJAMIENTO', c?.name, true, admin() ? html`<button class="round" data-act="edit-lodging" data-id="${l.id}" aria-label="Editar">${icon('edit')}</button>` : '')}
  ${top(l, c, d.unidad || '')}<div class="pad">
  <p class="stay"><b>${D.range(l.checkin_date, l.checkout_date)}</b><span>${n} ${n === 1 ? 'noche' : 'noches'}</span><span class="chip ${open || F.dropped(l) ? 'pendiente' : l.status}">${open ? 'Falta elegir' : F.dropped(l) ? 'No elegida' : RESERVE[l.status] || l.status}</span>${pagoTag(l.id)}</p>
  ${open ? html`<div class="tip"><small>ES UNA DE ${open.opts.length} OPCIONES</small><p>${either(open.opts)}.${end ? ` Hay que decidir hasta el ${D.dateText(end.day)}.` : ''}</p><a class="link" href="#/elegir/${l.city_id}">${admin() ? 'Comparar y elegir' : 'Ver las opciones'}</a></div>` : ''}${F.dropped(l) ? dropNote(l) : ''}
  ${l.status === 'cancelado' ? html`<div class="tip"><small>YA NO ES NUESTRO ALOJAMIENTO</small><p>${[d.cancelacion?.fecha && `Se canceló el ${D.dayMonth(d.cancelacion.fecha).toLowerCase()}.`, admin() && d.cancelacion?.motivo].filter(Boolean).join(' ')}</p>${other(d.cancelacion?.reemplazo, 'Ver el actual')}</div>` : ''}
  ${d.resumen ? html`<p class="lead">${d.resumen}</p>` : ''}
  <div class="clock">${hour('CHECK-IN', l.checkin_time, l.checkin_date)}<i>${icon('arrow')}</i>${hour('CHECK-OUT', l.checkout_time, l.checkout_date)}</div>
  ${deEstadia(l, ver)}
  ${d.servicios?.length ? block('SERVICIOS', services(d.servicios)) : ''}
  ${l.address || d.zona ? block('DÓNDE QUEDA', html`${l.address ? html`<p>${l.address}</p>` : ''}${d.zona ? html`<p class="dim">${d.zona}</p>` : ''}${l.address ? html`<button class="link" data-act="copy" data-v="${l.address}">Copiar dirección</button>` : ''}${point(l, l.name)}`) : ''}
  ${l.address ? html`<div class="row"><a class="btn" href="${gdir(l.maps_query || l.address)}" target="_blank" rel="noopener">${icon('nav')} Cómo llegar</a></div>` : ''}
  ${l.instructions ? block('CÓMO ENTRAR', html`<p class="pre">${l.instructions}</p>`) : ''}
  ${d.condiciones?.length ? block('INFORMACIÓN IMPORTANTE', bullets(d.condiciones)) : ''}
  ${d.recomendaciones?.length ? block('CONSEJOS PRÁCTICOS', bullets(d.recomendaciones)) : ''}
  ${l.contact ? block('CONTACTO', html`<p>${l.contact}</p>${phone(l.contact)}`) : ''}
  ${link || docs.length ? html`<div class="row">${link}${docs.map(x => html`<a class="btn ghost" href="#/doc/${x.id}">${icon('ticket')} ${x.title}</a>`)}</div>` : ''}
  ${admin() ? other(d.anterior, 'Reserva anterior') : ''}${credits(l)}${backstage(l, 'lodgings')}</div>`;
}
/** Un imperdible puede ser un texto o { titulo, texto }. */
const sights = l => html`<ol class="sights">${l.map(x => typeof x === 'string' ? html`<li><p>${x}</p></li>` : html`<li><p><b>${x.titulo}</b>${x.texto || ''}</p></li>`)}</ol>`;
/** Qué viene antes y después ese mismo día, para ubicar la visita en el itinerario. */
function around(e) {
  const l = S.events.filter(x => x.day === e.day && x.scope === e.scope && !['cancelado', 'libre'].includes(x.status)).sort(L.byTime), i = l.findIndex(x => x.id === e.id), near = [[l[i - 1], 'ANTES'], [l[i + 1], 'DESPUÉS']].filter(([x]) => x);
  return near.length ? block('ESE DÍA', html`<div class="near">${near.map(([x, t]) => html`<a href="#/evento/${x.id}">${shots(x)[0] ? pic(shots(x)[0].path) : ''}<span><small>${t}${x.starts || x.part ? ` · ${x.starts || x.part.toUpperCase()}` : ''}</small><b>${x.title}</b></span></a>`)}</div>${e.city_id ? html`<a class="btn ghost" href="#/dia/${e.city_id}/${e.day}">Ver la guía del día</a>` : ''}`) : '';
}
/** Tours, visitas y comidas: primero el lugar, después nuestra visita y lo práctico. Los traslados conservan su propia pantalla. */
function activityPage(e) {
  const d = e.details || {}, c = city(e.city_id), docs = L.docsFor(e, tickets()), at = e.starts && D.instant(e.day, e.starts, e.tz), be = at && d.anticipacion_min ? new Date(at - d.anticipacion_min * 60000) : null, tour = e.kind === 'tour';
  return html`${head({ tour: 'TOUR', comida: 'PARA COMER' }[e.kind] || 'VISITA', D.longDay(e.day), true, admin() ? html`<button class="round" data-act="edit-event" data-id="${e.id}" aria-label="Editar">${icon('edit')}</button>` : '')}
  ${top(e, c, c?.name || '')}<div class="pad">${changed(e)}
  ${e.description ? html`<p class="lead">${e.description}</p>` : ''}
  ${bloque(docs)}<div class="row">${e.maps_query || e.place ? html`<a class="btn" href="${gdir(e.maps_query || e.place)}" target="_blank" rel="noopener">${icon('nav')} Cómo llegar</a>` : ''}${papers(docs, e.status === 'confirmado' && tour ? 'Falta el bono oficial.' : '')}</div>
  ${d.imperdibles?.length ? block('NO TE PIERDAS', sights(d.imperdibles)) : ''}
  ${d.recorrido ? block('EL RECORRIDO', html`<p class="pre">${d.recorrido}</p>`) : ''}
  ${d.curiosidad ? html`<aside class="fact"><small>¿SABÍAS QUE…?</small><p>${d.curiosidad}</p></aside>` : ''}
  <section class="ours"><h2 class="h">NUESTRA VISITA <small class="st ${e.status}">${LABEL[e.status] || e.status}</small></h2>${pagoTag(e.id)}${saleNote(e.details?.venta, eventSale(e))}
  <div class="clock ${be || e.ends ? '' : 'one'}"><div><small>${e.starts ? 'EMPIEZA' : 'MOMENTO'}</small><strong>${e.starts || e.part || 'A definir'}</strong><small>${D.weekday(e.day)} ${D.dayMonth(e.day)}</small></div>${be ? html`<i></i><div><small>LLEGAR A LAS</small><strong>${D.localTime(e.tz, be)}</strong><small>${d.anticipacion_de ? `lo pide ${d.anticipacion_de}` : 'recomendación de la app'}</small></div>` : e.ends ? html`<i></i><div><small>TERMINA</small><strong>${e.ends}</strong></div>` : ''}</div>
  ${d.visita ? html`<p>${d.visita}</p>` : ''}${specs([['Idioma', d.idioma], ['Van', d.participantes], ['Termina en', d.termina], ['Salir del alojamiento', d.salida_alojamiento], ['Con', e.provider]])}${d.notas ? html`<p class="pre">${d.notas}</p>` : ''}</section>
  ${indicaciones(e)}
  ${e.place ? block(d.encuentro ? 'PUNTO DE ENCUENTRO' : 'DÓNDE QUEDA', html`<p>${d.encuentro || d.direccion || e.place}</p>${point(e, e.place)}`) : ''}
  ${d.duracion || d.horarios || d.acceso || d.reserva || d.practica?.length ? block('PARA ORGANIZARSE', html`<dl>${fact(tour ? 'Dura' : 'Tiempo sugerido', d.duracion)}${fact('Horarios', d.horarios)}${fact('Entrada', d.reserva)}${fact('Acceso', d.acceso)}</dl>${bullets(d.practica)}${d.verificado ? html`<p class="dim">Datos del sitio oficial, revisados el ${D.dayMonth(d.verificado).toLowerCase()} de ${d.verificado.slice(0, 4)}. Conviene confirmarlos antes de ir.</p>` : ''}`) : ''}
  ${d.contacto ? block('CONTACTO', html`<p>${d.contacto}</p>${phone(d.contacto)}`) : ''}
  <div class="row">${site(d.enlace)}${has('bitacora') ? html`<button class="btn ghost" data-act="new-memory" data-event="${e.id}">${icon('cam')} Guardar recuerdo</button>` : ''}</div>
  ${around(e)}${missing('event_id', e)}${credits(e)}${backstage(e, 'events')}</div>`;
}

// ---------- Explorar ----------
export function explore(q) {
  if (!has('explorar')) return html`${head('EXPLORAR', '', false)}<div class="pad">${empty('Muy pronto')}</div>`;
  const cid = q.get('ciudad') || now().city?.id || S.cities[0]?.id, cat = q.get('tipo'), all = S.places.filter(p => p.city_id === cid), l = all.filter(p => !cat || p.category === cat), link = (a, b) => `#/explorar?ciudad=${a}${b ? '&tipo=' + encodeURIComponent(b) : ''}`;
  return html`${head('EXPLORAR', '', false, add('new-place', 'Agregar un lugar'))}<div class="pad"><div class="pills">${S.cities.map(c => html`<a href="${link(c.id)}" aria-current="${String(c.id === cid)}">${c.short}</a>`)}</div>
  <button class="btn wide" data-act="nearby" data-city="${cid}">${icon('compass')} ¿Qué hacemos ahora?</button><div id="nearby"></div>${has('mapa') ? html`<a class="btn ghost wide" href="#/grupo">${icon('pin')} ¿Dónde están?</a>` : ''}
  ${has('mapa') && all.some(p => p.lat != null) ? html`<div id="map" data-city="${cid}" data-cat="${cat || ''}" role="region" aria-label="Mapa de lugares"></div>` : ''}
  ${all.length ? html`<div class="pills">${[null, ...new Set(all.map(p => p.category))].map(x => html`<a href="${link(cid, x)}" data-cat="${x || ''}" aria-current="${String((cat || null) === x)}">${x || 'Todo'}</a>`)}</div>` : ''}
  <div id="places">${placeList(l)}</div></div>`;
}
export const groupHead = () => head('¿DÓNDE ESTÁN?', 'SOLO PARA EL GRUPO');
/** Pone, cambia o saca el aviso de Inicio sin volver a dibujar la pantalla. */
export const showBanner = main => { const box = main.querySelector('[data-grupo-aviso]'); if (box) box.innerHTML = String(banner()); };
const seeking = () => html`<div class="seek-box" data-grupo-aviso>${banner()}</div>`;
export const placeList = l => l.length ? l.map(placeRow) : empty('Todavía no hay lugares acá', 'Sumá el primero con el botón +.');
export const placeRow = (p, extra) => { const v = S.place_votes.filter(x => x.place_id === p.id), mine = v.some(x => x.user_id === me().user_id); return html`<div class="place"><a href="#/lugar/${p.id}">${pic(p.photo_path)}<span><small class="lime">${p.category}</small><b>${p.name}</b><small>${typeof extra === 'string' ? extra : p.note || ''}</small><small class="who">${v.map(x => person(x.user_id)?.initials).filter(Boolean).join(' · ')}</small></span></a><button class="round ${mine ? 'on' : ''}" data-act="vote" data-id="${p.id}" aria-pressed="${String(mine)}" aria-label="Quiero ir a ${p.name}">${icon('star')}</button></div>`; };
export function placePage(id) {
  const p = S.places.find(x => x.id === id); if (!p) return gone(); const c = city(p.city_id), v = S.place_votes.filter(x => x.place_id === id).map(x => person(x.user_id)?.display_name).filter(Boolean), mine = p.created_by === me().user_id || admin();
  return html`${head(p.category.toUpperCase(), c.name, true, mine ? html`<button class="round" data-act="edit-place" data-id="${id}" aria-label="Editar">${icon('edit')}</button>` : '')}<section class="hero low">${p.photo_path ? pic(p.photo_path) : cover(c)}<div class="shade"></div><div class="when"><strong class="t">${p.name}</strong></div></section>
  <div class="pad">${p.note ? html`<p class="lead">${p.note}</p>` : ''}<dl>${fact('Dirección', p.address)}${fact('Quieren ir', v.join(', '))}${fact('Lo sumó', person(p.created_by)?.display_name)}${fact('Dato revisado', p.source_date && D.dayMonth(p.source_date) + ' ' + p.source_date.slice(0, 4))}</dl><p class="dim">Horarios sin verificar: consultalos antes de ir.</p>
  <div class="row"><a class="btn" href="${gmap([p.name, p.address || c.name].join(', '))}" target="_blank" rel="noopener">${icon('pin')} Google Maps</a>${p.source_url ? html`<a class="btn ghost" href="${p.source_url}" target="_blank" rel="noopener">Fuente</a>` : ''}${mine ? html`<button class="btn ghost" data-act="del" data-t="places" data-id="${id}">Eliminar</button>` : ''}</div></div>`;
}

// ---------- Documentos ----------
const KIND = { pasaje: 'Pasajes', reserva: 'Reservas', entrada: 'Entradas', recibo: 'Comprobantes', asistencia: 'Asistencia', otro: 'Otros' };
const whenOf = e => `${D.weekday(e.day)} ${D.dayMonth(e.day)}${e.starts ? ` · ${e.starts}` : ''}`;
const people = l => html`<div class="who-docs">${l.map(d => html`<a href="#/doc/${d.id}">${d.passenger || 'Ver'}</a>`)}</div>`;
export function docs(q) {
  const tipo = q.get('tipo') || '', evento = q.get('evento') || '', all = tickets(), ev = S.events.find(e => e.id === evento), kinds = Object.keys(KIND).filter(k => all.some(d => d.kind === k));
  const nx = evento ? null : L.nextTicket(S.events, all, forced() ? D.instant(forced(), '00:00', D.HOME_TZ) : new Date());
  return html`${head('DOCS', '', false, add(admin() ? 'upload-docs' : 'new-receipt', admin() ? 'Subir documentos' : 'Agregar un comprobante'))}<div class="pad">
  ${nx ? html`<section class="next-t"><small>PRÓXIMO PASAJE</small><a href="#/evento/${nx.e.id}"><strong>${nx.e.title}</strong><span>${whenOf(nx.e)}${nx.e.provider ? ` · ${nx.e.provider}` : ''}</span></a>${people(nx.docs)}</section>` : ''}
  <label class="search">${icon('search')}<span class="vh">Buscar documentos</span><input id="doc-q" type="search" placeholder="Buscar por ciudad, persona o empresa" autocomplete="off" enterkeyhint="search"></label>
  ${kinds.length > 1 ? html`<div class="pills">${['', ...kinds].map(k => html`<button data-act="doc-kind" data-v="${k}" aria-pressed="${String(k === tipo)}">${KIND[k] || 'Todo'}</button>`)}</div>` : ''}
  ${ev ? html`<p class="dim">${ev.title} · <a href="#/docs">ver todos</a></p>` : ''}<div id="doc-list" data-tipo="${tipo}" data-evento="${evento}">${docList({ tipo, evento })}</div></div>`;
}
/** Lista por ciudad. Con una búsqueda o un filtro se abren todas las secciones con resultados. */
export function docList({ tipo = '', evento = '', texto = '' } = {}) {
  const ev = S.events.find(e => e.id === evento), words = L.norm(texto).split(/\s+/).filter(Boolean);
  const hay = d => { const e = S.events.find(x => x.id === d.event_id); return L.norm([d.title, d.passenger, KIND[d.kind], city(d.city_id)?.name || 'generales', e && [e.title, e.provider, e.details?.servicio, D.dayMonth(e.day)].join(' ')].join(' ')); };
  const l = (ev ? L.docsFor(ev, tickets()) : tickets()).filter(d => (!tipo || d.kind === tipo) && words.every(w => hay(d).includes(w)));
  const open = JSON.parse(sessionStorage.getItem('docs') || '[]'), nx = L.nextTicket(S.events, tickets()), first = nx && (nx.docs[0].city_id || ''), all = !!(words.length || tipo || evento);
  return l.length ? L.docGroups(l, S.events, S.cities).map(g => html`<details class="city-docs" data-c="${g.id}" ${all || open.includes(g.id) || (!sessionStorage.getItem('docs') && g.id === first) ? raw('open') : ''}><summary>${g.name}<small>${g.items.length} ${g.items.length === 1 ? 'documento' : 'documentos'}</small></summary>${g.items.map(docRow)}</details>`)
    : empty(words.length ? 'Sin resultados' : 'No hay documentos', words.length ? 'Probá con otra palabra.' : 'Los que tengas habilitados aparecen acá.');
}
function docRow(r) {
  const d = r.docs[0], many = r.docs.length > 1, info = [r.event && whenOf(r.event), !many && d.passenger, many && `${r.docs.length} pasajeros`, r.kind !== 'pasaje' && KIND[r.kind], r.docs.some(x => !x.path) && 'archivo sin subir'].filter(Boolean).join(' · '), body = html`${icon(r.kind === 'pasaje' ? 'ticket' : 'folder', 'lime')}<span><b>${r.title}</b><small>${info}</small></span>`;
  return many ? html`<div class="doc-many"><div class="line doc">${body}</div>${people(r.docs)}</div>` : html`<a class="line doc" href="#/doc/${d.id}">${body}${icon('next')}</a>`;
}
export function docPage(id) {
  const d = S.documents.find(x => x.id === id); if (!d) return gone();
  const others = d.event_id ? tickets().filter(x => x.event_id === d.event_id && x.kind === d.kind && x.passenger) : [];
  return html`${head(d.kind.toUpperCase(), d.passenger || '', true, admin() ? html`<button class="round" data-act="edit-doc" data-id="${id}" aria-label="Editar">${icon('edit')}</button>` : '')}<div class="pad"><p class="lead">${d.title}</p>
  ${others.length > 1 ? html`<div class="pills">${others.map(o => html`<a href="#/doc/${o.id}" aria-current="${String(o.id === id)}">${o.passenger}</a>`)}</div>` : ''}
  ${deDocumento(d)}${d.path ? html`<div class="row">${d.code_box ? html`<button class="btn" data-act="code" data-id="${id}">${icon('ticket')} Mostrar código</button>` : ''}<button class="btn ghost" data-act="save-doc" data-id="${id}">${icon('down')} Guardar original</button></div><div id="pdf" data-id="${id}" aria-label="Documento"><p class="dim">Abriendo…</p></div>` : empty('Falta subir el archivo', admin() ? 'Subilo desde Docs con el botón +.' : '')}${sync(d)}</div>`;
}

// ---------- Más ----------
const item = (h, i, t, s) => html`<a class="line" href="#/mas/${h}">${icon(i, 'lime')}<span><b>${t}</b><small>${s}</small></span>${icon('next')}</a>`;
const widget = (h, cls, label, big, sub, extra = '') => html`<a class="w ${cls}" href="#/mas/${h}">${extra}<small>${label}</small><strong>${big}</strong><span>${sub}</span></a>`;
/** En viaje va arriba de todo; antes, al final. */
const sos = () => has('herramientas') ? html`<a class="sos" href="#/mas/ayuda">${icon('sos')}<span><b>Algo salió mal</b><small>Qué hacer y a quién llamar</small></span>${icon('next')}</a>` : '';
export function more(state, r, valija) {
  const p = prefs.get(), from = p.from || 'EUR', to = p.to || 'ARS', v = L.convert(1, from, to, r?.rates), done = new Set(S.journal.filter(j => j.kind === 'mision').map(j => j.mission_id)).size, pints = S.journal.filter(j => j.kind === 'pinta').length, mem = S.journal.filter(j => ['recuerdo', 'descubrimiento'].includes(j.kind)), last = mem.find(j => j.photo_path)?.photo_path || settings().recuerdos || S.cities[0]?.cover_path;
  return html`${head('MÁS', '', false)}<div class="pad">${now().name === 'durante' ? sos() : ''}<div class="widgets">
  ${has('herramientas') ? widget('cambio', 'wide lime-w', 'CONVERSOR', v == null ? `${from} a ${to}` : `1 ${from} = ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: v < 10 ? 3 : 0 }).format(v)} ${to}`, r ? `Tipo del ${r.date}` : 'Euros, libras, francos, dólares y pesos', icon('swap')) : ''}
  ${has('juegos') ? html`${widget('pintas', '', (settings().pints || 'Registro voluntario').toUpperCase(), pints, pints === 1 ? 'pinta en familia' : 'pintas en familia', icon('pint'))}${widget('misiones', '', 'PASAPORTE DE AVENTURAS', html`${done}<em>/${S.missions.length}</em>`, 'misiones cumplidas', icon('check'))}` : ''}
  ${has('bitacora') ? widget('bitacora', 'wide photo', 'NUESTROS RECUERDOS', mem.length || 'EMPEZAR', mem.length ? (mem.length === 1 ? 'recuerdo guardado' : 'recuerdos guardados') : 'Fotos, anécdotas y descubrimientos', html`${pic(last)}<i class="shade"></i>`) : ''}</div>
  <div class="list">${item('valija', 'case', 'Valija', valija)}${has('herramientas') ? html`${item('frases', 'chat', 'Frases útiles', 'Funcionan sin conexión')}${item('paises', 'compass', 'Fichas por país', 'Moneda, enchufes, propinas')}` : ''}${pays() && has('presupuesto') ? item('presupuesto', 'lock', 'Presupuesto', 'Privado') : ''}</div>
  ${S.tasks.length ? html`<a class="line" href="#/pendientes">${icon('check', 'lime')}<span><b>Pendientes del viaje</b><small>${tasks().filter(t => !t.on_site).length} por resolver</small></span>${icon('next')}</a>` : ''}
  <section><h2 class="h">CONFIGURACIÓN</h2><div class="list small">${item('offline', 'down', 'Viaje sin conexión', state)}${item('avisos', 'bell', 'Notificaciones', 'Recordatorios y cambios de horario')}${item('cuenta', 'user', 'Mi cuenta', me()?.display_name)}${item('preferencias', 'gear', 'Preferencias', 'Monedas e instalación')}</div></section>
  ${now().name === 'durante' ? '' : sos()}
  ${admin() ? html`<a class="lab" href="#/mas/admin">Laboratorio y administración</a>` : ''}</div>`;
}
const ROLE = { admin: 'Administrador', budget: 'Familia y presupuesto familiar', family: 'Familia' };
const coverCredits = () => { const l = S.cities.flatMap(c => c.editorial?.portada || []).filter(p => p?.credit); return l.length ? html`<p class="credit">Fotos de la portada: ${l.map(p => p.title ? `${p.title}, ${p.credit}` : p.credit).join('; ')}</p>` : ''; };
export function account(email) { return html`${head('MI CUENTA')}<div class="pad"><div class="me">${face(me(), 'big')}<div class="row"><button class="btn ghost" data-act="my-photo">${icon('cam')} ${me()?.photo_path ? 'Cambiar foto' : 'Poner mi foto'}</button>${me()?.photo_path ? html`<button class="link" data-act="my-photo-off">Quitar</button>` : ''}</div></div><dl>${fact('Nombre', me()?.display_name)}${fact('Correo', email)}${fact('Permiso', ROLE[me()?.role])}</dl><button class="btn ghost wide" data-act="logout">Cerrar sesión</button><p class="dim">Al salir se borra la copia del viaje guardada en este teléfono.</p>${coverCredits()}${settings().hero_credit && !S.cities.some(c => c.editorial?.portada?.length) ? html`<p class="credit">Foto de inicio: ${settings().hero_credit}${settings().recuerdos_credit ? html`<br>Foto de recuerdos: ${settings().recuerdos_credit}` : ''}</p>` : ''}</div>`; }
export const CUR = { EUR: '🇪🇺', GBP: '🇬🇧', CHF: '🇨🇭', USD: '🇺🇸', ARS: '🇦🇷' };
const curOpt = s => Object.entries(CUR).map(([c, flag]) => html`<option value="${c}" ${c === s ? raw('selected') : ''}>${flag} ${c}</option>`);
export function preferences() { const p = prefs.get(); return html`${head('PREFERENCIAS')}<div class="pad"><h2 class="h">CONVERSOR</h2><div class="conv two"><label>De<select data-pref="from">${curOpt(p.from || 'EUR')}</select></label><label>A<select data-pref="to">${curOpt(p.to || 'ARS')}</select></label></div><p class="dim">Se abre siempre con estas monedas. Se guardan solo en este teléfono.</p><h2 class="h">INSTALACIÓN</h2><a class="btn ghost wide" href="#/bienvenida">Instalar y activar notificaciones</a></div>`; }

// ---------- Bienvenida ----------
/** st: { installed, ios, samsung, canInstall, push: 'on'|'off'|'blocked'|'none', offline: { have, total } } */
export function welcome(st) {
  const step = (n, ok, t, body) => html`<li class="${ok ? 'ok' : ''}"><i>${ok ? icon('check') : n}</i><div><b>${t}</b>${ok ? html`<p class="dim">Listo.</p>` : body}</div></li>`;
  const how = st.canInstall ? html`<p>Queda como una aplicación más, sin pasar por ninguna tienda.</p><button class="btn" data-act="install">Instalar</button>`
    : st.ios ? html`<ol class="how"><li>Abrí esta página en Safari y tocá Compartir.</li><li>Elegí “Agregar a inicio”.</li><li>Abrí la app desde el ícono nuevo e ingresá otra vez.</li></ol>`
      : st.samsung ? html`<ol class="how"><li>Tocá el menú ≡ de Samsung Internet.</li><li>Elegí “Agregar página a” y después “Pantalla de inicio”.</li><li>Abrí la app desde el ícono nuevo.</li></ol>`
        : html`<ol class="how"><li>Tocá el menú ⋮ del navegador.</li><li>Elegí “Instalar aplicación” o “Agregar a la pantalla principal”.</li><li>Abrí la app desde el ícono nuevo.</li></ol>`;
  const push = st.push === 'blocked' ? html`<p>Están bloqueadas en este teléfono. Se habilitan en Ajustes › Notificaciones.</p>` : st.push === 'none' ? html`<p>${st.ios ? 'En iPhone se activan desde la app ya instalada.' : 'Este navegador no las admite. Probá con Chrome o Samsung Internet.'}</p>` : html`<p>Recordatorios y cambios de horario. Las podés apagar cuando quieras.</p><button class="btn" data-act="push-on">Activar</button>`;
  return html`${head('BIENVENIDA', settings().tagline || '', false)}<div class="pad"><p class="lead">Hola, ${me()?.display_name}. En unos pocos pasos el viaje queda en tu teléfono.</p><ol class="steps">
  ${step(1, st.installed, 'Instalar la app', how)}${has('push') && settings().vapid ? step(2, st.push === 'on', 'Activar las notificaciones', push) : ''}${step(has('push') && settings().vapid ? 3 : 2, st.offline.total > 0 && st.offline.have >= st.offline.total, 'Descargar el viaje', html`<p>Para ver pasajes, horarios y fotos sin conexión.</p><a class="btn ghost" href="#/mas/offline">Ir a la descarga</a>`)}</ol>
  <button class="btn wide ghost" data-act="welcome-done">Entrar al viaje</button><p class="dim">Podés volver a esta pantalla desde Más › Preferencias.</p></div>`;
}
export const guide = kind => S.guides.filter(g => g.kind === kind);
export function countries() { return html`${head('PAÍSES')}<div class="pad">${guide('pais').map(g => html`<details><summary>${g.title}</summary><dl>${Object.entries(g.body).filter(([k]) => !['cc', 'tz'].includes(k)).map(([k, v]) => fact(k, v))}${g.body.tz ? fact('Diferencia con Argentina', (h => h === 0 ? 'Misma hora' : `${h > 0 ? '+' : ''}${h} h durante el viaje`)(tzdiff(g.body.tz))) : ''}</dl><p class="credit">${g.checked_on ? `Revisado el ${D.dayMonth(g.checked_on)} ${g.checked_on.slice(0, 4)}. ` : ''}${/^https:/.test(g.source || '') ? html`<a href="${g.source}" target="_blank" rel="noopener">Fuente</a>` : ''}</p></details>`)}</div>`; }
const tzdiff = tz => { const at = D.instant(settings().start || D.localDay(), '12:00', D.HOME_TZ); return (D.offset(tz, at) - D.offset(D.HOME_TZ, at)) / 60; };
const LANGS = [['en', 'Inglés'], ['fr', 'Francés'], ['de', 'Alemán']];
export function phrases() { const lang = { FR: 'fr', LU: 'fr', CH: 'de', AT: 'de', DE: 'de' }[now().city?.country_code] || 'en'; return html`${head('FRASES')}<div class="pad">${guide('frases').map(g => html`<details><summary>${g.title}</summary>${(g.body.grupos || []).map(x => html`<h2 class="h">${x.t.toUpperCase()}</h2>${x.f.map(([a, b, c]) => html`<div class="phrase"><span><small>${a}</small><b lang="${g.body.lang || ''}">${b}</b>${c ? html`<small>${c}</small>` : ''}</span>${g.body.lang ? html`<button class="round" data-act="say" data-lang="${g.body.lang}" data-v="${b}" aria-label="Escuchar: ${b}">${icon('sound')}</button>` : ''}</div>`)}`)}</details>`)}
  <section class="form"><h2 class="h">TRADUCIR OTRA FRASE</h2><label for="tr-text">En español</label><textarea id="tr-text" rows="2" maxlength="500"></textarea><label for="tr-to">A</label><select id="tr-to">${LANGS.map(([k, n]) => html`<option value="${k}" ${k === lang ? raw('selected') : ''}>${n}</option>`)}</select><button class="btn" data-act="translate">Abrir en Google Translate</button><p class="dim">El texto se envía a Google. Necesita conexión, salvo que tengas los idiomas descargados en su app.</p></section></div>`; }
export function rates(r) { const p = prefs.get(); return html`${head('CONVERSOR')}<div class="pad"><div class="conv"><label>Importe<input id="amt" type="number" inputmode="decimal" min="0" value="10"></label><label>De<select id="from">${curOpt(p.from || 'EUR')}</select></label><label>A<select id="to">${curOpt(p.to || 'ARS')}</select></label></div><output id="conv">—</output><p class="dim" id="rate-info">${r ? '' : 'Buscando el tipo de cambio…'}</p><p class="dim">Es una referencia. El débito real depende de tu tarjeta, impuestos y comisiones.</p><p class="moral">Pero recordá: el que convierte no se divierte 😉</p></div>`; }
export function notices(push, valija) { const l = alerts(), soon = S.reminders.filter(r => !r.en_resumen && new Date(r.fires_at) > new Date()).slice(0, 8), ch = S.events.filter(e => e.previous); return html`${head('NOTIFICACIONES', '', true, admin() ? add('new-reminder', 'Agregar recordatorio') : '')}<div class="pad">${push}
  ${ch.length ? html`<h2 class="h">CAMBIOS DE HORARIO</h2>${ch.map(e => html`<a class="line" href="#/evento/${e.id}">${icon('plane', 'hot')}<span><b>${e.title}</b><small>${D.dayMonth(e.day)} · antes ${e.previous.starts}, ahora ${e.starts}</small></span>${icon('next')}</a>`)}` : ''}
  <h2 class="h">RECIBIDOS</h2>${l.length ? l.map(r => { const a = r.task ? 'a href="#/pendientes"' : r.event_id && S.events.some(e => e.id === r.event_id) ? `a href="#/evento/${r.event_id}"` : r.clave?.startsWith('valija:') ? 'a href="#/mas/valija"' : admin() && r.scope === 'solo' && /^(Para decidir: |No se puede comparar)/.test(r.title) ? 'a href="#/mas/admin?ver=sincro"' : 'div'; return html`<${raw(a)} class="line">${icon('bell')}<span><b>${r.title}</b><small>${r.clave?.startsWith('valija:') ? valija : r.body || ''} ${D.stamp(r.fires_at)}</small></span></${raw(a.split(' ')[0])}>`; }) : html`<p class="dim">No hay avisos.</p>`}
  ${soon.length ? html`<h2 class="h">PRÓXIMOS</h2>${soon.map(r => html`<div class="line">${icon('cal')}<span><b>${r.title}</b><small>${D.stamp(r.fires_at)}, hora de este teléfono</small></span>${admin() && !r.clave ? html`<button class="round" data-act="del" data-t="reminders" data-id="${r.id}" aria-label="Eliminar">${icon('x')}</button>` : ''}</div>`)}` : ''}</div>`; }
/** Tamaños como los muestra el teléfono: un MB es un millón de bytes. */
const mb = n => n > 0 ? Math.max(1, Math.round(n / 1e5)) / 10 : 0, say = n => `${n.toLocaleString('es-AR', { minimumFractionDigits: n < 10 ? 1 : 0, maximumFractionDigits: 1 })} MB`;
export const size = (n, approx) => (approx ? 'unos ' : '') + say(mb(n));
/** Lo que falta sale de restar lo que se muestra, para que las tres cifras siempre cierren. */
export const left = s => (s.approx ? 'unos ' : '') + say(Math.max(0.1, Math.round((mb(s.bytes) - mb(s.haveBytes)) * 10) / 10));
export function offline(s, q) { const all = s.have >= s.total, docs = mb(s.docBytes); return html`${head('SIN CONEXIÓN')}<div class="pad"><p class="lead" id="dl" role="status">${all ? 'Todo el viaje está en este teléfono.' : `Falta descargar ${left(s)}.`}</p><progress max="${s.bytes || s.total || 1}" value="${s.bytes ? s.haveBytes : s.have}"></progress>
  <dl class="peso"><div><dt>Peso total</dt><dd>${size(s.bytes, s.approx)}</dd></div><div><dt>Ya descargado</dt><dd>${all ? say(mb(s.bytes)) : s.have ? say(mb(s.haveBytes)) : 'Nada'}</dd></div><div><dt>Falta</dt><dd>${all ? 'Nada' : left(s)}</dd></div></dl>
  <p class="dim">Son ${s.total} archivos: ${say(docs)} de documentos y ${say(Math.max(0, Math.round((mb(s.bytes) - docs) * 10) / 10))} de fotos.${s.approx ? ' Es una estimación: el tamaño exacto aparece con conexión.' : ''} La app en sí ocupa unos 4 MB más.</p>
  <button class="btn wide" data-act="download">${icon('down')} ${all ? 'Volver a comprobar' : 'Descargar lo que falta'}</button>
  <label class="check"><input type="checkbox" data-keep ${prefs.get().mantener ? raw('checked') : ''}> Mantener viaje descargado</label><p class="dim">Baja solo lo nuevo al abrir la app o al recuperar la conexión. Con la app cerrada no se actualiza: los teléfonos no lo permiten.</p>
  ${s.total && s.have >= s.total ? html`<p>Para probarlo, activá el modo avión, cerrá la app y volvé a abrirla. Los datos, las fotos y los pasajes tienen que verse igual. El mapa y el clima necesitan conexión.</p>` : ''}
  <p class="dim">Última sincronización: ${S.at ? D.stamp(S.at) : 'nunca'}.</p><p class="dim">El teléfono puede borrar estos archivos si le falta espacio. Guardá aparte los pasajes imprescindibles con “Guardar original”.</p><p class="dim">Si te quitan el acceso mientras estás sin conexión, la copia local se borra la próxima vez que la app se conecte.</p>
  <h2 class="h">CAMBIOS SIN ENVIAR</h2>${q.length ? q.map(o => html`<div class="alert"><b>${{ insert: 'Nuevo', update: 'Edición', delete: 'Eliminación' }[o.op]} · ${o.table}</b><p>${o.error === 'conflicto' ? 'Otra persona cambió esto antes. Elegí qué versión queda.' : o.error || 'Se envía solo al recuperar la conexión.'}</p>${o.error ? html`<div class="row"><button class="btn" data-act="retry" data-n="${o.n}">Usar la mía</button><button class="btn ghost" data-act="discard" data-n="${o.n}">Descartar la mía</button></div>` : ''}</div>`) : html`<p class="dim">Está todo enviado.</p>`}</div>`; }

// ---------- Juegos y bitácora ----------
export function missions() {
  const done = S.journal.filter(j => j.kind === 'mision'), l = S.missions, n = new Set(done.map(j => j.mission_id)).size;
  return html`${head('PASAPORTE', `AVENTURAS · ${n} DE ${l.length} EN FAMILIA`, true, admin() ? add('new-mission', 'Agregar misión') : '')}<div class="pad"><progress max="${l.length || 1}" value="${n}"></progress><p class="dim">Tocá el círculo para sellarla. Todas son opcionales; las secretas aparecen al llegar a cada ciudad.</p>${l.map(m => { const d = done.filter(j => j.mission_id === m.id), mine = d.find(j => j.user_id === me().user_id); return html`<div class="line ${d.length ? 'ok' : ''}"><button class="tick ${mine ? 'on' : ''}" data-act="mission" data-id="${m.id}" aria-pressed="${String(!!mine)}" aria-label="${m.title}">${icon('check')}</button><span><b>${m.title}</b><small>${[m.secret && 'Secreta', city(m.city_id)?.name, m.hint].filter(Boolean).join(' · ')}</small>${d.length ? html`<small class="lime">${d.map(j => person(j.user_id)?.display_name).join(', ')}</small>` : ''}${mine ? html`<button class="link" data-act="edit-memory" data-id="${mine.id}">${plain(mine) ? 'Agregar foto o anécdota' : 'Editar foto o anécdota'}</button>` : ''}</span></div>`; })}</div>`;
}
/** Un registro sin foto, lugar ni comentario. */
export const plain = j => !j.photo_path && !j.body && !j.place;
export function pints() {
  const l = S.journal.filter(j => j.kind === 'pinta'), mine = l.filter(j => j.user_id === me().user_id).length, others = S.members.filter(m => m.active && m.user_id !== me().user_id), name = settings().pints || 'Registro voluntario';
  return html`${head('PINTAS', name.toUpperCase())}<div class="pad"><div class="counter"><button class="round big" data-act="pint-less" aria-label="Quitar una" ${mine ? '' : raw('disabled')}>${icon('minus')}</button><output aria-label="Tus pintas">${mine}</output><button class="round big on" data-act="pint-add" aria-label="Sumar una">${icon('plus')}</button></div>
  ${others.length ? html`<div class="people">${others.map(m => html`<div>${m.photo_path ? face(m) : ''}<strong>${l.filter(j => j.user_id === m.user_id).length}</strong><small>${m.display_name}</small></div>`)}</div>` : ''}<p class="dim">Un registro voluntario, sin metas ni ganadores.</p>${[...l].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map(entry)}</div>`;
}
const entry = j => { const own = j.user_id === me().user_id, bare = plain(j), text = j.kind === 'mision' ? S.missions.find(m => m.id === j.mission_id)?.title || 'Misión' : j.kind === 'pinta' ? 'Una pinta' : ''; return html`<article class="entry ${bare ? 'bare' : ''}">${pic(j.photo_path, '', j.body || 'Foto')}<div><small>${[person(j.user_id)?.display_name, city(j.city_id)?.name, j.place, j.kind === 'pinta' && D.dayMonth(j.day)].filter(Boolean).join(' · ')}</small>${text ? html`<b>${icon(j.kind === 'pinta' ? 'pint' : 'check', 'lime')} ${text}</b>` : ''}${j.body ? html`<p>${j.body}</p>` : ''}</div>${own ? html`<div class="acts"><button class="link" data-act="edit-memory" data-id="${j.id}">${bare ? 'Agregar detalles' : 'Editar'}</button><button class="link" data-act="drop-memory" data-id="${j.id}">Eliminar</button></div>` : ''}</article>`; };
/** Las pintas sin detalles se resumen en un renglón por día, para no tapar los recuerdos. */
const dayEntries = l => { const few = l.filter(j => j.kind === 'pinta' && plain(j)); return html`${l.filter(j => !few.includes(j)).map(entry)}${few.length ? html`<a class="line" href="#/mas/pintas">${icon('pint', 'lime')}<span><b>${few.length} ${few.length === 1 ? 'pinta' : 'pintas'}</b></span>${icon('next')}</a>` : ''}`; };
export function journal() { const l = [...S.journal].sort((a, b) => a.day.localeCompare(b.day) || String(a.created_at).localeCompare(String(b.created_at))), ds = [...new Set(l.map(j => j.day))]; return html`${head('RECUERDOS')}<div class="pad"><div class="shoot"><button class="btn cam" data-act="shoot">${icon('cam')} Sacar foto</button><button class="btn ghost" data-act="gallery">${icon('image')} Galería</button><button class="btn ghost" data-act="new-memory">${icon('edit')} Escribir</button></div>${l.some(j => j.photo_path) ? html`<button class="btn ghost wide" data-act="show">Ver como presentación</button>` : ''}${ds.length ? ds.map(d => html`<h2 class="h day">${D.weekday(d)} <em>${D.dayMonth(d)}</em></h2>${dayEntries(l.filter(j => j.day === d))}`) : empty('Todavía no hay recuerdos', 'Las fotos, misiones y descubrimientos se ordenan solos acá.')}</div>`; }
function after() { return html`<section class="cover short">${front()}<div class="shade"></div><div class="cover-top">${brand()}${user()}</div><div class="count"><p>LO QUE VIVIMOS</p><strong class="w">${S.cities.length}</strong><em>CIUDADES</em></div></section>${has('bitacora') ? journal() : ''}`; }

// ---------- Presupuesto ----------
const fmt = (n, c) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: c, currencyDisplay: 'code' }).format(n);
/** «≈» marca todo lo que no es un débito real ni un precio en dólares. */
const usd = v => v.usd == null ? (v.falta ? 'Falta el importe' : 'Sin cotización') : `${v.approx ? '≈ ' : ''}${fmt(v.usd, 'USD')}`;
const net = x => Number(x.amount) - Number(x.refunded || 0);
/** El importe original, cuando agrega algo al que ya se muestra en dólares. */
const own = x => x.amount == null || (x.currency === 'USD' && (x.usd_charged == null || Number(x.usd_charged) === Number(x.amount))) ? '' : fmt(net(x), x.currency);
const owns = o => Object.entries(o).map(([c, n]) => fmt(n, c)).join(' · ');
const inUsd = s => s.n && s.n === s.faltan.length + s.sinCotizacion.length ? '—' : `${s.approx ? '≈ ' : ''}${fmt(s.usd, 'USD')}`;
const onlyUsd = o => Object.keys(o).every(c => c === 'USD');
const STATE = { pagado: 'pagado', pendiente: 'pendiente de cobro', estimado: 'estimado' };
const rubro = c => (c = actual(c)) === 'Actividades' ? 'Excursiones y actividades' : c;
/** Los renglones que quedaron abiertos: siguen así después de editar un gasto o de salir y volver. */
const abiertos = new Set();
export const abierto = d => abiertos[d.open ? 'add' : 'delete'](d.dataset.g);
export function budget(q, r) {
  if (!pays()) return gone();
  const solo = admin() && q.get('tramo') === 'solo', sc = solo ? 'solo' : 'family', l = S.expenses.filter(e => e.scope === sc), b = S.budgets.find(x => x.scope === sc), live = l.filter(e => !e.alternative), open = F.choices(S).flatMap(g => g.opts.map(x => x.id));
  const of = (...s) => L.sum(live.filter(e => s.includes(e.status)), r?.rates), all = L.sum(live, r?.rates), paid = of('pagado'), left = of('pendiente', 'estimado');
  const total = (cls, name, s, extra = '') => html`<section class="total ${cls}"><small>${name}</small><strong>${inUsd(s)}</strong>${onlyUsd(s.own) ? '' : html`<span class="own">${owns(s.own)}</span>`}${extra}</section>`;
  const part = (name, s) => s.n ? html`<div class="kv"><dt>${name}</dt><dd>${inUsd(s)}${onlyUsd(s.own) ? '' : html`<span class="own">${owns(s.own)}</span>`}</dd></div>` : '';
  const due = live.filter(e => e.status !== 'pagado' && e.due_on).sort((a, c) => a.due_on.localeCompare(c.due_on));
  const row = (e, sin) => { const v = L.value(e, r?.rates), back = Number(e.refunded || 0); return html`<button class="line" data-act="edit-expense" data-id="${e.id}"><span><b>${e.concept}</b><small>${[sin !== 'category' && rubro(e.category), sin !== 'city_id' && city(e.city_id)?.name, e.paid_on && D.dayMonth(e.paid_on), e.payer && `pagó ${e.payer}`, back && `reintegro ${fmt(back, e.currency)}`, e.covers?.some(x => open.includes(x)) ? e.alternative ? 'la otra opción, no suma' : 'falta elegir: por ahora suma esta' : e.alternative && 'alternativa, no suma'].filter(Boolean).join(' · ')}</small></span><b class="amt ${e.alternative ? '' : e.status}">${usd(v)}${own(e) ? html`<span class="own">${own(e)}</span>` : ''}<small>${e.alternative ? 'alternativa' : STATE[e.status]}${v.real ? ' · débito real' : ''}</small></b></button>`; };
  // Cada renglón dice cuánto se pagó y cuánto falta; al tocarlo se abre ahí mismo con sus gastos.
  const int = n => n.toLocaleString('es-AR'), sinDato = s => [s.faltan && `${s.faltan} sin importe`, s.sinCotizacion && `${s.sinCotizacion} sin cotización`].filter(Boolean).join(' y '), more = s => sinDato(s) && (s.known ? ` + ${sinDato(s)}` : `: ${sinDato(s)}`);
  const says = (cls, word, s, whole) => s.n ? html`<span class="${cls}">${word}${whole || !s.known ? '' : html` <b>${s.approx ? '≈ ' : ''}${int(s.usd)}</b>`}${more(s)}</span>` : '';
  const group = (key, k, its, s, mx) => { const { all, total: t, paid: p, left: f } = s, id = `${sc}|${key}|${k}`, w = x => (x / mx * 100).toFixed(1) + '%', order = e => e.alternative ? 2 : e.status === 'pagado' ? 1 : 0;
    return html`<details class="rubro" data-g="${id}" ${abiertos.has(id) ? raw('open') : ''}><summary><b>${k}</b><strong>${p.known + f.known ? `${all.approx ? '≈ ' : ''}${int(t)}` : '—'}</strong>${icon('next')}<i style="--p:${w(p.exact)};--w:${w(all.usd)}"></i><small>${says('ya', f.n ? 'Pagado' : 'Todo pagado', p, !f.n)}${says('falta', p.n ? 'Falta pagar' : 'Todo por pagar', f, !p.n)}</small></summary>
    <div class="desglose">${[...its].sort((a, c) => order(a) - order(c)).map(e => row(e, key))}<p class="suma"><span>Suma</span><b>${inUsd(all)}${onlyUsd(all.own) ? '' : html`<span class="own">${owns(all.own)}</span>`}</b></p>${sinDato({ faltan: all.faltan.length, sinCotizacion: all.sinCotizacion.length }) ? html`<p class="dim">No incluye ${[...all.faltan, ...all.sinCotizacion].map(e => e.concept).join(', ')}: ${all.faltan.length ? 'todavía no se sabe el importe' : 'falta la cotización'}.</p>` : ''}</div></details>`; };
  const groups = (key, name) => { const rows = [...new Set(live.map(e => name(e[key])))].map(k => { const its = l.filter(e => name(e[key]) === k); return [k, its, L.split(its, r?.rates)]; }).sort((a, c) => c[2].all.usd - a[2].all.usd), mx = rows[0]?.[2].all.usd || 1; return html`<div class="rubros-l">${rows.map(([k, its, s]) => group(key, k, its, s, mx))}</div>`; };
  return html`${head('PRESUPUESTO', 'SOLO VISIBLE PARA QUIEN TIENE PERMISO', true, add('new-expense', 'Registrar gasto'))}<div class="pad">${admin() ? html`<div class="tabs two"><a href="#/mas/presupuesto" aria-current="${String(!solo)}">EN FAMILIA</a><a href="#/mas/presupuesto?tramo=solo" aria-current="${String(solo)}">SOLO</a></div>` : ''}
  <div class="shoot"><button class="btn cam" data-act="shoot-expense">${icon('cam')} Foto del ticket</button><button class="btn ghost" data-act="shoot-expense" data-galeria="1">${icon('image')} Galería</button><button class="btn ghost" data-act="new-expense">${icon('edit')} Escribir</button></div>
  ${total('todo', 'COSTO TOTAL ESTIMADO', all)}
  ${all.faltan.length ? html`<div class="alert"><b>El total todavía no incluye</b><p>${all.faltan.map(e => e.concept).join(', ')}.</p><small>Falta saber ${all.faltan.length === 1 ? 'su importe' : 'sus importes'}.</small></div>` : ''}
  ${all.sinCotizacion.length ? html`<div class="alert"><b>Faltan cotizaciones</b><p>${all.sinCotizacion.length === 1 ? 'Hay 1 gasto' : `Hay ${all.sinCotizacion.length} gastos`} en otra moneda sin sumar a los totales. Se completa al conectarte.</p></div>` : ''}
  ${total('pagado', 'YA PAGAMOS', paid)}${total('pendiente', 'FALTA PAGAR', left, left.n ? html`<dl>${part('Pendiente de cobro', of('pendiente'))}${part('Estimado', of('estimado'))}</dl>` : '')}
  <p class="dim">${all.approx || !r ? html`<b>≈</b> es aproximado. ` : ''}${r ? html`Cotización del ${r.date}, de <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">ExchangeRate-API</a>. ` : ''}Sin ese signo, es el débito real o un precio en dólares. Suma solo lo registrado acá.</p>
  ${b?.initial ? html`<dl>${fact('Presupuesto inicial', fmt(b.initial, b.currency))}</dl>` : ''}${admin() ? html`<button class="link" data-act="edit-budget" data-v="${sc}">${b?.initial ? 'Cambiar' : 'Definir'} presupuesto inicial</button>` : ''}
  ${due.length ? html`<h2 class="h">PRÓXIMOS COBROS</h2>${due.map(e => html`<div class="line">${icon('cal', 'hot')}<span><b>${e.concept}</b><small>${D.dayMonth(e.due_on)}</small></span><b class="amt">${usd(L.value(e, r?.rates))}${own(e) ? html`<span class="own">${own(e)}</span>` : ''}</b></div>`)}` : ''}
  ${live.length ? html`<h2 class="h">POR CIUDAD <small>en USD</small></h2><p class="dim leyenda">Tocá un renglón para ver sus gastos.</p>${groups('city_id', x => city(x)?.name || 'General')}<h2 class="h">POR CATEGORÍA <small>en USD</small></h2>${groups('category', rubro)}` : ''}
  <h2 class="h">MOVIMIENTOS</h2>${l.length ? l.map(e => row(e)) : empty('Todavía no hay gastos', 'Sacale una foto a un ticket o escribí el importe.')}</div>`;
}

// ---------- Administración ----------
export const FEATURES = { explorar: 'Explorar', mapa: 'Mapa', herramientas: 'Herramientas', juegos: 'Juegos', bitacora: 'Bitácora', presupuesto: 'Presupuesto', push: 'Notificaciones push' };
export const stagePage = (r, body) => admin() && r ? html`${head(r.data.titulo, 'SOLO ADMINISTRACIÓN')}${body}` : gone();
/** Una línea que dice si los datos están a salvo, y qué hacer si no. */
function backup(r) {
  if (!r) return html`<p class="dim">No se pudo consultar. Probá con conexión.</p>`;
  if (!r.conectado) return html`<p class="dim">Todavía sin conectar: los datos no se están copiando a otro lugar.</p><button class="btn ghost" data-act="backup-connect">Conectar Dropbox</button>`;
  const x = r.resumen, late = !r.ultimo_ok || Date.now() - new Date(r.ultimo_ok) > 2 * 864e5;
  return html`<p class="${r.error || late && r.ultimo_ok ? 'err' : 'dim'}">${r.error || (r.ultimo_ok ? `Último completo: ${D.stamp(r.ultimo_ok)}, con ${x.filas} registros y ${x.archivos} archivos (${Math.round(x.bytes / 1e6)} MB).` : 'Copiando por primera vez. Puede tardar unos minutos.')}</p>${r.error && r.ultimo_ok ? html`<p class="dim">Último completo: ${D.stamp(r.ultimo_ok)}.</p>` : ''}
  <p class="dim">Se hace solo en Dropbox${r.cuenta ? ` (${r.cuenta})` : ''}: una vez por día, y cada seis horas durante el viaje.</p><div class="row"><button class="btn ghost" data-act="backup-now">Respaldar ahora</button>${r.error ? html`<button class="btn ghost" data-act="backup-connect">Volver a conectar</button>` : ''}</div>`;
}
/** Una diferencia en palabras de todos los días: qué dice cada lado y si hay algo que hacer. */
function diferencia(d) {
  const v = t => t == null || t === '' ? 'no lo dice' : String(t).replace(/\b\d{4}-\d\d-\d\d\b/g, x => D.dateText(x)), app = d.tipo === 'cambio desde la app' || d.tipo === 'falta en el maestro';
  const maestro = d.tipo === 'falta en el maestro' ? 'no lo menciona' : d.tipo === 'cambio desde la app' ? 'todavía no tiene este cambio' : d.tipo === 'texto quitado del maestro' ? `ya no dice: ${v(d.antes)}` : v(d.maestro);
  const enApp = d.tipo === 'falta en la app' ? 'no está' : d.tipo === 'texto quitado del maestro' ? 'lo sigue teniendo' : d.tipo === 'texto del maestro' && !d.firme ? d.detalle ? `no encuentro ${d.detalle}` : 'puede estar contado distinto' : app && !d.app ? 'ya no está' : v(d.app);
  const vos = d.para_vos ? d.tipo === 'falta en la app' ? 'pedile a ChatGPT o a Claude que lo cargue, o que lo descarte si ya no va.' : 'decile a ChatGPT o a Claude cuál de los dos vale. Con eso se corrige.' : d.auto ? 'nada. Se corrige solo.' : app || d.origen === 'app' ? 'nada. ChatGPT lo anota en el maestro.' : 'nada. ChatGPT lo revisa y lo carga si hace falta.';
  return html`<details class="alert dif" ${d.para_vos ? raw('open') : ''}><summary><b>${d.titulo}</b></summary><p><small>El maestro:</small> ${maestro}</p><p><small>La app:</small> ${enApp}</p><p><small>Vos:</small> ${vos}</p></details>`;
}
/** Maestro y app: primero si hay algo que decidir; lo demás se resuelve sin quien administra y va plegado. */
function sincro(r) {
  if (!r) return html`<p class="dim">No se pudo consultar. Probá con conexión.</p>`;
  if (!r.conectado) return html`<p class="dim">Todavía sin conectar: nadie está comparando el documento maestro con la app.</p>`;
  const l = r.diferencias, tuyas = l.filter(d => d.para_vos), otras = l.filter(d => !d.para_vos), old = !r.ultima_comprobacion || Date.now() - new Date(r.ultima_comprobacion) > 3 * 36e5, n = tuyas.length;
  return html`<p class="${r.error || n || old ? 'err' : 'dim'}">${!r.ultima_comprobacion ? r.error || 'Todavía no se hizo la primera comprobación.' : r.error ? `No se pudo comparar. ${r.error} Se vuelve a intentar solo.` : old ? 'Hace más de tres horas que no se compara.' : n ? `${n === 1 ? 'Hay un dato' : `Hay ${n} datos`} para que decidas.` : 'Todo en orden. No tenés que hacer nada.'}</p>
  <p class="dim">La app compara sola el documento maestro con lo que está cargado, cada media hora. Te avisa únicamente si tenés que decidir algo.${r.ultima_comprobacion ? ` Última vez: ${D.stamp(r.ultima_comprobacion)}.` : ''}</p>
  ${tuyas.map(diferencia)}${otras.length ? html`<details class="more"><summary>En curso, sin nada que hacer de tu parte (${otras.length})</summary>${otras.map(diferencia)}</details>` : ''}
  <button class="btn ghost" data-act="sincro-now">Comparar ahora</button>
  <details class="more"><summary>Detalle técnico</summary><p class="dim">${r.resumen ? `${r.resumen.registros} registros contra ${r.resumen.filas} filas y ${r.resumen.frases} frases.` : ''} ${r.ultima_sincro ? `Última coincidencia verificada: ${D.stamp(r.ultima_sincro)}.` : ''} <b>Este dispositivo:</b> ${S.at ? `al día con la app desde ${D.stamp(S.at)}` : 'sin comprobar todavía'}.</p>${r.historial.map(h => html`<p class="dim"><small>${D.stamp(h.at)}</small> ${({ diferencia: 'Apareció: ', resuelta: 'Coincide: ', aplicada: 'Cargado solo: ', descartada: 'Descartada: ', error: 'Falla: ' })[h.tipo] || ''}${h.texto}</p>`)}</details>`;
}
export function adminPage(log, shows = [], copy = null, sin = null, resumen = '') {
  if (!admin()) return gone();
  return html`${head('LABORATORIO', 'SOLO ADMINISTRACIÓN')}<div class="pad"><h2 class="h">PERSONAS</h2>${S.members.map(m => html`<details class="member"><summary>${face(m)}<span>${m.display_name}<small>${{ admin: 'Administrador', budget: 'Familia y presupuesto', family: 'Familia' }[m.role]} · ${m.active ? (m.access_from ? `desde el ${D.dayMonth(m.access_from)} ${m.access_from.slice(0, 4)}` : 'con acceso') : 'sin acceso'}</small></span></summary>${m.user_id === me().user_id ? html`<p class="dim">Es tu cuenta.</p>` : html`<div class="row"><button class="btn ${m.active ? 'ghost' : ''}" data-act="toggle-member" data-id="${m.user_id}">${m.active ? 'Quitar acceso' : 'Habilitar'}</button><button class="btn ghost" data-act="edit-member" data-id="${m.user_id}">Editar</button>${m.role === 'admin' ? '' : html`<button class="btn ghost" data-act="new-key" data-id="${m.user_id}">Cambiar clave</button>`}</div>${Object.entries(FEATURES).map(([k, n]) => html`<label class="check"><input type="checkbox" data-flag="${k}" data-id="${m.user_id}" ${L.feature(m, settings(), k) ? raw('checked') : ''}> ${n}</label>`)}`}</details>`)}
  <button class="btn wide" data-act="new-account">Crear una cuenta</button><p class="dim">Queda sin acceso hasta que la habilites. <button class="link" data-act="link-member">Vincular una cuenta que ya existe</button></p>
  <h2 class="h">CONTENIDO</h2><div class="row"><button class="btn ghost" data-act="new-event">Actividad o traslado</button><button class="btn ghost" data-act="new-lodging">Alojamiento</button><button class="btn ghost" data-act="upload-docs">Documentos</button><button class="btn ghost" data-act="upload-media">Portadas</button><button class="btn ghost" data-act="import">Importar datos</button></div>
  <h2 class="h">ESTADO DE VUELOS</h2><p class="dim">${settings().vuelos ? 'El servicio responde. Se consulta solo, desde 24 horas antes de cada vuelo.' : 'Todavía sin conectar.'}</p><button class="btn ghost" data-act="test-flights">Probar el servicio</button>
  <h2 class="h">ESTADO DE TRENES</h2><p class="dim">${[['uk', 'Reino Unido'], ['ch', 'Suiza'], ['fr', 'Francia']].map(([k, n]) => `${n}: ${settings().trenes?.[k] ? 'conectado' : 'sin conectar'}`).join(' · ')}. Se consulta solo, cerca de cada salida.</p>
  <h2 class="h" id="sincro">SINCRONIZACIÓN</h2><div class="sincro">${sincro(sin)}</div>
  <h2 class="h">RESPALDO</h2>${backup(copy)}
  ${shows.length ? html`<h2 class="h">PRESENTACIONES</h2>${shows.map(s => html`<a class="btn ghost" href="#/mas/escena/${s.id}">${s.titulo}</a>`)}` : ''}
  ${resumen}<h2 class="h">PROBAR OTRO DÍA</h2><label class="sel">Ver la app como si fuera otro día<input type="date" data-day value="${forced() || ''}"></label>
  <h2 class="h">PARA CONCILIAR</h2><p class="dim">Cambios hechos en la app que todavía no se pasaron al documento maestro.</p>${log.length ? html`${log.map(c => html`<div class="alert"><b>${{ INSERT: 'Alta', UPDATE: 'Edición', DELETE: 'Baja' }[c.action]} · ${(c.after || c.before).title || (c.after || c.before).name || (c.after || c.before).concept}</b><p>${diff(c)}</p><small>${person(c.by_user)?.display_name || ''} · ${D.stamp(c.at)}</small><div class="row"><button class="btn ghost" data-act="reconcile" data-n="${c.id}">Ya está en el maestro</button></div></div>`)}<button class="btn ghost wide" data-act="copy-log">Copiar resumen</button>` : html`<p class="dim">No hay cambios pendientes.</p>`}</div>`;
}
const SKIP = ['version', 'sync_state', 'updated_at', 'updated_by', 'id'];
export const diff = c => c.action !== 'UPDATE' ? '' : Object.keys(c.after).filter(k => !SKIP.includes(k) && JSON.stringify(c.after[k]) !== JSON.stringify(c.before[k])).map(k => `${k}: ${JSON.stringify(c.before[k])} → ${JSON.stringify(c.after[k])}`).join('; ') || 'Sin cambios de contenido';

// ---------- Contenido anterior a la migración ----------
export function legacy(id) {
  const rows = S.legacy, r = rows.find(x => x.id === id);
  if (r) return html`${head(r.title.toUpperCase())}<div class="pad"><ol class="tl plain">${(Array.isArray(r.body) ? r.body : []).map(x => html`<li><i></i><div><b>${x.title}</b><small>${x.detail}</small></div></li>`)}</ol></div>`;
  return html`${head((rows[0].title || 'VIAJE').toUpperCase(), '', false)}<div class="pad">${rows.slice(1).map(x => html`<a class="stop" href="#/previo/${x.id}"><span><strong>${dot(x.title.toUpperCase())}</strong><small>${x.body?.[0]?.title || ''}</small></span></a>`)}<button class="btn ghost wide" data-act="logout">Cerrar sesión</button></div>`;
}
