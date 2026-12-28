import { html, icon, raw, uuid, toast, sheet, closeSheet, form, $ } from './ui.js';
import * as D from './dates.js';
import * as L from './logic.js';
import { S, me } from './store.js';
import { head, now, person, forced, face } from './views.js';

/**
 * Lista de valija. En la tabla «valija», una fila con user_id es personal y la base solo se la da a su dueño; sin user_id es de la familia.
 * rearmar: también aparece al cambiar de ciudad. rearmado: la fecha de la salida para la que ya se guardó, así cada ciudad arranca sin tildes.
 * al_salir: solo interesa al dejar esa ciudad, no antes del viaje.
 */
const orden = (a, b) => a.orden - b.orden || String(a.created_at).localeCompare(String(b.created_at));
const de = familia => S.valija.filter(x => familia ? !x.user_id : x.user_id === me()?.user_id).sort(orden);
const faltan = l => l.filter(x => !x.hecho && !x.al_salir).length;
const AGREGADO = 'Agregado';
/** La próxima ciudad que se deja. El mismo día de la salida sigue siendo esa. */
export const salida = (cities, day) => { const i = cities.findIndex(c => c.departs >= day); return i < 0 ? null : { city: cities[i], casa: i === cities.length - 1 }; };
const proxima = () => { const n = now(); return n.name === 'durante' ? salida(S.cities, n.day) : null; };
const nombre = s => s.casa ? 'volver a casa' : `salir de ${s.city.name}`;
/** Lo que esta persona vuelve a guardar en esa salida: lo suyo y lo compartido que lleva. */
export const paraSalir = (items, yo, city) => items.filter(x => x.al_salir ? x.al_salir === city.id : x.rearmar && (x.user_id ? x.user_id === yo : x.lleva === yo)).sort((a, b) => !a.user_id - !b.user_id || orden(a, b));
const cuenta = (n, de) => n ? `${n} por guardar${de}` : `Listo${de}`;
/** Renglón de Más. */
export function estado() {
  const s = proxima(); if (s) return `Qué volver a guardar antes de ${nombre(s)}`;
  const m = faltan(de(false)), f = faltan(de(true)); return !m && !f ? 'Todo guardado' : [m && (m === 1 ? 'Te falta 1 cosa' : `Te faltan ${m} cosas`), f && `${f} de la familia`].filter(Boolean).join(' · ');
}
/** Lo que se suma a un aviso ya recibido, mientras todavía sirve. */
export const falta = () => now().name === 'antes' ? estado() + '.' : '';

const fila = (x, s) => {
  const on = s ? x.rearmado === s.city.departs : x.hecho, quien = person(x.lleva || (x.hecho && x._local ? me().user_id : null));
  return html`<div class="line cosa ${on ? 'ok' : ''}"><button class="tick ${on ? 'on' : ''}" data-act="valija-tilde" data-id="${x.id}" ${s ? raw('data-salida="1"') : ''} aria-pressed="${String(on)}" aria-label="${x.texto}">${icon('check')}</button><span><button class="cosa-t" data-act="valija-editar" data-id="${x.id}" aria-label="Editar: ${x.texto}"><b>${x.texto}</b>${x.nota ? html`<small>${x.nota}</small>` : ''}</button>
  ${x.user_id || s ? '' : html`<button class="link" data-act="valija-lleva" data-id="${x.id}">${quien ? `Lo ${quien.user_id === me().user_id ? 'llevás vos' : `lleva ${quien.display_name}`}` : '¿Quién lo lleva?'}</button>`}</span></div>`;
};
const grupos = l => { const g = [...new Set(l.map(x => x.grupo))].sort((a, b) => (b === AGREGADO) - (a === AGREGADO)); return g.map(n => html`<section><h2 class="h">${n.toUpperCase()}</h2>${l.filter(x => x.grupo === n).map(x => fila(x))}</section>`); };
const barra = (hechos, total) => html`<div class="van"><progress max="${total || 1}" value="${hechos}" aria-label="Guardado"></progress><small>${hechos} de ${total}</small></div>`;
const dato = (t, d) => html`<div><dt>${t}</dt><dd>${d}</dd></div>`;
/** Sale de lo cargado para el viaje, así cada persona ve solo sus tramos. Lo que no está cargado no se menciona. */
function cuentas() {
  const clima = S.cities.filter(c => c.editorial?.clima), paises = [...new Set(S.cities.map(c => c.country_code))].map(cc => S.guides.find(g => g.kind === 'pais' && g.body.cc === cc && g.body.Enchufes)).filter(Boolean);
  const yo = L.norm(me()?.display_name), vuelos = S.events.filter(e => e.kind === 'vuelo' && e.status !== 'cancelado' && e.details?.equipaje && (!e.details.viajan || e.details.viajan.map(L.norm).includes(yo))).sort(L.byTime);
  const parte = (t, sub, l, pie) => l.length ? html`<details><summary>${t}<small>${sub}</small></summary><dl class="peso">${l}</dl>${pie ? html`<p class="dim">${pie}</p>` : ''}</details>` : '';
  const c = clima.map(x => x.editorial.clima), r = c.length ? `De ${Math.min(...c.map(x => x.min))}° a ${Math.max(...c.map(x => x.max))}°, según la ciudad` : '';
  const todo = [parte('Clima', r, clima.map(x => dato(x.name, `${x.editorial.clima.min}° a ${x.editorial.clima.max}°`)), 'Mínima y máxima promedio de esos meses. El pronóstico de cada día llega la noche anterior.'), parte('Enchufes', 'Qué adaptador hace falta', paises.map(g => dato(g.title.split(':')[0], g.body.Enchufes))), parte('Equipaje', 'Lo que incluye cada vuelo', vuelos.map(e => dato(e.title, e.details.equipaje)))].filter(Boolean);
  return todo.length ? html`<section><h2 class="h">PARA TENER EN CUENTA</h2>${todo}</section>` : '';
}
export function page(q) {
  const familia = q.get('de') === 'familia', l = de(familia), antes = l.filter(x => !x.al_salir), s = familia ? null : proxima(), otra = s && paraSalir(S.valija, me().user_id, s.city);
  const lista = html`${barra(antes.length - faltan(l), antes.length)}${l.length ? grupos(l) : html`<p class="dim">La lista está vacía. Escribí arriba lo primero.</p>`}`;
  return html`${head('VALIJA')}<div class="pad valija"><div class="pills">${[['', 'Mi valija', false], ['?de=familia', 'De la familia', true]].map(([h, t, f]) => html`<a href="#/mas/valija${h}" aria-current="${String(f === familia)}">${t}</a>`)}</div>
  <p class="dim">${familia ? 'La ven y la completan todos.' : 'Solo la ves vos.'}</p>
  <form class="sumar" data-familia="${familia ? '1' : ''}"><label class="vh" for="cosa">Agregar algo</label><input id="cosa" maxlength="120" placeholder="${familia ? 'Agregar para todos' : 'Agregar algo'}" autocomplete="off" enterkeyhint="done"><button class="round on" aria-label="Agregar">${icon('plus')}</button></form>
  ${s && otra.length ? html`<section class="salida"><h2 class="h">ANTES DE ${nombre(s).toUpperCase()} <small>${D.dayMonth(s.city.departs).toLowerCase()}</small></h2>${barra(otra.filter(x => x.rearmado === s.city.departs).length, otra.length)}${otra.map(x => fila(x, s))}</section><details class="completa"><summary>La lista completa<small>${cuenta(faltan(l), '')}</small></summary>${lista}</details>` : lista}
  ${cuentas()}</div>`;
}

/** `quick` anota el cambio en el teléfono, lo muestra y lo envía cuando hay conexión. */
export function acciones(quick) {
  const find = id => S.valija.find(x => x.id === id), cambiar = (id, patch) => quick({ op: 'update', table: 'valija', match: { id }, patch });
  const ensayo = () => { if (forced()) toast('Ensayo: no se guarda nada.'); return !!forced(); };
  return {
    'valija-tilde': async b => {
      const x = find(b.id); if (!x || ensayo()) return;
      if (b.salida) { const s = proxima(); if (s) await cambiar(x.id, { rearmado: x.rearmado === s.city.departs ? null : s.city.departs }); return; }
      await cambiar(x.id, { hecho: !x.hecho, hecho_en: new Date().toISOString() });
    },
    async 'valija-sumar'(b) {
      const texto = b.texto.trim().slice(0, 120), familia = !!b.familia; if (!texto || ensayo()) return;
      if (de(familia).some(x => L.norm(x.texto) === L.norm(texto))) return toast('Ya está en la lista.');
      await quick({ op: 'insert', table: 'valija', row: { id: uuid(), user_id: familia ? null : me().user_id, texto, grupo: AGREGADO, orden: 1000, hecho: false, rearmar: true, created_at: new Date().toISOString() } }); $('#cosa')?.focus({ preventScroll: true });
    },
    'valija-editar': b => {
      const x = find(b.id); if (!x) return;
      form('Editar', [['texto', 'Qué', 'text', true], ['rearmar', 'Recordármelo también al cambiar de ciudad', 'check']], x, async o => { if (!ensayo()) await cambiar(x.id, { texto: o.texto.slice(0, 120), rearmar: o.rearmar }); }, html`<button type="button" class="btn ghost" data-act="valija-quitar" data-id="${x.id}">Quitar de la lista</button>`);
    },
    'valija-quitar': async b => {
      const x = find(b.id); closeSheet(); if (!x || ensayo()) return; const { _local, ...row } = x;
      await quick({ op: 'delete', table: 'valija', match: { id: x.id } }); toast(`Quitado: ${x.texto}.`, { label: 'Deshacer', ms: 6000, run: () => quick({ op: 'insert', table: 'valija', row }) });
    },
    'valija-lleva': b => {
      const x = find(b.id); if (!x) return;
      const d = sheet(x.texto, html`<p class="dim">¿Quién lo lleva?</p><div class="list">${S.members.filter(m => m.active).map(m => html`<button class="line" data-v="${m.user_id}">${face(m)}<span><b>${m.display_name}</b></span>${x.lleva === m.user_id ? icon('check', 'lime') : ''}</button>`)}<button class="line" data-v=""><span><b>Nadie todavía</b></span></button></div>`);
      d.querySelectorAll('[data-v]').forEach(i => { i.onclick = async () => { closeSheet(); if (!ensayo()) await cambiar(x.id, { lleva: i.dataset.v || null }); }; });
    },
  };
}
