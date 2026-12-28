// Guarda solo los archivos públicos de la app. Los datos privados, los documentos y la sesión nunca pasan por acá.
const CACHE = 'portal-1.39.0';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/app.js', 'js/api.js', 'js/config.js', 'js/dates.js', 'js/fit.js', 'js/flow.js', 'js/plan.js', 'js/noche.js', 'js/resumen.js', 'js/guia.js', 'js/indicaciones.js', 'js/gasto.js', 'js/grupo.js', 'js/imprevistos.js', 'js/leer.js', 'js/lector.js', 'js/lector-worker.js', 'js/logic.js', 'js/map.js', 'js/pdf.js', 'js/perfil.js', 'js/photos.js', 'js/portada.js', 'js/sitio.js', 'js/stage.js', 'js/store.js', 'js/ticket.js', 'js/ui.js', 'js/valija.js', 'js/views.js', 'js/volver.js',
  'fonts/anton.woff2', 'fonts/barlow-400.woff2', 'fonts/barlow-500.woff2', 'fonts/barlow-600.woff2', 'fonts/barlow-condensed-600.woff2', 'vendor/pdfjs/pdf.js', 'vendor/pdfjs/worker.js', 'vendor/ocr/ort.js', 'vendor/maplibre/maplibre.js', 'vendor/maplibre/worker.js', 'vendor/maplibre/maplibre.css', 'icons/icon-192.png', 'icons/apple-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('portal-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'activar') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || fetch(e.request)));
});
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch { /* sin contenido */ } e.waitUntil(self.registration.showNotification(d.title || 'Recordatorio', { body: d.body || 'Abrí la app para ver el detalle.', icon: 'icons/icon-192.png', tag: d.tag, data: d.url || './#/mas/avisos' })); });
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l[0] ? l[0].focus().then(c => c.navigate(e.notification.data)) : self.clients.openWindow(e.notification.data))); });
