import * as L from '../vendor/leaflet/leaflet.js';
/** Mapa con OpenStreetMap. Solo se cargan las teselas visibles; no se descargan en masa. */
export function draw(el, places) {
  const css = document.querySelector('link[data-map]') || Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'vendor/leaflet/leaflet.css' }); css.dataset.map = ''; document.head.append(css);
  const m = L.map(el, { scrollWheelZoom: false, attributionControl: true }); m.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'origin', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(m);
  const pts = places.map(p => { const a = document.createElement('a'); a.href = '#/lugar/' + p.id; a.textContent = p.name; return L.circleMarker([p.lat, p.lng], { radius: 9, color: '#111', weight: 2, fillColor: '#D4FA52', fillOpacity: 1 }).bindPopup(a).addTo(m); });
  m.fitBounds(L.featureGroup(pts).getBounds().pad(0.2), { maxZoom: 15 }); setTimeout(() => m.invalidateSize(), 200);
}
