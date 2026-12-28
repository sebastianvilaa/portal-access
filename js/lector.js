// Lee el texto de una foto dentro del teléfono: ni la imagen ni el texto salen de acá.
// Dos redes chicas (PaddleOCR, Apache-2.0): una encuentra los renglones y la otra los lee.
/** Lo que la segunda red sabe escribir, en su orden. La primera posición es «nada». */
export const LETRAS = "_!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz£¥§ª«°·º»¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÑÒÓÔÕÖ×ØÙÚÛÜÝßàáâãäåæçèéêëìíîïñòóôõöøùúûüýÿŒœ–—‘’“”•€ ";

/** Muestra la imagen en (x, y) mezclando los cuatro puntos vecinos. */
function punto(p, w, h, x, y, out, at, step) {
  x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x; y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y;
  const x0 = x | 0, y0 = y | 0, a = x - x0, b = y - y0, i = (y0 * w + x0) * 4, j = i + w * 4, k = (1 - a) * (1 - b), l = a * (1 - b), m = (1 - a) * b, n = a * b;
  for (let c = 0; c < 3; c++) out[at + (2 - c) * step] = (p[i + c] * k + p[i + 4 + c] * l + p[j + c] * m + p[j + 4 + c] * n) / 127.5 - 1; // azul, verde, rojo
}
/** Reducir de a mitades antes de muestrear evita perder los trazos finos. */
function mitad({ data: p, width: w, height: h }) {
  const W = w >> 1, H = h >> 1, d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * 2 * w + x * 2) * 4, o = (y * W + x) * 4; for (let c = 0; c < 4; c++) d[o + c] = (p[i + c] + p[i + 4 + c] + p[i + w * 4 + c] + p[i + w * 4 + 4 + c] + 2) >> 2; }
  return { data: d, width: W, height: H };
}
/** Un cuarto de vuelta, para el ticket que quedó acostado en la foto. */
function girar({ data: p, width: w, height: h }) {
  const s = new Uint32Array(p.buffer, p.byteOffset, w * h), d = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[x * h + h - 1 - y] = s[y * w + x];
  return { data: new Uint8ClampedArray(d.buffer), width: h, height: w };
}
/** Rectángulo inclinado más chico que contiene los puntos: centro, dirección, largo y alto. */
function caja(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = l => { const r = []; for (const p of l) { while (r.length > 1 && cross(r.at(-2), r.at(-1), p) <= 0) r.pop(); r.push(p); } r.pop(); return r; };
  const hull = [...half(pts), ...half([...pts].reverse())]; let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], n = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!n) continue; const ux = (b[0] - a[0]) / n, uy = (b[1] - a[1]) / n; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, y] of hull) { const u = x * ux + y * uy, v = y * ux - x * uy; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const w = u1 - u0 + 1, h = v1 - v0 + 1; if (!best || w * h < best.w * best.h) { const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2; best = { x: cu * ux - cv * uy, y: cu * uy + cv * ux, ux, uy, w, h }; }
  }
  if (!best) return null;
  if (Math.abs(best.uy) > Math.abs(best.ux)) best = { ...best, ux: -best.uy, uy: best.ux, w: best.h, h: best.w }; // u es siempre la dirección más horizontal
  if (best.ux < 0) { best.ux = -best.ux; best.uy = -best.uy; }
  return best;
}
/** Encuentra los renglones. Trabaja con una copia reducida y devuelve cajas en la medida original. */
async function renglones(img, det) {
  const long = Math.max(img.width, img.height), short = Math.min(img.width, img.height), k = Math.min(1, 1600 / long, Math.max(736 / short, Math.sqrt(1.1e6 / (long * short)))), W = Math.max(32, Math.round(img.width * k / 32) * 32), H = Math.max(32, Math.round(img.height * k / 32) * 32);
  let src = img; while (src.width >= W * 2 && src.height >= H * 2) src = mitad(src);
  const x = new Float32Array(3 * W * H), fx = src.width / W, fy = src.height / H; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) punto(src.data, src.width, src.height, (i + 0.5) * fx - 0.5, (j + 0.5) * fy - 0.5, x, j * W + i, W * H);
  const m = await det(x, [1, 3, H, W]), seen = new Uint8Array(W * H), out = [], q = new Int32Array(W * H), sx = img.width / W, sy = img.height / H;
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || m[s] <= 0.3) continue; let a = 0, b = 1, sum = 0; const edge = []; q[0] = s; seen[s] = 1;
    while (a < b) {
      const p = q[a++], px = p % W, py = (p / W) | 0; sum += m[p]; let border = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = px + dx, Y = py + dy, o = Y * W + X; if (X < 0 || Y < 0 || X >= W || Y >= H || m[o] <= 0.3) { border = true; continue; } if (!seen[o]) { seen[o] = 1; q[b++] = o; } }
      if (border) edge.push([px, py]);
    }
    if (b < 12 || sum / b < 0.5) continue; const c = caja(edge); if (!c || Math.min(c.w, c.h) < 3) continue;
    const d = c.w * c.h * 1.6 / (2 * (c.w + c.h)); // la red marca solo el centro de cada renglón
    const ex = c.ux * sx, ey = c.uy * sy, n = Math.hypot(ex, ey), nx = -c.uy * sx, ny = c.ux * sy; out.push({ x: (c.x + 0.5) * sx, y: (c.y + 0.5) * sy, ux: ex / n, uy: ey / n, w: (c.w + 2 * d) * n, h: (c.h + 2 * d) * Math.hypot(nx, ny) });
  }
  return out;
}
/** Lee un renglón. Con `vuelta`, como si la foto estuviera cabeza abajo. */
async function leer(img, b, rec, vuelta = false) {
  const W = Math.min(2400, Math.max(32, Math.ceil(48 * b.w / b.h / 8) * 8)), x = new Float32Array(3 * 48 * W), s = vuelta ? -1 : 1, ux = b.ux * b.w / W * s, uy = b.uy * b.w / W * s, vx = -b.uy * b.h / 48 * s, vy = b.ux * b.h / 48 * s;
  for (let j = 0; j < 48; j++) for (let i = 0; i < W; i++) { const u = i + 0.5 - W / 2, v = j - 23.5; punto(img.data, img.width, img.height, b.x + u * ux + v * vx, b.y + u * uy + v * vy, x, j * W + i, 48 * W); }
  const p = await rec(x, [1, 3, 48, W]), C = LETRAS.length; let t = '', last = 0, sum = 0, n = 0;
  for (let o = 0; o < p.length; o += C) { let c = 0; for (let i = 1; i < C; i++) if (p[o + i] > p[o + c]) c = i; if (c && c !== last) { t += LETRAS[c]; sum += p[o + c]; n++; } last = c; }
  return { t: t.trim(), fe: n ? sum / n : 0 };
}
/** Pendiente del papel en cada punto: con la foto tomada de costado, los renglones de arriba y los de abajo no van paralelos. */
function pendiente(l) {
  let use = l.filter(c => c.w > 2.5 * c.h); if (use.length < 4) use = l; const med = [...use].map(c => c.uy / c.ux).sort((a, b) => a - b)[use.length >> 1]; use = use.filter(c => Math.abs(c.uy / c.ux - med) < 0.12);
  if (use.length < 6) return () => med;
  const n = Math.max(...l.map(c => Math.max(Math.abs(c.x), Math.abs(c.y)))), fit = () => { // mínimos cuadrados: s = a + b·x + c·y
    const M = [[1e-3, 0, 0, 0], [0, 0.05, 0, 0], [0, 0, 0.05, 0]]; for (const c of use) { const r = [1, c.x / n, c.y / n], s = c.uy / c.ux, w = Math.min(20, c.w / c.h) / 10; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += w * r[i] * r[j]; M[i][3] += w * r[i] * s; } }
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]; }
    const [a, b, c] = M.map((r, i) => r[3] / r[i]); return (x, y) => a + b * x / n + c * y / n;
  };
  const f = fit(), e = c => Math.abs(c.uy / c.ux - f(c.x, c.y)), lim = Math.max(0.01, 2.5 * use.map(e).sort((a, b) => a - b)[use.length >> 1]); use = use.filter(c => e(c) <= lim); return fit();
}
/** Une las cajas que están a la misma altura, siguiendo la inclinación del papel. */
export function filas(cajas) {
  const l = cajas.filter(c => c.t); if (!l.length) return []; const s = pendiente(l), mx = l.reduce((a, c) => a + c.x, 0) / l.length, out = [];
  const lejos = (a, b) => Math.abs(b.y - a.y - s((a.x + b.x) / 2, (a.y + b.y) / 2) * (b.x - a.x)), pisan = (a, b) => Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2) > 0.3 * Math.min(a.w, b.w);
  for (const c of l.map(c => ({ ...c, v: c.y - s((c.x + mx) / 2, c.y) * (c.x - mx) })).sort((a, b) => a.v - b.v)) {
    // Con el papel curvado la altura cambia de a poco: se compara con la caja más cercana del renglón, no con la primera.
    const f = out.slice(-6).map(r => { const near = r.reduce((a, b) => Math.abs(b.x - c.x) < Math.abs(a.x - c.x) ? b : a); return { r, d: lejos(near, c) / Math.min(near.h, c.h), pisa: r.some(b => pisan(b, c)) }; }).filter(f => f.d < 0.5 && !f.pisa).sort((a, b) => a.d - b.d)[0];
    if (f) f.r.push(c); else out.push([c]);
  }
  return out.map(r => { r.sort((a, b) => a.x - b.x); return { t: r.map(c => c.t).join('  '), alto: Math.max(...r.map(c => c.h)), fe: Math.min(...r.map(c => c.fe)) }; });
}
/** De la foto a los textos sueltos con su lugar; `filas` los ordena. `det` y `rec` corren cada red. */
export async function lector(img, det, rec) {
  let b = await renglones(img, det); const largas = b.filter(c => Math.max(c.w, c.h) > 2 * Math.min(c.w, c.h));
  if (largas.filter(c => c.h > c.w).length > largas.length / 2) { img = girar(img); b = await renglones(img, det); }
  b = b.sort((a, c) => a.y - c.y).slice(0, 160);
  let vuelta = false; { // ¿Está cabeza abajo? Se prueban los renglones más largos en los dos sentidos.
    const l = [...b].sort((a, c) => c.w / c.h - a.w / a.h).filter(c => c.w / c.h < 14).slice(0, 5); let si = 0, no = 0; for (const c of l) { const [x, y] = [await leer(img, c, rec), await leer(img, c, rec, true)]; no += x.fe * Math.min(8, x.t.length); si += y.fe * Math.min(8, y.t.length); } vuelta = si > no;
  }
  const out = []; for (const c of b) { const r = await leer(img, c, rec, vuelta); if (r.fe > 0.5) out.push({ ...c, ...(vuelta ? { x: -c.x, y: -c.y } : {}), ...r }); }
  return out;
}
