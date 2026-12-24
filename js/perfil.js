import { html, $, uuid, sheet, closeSheet, toast } from './ui.js';
import { files, db } from './api.js';
import { me, sync } from './store.js';
// Foto de perfil. Se recorta y se achica en el teléfono; solo sube el recorte, sin ubicación ni datos de la cámara.
const SIDE = 480;
/** Encuadre: arrastrar para mover y deslizar para acercar. Devuelve el recorte, o null si se cancela. */
function frame(img) {
  return new Promise(ok => {
    const d = sheet('Tu foto', html`<canvas class="crop" width="${SIDE}" height="${SIDE}" tabindex="0" role="img" aria-label="Vista previa. Arrastrá para encuadrar."></canvas><label>Acercar<input type="range" min="1" max="4" step="0.01" value="1"></label><p class="dim">Arrastrá la foto para encuadrarla. La ven solo las personas con acceso al viaje.</p><button class="btn wide" data-ok>Usar esta foto</button>`);
    const c = $('canvas', d), x = c.getContext('2d'), range = $('input', d), fill = SIDE / Math.min(img.width, img.height); let zoom = 1, cx = img.width / 2, cy = Math.min(img.height / 2, img.width / 2 * 1.15), held = null, done = null;
    const draw = () => { const s = SIDE / (fill * zoom), at = (v, max) => Math.max(s / 2, Math.min(max - s / 2, v)); cx = at(cx, img.width); cy = at(cy, img.height); x.drawImage(img, cx - s / 2, cy - s / 2, s, s, 0, 0, SIDE, SIDE); };
    const move = (dx, dy) => { const k = SIDE / c.clientWidth / (fill * zoom); cx -= dx * k; cy -= dy * k; draw(); };
    range.oninput = () => { zoom = +range.value; draw(); };
    c.onpointerdown = e => { held = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); }; c.onpointermove = e => { if (!held) return; move(e.clientX - held[0], e.clientY - held[1]); held = [e.clientX, e.clientY]; }; c.onpointerup = c.onpointercancel = () => { held = null; };
    c.onkeydown = e => { const s = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[e.key]; if (s) { e.preventDefault(); move(...s); } };
    $('[data-ok]', d).onclick = () => c.toBlob(b => { done = b; closeSheet(); }, 'image/jpeg', 0.86);
    d.addEventListener('close', () => ok(done), { once: true }); draw();
  });
}
export async function change(file) {
  let img; try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('No se pudo leer la foto.'); }
  const blob = await frame(img); if (!blob) return false;
  const old = me().photo_path, path = `photos/${me().user_id}/perfil-${uuid()}.jpg`; toast('Guardando tu foto…');
  await files.put(path, blob); await db.rpc('my_photo', { p_path: path }); if (old) await files.remove(old).catch(() => {}); await sync(); return true;
}
export async function drop() { const old = me().photo_path; await db.rpc('my_photo', { p_path: null }); if (old) await files.remove(old).catch(() => {}); await sync(); }
