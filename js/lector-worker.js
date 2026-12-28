// Corre las redes del lector aparte, para que la pantalla no se trabe. Recibe todo por mensaje: no usa la red.
import * as ort from '../vendor/ocr/ort.js'; import { lector } from './lector.js';
let redes = null;
const red = async b => { const s = await ort.InferenceSession.create(new Uint8Array(b), { executionProviders: ['wasm'] }); return async (x, dims) => { const t = new ort.Tensor('float32', x, dims), r = await s.run({ x: t }), o = Object.values(r)[0]; return o.data; }; };
onmessage = async ({ data: m }) => {
  if (m.abrir) { const [wasm, det, rec] = m.abrir; ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = wasm; ort.env.logLevel = 'error'; redes = (async () => [await red(det), await red(rec)])(); redes.catch(() => {}); return; }
  try { const [det, rec] = await redes; postMessage({ id: m.id, cajas: await lector({ data: new Uint8ClampedArray(m.datos), width: m.ancho, height: m.alto }, det, rec) }); }
  catch (e) { postMessage({ id: m.id, error: e?.message || 'No se pudo leer.' }); }
};
