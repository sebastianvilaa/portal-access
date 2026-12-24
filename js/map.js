/** Mapa sobrio con OpenFreeMap (gratuito, sin cuenta). La página muestra una vista previa; tocarla lo abre a pantalla completa. */
const T = 'https://tiles.openfreemap.org/', name = ['coalesce', ['get', 'name:es'], ['get', 'name']], z = (...s) => ['interpolate', ['exponential', 1.5], ['zoom'], ...s];
const road = (id, classes, color, width, min = 5) => ({ id, type: 'line', source: 'm', 'source-layer': 'transportation', minzoom: min, filter: ['match', ['get', 'class'], classes, true, false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } });
const label = (id, layer, filter, size, color, more = {}, min = 0) => ({ id, type: 'symbol', source: 'm', 'source-layer': layer, minzoom: min, filter, layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': size, 'text-max-width': 8, ...more }, paint: { 'text-color': color, 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
const is = (...c) => ['match', ['get', 'class'], c, true, false], MINOR = ['minor', 'service'], MID = ['secondary', 'tertiary'], BIG = ['motorway', 'trunk', 'primary'];
const style = {
  version: 8, glyphs: T + 'fonts/{fontstack}/{range}.pbf', sources: { m: { type: 'vector', url: T + 'planet' } },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#f4f4f2' } },
    { id: 'wood', type: 'fill', source: 'm', 'source-layer': 'landcover', filter: is('wood', 'grass'), paint: { 'fill-color': '#d5ecd2' } },
    { id: 'park', type: 'fill', source: 'm', 'source-layer': 'park', paint: { 'fill-color': '#d5ecd2' } },
    { id: 'water', type: 'fill', source: 'm', 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': '#a9d7ee' } },
    { id: 'river', type: 'line', source: 'm', 'source-layer': 'waterway', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'line-color': '#a9d7ee', 'line-width': z(10, 0.5, 16, 4) } },
    { id: 'building', type: 'fill', source: 'm', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': '#e9e8e5' } },
    road('path', ['path', 'pedestrian'], '#ffffff', z(14, 0.6, 18, 5), 14),
    { ...road('rail', ['rail'], '#d3d5d8', z(10, 0.5, 17, 2), 11) },
    road('minor-edge', MINOR, '#e0e1e3', z(13, 0.8, 18, 15), 13), road('mid-edge', MID, '#d5d8dc', z(10, 1, 18, 22), 10), road('big-edge', BIG, '#c9cdd3', z(5, 0.8, 18, 28)),
    road('minor', MINOR, '#ffffff', z(13, 0.5, 18, 13), 13), road('mid', MID, '#ffffff', z(10, 0.6, 18, 19), 10), road('big', BIG, '#fdf3d3', z(5, 0.5, 18, 25)),
    { id: 'border', type: 'line', source: 'm', 'source-layer': 'boundary', filter: ['==', ['get', 'admin_level'], 2], paint: { 'line-color': '#b4b8be', 'line-width': 1 } },
    label('street', 'transportation_name', is(...MINOR), ['interpolate', ['linear'], ['zoom'], 14.5, 10, 17, 12], '#7b8087', { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'symbol-spacing': 220, 'text-padding': 4 }, 14.5),
    label('avenue', 'transportation_name', is(...MID, ...BIG), ['interpolate', ['linear'], ['zoom'], 13, 10.5, 16, 12.5], '#5f646b', { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'symbol-spacing': 280 }, 13),
    label('sea', 'water_name', ['has', 'name'], 12, '#4f88a6', {}, 9),
    label('station', 'poi', ['all', is('railway'), ['<=', ['get', 'rank'], 20]], 11, '#5b7fb5', {}, 15),
    label('barrio', 'place', is('suburb', 'neighbourhood', 'quarter'), 12, '#7a7f86', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.06, 'text-size': 11 }, 12),
    label('town', 'place', is('town', 'village'), 13, '#4a4e54', {}, 9),
    { ...label('city', 'place', is('city'), z(5, 13, 12, 18), '#2b2e33', { 'text-font': ['Noto Sans Bold'] }), maxzoom: 10 }, // se saca al acercarse: tapaba los lugares
  ],
};
let lib;
const load = () => lib ||= new Promise((ok, no) => {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'vendor/maplibre/maplibre.css' }));
  const s = Object.assign(document.createElement('script'), { src: 'vendor/maplibre/maplibre.js', onerror: () => { lib = null; no(Error('Sin mapa')); }, onload: () => { const g = window.maplibregl; g.setWorkerUrl(new URL('vendor/maplibre/worker.js', document.baseURI).href); ok(g); } }); document.head.append(s);
});
const node = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const HANDS = ['dragPan', 'scrollZoom', 'boxZoom', 'doubleClickZoom', 'touchZoomRotate', 'keyboard'];

/** Dibuja el mapa, o solo cambia los lugares visibles si ya estaba dibujado. */
export async function draw(el, places, cat, directions) {
  if (el.map) return el.show(places, cat);
  const g = await load(); if (!el.isConnected || el.map) return;
  const box = l => l.reduce((b, p) => b.extend([p.lng, p.lat]), new g.LngLatBounds()), m = el.map = new g.Map({ container: el, style, bounds: box(places), fitBoundsOptions: { padding: 48, maxZoom: 14.5 }, attributionControl: { compact: false }, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxZoom: 19 });
  m.touchZoomRotate.disableRotation();
  let failed = false; m.on('error', () => { failed = true; }); // sin red: se reintenta al volver la conexión
  addEventListener('online', () => { if (failed && el.isConnected) { failed = false; m.getSource('m')?.setUrl(T + 'planet'); } });
  let pins = [], pop, big = false, shown = [];
  const fit = () => shown.length && m.fitBounds(box(shown), { padding: big ? { top: 110, bottom: 90, left: 60, right: 60 } : 48, maxZoom: big ? 15.5 : 14.5, duration: 0 });
  /** Muestra solo los nombres que entran sin pisar otro nombre ni otro lugar. */
  const tidy = () => {
    const r = pins.map(p => { const e = p.getElement(), i = e.firstChild.getBoundingClientRect(), n = e.lastChild.getBoundingClientRect(); return { e, i, n }; }), used = [];
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    r.forEach(x => { const free = !used.some(u => hit(u, x.n)) && !r.some(o => o !== x && hit(o.i, x.n)); x.e.classList.toggle('mute', !free); if (free) used.push(x.n); });
  };
  m.on('moveend', tidy); m.on('resize', () => { if (big) tidy(); else fit(); });
  const open = p => {
    pop?.remove(); const b = node('div', 'pin-card'), a = node('a', '', 'Ver detalles'), h = node('a', '', 'Cómo llegar'); a.href = '#/lugar/' + p.id; h.href = directions(p); h.target = '_blank'; h.rel = 'noopener';
    b.append(...(p.solo ? [] : [node('small', '', p.category)]), node('b', '', p.name), ...(p.solo ? [] : [a]), h); pop = new g.Popup({ offset: 34, closeButton: false, maxWidth: '260px' }).setLngLat([p.lng, p.lat]).setDOMContent(b).addTo(m);
  };
  el.show = (list, only) => {
    const next = list.filter(p => !only || p.category === only), same = next.map(p => p.id).join() === shown.map(p => p.id).join(); shown = next; if (same) return;
    pop?.remove(); pins.forEach(p => p.remove());
    pins = shown.map(p => { const e = node('button', 'pin'); e.type = 'button'; e.setAttribute('aria-label', p.name); e.append(node('i', ''), node('span', '', p.name)); e.onclick = ev => { if (!big) return; ev.stopPropagation(); open(p); }; return new g.Marker({ element: e, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(m); });
    fit(); tidy();
  };
  const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'map-toggle';
  const zoom = new g.NavigationControl({ showCompass: false }), me = new g.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserHeading: true });
  el.resize = on => {
    big = on; el.classList.toggle('big', on); document.body.classList.toggle('map-open', on); toggle.textContent = on ? 'Cerrar' : 'Ampliar'; toggle.setAttribute('aria-label', on ? 'Cerrar el mapa' : 'Ampliar el mapa');
    HANDS.forEach(h => m[h][on ? 'enable' : 'disable']()); if (on) { m.touchZoomRotate.disableRotation(); m.addControl(zoom, 'bottom-right'); m.addControl(me, 'bottom-right'); } else if (m.hasControl(zoom)) { pop?.remove(); m.removeControl(me); m.removeControl(zoom); }
    m.resize(); fit();
  };
  toggle.onclick = e => { e.stopPropagation(); el.resize(!big); }; el.append(toggle);
  el.addEventListener('click', () => { if (!big) el.resize(true); });
  el.resize(false); el.show(places, cat);
}
