import * as P from '../vendor/pdfjs/pdf.js';
P.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/worker.js', import.meta.url).href;
const load = async b => P.getDocument({ data: new Uint8Array(await b.arrayBuffer()), isEvalSupported: false, enableXfa: false }).promise;
async function paint(page, width) {
  const base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(width / base.width, 6) }), c = document.createElement('canvas');
  c.width = vp.width; c.height = vp.height; await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise; return c;
}
export async function pages(blob, el) { const d = await load(blob), w = Math.min(el.clientWidth * Math.min(devicePixelRatio, 2.5), 2200); for (let i = 1; i <= d.numPages && el.isConnected; i++) { const c = await paint(await d.getPage(i), w); c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Página ${i} de ${d.numPages}`); el.append(c); } }
/** Muestra el recorte del documento oficial ampliado; nunca genera un código nuevo. box: [página, x, y, ancho, alto] en fracciones. */
export async function crop(blob, [n, x, y, w, h], el) { const c = await paint(await (await load(blob)).getPage(n), Math.min(1000 / w, 3000)), o = document.createElement('canvas'); o.width = c.width * w; o.height = c.height * h; o.getContext('2d').drawImage(c, c.width * x, c.height * y, o.width, o.height, 0, 0, o.width, o.height); o.setAttribute('role', 'img'); o.setAttribute('aria-label', 'Código del documento original'); el.replaceChildren(o); }
export async function mark(blob, el) {
  await pages(blob, el);
  return new Promise(ok => { let a; [...el.children].forEach((c, i) => { c.onclick = e => { const r = c.getBoundingClientRect(), p = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; if (!a || a.i !== i) { a = { i, p }; return; } const x = Math.min(a.p[0], p[0]), y = Math.min(a.p[1], p[1]); ok([i + 1, x, y, Math.max(0.02, Math.abs(a.p[0] - p[0])), Math.max(0.02, Math.abs(a.p[1] - p[1]))].map(v => Math.round(v * 1e4) / 1e4)); }; }); });
}
