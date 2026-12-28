import { html, icon } from './ui.js';
// Controles de la presentación por actos: aparecen al tocar o mover el mouse y se esconden solos. En pausa quedan a la vista.
const reloj = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function mando(box, obra, { go, pause, close, paused }) {
  const el = document.createElement('div'); el.className = 'mando'; let oculta = 0, late = 0, usando = false;
  el.innerHTML = String(html`<button data-m="-1" aria-label="Escena anterior">${icon('back')}</button><button data-m="p" aria-label="Pausar">${icon('pause')}</button><button data-m="1" aria-label="Escena siguiente">${icon('next')}</button><input type="range" min="0" max="1000" value="0" aria-label="Avance de la presentación"><output></output><button data-m="x" aria-label="Salir">${icon('x')}</button>`);
  box.append(el); const barra = el.querySelector('input'), hora = el.querySelector('output'), boton = el.querySelector('[data-m=p]');
  const poner = () => { const d = obra.donde(); if (!usando) barra.value = d.seg / d.total * 1000; barra.style.setProperty('--v', barra.value / 10 + '%'); hora.textContent = `${reloj(usando ? barra.value / 1000 * d.total : d.seg)} / ${reloj(d.total)}`; };
  const esconder = () => { clearTimeout(oculta); clearInterval(late); late = 0; box.classList.remove('mandando'); };
  function ver() {
    const p = paused(); boton.innerHTML = String(icon(p ? 'play' : 'pause')); boton.setAttribute('aria-label', p ? 'Seguir' : 'Pausar'); box.classList.add('mandando'); poner(); late ||= setInterval(poner, 250);
    clearTimeout(oculta); if (!p) oculta = setTimeout(esconder, 3000);
  }
  el.onclick = e => { const m = e.target.closest('button')?.dataset.m; if (!m) return ver(); if (m === 'x') close(); else if (m === 'p') pause(); else go(+m); };
  barra.oninput = () => { usando = true; ver(); };
  barra.onchange = () => { usando = false; obra.saltar(barra.value / 1000 * obra.donde().total); barra.blur(); ver(); };
  box.onpointermove = e => { if (e.pointerType === 'mouse' && Math.hypot(e.movementX, e.movementY) > 2) ver(); };
  return { ver, alternar: () => box.classList.contains('mandando') && !paused() ? esconder() : ver(), cerrar: esconder };
}
