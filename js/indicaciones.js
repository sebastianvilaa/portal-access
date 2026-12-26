import { html, icon, raw } from './ui.js';
import * as D from './dates.js';
import { caminos, deAlojamiento } from './flow.js';
import { S } from './store.js';

/**
 * Indicaciones para moverse, guardadas en el propio evento (events.details.indicaciones): así un transporte las lleva a las dos ciudades y las ve solo quien ve ese evento.
 *
 * { ida: [camino, …], viaje: [camino, …], llegada: [camino, …], verificado: 'AAAA-MM-DD' }
 *   ida: del alojamiento a la salida. viaje: a bordo, transbordos o embarque. llegada: del arribo al alojamiento.
 *   camino: { alojamiento: id, titulo, resumen, pasos: [texto | { titulo, texto }, …], pago, ojo }
 *
 * Con `alojamiento`, el camino vale solo mientras ese alojamiento siga vigente (ni cancelado ni descartado), y aparece también en su ficha.
 * El primero de cada alojamiento queda a la vista; los siguientes son otras opciones, plegadas con su `titulo`. Lo que no está cargado no se muestra.
 */
const paso = x => typeof x === 'string' ? html`<p>${x}</p>` : html`<p><b>${x.titulo}</b>${x.texto || ''}</p>`;
const pasos = l => l?.length > 1 ? html`<ol class="pasos">${l.map(x => html`<li>${paso(x)}</li>`)}</ol>` : l?.length ? html`<div class="pasos">${paso(l[0])}</div>` : '';
const datos = x => x.pago || x.ojo ? html`<ul class="consejos">${x.pago ? html`<li>${icon('ticket')}<span>${x.pago}</span></li>` : ''}${[x.ojo || []].flat().map(t => html`<li class="ojo">${icon('ojo')}<span>${t}</span></li>`)}</ul>` : '';
const camino = x => html`${x.resumen ? html`<p class="dura">${icon('clock')} ${x.resumen}</p>` : ''}${pasos(x.pasos)}${datos(x)}`;
const plegado = (t, sub, v) => html`<details class="sitio"><summary><span>${sub ? html`<b>${t}</b><small>${sub}</small>` : t}</span>${icon('plus')}</summary><div class="mas">${v}</div></details>`;
const opciones = ([uno, ...otros]) => html`<div class="rumbo">${otros.length && uno.titulo ? html`<b class="via">${uno.titulo}</b>` : ''}${camino(uno)}${otros.map(o => plegado(o.titulo || 'Otra opción', '', camino(o)))}</div>`;
/** Con un solo alojamiento, el camino queda a la vista. Si todavía hay que elegir entre varios, va una línea por cada uno. */
function grupos(l) {
  const g = new Map(); for (const x of l) g.set(x.alojamiento, [...(g.get(x.alojamiento) || []), x]);
  const varios = [...g.keys()].filter(Boolean).length > 1;
  return [...g].map(([id, x]) => varios && id ? plegado(S.lodgings.find(r => r.id === id)?.name, x[0].resumen || x[0].titulo, opciones(x)) : opciones(x));
}
const revisado = e => { const v = e.details?.indicaciones?.verificado; return v ? html`<p class="dim revisado">Recorrido revisado el ${D.dayMonth(v).toLowerCase()} de ${v.slice(0, 4)}.</p>` : ''; };
const IDA = { vuelo: 'CÓMO IR AL AEROPUERTO', tren: 'CÓMO IR A LA ESTACIÓN' };
/** En la ficha de un evento: todas sus partes, a la vista. */
export function indicaciones(e) {
  const l = [['ida', IDA[e.kind] || 'CÓMO IR'], ['viaje', e.kind === 'vuelo' ? 'EN EL AEROPUERTO' : 'EL VIAJE'], ['llegada', 'AL LLEGAR']].map(([p, t]) => [p, t, caminos(e, p, S.lodgings)]).filter(([, , x]) => x.length);
  return l.length ? html`${l.map(([p, t, x]) => html`<section class="indica" id="${p}"><h2 class="h">${t}</h2>${grupos(x)}</section>`)}${revisado(e)}` : '';
}
/** En la ficha de un alojamiento: una línea para llegar y otra para salir. Se abre la que corresponde a lo que se tocó. */
export function deEstadia(l, ver) {
  const fila = (parte, t) => { const x = deAlojamiento(l, parte, S.events); return x.map(({ e, l: c }) => html`<details class="sitio" ${raw(ver === parte ? 'open' : '')}><summary><span><b>${t}</b><small>${e.title}${c[0].resumen ? ` · ${c[0].resumen}` : ''}</small></span>${icon('plus')}</summary><div class="mas indica">${grupos(c)}<a class="btn ghost" href="#/evento/${e.id}">Ver ${{ vuelo: 'el vuelo', tren: 'el tren' }[e.kind] || 'el traslado'}</a></div></details>`); };
  const a = fila('llegada', 'Llegada, paso a paso'), b = fila('ida', 'Salida, paso a paso'); return a.length || b.length ? html`<section class="caminos" id="${ver === 'ida' || ver === 'llegada' ? ver : 'caminos'}">${a}${b}</section>` : '';
}
