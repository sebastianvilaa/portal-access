// La guía de viaje: la jornada en orden y las ideas sin día. Un solo juego de componentes para todas las ciudades.
import { html, icon } from './ui.js';
import * as D from './dates.js';
import * as L from './logic.js';
import * as P from './plan.js';
import { S } from './store.js';
import { pic, city, gmap, head, shots, credit, planRow, stayRow, gone, bullets, specs, site, dot, cover, spot, beds, momento } from './views.js';

const NOMBRE = { manana: 'Mañana', mediodia: 'Mediodía', tarde: 'Tarde', atardecer: 'Atardecer', noche: 'Noche' };
const CONSEJO = { comer: 'fork', tomar: 'pint', clima: 'cloud', foto: 'cam', compras: 'bag', viaje: 'train', horario: 'clock' };
/** En las listas alcanza la primera frase; el texto entero está en la ficha. */
const primera = t => t.split(/(?<=[.!?…])\s/)[0];
const donde = (x, c) => gmap(`${x.lugar || x.nombre}, ${c.name}`);

// ---------- El día ----------
/** Entrada a la guía de una fecha desde la cronología: lo firme está a la vista y el resto del plan, a un toque. */
export const puerta = (day, id) => S.cities.filter(c => id ? c.id === id : c.arrives <= day && c.departs >= day).map(c => P.guiaDe(S, c.id, day)).filter(Boolean)
  .map(g => html`<a class="puerta" href="#/dia/${g.body.ciudad}/${day}">${icon('route')}<span><b>${g.title}</b><small>Ver la guía del día</small></span>${icon('arrow')}</a>`);
/** Un lugar escrito en la guía, con lo que traiga su ficha si es una idea. */
function dato(x) {
  const g = x.idea && S.guides.find(i => i.id === x.idea); if (x.idea && !g) return null;
  if (x.evento) { const e = S.events.find(i => i.id === x.evento); return e ? { nombre: e.title, texto: e.description && primera(e.description), foto: shots(e)[0], ficha: '#/evento/' + e.id } : null; }
  return g ? { nombre: g.title, texto: g.body.resumen, ver: g.body.ver, duracion: g.body.duracion, lugar: g.body.lugar, foto: g.body.fotos?.[0], ...x, ficha: '#/idea/' + g.id } : x.traslado && S.events.some(e => e.id === x.traslado) ? { ...x, camino: `#/evento/${x.traslado}?ver=${x.parte || 'ida'}` } : x;
}
/** Una línea a la vista; la foto y el resto aparecen al tocarla, sin salir del día. */
function lugar(x, c) {
  const y = dato(x); if (!y) return '';
  const t = html`<span><b>${y.nombre}</b>${y.texto ? html`<small>${y.texto}</small>` : ''}${{ opcional: html`<small class="est">Opcional</small>`, pendiente: html`<small class="est hot">A confirmar</small>` }[y.estado] || ''}</span>`;
  if (!y.ficha && !y.foto && !y.ver?.length && !y.duracion && !y.lugar && !y.enlace && !y.camino) return html`<div class="sitio plano">${t}</div>`; // sin nada más que mostrar, no se abre
  return html`<details class="sitio"><summary>${t}${icon('plus')}</summary><div class="mas">${y.foto ? pic(y.foto.path, 'ancha', y.foto.title || '', y.foto.pos) : ''}${y.ver?.length ? bullets(y.ver) : ''}${y.duracion ? html`<p class="dim">${icon('clock')} ${y.duracion}</p>` : ''}
    <div class="row"><a class="btn ghost" href="${donde(y, c)}" target="_blank" rel="noopener">${icon('pin')} Ver en el mapa</a>${y.ficha ? html`<a class="btn ghost" href="${y.ficha}">Ficha completa</a>` : ''}${y.camino ? html`<a class="btn ghost" href="${y.camino}">${icon('route')} Cómo ir</a>` : ''}${site(y.enlace)}</div></div></details>`;
}
/** Lo que acompaña a un momento del día queda plegado en una sola línea. */
function extras(b, c) {
  const n = (l, uno, varios) => l?.length ? `${l.length} ${l.length === 1 ? uno : varios}` : '', q = [n(b.cerca, 'lugar cerca', 'lugares cerca'), n(b.opciones, 'alternativa', 'alternativas'), n([...(b.consejos || []), ...(b.practico || []), ...(b.nota ? [b.nota] : [])], 'consejo', 'consejos')].filter(Boolean);
  if (!q.length) return ''; const grupo = (t, l) => l?.length ? html`<h3>${t}</h3>${l.map(x => lugar(x, c))}` : '';
  return html`<li class="extra"><time></time><i></i><details class="sitio"><summary><span>${q.join(' · ')}</span>${icon('plus')}</summary><div class="mas">${b.nota ? html`<p>${b.nota}</p>` : ''}
    ${b.consejos?.length ? html`<ul class="consejos">${b.consejos.map(t => html`<li>${icon(CONSEJO[t.tipo] || 'star')}<span>${t.texto || t}</span></li>`)}</ul>` : ''}${b.practico?.length ? bullets(b.practico) : ''}${grupo('Cerca', b.cerca)}${grupo('Si hay tiempo o ganas', b.opciones)}</div></details></li>`;
}
/** El momento se nombra una vez, en la columna de la hora. La hora aparece solo cuando existe. */
function bloque(b) {
  const c = city(b.city), rot = NOMBRE[b.momento] || '';
  return html`${b.items.map(({ x, row }, i) => {
    const m = i ? '' : rot;
    if (row?.s) return stayRow(row.s);
    if (row) { const h = row.lands ? row.e.ends : row.e.starts; return planRow(row, { en: h ? (row.lands ? null : html`${m ? html`<small>${m.toUpperCase()}</small>` : ''}${h}`) : momento(m), mas: P.esVisita(row.e) && row.e.description ? primera(row.e.description) : null }); }
    const l = lugar(x, c); return l ? html`<li class="lugar"><time>${momento(m)}</time><i></i>${l}</li>` : '';
  })}${extras(b, c)}`;
}
/** Título de un día que todavía no tiene su guía, a partir de lo que ya está en el itinerario. */
function titulo(c, day, rows) {
  const v = rows.find(r => r.e && P.esVisita(r.e) && r.e.status !== 'opcional');
  return day < c.arrives ? 'Salida hacia ' + c.name : day === c.arrives ? 'Llegada a ' + c.name : day >= c.departs ? 'Salida de ' + c.name : v ? v.e.title : 'Día por planificar';
}
export function dayPage(id, day) {
  const c = city(id), l = c && P.fechas(S, c), i = l ? l.indexOf(day) : -1; if (i < 0) return gone();
  const { guias: [g], blocks } = P.armar(S, { day, city: id }), bed = S.lodgings.filter(x => x.city_id === id && x.status !== 'cancelado' && x.checkin_date <= day && x.checkout_date > day), nth = D.daysBetween(c.arrives, day) + 1, paseo = g?.body.recorrido?.length && P.ruta(g.body.recorrido, c.name);
  const near = (d, t, cls) => d ? html`<a class="${cls}" href="#/dia/${id}/${d}"><small>${t}</small><b>${D.weekday(d)} ${D.dayMonth(d)}</b></a>` : html`<span></span>`;
  const citas = g ? (g.body.bloques || []).flatMap(b => [...(b.lugares || []), ...(b.cerca || []), ...(b.opciones || [])]).map(x => dato(x)?.foto) : [];
  return html`${head(c.name.toUpperCase(), nth > 0 && nth <= L.cityDays(c) ? `DÍA ${String(nth).padStart(2, '0')} DE ${String(L.cityDays(c)).padStart(2, '0')}` : 'EN CAMINO')}
    <div class="pad guia"><header class="intro"><p class="fecha">${D.weekday(day)} <em>${D.dayMonth(day)}</em></p><h2>${g?.title || titulo(c, day, blocks.flatMap(b => b.items).map(x => x.row).filter(Boolean))}</h2>${g ? html`<p>${g.body.resumen}</p>` : ''}${g?.body.estado === 'propuesta' ? html`<p class="dim">Propuesta, todavía abierta a cambios.</p>` : ''}</header>
    ${blocks.length ? html`<ol class="tl dia">${blocks.map(bloque)}</ol>` : html`<div class="empty"><strong>Todavía sin planificar</strong><p>${P.ideas(S, c.id).length ? html`Hay ideas para este destino. <a href="#/ciudad/${c.id}?ver=${P.otras(S, c.id).length ? 'alternativas' : 'destacados'}">Verlas</a>` : 'Tiempo libre para recorrer.'}</p></div>`}
    ${paseo ? html`<a class="btn ghost" href="${paseo}" target="_blank" rel="noopener">${icon('route')} Recorrido en Google Maps</a>` : ''}${mesa(c, day)}${beds(bed)}
    <nav class="dias-nav" aria-label="Otros días">${near(l[i - 1], 'Día anterior', '')}${near(l[i + 1], 'Día siguiente', 'sig')}</nav>${creditos(citas)}</div>`;
}

// ---------- Comer y tomar algo ----------
const MESA = { ocasion: 'PARA UNA OCASIÓN', comer: 'PARA SENTARSE A COMER', paso: 'ALGO DE PASO', tomar: 'PARA TOMAR ALGO' };
const unicos = l => [...new Set(l)];
/** Entrada desde la ciudad y desde cada día: una sola tarjeta, que nombra lo que queda de paso esa fecha o, si no hay, los antojos. */
export function mesa(c, day) {
  const l = P.comida(S, c.id), hoy = day ? P.comida(S, c.id, day) : []; if (!l.length) return '';
  const sub = hoy.length ? hoy.map(g => g.title) : unicos(l.filter(g => g.body.momento !== 'ocasion').map(g => g.body.antojo)).slice(0, 5);
  return html`<a class="puerta" href="#/comer/${c.id}${hoy.length ? '?dia=' + day : ''}">${icon('fork')}<span><b>${hoy.length ? 'Comer y tomar algo ese día' : 'Comer y tomar algo'}</b><small>${sub.join(' · ')}</small></span>${icon('arrow')}</a>`;
}
/** Una línea por lugar: el antojo, el nombre y por qué ir. Lo demás aparece al tocarla. */
function local(g, c) {
  const b = g.body, foto = b.fotos?.[0], n = b.puntaje && `${String(b.puntaje).replace('.', ',')} en Google, con ${b.resenas.toLocaleString('es-AR')} reseñas`;
  return html`<details class="sitio"><summary><span><small class="antojo">${b.antojo}</small><b>${g.title}</b><small>${b.resumen}</small></span>${icon('plus')}</summary><div class="mas">${foto ? pic(foto.path, 'ancha', foto.title || g.title, foto.pos) : ''}${b.pedir?.length ? html`<h3>Qué pedir</h3>${bullets(b.pedir)}` : ''}
    <ul class="consejos">${[['pin', b.cerca], ['star', n], ['bag', b.precio], ['clock', b.reserva]].map(([i, t]) => t ? html`<li>${icon(i)}<span>${t}</span></li>` : '')}</ul>
    <div class="row"><a class="btn ghost" href="${gmap(`${g.title}, ${b.lugar}`)}" target="_blank" rel="noopener">${icon('pin')} Ver en el mapa</a>${site(b.enlace)}</div></div></details>`;
}
export function comerPage(id, day) {
  const c = city(id), all = c ? P.comida(S, id) : []; if (!all.length) return gone();
  const del = day ? P.comida(S, id, day) : [], l = del.length ? del : all, e = c.editorial || {}, ver = l.map(g => g.body.verificado).sort()[0];
  return html`${head('COMER Y TOMAR', del.length ? `${c.name} · ${D.weekday(day)} ${D.dayMonth(day)}` : c.name)}<div class="pad guia comer">
    ${del.length ? html`<a class="btn ghost" href="#/comer/${id}">Ver todo lo de ${c.name}</a>` : html`<section><h2 class="h">QUÉ SE COME ACÁ</h2>${e.platos?.length ? html`<ul class="dots-l">${e.platos.map(p => html`<li><b>${p.nombre}.</b> ${p.texto}</li>`)}</ul>` : html`<p>${e.food}</p>`}</section>`}
    ${Object.entries(MESA).map(([k, t]) => { const x = l.filter(g => g.body.momento === k); return x.length ? html`<section><h2 class="h">${t}</h2>${x.map(g => local(g, c))}</section>` : ''; })}
    <p class="dim">Puntajes, precios por persona y direcciones de Google Maps, revisados el ${D.dayMonth(ver).toLowerCase()} de ${ver.slice(0, 4)}. Antes de ir, conviene mirar el horario en el mapa.</p>${creditos(l.map(g => g.body.fotos?.[0]))}</div>`;
}

// ---------- Alternativas sin día asignado ----------
const CAMBIO = { libre: 'Entra en un rato libre', reemplaza: 'Pide reorganizar un día' };
const linea = (href, titulo, texto, p) => html`<a class="line idea" href="${href}">${p ? pic(p.path, '', '', p.pos) : html`<i class="sin">${icon('pin')}</i>`}<span><b>${titulo}</b><small>${texto}</small></span>${icon('next')}</a>`;
const ficha = g => linea('#/idea/' + g.id, g.title, g.body.resumen, g.body.fotos?.[0]);
/** Lo que hay que conocer de la ciudad: misma línea que una idea, y la ficha cuenta qué es. El mapa queda adentro. */
export function destacados(c) {
  const l = P.destacados(S, c.id); return l.length ? html`<section class="alternativas" id="destacados"><h2 class="h">DESTACADOS</h2>${l.map(d => linea(d.href, d.title, d.resumen, d.foto))}${creditos(l.map(d => d.foto))}</section>` : '';
}
/** Al final de la ciudad y en una lista corta: lo que cuenta cada idea está en su ficha. */
export function alternativas(c) {
  const l = P.otras(S, c.id), A_LA_VISTA = 4; if (!l.length) return ''; const corta = l.length <= A_LA_VISTA + 1 ? l.length : A_LA_VISTA, resto = l.slice(corta);
  return html`<section class="alternativas" id="alternativas"><h2 class="h">OTRAS IDEAS</h2>${l.slice(0, corta).map(ficha)}${resto.length ? html`<details class="resto"><summary>Ver ${resto.length} más</summary>${resto.map(ficha)}</details>` : ''}${creditos(l.map(g => g.body.fotos?.[0]))}</section>`;
}
export function ideaPage(id) {
  const g = S.guides.find(x => x.id === id && (x.kind === 'idea' || x.kind === 'destacado' && x.body.especial)); if (!g) return gone(); const b = g.body, c = city(b.ciudad), l = b.fotos || [], destacado = g.kind === 'destacado' || P.destacados(S, c.id).some(d => d.idea === id);
  return html`${head(destacado ? 'DESTACADO' : 'OTRA IDEA', c.name)}<section class="hero tall">${l.length > 1 ? html`<div class="slides" tabindex="0" role="group" aria-label="Fotos de ${g.title}">${l.map(p => html`<figure>${pic(p.path, '', p.title || '', p.pos)}</figure>`)}</div>` : l.length ? pic(l[0].path, '', l[0].title || '', l[0].pos) : cover(c)}<div class="shade"></div>${l.length > 1 ? html`<div class="dots" aria-hidden="true">${l.map((p, i) => html`<i class="${i ? '' : 'on'}" data-t="${p.title || ''}"></i>`)}</div>` : ''}<div class="when">${b.cambio ? html`<small>${CAMBIO[b.cambio]}</small>` : ''}<strong class="t">${g.title}</strong><span class="cap">${l[0]?.title || ''}</span></div></section>
    <div class="pad guia"><p class="lead">${b.resumen}</p>${b.especial ? html`<section><h2 class="h">QUÉ TIENE DE ESPECIAL</h2><p>${b.especial}</p></section>` : ''}
    ${b.ver?.length ? html`<section><h2 class="h">QUÉ VER Y HACER</h2>${bullets(b.ver)}</section>` : ''}
    ${b.encaja ? html`<section class="ours"><h2 class="h">CUÁNDO ENCAJARÍA</h2><p>${b.encaja}</p>${specs([['Tiempo', b.duracion], ['Precio orientativo', b.precio]])}${b.precio ? html`<p class="dim">Precio público por persona, revisado el ${D.dayMonth(b.verificado).toLowerCase()} de ${b.verificado.slice(0, 4)}. No es un gasto nuestro.</p>` : ''}</section>` : specs([['Tiempo', b.duracion]])}
    ${b.lugar ? html`<section><h2 class="h">DÓNDE QUEDA</h2><p>${b.lugar}</p>${spot(g, b, g.title, b.lugar)}</section>` : ''}
    <div class="row"><a class="btn" href="${donde({ nombre: g.title, lugar: b.lugar }, c)}" target="_blank" rel="noopener">${icon('pin')} Ver en el mapa</a>${site(b.enlace)}</div>${creditos(l)}</div>`;
}
/** Autoría y licencia de cada foto, una sola vez y plegadas. */
function creditos(l) {
  const x = [...new Map(l.filter(p => p?.credit).map(p => [p.path, p])).values()];
  return x.length ? html`<details class="fold fuentes"><summary>Créditos de las fotos</summary><p class="credit">${credit(x)}</p></details>` : '';
}
