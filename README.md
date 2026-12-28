# portal-access

Aplicación web privada, instalable y con uso sin conexión. Este repositorio es público: contiene solo código y datos ficticios de prueba. Los contenidos, las fotos y los documentos viven en la base privada.

- `index.html`, `js/`, `css/`: aplicación, sin compilación ni dependencias remotas.
- `supabase/migrations/`: esquema y permisos por rol (RLS).
- `scripts/respaldo.mjs`: baja, verifica y restaura un respaldo. No contiene datos ni claves.
- `tests/`: Postgres descartable con la migración real, pruebas de permisos y de extremo a extremo.

```
npm install
npm test        # lógica y permisos
npm run e2e     # navegador móvil; requiere Playwright
npm run serve   # app local con datos ficticios (antes, npm run db)
```

Al publicar una versión, cambiar `VERSION` en `js/config.js` y `CACHE` en `sw.js`.

Fuentes: Anton y Barlow (OFL). Mapa: MapLibre (BSD-3) con OpenFreeMap, OpenMapTiles y datos de OpenStreetMap. PDF: pdf.js (Apache-2.0). Lector de tickets: modelos PP-OCRv6 de PaddleOCR (Apache-2.0) y ONNX Runtime Web (MIT); corre en el teléfono y no envía la foto.
