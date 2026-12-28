// Pases oficiales para la billetera del teléfono. La app no los genera: guarda el archivo que entregó el vendedor y lo abre con un enlace que vence.
// El mismo archivo sirve en Apple Wallet y en Google Wallet. El botón aparece solo donde hay un pase vigente.
import { html, icon } from './ui.js';
import { files, auth } from './api.js';
import { me } from './store.js';
import { norm } from './logic.js';
const DURA = 1800;
export const billetera = (ua = navigator.userAgent) => /iPhone|iPod/.test(ua) ? 'Apple Wallet' : /Android/.test(ua) ? 'Google Wallet' : null;
export const vigentes = (docs, ahora = Date.now()) => docs.flatMap(d => (d.pases || []).filter(p => p?.path && !(Date.parse(p.vence) < ahora)).map(p => ({ path: p.path, persona: p.para || d.passenger || '', titulo: p.para || d.passenger || d.title })));
const primero = t => norm(t).trim().split(/\s+/)[0];
/** Los de quien mira van primero; el resto queda a mano por si una persona lleva los de todos. */
export const repartir = (l, nombre) => { const yo = primero(nombre), mio = p => !!yo && primero(p.persona) === yo; return { mios: l.filter(mio), otros: l.filter(p => !mio(p)) }; };
const boton = (p, texto, cls = '') => html`<a class="btn ${cls}" data-pase="${p.path}" href="#" target="_blank" rel="noopener noreferrer">${icon('ticket')} ${texto}</a>`;
const lejos = html`<p class="dim">Tiene pase para Wallet: se agrega abriendo esta pantalla en el celular.</p>`;
export function bloque(docs) {
  const l = vigentes(docs), w = billetera(); if (!l.length) return ''; if (!w) return lejos;
  const { mios, otros } = repartir(l, me()?.display_name), lista = otros.length ? html`<div class="row">${otros.map(p => boton(p, p.titulo, 'ghost'))}</div>` : '';
  return html`<section class="pases"><h2 class="h">${w.toUpperCase()}</h2>${mios.length ? html`<div class="row">${mios.map(p => boton(p, mios.length > 1 ? `Agregar ${p.titulo}` : 'Agregar el mío'))}</div>${lista ? html`<details class="fold"><summary>Llevar también los de los demás</summary>${lista}</details>` : ''}` : lista}</section>`;
}
export function deDocumento(d) {
  const l = vigentes([d]), w = billetera(); if (!l.length) return '';
  return w ? html`<div class="row">${l.map(p => boton(p, `Agregar a ${w}${l.length > 1 ? `: ${p.titulo}` : ''}`))}</div>` : lejos;
}
// El teléfono solo abre el pase si el toque va directo al enlace: por eso se pide antes, al dibujar la pantalla.
const enlaces = new Map(), clave = a => `${auth.user?.id}:${a.dataset.pase}`;
const fresco = a => { const x = enlaces.get(clave(a)); return x && x.hasta > Date.now() ? x : null; };
export const listo = a => !!fresco(a) && a.href === fresco(a).url;
export async function firmar(a) {
  try { const k = clave(a); if (!fresco(a)) enlaces.set(k, { url: await files.sign(a.dataset.pase, DURA), hasta: Date.now() + (DURA - 120) * 1000 }); a.href = enlaces.get(k).url; return true; }
  catch { return false; }
}
export const preparar = el => el.querySelectorAll('a[data-pase]').forEach(firmar);
