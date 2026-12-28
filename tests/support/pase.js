// Arma un .pkpass ficticio (zip sin comprimir) para probar el control de la carga. La firma es de mentira: ningún teléfono lo aceptaría.
import { createHash } from 'node:crypto'; import { deflateRawSync } from 'node:zlib';
export function pkpass(datos = {}, { sinFirma, tocar } = {}) {
  const f = { 'pass.json': Buffer.from(JSON.stringify({ formatVersion: 1, organizationName: 'Vendedor de prueba', expirationDate: '2040-03-03T23:30:00+01:00', barcodes: [{ message: 'CODIGO-FICTICIO', format: 'PKBarcodeFormatQR' }], ...datos })), 'icon.png': Buffer.from('icono') };
  f['manifest.json'] = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(f).map(([n, b]) => [n, createHash('sha1').update(b).digest('hex')])))); if (!sinFirma) f.signature = Buffer.from('firma'); if (tocar) f['icon.png'] = Buffer.from('otro!');
  const cuerpo = [], indice = []; let en = 0;
  for (const [n, b] of Object.entries(f)) {
    const z = deflateRawSync(b), h = Buffer.alloc(30), c = Buffer.alloc(46); h.writeUInt32LE(0x04034b50); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(b.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(b.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(en, 42);
    cuerpo.push(h, Buffer.from(n), z); indice.push(c, Buffer.from(n)); en += 30 + n.length + z.length;
  }
  const i = Buffer.concat(indice), fin = Buffer.alloc(22), n = Object.keys(f).length; fin.writeUInt32LE(0x06054b50); fin.writeUInt16LE(n, 8); fin.writeUInt16LE(n, 10); fin.writeUInt32LE(i.length, 12); fin.writeUInt32LE(en, 16);
  return new Uint8Array(Buffer.concat([...cuerpo, i, fin]));
}
