// Controla que un .pkpass sea el original completo del vendedor: firmado, sin archivos cambiados y con un código para mostrar.
// La firma la valida el teléfono al agregarlo; acá se descarta lo que seguro no va a servir.
const MAX = 8 * 1024 * 1024, texto = b => new TextDecoder().decode(b);
const junta = l => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of l) { o.set(x, i); i += x.length; } return o; };
async function inflar(b, tope) {
  const partes = []; let n = 0;
  for await (const x of new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))) { n += x.length; if (n > tope) throw new Error('El pase es demasiado grande'); partes.push(x); }
  return junta(partes);
}
async function abrir(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), out = {}; let fin = data.length - 22, resto = MAX;
  while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('El pase está incompleto');
  let p = v.getUint32(fin + 16, true);
  for (let i = v.getUint16(fin + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('El pase está dañado');
    const modo = v.getUint16(p + 10, true), largo = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), en = v.getUint32(p + 42, true), nombre = texto(data.subarray(p + 46, p + 46 + n));
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); if (nombre.endsWith('/')) continue;
    const desde = en + 30 + v.getUint16(en + 26, true) + v.getUint16(en + 28, true), b = data.subarray(desde, desde + largo);
    if (modo !== 0 && modo !== 8) throw new Error('El pase usa una compresión no admitida');
    out[nombre] = modo ? await inflar(b, resto) : b; resto -= out[nombre].length; if (resto < 0) throw new Error('El pase es demasiado grande');
  }
  return out;
}
export async function revisar(data) {
  let f; try { f = await abrir(data); } catch (e) { throw e instanceof RangeError ? new Error('El pase está dañado') : e; }
  if (!f['pass.json'] || !f['manifest.json'] || !f.signature?.length) throw new Error('No es un pase de Wallet firmado');
  let pase, lista; try { pase = JSON.parse(texto(f['pass.json'])); lista = JSON.parse(texto(f['manifest.json'])); } catch { throw new Error('El pase está dañado'); }
  if (!lista['pass.json']) throw new Error('El pase fue modificado');
  for (const [n, h] of Object.entries(lista)) { const s = f[n] && [...new Uint8Array(await crypto.subtle.digest('SHA-1', f[n]))].map(x => x.toString(16).padStart(2, '0')).join(''); if (s !== h) throw new Error('El pase fue modificado'); }
  if (!(pase.barcodes?.[0] || pase.barcode)?.message && !pase.nfc) throw new Error('El pase no trae código para mostrar');
  if (pase.voided) throw new Error('El vendedor anuló este pase');
  const vence = Date.parse(pase.expirationDate ?? ''); return { emisor: String(pase.organizationName ?? '').slice(0, 80) || null, vence: Number.isNaN(vence) ? null : new Date(vence).toISOString() };
}
