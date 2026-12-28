// Leer un ticket con el propio teléfono. Los archivos del lector se bajan una sola vez y quedan guardados aparte de la app:
// una versión nueva no los vuelve a bajar. La foto nunca se envía para leerla.
import { filas } from './lector.js'; import { entender } from './ticket.js';
const CAJON = 'lector-1', PIEZAS = [['vendor/ocr/ort.wasm', 14848852], ['vendor/ocr/det.onnx', 4974281], ['vendor/ocr/rec.onnx', 6120279]], TODO = PIEZAS.reduce((a, [, n]) => a + n, 0);
let bajando = null; const oyentes = new Set();
async function pieza(caja, [url, size], sumar) {
  const hit = await caja?.match(url); if (hit) { const b = await hit.arrayBuffer(); if (b.byteLength === size) { sumar(size); return b; } }
  const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error('No se pudo bajar el lector.');
  const out = new Uint8Array(size), rd = r.body.getReader(); let at = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (at + value.length > size) throw new Error('No se pudo bajar el lector.'); out.set(value, at); at += value.length; sumar(value.length); }
  if (at !== size) throw new Error('No se pudo bajar el lector.');
  await caja?.put(url, new Response(out.slice().buffer)).catch(() => {}); return out.buffer;
}
/** Trae los archivos del lector, del teléfono o de la red. `avance` recibe de 0 a 1. */
export function traer(avance = () => {}) {
  oyentes.add(avance); let n = 0; const sumar = x => { n += x; for (const f of oyentes) f(n / TODO); };
  return (bajando ||= (async () => { const caja = await globalThis.caches?.open(CAJON).catch(() => null), out = []; for (const p of PIEZAS) out.push(await pieza(caja, p, sumar)); return out; })().finally(() => { bajando = null; })).finally(() => oyentes.delete(avance));
}
export const listo = async () => { try { const c = await caches.open(CAJON); return (await Promise.all(PIEZAS.map(([u]) => c.match(u)))).every(Boolean); } catch { return false; } };

let obrero = null, apagar = 0, turno = 0;
const soltar = () => { obrero?.terminate(); obrero = null; };
async function prender(avance) {
  clearTimeout(apagar); if (obrero) return obrero;
  const f = (await traer(avance)).map(b => b.slice(0)); if (obrero) return obrero;
  obrero = new Worker(new URL('./lector-worker.js', import.meta.url), { type: 'module' }); obrero.postMessage({ abrir: f }, f); return obrero;
}
const LADO = 2000;
async function pixeles(foto) {
  const b = await createImageBitmap(foto, { imageOrientation: 'from-image' }), k = Math.min(1, LADO / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(2, Math.round(b.width * k)); c.height = Math.max(2, Math.round(b.height * k));
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height); b.close?.(); const d = x.getImageData(0, 0, c.width, c.height); c.width = c.height = 0; return d;
}
/** Lee la foto y devuelve la propuesta de `entender`. `paso` avisa: 'bajando' con una fracción, o 'leyendo'. */
export async function leer(foto, opciones, paso = () => {}) {
  const nuevo = !await listo(); if (nuevo) paso('bajando', 0); const w = await prender(nuevo ? f => paso('bajando', f) : undefined); paso('leyendo');
  const d = await pixeles(foto), id = ++turno;
  try {
    const cajas = await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('Tardó demasiado.')), 9e4), end = f => x => { clearTimeout(t); w.removeEventListener('message', msg); w.removeEventListener('error', bad); f(x); };
      const msg = e => { if (e.data.id === id) e.data.error ? end(no)(new Error(e.data.error)) : end(ok)(e.data.cajas); }, bad = end(() => no(new Error('El lector no pudo abrirse.')));
      w.addEventListener('message', msg); w.addEventListener('error', bad); w.postMessage({ id, ancho: d.width, alto: d.height, datos: d.data.buffer }, [d.data.buffer]);
    });
    apagar = setTimeout(soltar, 6e4); return entender(filas(cajas), opciones); // la memoria se devuelve al minuto de no usarlo
  } catch (e) { soltar(); throw e; }
}
