import { html, $, icon, toast, uuid, shrink } from './ui.js';
import { S, fileUrl, change, sync } from './store.js';
import { files } from './api.js';
import { keepSlide } from './fit.js';
// Fotos de una ficha a pantalla completa. Los gestos de deslizar y ampliar son los del teléfono.
const row = (t, id) => S[t].find(r => r.id === id);
const list = r => (r.details?.fotos || []).filter(p => p?.path);
const save = (t, r, fotos) => change({ op: 'update', table: t, match: { id: r.id }, version: r.version, patch: { details: { ...r.details, fotos } } });

export function open(t, id, n, admin, redraw) {
  const r = row(t, id), l = list(r), pics = l.length ? l : [{ path: r.photo_path || r.details?.foto }]; $('#viewer')?.remove();
  const d = document.createElement('dialog'), from = document.activeElement; d.id = 'viewer'; d.setAttribute('aria-label', `Fotos de ${r.name || r.title}`);
  d.innerHTML = String(html`<div class="view-top"><span role="status"></span><button class="round" aria-label="Cerrar">${icon('x')}</button></div>
    <div class="view-row" tabindex="0">${pics.map(p => html`<figure><img alt="${p.title || ''}" data-p="${p.path}"></figure>`)}</div>
    <div class="view-foot"><p></p>${admin && l.length ? html`<div class="row"><button class="link" data-do="first">Usar de portada</button><button class="link" data-do="off">Quitar</button></div>` : ''}</div>`);
  document.body.append(d); d.showModal();
  const box = $('.view-row', d), at = () => Math.max(0, Math.min(pics.length - 1, Math.round(box.scrollLeft / box.clientWidth))); let now = -1;
  const show = async i => { const img = box.children[i]?.firstElementChild; if (img && !img.src) try { img.src = await fileUrl(img.dataset.p); } catch { img.parentElement.textContent = 'Esta foto no está descargada.'; } };
  const mark = () => { if (!d.open) return; const i = at(); if (i === now) return; now = i; $('span', d).textContent = `${i + 1} de ${pics.length}`; $('.view-foot p', d).textContent = [pics[i].title, pics[i].credit && `Foto: ${pics[i].credit}`].filter(Boolean).join(' · '); for (const k of [i, i + 1, i - 1]) show(k); };
  const go = i => { box.scrollTo({ left: i * box.clientWidth, behavior: 'instant' }); mark(); }, close = () => { removeEventListener('hashchange', close); d.close(); d.remove(); from?.focus?.(); };
  box.addEventListener('scroll', mark, { passive: true }); $('.round', d).onclick = close; d.addEventListener('cancel', e => { e.preventDefault(); close(); }); addEventListener('hashchange', close);
  d.addEventListener('keydown', e => { const s = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (s) { e.preventDefault(); go(Math.max(0, Math.min(pics.length - 1, at() + s))); } });
  go(n); keepSlide(box);
  d.querySelectorAll('[data-do]').forEach(b => { b.onclick = async () => {
    const r2 = row(t, id), l2 = list(r2), p = pics[at()], rest = l2.filter(x => x.path !== p.path); close();
    try { await save(t, r2, b.dataset.do === 'first' ? [p, ...rest] : rest); toast(b.dataset.do === 'first' ? 'Portada cambiada.' : 'Foto quitada de la ficha.', b.dataset.do === 'off' ? { label: 'Deshacer', ms: 6000, run: async () => { await save(t, row(t, id), l2); redraw(); } } : undefined); } catch (e) { toast(e.message); } redraw();
  }; });
}
/** Sube las fotos elegidas, ya reducidas, y las suma al final. Necesita conexión: primero los archivos y después la ficha. */
export async function add(t, id, chosen) {
  const { scope } = row(t, id), fresh = []; let bad = 0;
  for (const [i, f] of chosen.entries()) {
    toast(`Subiendo ${i + 1} de ${chosen.length}…`); let blob; try { blob = await shrink(f, 1400); } catch { bad++; continue; }
    const path = `media/${scope}/ficha-${uuid()}.jpg`; await files.put(path, blob); fresh.push({ path });
  }
  if (fresh.length) { await sync(); const r = row(t, id); await save(t, r, [...list(r), ...fresh]); }
  toast(bad ? `${fresh.length} fotos listas. ${bad} no se pudieron leer.` : `${fresh.length} ${fresh.length === 1 ? 'foto lista' : 'fotos listas'}.`);
}
