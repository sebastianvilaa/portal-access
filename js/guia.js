// La guía de viaje: jornadas, bloques del día y alternativas. Un solo juego de componentes para todas las ciudades.
import { html, icon } from './ui.js';
import * as D from './dates.js';
import * as L from './logic.js';
import * as P from './plan.js';
import { S } from './store.js';
import { pic, city, gmap, forced, now, head, chip, shots, credit, planRow, stayRow, gone, bullets, specs, site, empty, dot, cover, spot, lodgeCard } from './views.js';

const NOMBRE = { manana: 'Mañana', mediodia: 'Mediodía', tarde: 'Tarde', atardecer: 'Atardecer', noche: 'Noche' };
const CONSEJO = { comer: 'fork', tomar: 'pint', clima: 'cloud', foto: 'cam', compras: 'bag', viaje: 'train', horario: 'clock' };
/** Falta la compra cuando así figura entre los pendientes de la propia actividad. */
const falta = e => [e.details?.pendientes || []].flat().some(t => /^comprar/i.test(t.texto || t));
/** «10:30» para el itinerario. Pendiente y opcional tienen que distinguirse de lo reservado sin leer la ficha. */
const estado = e => e.status === 'confirmado' ? ['confirmado', e.kind === 'tour' || e.provider ? 'Reserva confirmada' : 'Confirmado'] : e.status === 'pendiente' ? ['pendiente', falta(e) ? 'Entradas sin comprar' : 'Pendiente'] : e.status === 'opcional' ? ['opcional', 'Opcional'] : ['planificado', 'Planificado, sin reserva'];
/** En las listas alcanza la primera frase; el texto entero está en la ficha. */
const primera = t => t.split(/(?<=[.!?…])\s/)[0];
const donde = (x, c) => gmap(`${x.lugar || x.nombre}, ${c.name}`);

// ---------- Lugares ----------
/** Una visita del itinerario: abre su ficha completa. La primera reservada o prevista de cada bloque va en grande. */
function visita(e, big) {
  const [s, t] = estado(e), p = shots(e)[0], who = e.details?.participantes;
  return html`<a class="sitio visita ${s} ${big && p ? 'grande' : ''}" href="#/evento/${e.id}">${p ? pic(p.path, '', '', p.pos) : ''}<span>${e.starts ? html`<em class="hora">${e.starts}</em>` : ''}<b>${e.title}</b><small class="est">${t}${who ? ` · ${who}` : ''}</small>${e.previous?.starts ? html`<small class="changed">Horario modificado · antes ${e.previous.starts}</small>` : ''}${e.description ? html`<small class="txt">${primera(e.description)}</small>` : ''}</span>${icon('next')}</a>`;
}
/** Un lugar que no necesita reserva: una línea a la vista y el resto al tocarlo, sin salir del día. */
function lugar(x, c) {
  const g = x.idea && S.guides.find(i => i.id === x.idea); if (x.idea && !g) return '';
  if (x.evento) { const e = S.events.find(i => i.id === x.evento); return e && P.esVisita(e) ? visita(e) : ''; }
  const y = g ? { nombre: g.title, texto: g.body.resumen, ver: g.body.ver, duracion: g.body.duracion, lugar: g.body.lugar, foto: g.body.fotos?.[0], ...x } : x;
  const dato = html`<span><b>${y.nombre}</b>${y.texto ? html`<small class="txt">${y.texto}</small>` : ''}${y.estado && y.estado !== 'planificado' ? html`<small class="est">${{ opcional: 'Opcional', pendiente: 'A confirmar' }[y.estado]}</small>` : ''}</span>`;
  if (!g && !y.foto && !y.ver?.length && !y.duracion && !y.lugar && !y.enlace) return html`<div class="sitio plano">${dato}</div>`; // sin nada más que mostrar, no se abre
  return html`<details class="sitio ${y.estado || ''} ${y.foto ? '' : 'plano'}"><summary>${y.foto ? pic(y.foto.path, '', '', y.foto.pos) : ''}${dato}${icon('plus')}</summary>
    <div class="mas">${y.foto ? pic(y.foto.path, 'ancha', y.foto.title || '', y.foto.pos) : ''}${y.ver?.length ? bullets(y.ver) : ''}${y.duracion ? html`<p class="dim">${icon('clock')} ${y.duracion}</p>` : ''}
    <div class="row"><a class="btn ghost" href="${donde(y, c)}" target="_blank" rel="noopener">${icon('pin')} Ver en el mapa</a>${g ? html`<a class="btn ghost" href="#/idea/${g.id}">Ficha completa</a>` : ''}${site(y.enlace)}</div></div></details>`;
}
const lista = (l, c, cls = '') => l?.length ? html`<div class="sitios ${cls}">${l.map(x => lugar(x, c))}</div>` : '';

// ---------- El día ----------
/** Traslados, ingresos y salidas mantienen su línea de tiempo; las visitas y los lugares van como lista. */
function contenido(b) {
  const out = [], c = city(b.city); let tl = [], sitios = [], big = false;
  const flush = () => { if (tl.length) out.push(html`<ol class="tl">${tl}</ol>`); if (sitios.length) out.push(html`<div class="sitios">${sitios}</div>`); tl = []; sitios = []; };
  for (const { x, row } of b.items) {
    if (row && (row.s || !P.esVisita(row.e))) { if (sitios.length) flush(); tl.push(row.s ? stayRow(row.s) : planRow(row)); continue; }
    if (tl.length) flush();
    if (row) { const lead = !big && row.e.status !== 'opcional'; big ||= lead; sitios.push(visita(row.e, lead)); } else sitios.push(lugar(x, c));
  }
  flush(); return out;
}
function bloque(b, on) {
  const c = city(b.city);
  return html`<section class="momento ${on ? 'ahora' : ''}" ${on ? html`id="ahora"` : ''}><header>${icon(b.momento || 'clock')}<div><h2>${NOMBRE[b.momento] || 'Durante el día'}${on ? html` <em>Ahora</em>` : ''}</h2>${b.titulo ? html`<p>${b.titulo}</p>` : ''}</div></header><div class="cuerpo">
    ${b.nota ? html`<p>${b.nota}</p>` : ''}${contenido(b)}
    ${b.consejos?.length ? html`<ul class="consejos">${b.consejos.map(t => html`<li>${icon(CONSEJO[t.tipo] || 'star')}<span>${t.texto || t}</span></li>`)}</ul>` : ''}
    ${b.cerca?.length ? html`<div class="junto"><h3>Cerca</h3>${lista(b.cerca, c, 'chicos')}</div>` : ''}
    ${b.opciones?.length ? html`<div class="junto"><h3>Si hay tiempo o ganas</h3>${lista(b.opciones, c, 'chicos')}</div>` : ''}
    ${b.practico?.length ? html`<details class="fold"><summary>Información práctica</summary>${bullets(b.practico)}</details>` : ''}</div></section>`;
}
const PROPUESTA = 'Propuesta, todavía abierta a cambios';
const recorrido = g => { const l = g.body.recorrido; if (!l?.length) return ''; const u = P.ruta(l, city(g.body.ciudad).name); return html`<section class="ruta"><h3>${icon('route')} El orden que conviene</h3><ol>${l.map(x => html`<li>${x.nombre || x}</li>`)}</ol>${u ? html`<a class="btn ghost" href="${u}" target="_blank" rel="noopener">Recorrido en Google Maps</a>` : ''}</section>`; };
const vacio = c => html`<div class="empty"><strong>Todavía sin planificar</strong><p>${P.ideas(S, c.id).length ? html`Hay alternativas para este destino. <a href="#/ciudad/${c.id}?ver=alternativas">Verlas</a>` : 'Tiempo libre para recorrer.'}</p></div>`;
/** Cuerpo de un día. En Inicio sale todo el día, aunque se cambie de ciudad; en cada ciudad, solo su parte. */
export function jornada({ day, c, whole = false, live = false }) {
  const x = P.armar(S, { day, city: whole ? null : c.id }), at = live && !forced() ? P.ahora(x.blocks, c.tz) : null;
  return html`${x.guias.map(g => html`<div class="intro"><h2>${g.title}</h2><p class="lead">${g.body.resumen}</p>${g.body.estado === 'propuesta' ? html`<small class="tentativo">${PROPUESTA}</small>` : ''}</div>`)}
    ${at?.momento && x.blocks.length > 1 && at !== x.blocks[0] ? html`<button class="btn ghost wide" data-act="ahora">${icon(at.momento)} Ahora: ${NOMBRE[at.momento].toLowerCase()}${at.titulo ? ` · ${at.titulo}` : ''}</button>` : ''}
    ${x.guias.map(recorrido)}${x.blocks.length ? html`<div class="momentos">${x.blocks.map(b => bloque(b, b === at))}</div>` : vacio(c)}`;
}
/** Créditos de todas las fotos que muestra un día. */
export function fuentes({ day, c, whole = false }) {
  const { guias, rows } = P.armar(S, { day, city: whole ? null : c.id }), ev = id => S.events.find(e => e.id === id);
  const citas = guias.flatMap(g => (g.body.bloques || []).flatMap(b => [...(b.lugares || []), ...(b.cerca || []), ...(b.opciones || [])]));
  return creditos([...guias.flatMap(g => P.fotos(g.body)), ...citas.map(x => x.idea ? S.guides.find(i => i.id === x.idea)?.body.fotos?.[0] : x.evento && ev(x.evento) ? shots(ev(x.evento))[0] : null), ...rows.filter(r => r.e && P.esVisita(r.e)).map(r => shots(r.e)[0])]);
}
/** Título de un día que todavía no tiene su guía, a partir de lo que ya está en el itinerario. */
function titulo(c, day, rows) {
  const v = rows.find(r => r.e && P.esVisita(r.e) && r.e.status !== 'opcional');
  return day < c.arrives ? 'Salida hacia ' + c.name : day === c.arrives ? 'Llegada a ' + c.name : day >= c.departs ? 'Salida de ' + c.name : v ? v.e.title : 'Día por planificar';
}
const foto = (c, g, rows) => g?.body.foto || rows.filter(r => r.e && P.esVisita(r.e)).map(r => shots(r.e)[0]).find(Boolean) || { path: c.cover_path, pos: c.editorial?.cover_pos };
/** Tarjeta de un día: foto, título, resumen y solo las horas que no se pueden mover. */
function tarjeta(c, day) {
  const { guias: [g], rows } = P.armar(S, { day, city: c.id }), p = foto(c, g, rows), e = rows.filter(r => r.e && r.e.status !== 'cancelado').map(r => r.e), fijo = e.filter(x => x.status === 'confirmado' && x.starts), abierto = e.filter(x => x.status === 'pendiente' && P.esVisita(x));
  return html`<a class="dia" href="#/dia/${c.id}/${day}">${pic(p.path, '', '', p.pos)}<span class="fecha"><b>${D.weekday(day)}</b> ${D.dayMonth(day)}</span><span class="dato"><strong>${g?.title || titulo(c, day, rows)}</strong>${g ? html`<small>${g.body.resumen}</small>` : rows.length ? '' : html`<small>Todavía sin planificar.</small>`}
    ${fijo.map(x => html`<span class="fijo"><em>${x.starts}</em>${x.title}</span>`)}${abierto.map(x => html`<span class="falta">${x.title} · ${falta(x) ? 'entradas sin comprar' : 'pendiente'}</span>`)}${g?.body.estado === 'propuesta' ? html`<span class="tentativo">Propuesta</span>` : ''}</span></a>`;
}
/** Itinerario de una ciudad: todos sus días y, al final, lo que quedó sin día. */
export const itinerario = c => html`<div class="dias">${P.fechas(S, c).map(d => tarjeta(c, d))}</div>${alternativas(c)}`;
export function dayPage(id, day) {
  const c = city(id), l = c && P.fechas(S, c), i = l ? l.indexOf(day) : -1; if (i < 0) return gone();
  const { guias: [g], rows } = P.armar(S, { day, city: id }), p = foto(c, g, rows), n = now(), hoy = n.name === 'durante' && n.day === day, bed = S.lodgings.filter(x => x.city_id === id && x.status !== 'cancelado' && x.checkin_date <= day && x.checkout_date > day), nth = D.daysBetween(c.arrives, day) + 1;
  const near = (d, t, cls) => d ? html`<a class="${cls}" href="#/dia/${id}/${d}"><small>${t}</small><b>${D.weekday(d)} ${D.dayMonth(d)}</b></a>` : html`<span></span>`;
  return html`${head(c.name.toUpperCase(), nth > 0 && nth <= L.cityDays(c) ? `DÍA ${String(nth).padStart(2, '0')} DE ${String(L.cityDays(c)).padStart(2, '0')}` : 'EN CAMINO')}
    <section class="hero tall">${pic(p.path, '', p.title || '', p.pos)}<div class="shade"></div><div class="when"><b>${D.weekday(day)}</b><strong>${D.dayMonth(day)}</strong><span class="cap">${p.title || ''}</span></div></section>
    <div class="pad guia">${g ? '' : html`<div class="intro"><h2>${titulo(c, day, rows)}</h2></div>`}${jornada({ day, c, live: hoy })}
    ${bed.map(lodgeCard)}<nav class="dias-nav" aria-label="Otros días">${near(l[i - 1], 'Día anterior', '')}${near(l[i + 1], 'Día siguiente', 'sig')}</nav>
    ${fuentes({ day, c })}</div>`;
}

// ---------- Alternativas sin día asignado ----------
const CAMBIO = { libre: 'Entra en un rato libre', reemplaza: 'Pide reorganizar un día' };
const ficha = g => { const b = g.body, p = b.fotos?.[0]; return html`<a class="alt" href="#/idea/${g.id}">${p ? pic(p.path, '', '', p.pos) : html`<i class="sin">${icon('pin')}</i>`}<span><b>${g.title}</b><small class="txt">${b.resumen}</small>${b.duracion || b.precio ? html`<small class="dim">${[b.duracion, b.precio].filter(Boolean).join(' · ')}</small>` : ''}<small class="encaja"><b>Cuándo encajaría:</b> ${primera(b.encaja)}</small></span></a>`; };
export function alternativas(c) {
  const l = P.ideas(S, c.id); if (!l.length) return '';
  return html`<section class="alternativas" id="alternativas"><h2>${dot('OTRAS IDEAS')}</h2><p class="dim">Lugares que valen la pena y todavía no tienen día.</p>${['libre', 'reemplaza'].map(k => { const x = l.filter(g => g.body.cambio === k); return x.length ? html`<h3>${k === 'libre' ? 'Entran en un rato libre' : 'Piden reorganizar un día'}</h3><div class="alts">${x.map(ficha)}</div>` : ''; })}${creditos(l.map(g => g.body.fotos?.[0]))}</section>`;
}
export function ideaPage(id) {
  const g = S.guides.find(x => x.id === id && x.kind === 'idea'); if (!g) return gone(); const b = g.body, c = city(b.ciudad), l = b.fotos || [];
  return html`${head('OTRA IDEA', c.name)}<section class="hero tall">${l.length > 1 ? html`<div class="slides" tabindex="0" role="group" aria-label="Fotos de ${g.title}">${l.map(p => html`<figure>${pic(p.path, '', p.title || '', p.pos)}</figure>`)}</div>` : l.length ? pic(l[0].path, '', l[0].title || '', l[0].pos) : cover(c)}<div class="shade"></div>${l.length > 1 ? html`<div class="dots" aria-hidden="true">${l.map((p, i) => html`<i class="${i ? '' : 'on'}" data-t="${p.title || ''}"></i>`)}</div>` : ''}<div class="when"><small>${CAMBIO[b.cambio]}</small><strong class="t">${g.title}</strong><span class="cap">${l[0]?.title || ''}</span></div></section>
    <div class="pad guia"><p class="lead">${b.resumen}</p>${b.especial ? html`<section><h2 class="h">QUÉ TIENE DE ESPECIAL</h2><p>${b.especial}</p></section>` : ''}
    ${b.ver?.length ? html`<section><h2 class="h">QUÉ VER Y HACER</h2>${bullets(b.ver)}</section>` : ''}
    <section class="ours"><h2 class="h">CUÁNDO ENCAJARÍA</h2><p>${b.encaja}</p>${specs([['Tiempo', b.duracion], ['Precio orientativo', b.precio]])}${b.precio ? html`<p class="dim">Precio público por persona, revisado el ${D.dayMonth(b.verificado).toLowerCase()} de ${b.verificado.slice(0, 4)}. No es un gasto nuestro.</p>` : ''}</section>
    ${b.lugar ? html`<section><h2 class="h">DÓNDE QUEDA</h2><p>${b.lugar}</p>${spot(g, b, g.title, b.lugar)}</section>` : ''}
    <div class="row"><a class="btn" href="${donde({ nombre: g.title, lugar: b.lugar }, c)}" target="_blank" rel="noopener">${icon('pin')} Ver en el mapa</a>${site(b.enlace)}</div>${creditos(l)}</div>`;
}
/** Autoría y licencia de cada foto, una sola vez y plegadas. */
function creditos(l) {
  const x = [...new Map(l.filter(p => p?.credit).map(p => [p.path, p])).values()];
  return x.length ? html`<details class="fold fuentes"><summary>Créditos de las fotos</summary><p class="credit">${credit(x)}</p></details>` : '';
}
