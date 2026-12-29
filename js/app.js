import { VERSION } from './config.js';
import { auth, db, call, signal, Offline, ApiError } from './api.js';
import * as store from './store.js';
import { S, me, settings, change, kv } from './store.js';
import { html, $, uuid, icon, toast, sheet, closeSheet, ask, form, shrink, prefs, installed, takenOn } from './ui.js';
import * as V from './views.js';
import * as guia from './guia.js';
import * as noche from './noche.js';
import { pronosticoUrl } from './resumen.js';
import * as gasto from './gasto.js';
import * as portada from './portada.js';
import * as fit from './fit.js';
import { holdView } from './sitio.js';
import * as volver from './volver.js';
import * as auxilio from './imprevistos.js';
import * as valija from './valija.js';
import * as pase from './pase.js';
import * as G from './grupo.js';
import * as D from './dates.js';
import { choices } from './flow.js';
import * as L from './logic.js';
import { km, showKm, nextEvent, convert } from './logic.js';

const main = $('#main'), gate = $('#gate'); fit.start();
let rates = null, offline = { total: 0, have: 0 }, redraw = 0, drawn = 0, moment = '', shown = '', owed = false, trying = 0, again = false;

// ---------- Navegación ----------
const route = () => { const [p, q] = (location.hash.slice(2) || 'inicio').split('?'); return { p: p.split('/').map(decodeURIComponent), q: new URLSearchParams(q) }; };
/** Al volver atrás, cada pantalla se abre donde se la dejó. Una visita nueva empieza arriba. */
const dejadas = new Map(); let visita = null; if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
function place() { const { n, again } = volver.arrive(S, uuid); visita = n; return again ? 0 : dejadas.get(n) || 0; }
async function render(keep = false, back = false) {
  if (!auth.user || (!me() && !S.legacy)) return;
  const { p: [a, b, d], q } = route(), y = keep ? scrollY : place(), turn = ++redraw; let v; moment = V.moment();
  if (S.legacy) v = V.legacy(b);
  else if (a === 'viaje') v = V.trip(q);
  else if (a === 'ciudad') v = V.cityPage(b);
  else if (a === 'dia') v = guia.dayPage(b, d);
  else if (a === 'idea') v = guia.ideaPage(b);
  else if (a === 'resumen') v = await noche.page(b, q, forecast);
  else if (a === 'comer') v = guia.comerPage(b, q.get('dia'));
  else if (a === 'evento') v = V.eventPage(b);
  else if (a === 'alojamiento') v = V.lodgingPage(b, q.get('ver'));
  else if (a === 'elegir') v = V.choicePage(b, rates);
  else if (a === 'pendientes') v = V.tasksPage(q);
  else if (a === 'explorar') v = V.explore(q);
  else if (a === 'lugar') v = V.placePage(b);
  else if (a === 'docs') v = V.docs(q);
  else if (a === 'doc') v = V.docPage(b);
  else if (a === 'grupo') { const first = G.load().catch(() => {}); if (!keep) await Promise.race([first, new Promise(r => setTimeout(r, 1500))]); v = G.view(V.groupHead(), V.face); }
  else if (a === 'mas') v = await moreView(b, q);
  else if (a === 'bienvenida') v = V.welcome(await setup());
  else v = V.home();
  if (turn !== redraw) return;
  const code = location.hash + '\n' + v; owed = false;
  if (back && code === shown && main.firstChild) return; // nada de lo que se está viendo cambió: no se toca la pantalla
  shown = code; const kept = back ? holdView(main) : null;
  const draw = () => {
    if (turn < drawn) return scrollTo(0, y); drawn = turn; // la animación empieza un instante después: si mientras tanto llegó información nueva, no se la tapa con la anterior
    const old = $('#map', main); main.innerHTML = String(v); main.insertAdjacentHTML('beforeend', String(html`<p id="al-dia"></p><button class="ver" data-act="update">Versión ${VERSION}</button>`)); fresh(); main.dataset.view = a;
    const now = $('#map', main); // Si es la misma ciudad, el mapa sigue donde estaba.
    if (old?.map) { if (now?.dataset.city === old.dataset.city) { old.dataset.cat = now.dataset.cat || ''; now.replaceWith(old); } else { old.map.remove(); document.body.classList.remove('map-open'); } }
    main.querySelectorAll('.pills').forEach(p => { const c = $('[aria-current=true]', p); if (c) p.scrollLeft = c.offsetLeft - (p.clientWidth - c.offsetWidth) / 2; });
    window.scrollTo(0, y); kept?.(); if (!keep && !y && q.get('ver')) $('#' + CSS.escape(q.get('ver')), main)?.scrollIntoView(); fit.refit(); if (!keep) fit.forget();
  };
  if (!keep && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) { const t = document.startViewTransition(draw); t.ready.catch(() => {}); t.finished.catch(() => {}); try { await t.updateCallbackDone; } catch { draw(); } } else draw();
  document.body.classList.toggle('legacy', !!S.legacy);
  const tab = { ciudad: 'viaje', dia: 'viaje', resumen: 'inicio', idea: 'viaje', comer: 'viaje', evento: 'viaje', alojamiento: 'viaje', elegir: 'viaje', lugar: 'explorar', doc: 'docs', pendientes: 'inicio', grupo: 'explorar' }[a] || a;
  document.querySelectorAll('#tabs a').forEach(x => x.toggleAttribute('aria-current', x.hash === '#/' + tab));
  hydrate(); if (a === 'inicio' || !a) group(); if (!keep) main.focus({ preventScroll: true });
}
/** Vuelve a dibujar en segundo plano, salvo que haya una hoja abierta o algo a medio escribir. */
const typing = () => { const e = document.activeElement; return main.contains(e) && e.matches('input:not([type=checkbox]),textarea') && !!e.value; };
const paint = () => { if ($('#sheet').open || $('#stage') || $('#viewer') || $('progress.busy', main) || typing()) owed = true; else render(true, true); };
const settle = () => setTimeout(() => { if (owed && auth.user && gate.hidden) paint(); }, 300);
$('#sheet').addEventListener('close', settle); main.addEventListener('focusout', settle);
/** Cuándo se comprobó por última vez que esto es lo último. Si no se pudo, lo dice en vez de darlo por actualizado. */
function fresh() {
  const off = document.body.classList.contains('off'), at = S.at ? D.stamp(S.at) : '', el = $('#al-dia', main);
  if (el) el.textContent = !at ? '' : off ? `Copia del ${at}` : Date.now() - new Date(S.at) > 9e4 ? `Buscando cambios · copia del ${at}` : `Al día · ${at}`;
  if (off) $('#off').textContent = `${navigator.onLine ? 'No se pudo actualizar' : 'Sin conexión'} · datos del ${at || 'teléfono'}`;
}
/** Con la app a la vista o recién retomada, también sin conexión: el día, el próximo plan y la cuenta regresiva no quedan viejos. */
function tick(e) {
  if (document.hidden || !auth.user || !gate.hidden || S.legacy) return;
  if (V.moment() !== moment || owed) paint();
  const c = $('[data-soon]', main); if (c) $('span', c).textContent = D.duration(Date.now(), new Date(c.dataset.soon)) || 'instantes';
  refresh(false, !!e); // pregunta si hay novedades: pesa menos de un kilobyte y baja solo lo que cambió
}
setInterval(() => tick(), 3e4);
async function moreView(b, q) {
  if (b === 'paises') return V.countries(); if (b === 'frases') return V.phrases(); if (b === 'ayuda') return auxilio.page(route().p[2], q); if (b === 'valija') return valija.page(q);
  if (b === 'cambio') { loadRates().then(fx); return V.rates(rates); }
  if (b === 'misiones') return V.missions(); if (b === 'pintas') return V.pints(); if (b === 'bitacora') return V.journal();
  if (b === 'presupuesto') { rates ||= (await kv.get('fx'))?.v; const had = rates, late = loadRates(); await Promise.race([late, new Promise(r => setTimeout(r, had ? 400 : 1500))]); const shown = rates; late.then(r => { if (r?.date !== shown?.date && route().p[1] === 'presupuesto') paint(); }); return V.budget(q, rates); }
  if (b === 'avisos') { localStorage.setItem('avisos', new Date().toISOString()); return V.notices(await pushPanel(), valija.falta()); }
  if (!b || b === 'offline') { const late = store.learnSizes().catch(() => false); let on = true; await Promise.race([late, new Promise(r => setTimeout(r, 800))]).then(() => { on = false; }); late.then(v => { if (v && !on && route().p.join() === (b ? 'mas,offline' : 'mas')) paint(); }); }
  if (b === 'offline') return V.offline(await store.offlineState(), await store.queued());
  if (b === 'cuenta') return V.account(auth.user.email); if (b === 'preferencias') return V.preferences();
  if (b === 'admin') return V.adminPage(await pendingLog(), await db.list('stage', 'select=id,titulo:data->>titulo').catch(() => []), await db.rpc('respaldo_estado', {}).catch(() => null), await db.rpc('sincro_estado', {}).catch(() => null), noche.acceso());
  if (b === 'escena') return stagePage(route().p[2]);
  offline = await store.offlineState();
  return V.more(offline.have < offline.total ? `Faltan ${V.left(offline)}` : `Todo descargado · ${V.size(offline.bytes, offline.approx)}`, rates ||= (await kv.get('fx'))?.v, valija.estado());
}
let stage = null, show1 = null;
addEventListener('hashchange', () => { if (show1?.data?.pack) { stage.release(); show1 = null; } });
async function stagePage(id) { if (me()?.role !== 'admin') return V.stagePage(); stage ||= await import('./stage.js'); show1 = await stage.load(id).catch(() => null); return V.stagePage(show1, show1 && stage.intro(show1)); }
async function stageReady() {
  const r = show1, p = $('#stage-ready', main);
  const bad = await stage.prepare(r, (n, de) => {
    if (p.isConnected) p.textContent = n === de && r.data.pack ? 'Preparando el sonido…' : `Preparando… ${n} de ${de}`;
  });
  if (!p.isConnected || r !== show1) return;
  p.textContent = bad ? 'No se pudo completar la carga. Revisá la conexión y volvé a entrar.' : 'Todo listo.';
  main.querySelectorAll('[data-act^=stage-]').forEach(b => { b.disabled = !!bad && !!r.data.pack; });
  if (!bad && r.data.pack && stage.credits()) {
    const d = document.createElement('details'), label = document.createElement('summary'), note = document.createElement('p');
    d.className = 'fold'; label.textContent = 'Créditos'; note.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';
    note.textContent = stage.credits(); d.append(label, note); p.parentElement.append(d);
  }
}
const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); show(e.target); } }), { rootMargin: '300px' });
async function show(img) {
  const front = img.closest('.cover,.hero.front');
  try { img.src = await store.fileUrl(img.dataset.src); await img.decode(); }
  catch {
    if (!img.isConnected) return; // la pantalla ya se volvió a dibujar
    const p = img.matches('.par') && portada.other(img.dataset.src); if (!p) return img.remove();
    img.dataset.src = p.path; img.style.objectPosition = p.pos || ''; return show(img);
  }
  if (front && img.isConnected) { portada.tone(img, front); portada.ahead(); }
  img.classList.add('in');
}
/** Portada de Inicio: una por sesión. Durante el viaje, la del destino actual. */
let opening = null;
const newCover = again => { const n = V.now(); return opening = portada.open(n.name === 'durante' ? n.city || S.cities[0] : null, again).catch(() => {}); };
const spots = m => m.dataset.grupo ? G.spots() : m.dataset.lat ? [{ id: m.dataset.city, name: m.dataset.name, lat: +m.dataset.lat, lng: +m.dataset.lng, to: m.dataset.to, solo: true }] : S.places.filter(p => p.city_id === m.dataset.city && p.lat != null);
const viewer = () => import('./photos.js');
const drawMap = m => import('./map.js').then(x => x.draw(m, spots(m), m.dataset.cat, p => V.gdir(p.solo ? p.to || p.name : `${p.name}, ${p.address || V.city(p.city_id).name}`))).catch(() => { if (!m.map) m.remove(); });
/** Cambia solo la lista y los lugares marcados: no mueve la pantalla ni reinicia el mapa. */
function pickCategory(a) {
  const { q } = route(), cid = q.get('ciudad') || $('#map', main)?.dataset.city || V.now().city?.id || S.cities[0]?.id, cat = a.dataset.cat, box = $('#places', main), m = $('#map', main);
  volver.filter(a.hash); a.parentElement.querySelectorAll('a').forEach(x => x.setAttribute('aria-current', String(x === a)));
  box.style.minHeight = Math.max(box.offsetHeight, parseFloat(box.style.minHeight) || 0) + 'px';
  box.innerHTML = String(html`${V.placeList(S.places.filter(p => p.city_id === cid && (!cat || p.category === cat)))}`); box.querySelectorAll('img[data-src]').forEach(i => seen.observe(i));
  if (m) { m.dataset.cat = cat; drawMap(m); }
}
function hydrate() {
  main.querySelectorAll('img[data-src]').forEach(i => seen.observe(i));
  const g = $('.slides', main); if (g) slidesOf(g);
  const fr = $('.fact-row', main); if (fr) factsOf(fr);
  const w = $('[data-wx]', main); if (w) weather(w);
  const m = $('#map', main); if (m) drawMap(m);
  const d = $('#pdf', main); if (d) openDoc(d);
  pase.preparar(main);
  if ($('#stage-ready', main)) stageReady();
  if ($('#amt', main)) fx();
  const n = $('[data-count]', main); if (n && !matchMedia('(prefers-reduced-motion: reduce)').matches && !hydrate.done) { hydrate.done = true; const to = +n.dataset.count, t0 = performance.now(); const f = t => { const k = Math.min(1, (t - t0) / 700); n.textContent = Math.round(to + (1 - k) ** 3 * Math.min(40, to)); if (k < 1 && n.isConnected) requestAnimationFrame(f); }; requestAnimationFrame(f); }
}
/** Marca la foto visible y su nombre mientras se desliza. */
function slidesOf(g) {
  const dots = [...main.querySelectorAll('.dots i')], cap = $('.cap', main); if (!dots.length) return;
  g.querySelectorAll('img[data-src]').forEach(i => { seen.unobserve(i); show(i); });
  fit.keepSlide(g);
  g.addEventListener('scroll', () => { const n = Math.min(dots.length - 1, Math.max(0, Math.round(g.scrollLeft / g.clientWidth))); if (dots[n].classList.contains('on')) return; dots.forEach((d, i) => d.classList.toggle('on', i === n)); cap.textContent = dots[n].dataset.t; const nth = $('.nth', main); if (nth) nth.textContent = `${n + 1} / ${dots.length}`; }, { passive: true });
}
/** Las curiosidades pasan solas cada 13 segundos, mientras se ven y nadie las toca. */
let carousel = 0;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || sessionStorage.getItem('dato-pausa');
function factsOf(r) {
  const n = r.children.length, at = () => Math.round(r.scrollLeft / r.clientWidth), go = (i, behavior) => r.scrollTo({ left: i * r.clientWidth, behavior }); let hold = false, seenNow = false, touched = 0;
  go(+(sessionStorage.getItem('dato') || 0) % n, 'instant'); fit.keepSlide(r); showPause();
  r.addEventListener('scroll', () => { const i = at(); sessionStorage.setItem('dato', i); const l = $('#fact-n'); if (l) l.textContent = `${i + 1} de ${n}`; }, { passive: true });
  for (const t of ['pointerdown', 'focusin']) r.addEventListener(t, () => { hold = true; }); for (const t of ['pointerup', 'pointercancel', 'focusout']) r.addEventListener(t, () => { hold = false; touched = Date.now(); });
  new IntersectionObserver(e => { seenNow = e.at(-1).isIntersecting; }, { threshold: 0.6 }).observe(r);
  clearInterval(carousel); carousel = setInterval(() => { if (!r.isConnected) return clearInterval(carousel); if (seenNow && !hold && !document.hidden && !calm() && Date.now() - touched > 13000) go((at() + 1) % n, 'smooth'); }, 13000);
}
function showPause() { const b = $('[data-act=fact-pause]', main); if (!b) return; const off = !!calm(); b.innerHTML = String(icon(off ? 'play' : 'pause')); b.setAttribute('aria-label', off ? 'Pasar solas' : 'Pausar'); b.hidden = matchMedia('(prefers-reduced-motion: reduce)').matches; }
fit.onFit(() => main.querySelectorAll('.cover .pic.in,.hero.front .pic.in').forEach(i => portada.tone(i, i.closest('.cover,.hero'), true)));
let ticking = false;
addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; if (visita && history.state?.n === visita) dejadas.set(visita, scrollY); document.documentElement.style.setProperty('--sy', Math.min(scrollY, 600) + 'px'); }); } }, { passive: true });
addEventListener('hashchange', () => { if (location.hash.startsWith('#/s/')) return location.reload(); closeSheet(); if (volver.landed(S, uuid)) render(); });

// ---------- Datos externos: solo se guardan con fecha y fuente ----------
async function outside(key, url, hours, pick) {
  const c = await kv.get(key); if (c && Date.now() - c.saved < hours * 36e5) return c.v;
  try { const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw 0; const v = pick(await r.json()); await kv.set(key, { v, saved: Date.now() }); return v; } catch { return c?.v || null; }
}
const loadRates = async () => { rates = await outside('fx', 'https://open.er-api.com/v6/latest/USD', 12, j => { if (j.result !== 'success') throw 0; return { rates: Object.fromEntries(['EUR', 'GBP', 'CHF', 'ARS'].map(c => [c, j.rates[c]])), date: new Date(j.time_last_update_unix * 1000).toLocaleDateString('es-AR') }; }) || rates; return rates; };
function fx() {
  const a = $('#amt'); if (!a) return; const v = convert(+a.value, $('#from').value, $('#to').value, rates?.rates);
  $('#conv').textContent = v == null ? '—' : new Intl.NumberFormat('es-AR', { style: 'currency', currency: $('#to').value, currencyDisplay: 'code' }).format(v);
  $('#rate-info').innerHTML = String(rates ? html`Tipo del ${rates.date}. Fuente: <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">ExchangeRate-API</a>.` : html`No hay un tipo de cambio guardado. Conectate para traerlo.`);
}
/** Pronóstico de un día y una ciudad, para el resumen. Se guarda dos horas; sin señal vale el último, y con señal mala no se espera más de cuatro segundos. */
const forecast = l => Promise.race([outside(`noche:${l.id}:${l.day}`, pronosticoUrl(l), 2, j => { if (!j.hourly) throw 0; return j; }), new Promise(r => setTimeout(r, 4000, null))]);
async function weather(el) {
  const c = V.city(el.dataset.wx), p = V.now(); if (!c || c.lat == null || p.name !== 'durante' || V.forced()) return;
  const w = await outside('wx:' + c.id, `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lng}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=${encodeURIComponent(c.tz)}`, 1, j => j);
  if (!w || !el.isConnected) return; const i = w.daily.time.indexOf(D.localDay(c.tz)); if (i < 0 || sessionStorage.getItem('tab') === 'manana') return;
  const k = w.current.weather_code, n = k < 2 ? 'sun' : k < 50 ? 'cloud' : (k > 70 && k < 78) || k === 85 || k === 86 ? 'snow' : 'rain';
  el.innerHTML = String(html`${icon(n)}<strong>${Math.round(w.current.temperature_2m)}°</strong><small>Máx. ${Math.round(w.daily.temperature_2m_max[i])}° &nbsp; Mín. ${Math.round(w.daily.temperature_2m_min[i])}°</small><a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>`); el.hidden = false;
}

// ---------- Documentos ----------
async function openDoc(el) {
  const d = S.documents.find(x => x.id === el.dataset.id);
  try { const b = await store.file(d.path); if (!el.isConnected) return; el.replaceChildren();
    if (b.type.startsWith('image/')) { const i = new Image(); i.alt = d.title; i.src = await store.fileUrl(d.path); el.append(i); } else await (await import('./pdf.js')).pages(b, el);
  } catch (e) { el.textContent = e instanceof Offline ? 'Este documento no está descargado y no hay conexión.' : 'No se pudo abrir el documento.'; }
}
async function sha(b) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join(''); }
const pick = (accept, multiple = false, camera = false) => new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; if (camera) i.capture = 'environment'; i.hidden = true; document.body.append(i); const end = l => { i.remove(); ok(l); }; i.onchange = () => end([...i.files]); i.oncancel = () => end([]); i.click(); });
async function uploadDocs() {
  const r = { subidos: 0, repetidos: 0, nuevos: 0 };
  for (const f of await pick('application/pdf,image/jpeg,image/png,image/webp', true)) {
    const h = await sha(f), known = S.documents.find(d => d.sha256 === h), ext = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/webp': 'webp' }[f.type] || 'jpg';
    if (known?.path) { r.repetidos++; continue; }
    const id = known?.id || uuid(), path = `docs/${id}.${ext}`, info = { path, mime: f.type, size: f.size };
    if (known) { await change({ op: 'update', table: 'documents', match: { id }, version: known.version, patch: info, path, blob: f }); r.subidos++; }
    else { await change({ op: 'insert', table: 'documents', row: { id, kind: 'otro', scope: 'solo', title: f.name.replace(/\.[^.]+$/, ''), sha256: h, has_prices: true, source: 'Carga desde la app', ...info }, path, blob: f }); r.nuevos++; }
  }
  if (r.subidos + r.nuevos + r.repetidos) toast(`${r.subidos} vinculados, ${r.nuevos} nuevos (los ves solo vos hasta que elijas «La familia» al editarlos), ${r.repetidos} repetidos.`);
}
async function uploadMedia() {
  let n = 0; const media = new Set(settings().media || []); let hero = settings().hero;
  for (const f of await pick('image/jpeg,image/webp,image/png', true)) {
    const [, id, slot] = f.name.match(/^(.+)-(cover|hero)\.\w+$/) || [], c = V.city(id), home = /^inicio\./.test(f.name); if (!c && !home) { toast(`${f.name}: el nombre tiene que ser ciudad-cover.jpg, ciudad-hero.jpg o inicio.jpg`); continue; }
    const path = `media/${c?.scope || 'family'}/${uuid()}.jpg`, blob = await shrink(f);
    if (c) await change({ op: 'update', table: 'cities', match: { id }, patch: { [slot + '_path']: path }, path, blob });
    else { hero = path; media.add(path); await change({ op: 'update', table: 'settings', match: { id: 1 }, patch: { data: { ...settings(), hero, media: [path] } }, path, blob }); }
    n++;
  }
  if (n) toast(`${n} fotos listas.`);
}
async function importData() {
  const [f] = await pick('application/json'); if (!f) return; const j = JSON.parse(await f.text()); let n = 0; if (j.operaciones) return importOps(j.operaciones);
  if (j.settings) await db.update('settings', { id: 1 }, { data: { ...settings(), ...j.settings } });
  for (const t of ['cities', 'lodgings', 'events', 'guides', 'documents', 'expenses', 'budgets', 'places', 'missions', 'reminders']) for (const r of j[t] || []) { await db.insert(t, r); n++; }
  await store.sync(); toast(`${n} registros procesados. Los que ya existían no se tocaron.`);
}

/** Primero simula en la base y muestra qué cambiaría; recién después de aceptar se guarda, todo o nada. */
async function importOps(ops) {
  const say = r => `Operación ${(r.indice ?? 0) + 1}: ${r.error}`, dry = await db.rpc('content_import', { p_ops: ops, p_dry: true }); if (!dry.ok) throw new Error(say(dry));
  const c = {}; for (const r of dry.resultados) c[r.accion] = (c[r.accion] || 0) + 1; const dup = dry.resultados.filter(r => r.posible_duplicado).length;
  if (!await ask('¿Aplicar los cambios?', `${c.alta || 0} altas, ${c['edición'] || 0} ediciones y ${c['sin cambios'] || 0} sin cambios.${dup ? ` ${dup} altas podrían estar repetidas.` : ''}`, 'Aplicar')) return;
  const r = await db.rpc('content_import', { p_ops: ops, p_dry: false }); if (!r.ok) throw new Error(say(r));
  await store.sync(); toast('Cambios aplicados.');
}

// ---------- Bienvenida ----------
let prompt = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; if (route().p[0] === 'bienvenida') render(true); });
addEventListener('appinstalled', () => { prompt = null; if (route().p[0] === 'bienvenida') render(true); });
async function setup() {
  const ua = navigator.userAgent, ios = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); let push = 'none';
  if ('PushManager' in window && 'Notification' in window) push = Notification.permission === 'denied' ? 'blocked' : Notification.permission === 'granted' && await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ? 'on' : 'off';
  return { installed: installed(), ios, samsung: /SamsungBrowser/.test(ua), canInstall: !!prompt, push, offline: await store.offlineState() };
}
/** La primera vez se muestra sola, salvo que ya esté instalada y con las notificaciones resueltas. */
async function greet() {
  if (prefs.get().bienvenida || S.legacy || route().p[0] !== 'inicio') return false;
  const s = await setup(); if (s.installed && s.push !== 'off') { prefs.set({ bienvenida: 'lista' }); return false; }
  location.replace('#/bienvenida'); return true;
}

// ---------- Avisos push ----------
async function pushPanel() {
  if (!V.has('push') || !settings().vapid) return html`<p class="dim">Los recordatorios se ven acá al abrir la app.</p>`;
  if (!('PushManager' in window)) return html`<div class="tip"><p>Para recibir notificaciones en iPhone, primero agregá la app a la pantalla de inicio: Compartir › Agregar a inicio.</p></div>`;
  const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  return s && Notification.permission === 'granted' ? html`<button class="btn ghost wide" data-act="push-off">Desactivar notificaciones en este teléfono</button>` : html`<button class="btn wide" data-act="push-on">Activar notificaciones</button>`;
}
async function pushOn() {
  if (await Notification.requestPermission() !== 'granted') return toast('El permiso quedó desactivado. Se cambia en Ajustes del teléfono.');
  await register(await subscribe()); prefs.set({ push: true }); toast('Notificaciones activadas.'); render(true);
}
async function subscribe() {
  const k = Uint8Array.from(atob(settings().vapid.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  return (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
}
/** Guarda la suscripción de este teléfono y retira la que tenía antes, que quedaría aceptando avisos que nadie ve. */
async function register(x) {
  const s = x.toJSON(), { pushFin, pushAt } = prefs.get(); await db.insert('push_subscriptions', { endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth });
  prefs.set({ push: true, pushFin: s.endpoint, pushAt: pushFin === s.endpoint && pushAt || Date.now() }); if (pushFin && pushFin !== s.endpoint) await db.remove('push_subscriptions', { endpoint: pushFin }).catch(() => {});
}
/** Una suscripción puede dejar de entregar sin dar error. Se renueva si tiene más de tres días o si salió un aviso que no llegó a este teléfono. */
async function stale() {
  const { pushAt } = prefs.get(); if (!pushAt || Date.now() - pushAt > 3 * 864e5) return true;
  const got = (await (await (await caches.open('avisos')).match('ultimo'))?.json())?.at || 0, yo = me().user_id;
  return S.reminders.some(r => { const t = r.sent_at && !r.en_resumen && r.by_user !== yo ? +new Date(r.sent_at) : 0; return t > Math.max(pushAt, got) && Date.now() - t > 12e4; });
}
/** Al abrir o volver a la app, a lo sumo una vez por hora, se confirma que la base tenga una suscripción que funcione. */
let kept = 0;
async function keepPush() {
  const on = prefs.get().push; if (Date.now() - kept < 36e5 || on === false || !V.has('push') || !settings().vapid || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') return; kept = Date.now();
  try { const s = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription(); if (s && await stale()) await renewPush(); else if (s || on) await register(s || await subscribe()); } catch (e) { kept = 0; throw e; }
}
/** Pide una suscripción nueva. */
async function renewPush() {
  const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); prefs.set({ push: true }); await s?.unsubscribe(); // si se corta acá, la próxima apertura la vuelve a pedir
  let x; try { x = await subscribe(); await register(x); } catch { throw new Error('No se pudo renovar la conexión de los avisos. Activá las notificaciones en Más › Avisos y probá de nuevo.'); }
  if (s && s.endpoint !== x.endpoint) await db.remove('push_subscriptions', { endpoint: s.endpoint }).catch(() => {});
}
async function pushOff() {
  const s = await (await navigator.serviceWorker?.ready)?.pushManager?.getSubscription(); if (!s) return;
  try { await db.remove('push_subscriptions', { endpoint: s.endpoint }); } finally { await s.unsubscribe(); }
}

// ---------- Formularios ----------
const cities = () => [['', 'Sin ciudad'], ...S.cities.map(c => [c.id, c.name])], scopeOf = id => V.city(id)?.scope || 'family', cur = ['EUR', 'GBP', 'CHF', 'USD', 'ARS'];
const today = () => { const p = V.now(); return p.day || D.localDay(); }, here = () => V.now().city?.id || '';
const ST = ['confirmado', 'planificado', 'opcional', 'libre', 'pendiente', 'cancelado'], TZ = () => [...new Set([D.HOME_TZ, ...S.cities.map(c => c.tz)])];
const REVIEW = 'Elegí qué versión queda en Más › Viaje sin conexión.';
const done = ok => toast(ok === 'conflicto' ? `Otra persona cambió esto antes. ${REVIEW}` : ok ? 'Guardado.' : 'Guardado en el teléfono. Se envía al recuperar la conexión.');
/** Elegir entre dos reservas cambia varias fichas a la vez: lo hace la base, todo o nada, y por eso necesita conexión. */
async function bed(id, what, said) { await db.rpc('alojamiento_elegir', { p_id: id, p_accion: what }); await store.sync(); render(true); toast(said); }
async function save(table, row, old, extra = {}) { done(await change(old ? { op: 'update', table, match: { id: old.id }, version: old.version, patch: row, ...extra } : { op: 'insert', table, row: { id: uuid(), ...row }, ...extra })); render(true, table === 'expenses'); } // en Presupuesto, lo que se miraba queda a la vista aunque arriba aparezca o se vaya un aviso
async function photo(f) { if (!f) return {}; const path = `photos/${me().user_id}/${uuid()}.jpg`; return { path, blob: await shrink(f) }; }
const quick = async o => { await store.quick(o, paint, () => toast('Un cambio no se pudo enviar. Revisalo en Más › Viaje sin conexión.')); render(true); };
/** Ciudad donde estaba la familia ese día. En un día de traslado gana la de llegada. */
const cityOn = day => S.cities.filter(c => c.arrives <= day && c.departs >= day).at(-1)?.id || '';
const entry = (kind, more = {}) => ({ id: uuid(), kind, day: today(), city_id: here() || null, scope: scopeOf(more.city_id ?? here()), user_id: me().user_id, created_at: new Date().toISOString(), ...more });
/** Quita algo de la bitácora y deja unos segundos para arrepentirse. */
async function unmark(j, msg) { await quick({ op: 'delete', table: 'journal', match: { id: j.id } }); const { _local, ...row } = j; toast(msg, { label: 'Deshacer', ms: 6000, run: () => quick({ op: 'insert', table: 'journal', row }) }); }
async function memories(camera) {
  const l = await pick('image/*', !camera, camera); if (!l.length) return;
  const items = await Promise.all(l.map(async f => { const day = await takenOn(f) || today(); return { f, day, city_id: cityOn(day) || (day === today() ? here() : '') || null }; }));
  if (items.length === 1) return F.memory(entry('recuerdo', { day: items[0].day, city_id: items[0].city_id }), items[0].f);
  const d = sheet(`Guardar ${items.length} fotos`, html`<div class="thumbs">${items.map(x => html`<figure><img src="${URL.createObjectURL(x.f)}" alt=""><figcaption>${[V.city(x.city_id)?.short, D.dayMonth(x.day)].filter(Boolean).join(' · ')}</figcaption></figure>`)}</div><p class="dim">Cada una se guarda con su fecha y ciudad. Después podés editarlas o sumarles una anécdota.</p><button class="btn wide">Guardar todas</button>`), b = $('.btn', d);
  b.onclick = async () => {
    b.disabled = true; let n = 0, bad = 0;
    for (const x of items) { b.textContent = `Preparando ${++n} de ${items.length}`; try { const p = await photo(x.f); await store.quick({ op: 'insert', table: 'journal', row: entry('recuerdo', { day: x.day, city_id: x.city_id, scope: scopeOf(x.city_id), photo_path: p.path }), ...p }); } catch { bad++; } }
    closeSheet(); render(true); toast(bad ? `Se guardaron ${n - bad} fotos. ${bad} no se pudieron leer.` : `${n} fotos guardadas.`);
  };
}
/** Primero la foto y después la ficha, ya con lo leído. */
async function ticket(camera) { const [f] = await pick('image/*', false, camera); if (f) F.expense(null, f); }
const ROLES = [['family', 'Familia, sin presupuesto'], ['budget', 'Familia y presupuesto familiar']];
async function accounts(body) { const r = await call('/functions/v1/cuentas', { method: 'POST', body }); if (r.error) throw new Error(r.error); }
/** Clave fácil de dictar y difícil de adivinar: tres grupos de letras y números que no se confunden entre sí. */
const easyKey = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint32Array(12)); return [...r].map((n, i) => (i && i % 4 === 0 ? '-' : '') + a[n % a.length]).join(''); };
/** El primer respaldo se hace por partes: cada vuelta copia lo que entra y la siguiente sigue. */
async function backup(body) { const r = await call('/functions/v1/respaldo', { method: 'POST', body, slow: true }); if (r.error) throw new Error(r.error); return r; }
const copyKey = (mail, key) => ({ label: 'Copiar datos', run: () => navigator.clipboard.writeText([location.origin + location.pathname, mail, key].filter(Boolean).join('\n')).then(() => toast('Copiado.'), () => toast('No se pudo copiar.')) });
/** Mientras nadie los toque, completa unos campos a partir de otro. */
function seguir(f, de, reglas) {
  const tocado = new Set(), poner = () => { for (const [n, r] of Object.entries(reglas)) if (!tocado.has(n)) { const v = r(f.elements[de].value); if (v) f.elements[n].value = v; } };
  f.addEventListener('input', e => { if (e.target.name === de) poner(); else if (e.target.name in reglas) { tocado.add(e.target.name); poner(); } }, true);
}
const F = {
  /** Una sola casilla: se escribe lo que dice la pantalla y listo. Sin conexión queda anotado con su hora y sale después. */
  dato(e, campo) {
    const c = L.CAMPOS[campo], x = V.visto(e, campo), mine = x?.visto?.user_id === me().user_id && x.visto, solo = e.scope === 'solo';
    const d = sheet(c.title, html`<form class="una"><label class="vh" for="dato">${c.name}</label><input id="dato" name="v" maxlength="6" placeholder="${c.eg}" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="send"><p class="err" role="alert"></p><button class="btn wide">${solo ? 'Guardar' : 'Avisar a todos'}</button></form><p class="dim">${e.title}.${x ? ` Ahora figura ${x.valor}. ${V.autoria(e, campo, x)}.` : ''}</p>${mine ? html`<button class="btn ghost" data-quitar>Quitar ${mine.valor}</button>` : ''}`), i = $('#dato', d), off = () => !navigator.onLine || document.body.classList.contains('off');
    const said = t => toast(off() ? 'Guardado en el teléfono. Se avisa al recuperar la conexión.' : t); i.focus(); i.oninput = () => { $('.err', d).textContent = ''; };
    $('form', d).onsubmit = async ev => {
      ev.preventDefault(); const valor = L.clean(i.value); if (!/^[A-Z0-9][A-Z0-9 -]{0,5}$/.test(valor)) { $('.err', d).textContent = `Escribí ${c.what} como figura en la pantalla, por ejemplo ${c.eg}.`; return i.focus(); }
      if (V.forced()) { closeSheet(); return toast(`Ensayo: se cargaría ${valor}${solo ? '' : ' y les avisaría a los demás'}. No se guardó ni se avisó nada.`); }
      closeSheet(); if (x?.valor === valor && x.visto) return toast(`Ya figuraba ${valor}.`);
      await quick({ op: 'insert', table: 'vistos', row: { id: uuid(), event_id: e.id, campo, valor, scope: e.scope, user_id: me().user_id, seen_at: new Date().toISOString() } }); said(solo ? 'Guardado.' : 'Listo. Les avisamos a los demás.');
    };
    const q = $('[data-quitar]', d); if (q) q.onclick = async () => { closeSheet(); await quick({ op: 'delete', table: 'vistos', match: { id: mine.id } }); said('Quitado.'); };
  },
  event(e) {
    const d = e?.details || {}, v = { status: 'planificado', kind: 'actividad', day: today(), tz: V.city(here())?.tz, city_id: here(), ...e, asientos: d.asientos, equipaje: d.equipaje, terminal: d.terminal, notas: d.notas, salida_alojamiento: d.salida_alojamiento };
    const f = form(e ? 'Editar' : 'Agregar al itinerario', [['title', 'Qué', 'text', true], ['day', 'Fecha', 'date', true], ['starts', 'Hora (si ya se sabe)', 'time'], ['place', 'Lugar o punto de encuentro'],
      { mas: ['city_id', 'kind', 'status'] }, ['city_id', 'Ciudad', 'select', cities()], ['kind', 'Tipo', 'select', ['vuelo', 'tren', 'traslado', 'tour', 'actividad', 'comida', 'libre']], ['status', 'Estado', 'select', ST], ['part', 'Sin hora: momento del día', 'select', ['', 'Mañana', 'Mediodía', 'Tarde', 'Atardecer', 'Noche']], ['tz', 'Zona horaria', 'select', TZ()], ['end_day', 'Fecha de fin', 'date'], ['ends', 'Hora de fin', 'time'], ['end_tz', 'Zona horaria de fin', 'select', ['', ...TZ()]], ['provider', 'Proveedor'], ['description', 'Descripción', 'area'], ['asientos', 'Asientos'], ['equipaje', 'Equipaje'], ['terminal', 'Terminal'], ['salida_alojamiento', 'Hora sugerida para salir del alojamiento', 'time'], ['notas', 'Notas (sin importes: las ve toda la familia)', 'area'], ['source', 'Fuente del dato']], v, async o => {
      const details = { ...d }; for (const k of ['asientos', 'equipaje', 'terminal', 'notas', 'salida_alojamiento']) { if (o[k]) details[k] = o[k]; else delete details[k]; delete o[k]; }
      const row = { ...o, details, scope: e?.scope || scopeOf(o.city_id) };
      if (e?.starts && o.starts && (e.starts !== o.starts || e.ends !== o.ends)) row.previous = { starts: e.starts, ends: e.ends, source: o.source };
      if (o.place !== (e?.place ?? null)) { row.maps_query = o.place; if (e) { delete details.lat; delete details.lng; } } await save('events', row, e);
    });
    if (!e) seguir(f, 'day', { city_id: day => cityOn(day), tz: () => V.city(f.elements.city_id.value)?.tz }); // la ciudad sale del día, y la zona horaria, de la ciudad
  },
  lodging(l) { form('Alojamiento', [['name', 'Nombre', 'text', true], ['city_id', 'Ciudad', 'select', cities().slice(1)], ['checkin_date', 'Entrada', 'date', true], ['checkout_date', 'Salida', 'date', true], ['address', 'Dirección'],
    { mas: ['status'] }, ['status', 'Estado', 'select', ['confirmado', 'alternativa', 'pendiente', 'cancelado']], ['checkin_time', 'Hora de entrada'], ['checkout_time', 'Hora de salida'], ['resumen', 'Descripción breve', 'area'], ['instructions', 'Cómo entrar', 'area'], ['contact', 'Contacto'], ['enlace', 'Publicación original (https)', 'url'], ['source', 'Fuente']], l ? { ...l, resumen: l.details?.resumen, enlace: l.details?.enlace } : { status: 'confirmado', city_id: here() }, async o => {
    const details = { ...l?.details }; for (const k of ['resumen', 'enlace']) { if (o[k]) details[k] = o[k]; else delete details[k]; delete o[k]; }
    if (o.address !== (l?.address ?? null)) { o.maps_query = o.address; if (l) { delete details.lat; delete details.lng; } } // otra dirección: el punto anterior ya no vale
    await save('lodgings', { ...o, details, scope: scopeOf(o.city_id) }, l);
  }); },
  place(p) { form(p ? 'Editar lugar' : 'Sumar un lugar', [['name', 'Nombre', 'text', true], ['note', '¿Por qué interesa? (opcional)', 'area'], ['photo', 'Foto (opcional)', 'photo'], ...(p ? [] : [['gps', 'Guardar mi ubicación actual', 'check']]),
    { mas: ['city_id', 'category'] }, ['city_id', 'Ciudad', 'select', cities().slice(1)], ['category', 'Tipo', 'select', ['Descubrimiento', 'Restaurante', 'Pub', 'Café', 'Monumento', 'Museo', 'Mirador', 'Paseo', 'Compras', 'Otro']], ['address', 'Dirección'], ['source_url', 'Enlace (https)', 'url']], p || { city_id: here() || S.cities[0]?.id }, async o => { const x = await photo(o.photo); delete o.photo; if (o.gps) { const g = await locate(); o.lat = g.lat; o.lng = g.lng; } delete o.gps; if (x.path) o.photo_path = x.path; await save('places', { ...o, scope: scopeOf(o.city_id), ...(p ? {} : { created_by: me().user_id }) }, p, x); }); },
  /** Alta o edición de un recuerdo, una misión o una pinta. `first` es una foto ya elegida. */
  memory(j, first = null) {
    const fresh = !S.journal.some(x => x.id === j.id), pint = j.kind === 'pinta', title = pint ? settings().pints || 'Registro voluntario' : j.kind === 'mision' ? find('missions', j.mission_id)?.title || 'Misión' : fresh ? 'Guardar un recuerdo' : 'Editar el recuerdo';
    form(title, [['photo', 'Foto (opcional)', 'photo'], ...(pint ? [['place', 'Pub (opcional)']] : []), ['body', 'Anécdota (opcional)', 'area'], { mas: ['city_id', 'day'] }, ['city_id', 'Ciudad', 'select', cities()], ['day', 'Fecha', 'date', true]], { ...j, photo: first }, async o => {
      const x = await photo(o.photo); delete o.photo; if (x.path) o.photo_path = x.path;
      if (j.kind === 'recuerdo' && !x.path && !j.photo_path && !o.body) throw Error('Agregá una foto o un texto.');
      const row = { ...o, scope: scopeOf(o.city_id) }; await quick(fresh ? { op: 'insert', table: 'journal', row: { ...j, ...row }, ...x } : { op: 'update', table: 'journal', match: { id: j.id }, patch: row, ...x }); toast('Guardado.');
    });
  },
  expense(e, foto = null) {
    gasto.abrir({ e, foto, solo: V.admin() && location.hash.includes('tramo=solo'), usos: {
      hoy: today, ciudadDe: cityOn, admin: V.admin(), borrar: e && V.admin() ? () => A.del({ t: 'expenses', id: e.id }) : null,
      async guardar(o, f) {
        const x = await photo(f); if (x.path) o.photo_path = x.path; if (e) return save('expenses', o, e, x);
        await quick({ op: 'insert', table: 'expenses', row: { id: uuid(), ...o }, ...x }); toast(gasto.resumen(o)); // no espera a la red: se anota y se sigue
      } } });
  },
  doc(d) { form('Documento', [['title', 'Título', 'text', true], ['kind', 'Tipo', 'select', ['pasaje', 'reserva', 'entrada', 'recibo', 'asistencia', 'otro']], ['scope', 'Para', 'select', [['family', 'La familia'], ['solo', 'Solo yo']]],
    { mas: ['passenger', 'city_id'] }, ['passenger', 'Pasajero'], ['city_id', 'Ciudad', 'select', cities()], ['event_id', 'Actividad', 'select', [['', 'Ninguna'], ...S.events.map(e => [e.id, `${e.title} · ${D.dayMonth(e.day)}`])]], ['lodging_id', 'Alojamiento', 'select', [['', 'Ninguno'], ...S.lodgings.map(l => [l.id, l.name])]]], d, o => save('documents', o, d), d.path && d.mime === 'application/pdf' ? html`<button type="button" class="btn ghost" data-act="mark-code" data-id="${d.id}">Marcar dónde está el código</button>` : ''); },
  receipt() { form('Agregar un comprobante', [['photo', 'Foto', 'photo'], ['title', 'Qué es (opcional)'], { mas: ['city_id'] }, ['city_id', 'Ciudad', 'select', cities()]], { city_id: here() }, async o => { const x = await photo(o.photo); if (!x.path) throw Error('Falta la foto.'); done(await change({ op: 'insert', table: 'documents', row: { id: uuid(), title: o.title || `Comprobante del ${D.dayMonth(today()).toLowerCase()}`, city_id: o.city_id, kind: 'recibo', has_prices: true, scope: 'family', path: x.path, mime: 'image/jpeg', created_by: me().user_id }, ...x })); render(true); }); },
  reminder() { form('Recordatorio', [['title', 'Título (sin códigos ni importes)', 'text', true], ['day', 'Fecha', 'date', true], ['time', 'Hora', 'time', true], { mas: ['who'] }, ['tz', 'Zona horaria', 'select', TZ()], ['who', 'Para', 'select', [['family', 'Toda la familia'], ['money', 'Quien ve el presupuesto'], ['solo', 'Solo yo']]]], { day: today(), tz: V.city(here())?.tz || D.HOME_TZ }, o => save('reminders', { title: o.title, scope: o.who === 'solo' ? 'solo' : 'family', money: o.who === 'money', fires_at: D.instant(o.day, o.time, o.tz).toISOString() })); },
  /** Fecha límite y recordatorio. Con `fresh` crea un pendiente propio. */
  task(t) {
    const at = t?.remind_at && new Date(t.remind_at), v = { ...t, r_day: at ? D.localDay(D.HOME_TZ, at) : '', r_time: at ? D.localTime(D.HOME_TZ, at) : '' }, own = [['area', 'Grupo', 'select', Object.entries(V.AREAS).filter(([k]) => k !== 'pagos')], ['kind', 'Tipo', 'select', Object.entries(V.TIPO).filter(([k]) => k !== 'pago')], ['detail', 'Detalle', 'area']];
    form(t ? t.title : 'Nuevo pendiente', [...(t ? [] : [['title', 'Qué hay que hacer (sin importes)', 'text', true]]), ['due_on', t ? 'Fecha límite' : 'Fecha límite (opcional)', 'date'], ...(t ? [] : [{ mas: ['area'] }, ...own]), ...(t?.on_site ? [] : [['r_day', 'Avisarme el día', 'date'], ['r_time', 'A las (hora de Argentina)', 'time']])], v, async o => {
      const remind_at = o.r_day ? D.instant(o.r_day, o.r_time || '10:00', D.HOME_TZ).toISOString() : null; delete o.r_day; delete o.r_time;
      if (t) await quick({ op: 'update', table: 'tasks', match: { id: t.id }, version: t.version, patch: { due_on: o.due_on, remind_at } });
      else await quick({ op: 'insert', table: 'tasks', row: { id: uuid(), state: 'abierta', scope: 'family', ...o, remind_at } });
      toast('Guardado.');
    }, t ? html`<div class="task-info">${V.taskSheet(t, rates)}</div>` : ''); if (t) { const f = $('#sheet .form'); f.before($('.task-info', f)); }
  },
  /** Resolver una compra pregunta si además queda confirmada en el itinerario: en ese caso la base cierra el pendiente. */
  async taskDone(t) {
    if (t.key?.startsWith('elegir:')) { volver.open('#/elegir/' + t.city_id); return; } // se resuelve eligiendo, no con un tilde
    if (t.key?.startsWith('cancelar:')) return A['bed-done']({ id: t.lodging_id });
    const e = ['compra', 'opcional'].includes(t.kind) && find('events', t.event_id), state = v => { const x = find('tasks', t.id); return quick({ op: 'update', table: 'tasks', match: { id: x.id }, version: x.version, patch: { state: v } }); };
    const close = async () => { await state('resuelta'); toast('Resuelto. Queda en el historial.', { label: 'Deshacer', ms: 6000, run: () => state('abierta') }); };
    if (!e || e.status === 'confirmado') return close();
    const d = sheet(t.title, html`<p>¿Ya está comprado o reservado? «${e.title}» pasa a confirmado en el itinerario y el pendiente queda en el historial.</p><div class="row"><button class="btn" data-v="1">Sí, confirmar</button><button class="btn ghost" data-v="0">Solo cerrar el pendiente</button></div>`);
    d.querySelectorAll('[data-v]').forEach(b => { b.onclick = async () => { closeSheet(); if (b.dataset.v === '0') return close(); await quick({ op: 'update', table: 'events', match: { id: e.id }, version: e.version, patch: { status: 'confirmado' } }); toast('Confirmado en el itinerario.'); }; });
  },
  member(m) { form(m.display_name, [['display_name', 'Nombre', 'text', true], ['initials', 'Iniciales', 'text', true], ['role', 'Permiso', 'select', [['family', 'Familia, sin presupuesto'], ['budget', 'Familia y presupuesto familiar'], ['admin', 'Administrador']]], ['access_from', 'No puede entrar antes del', 'date']], m, async o => { await db.update('members', { user_id: m.user_id }, o); await store.sync(); render(true); }); },
  account() {
    form('Crear una cuenta', [['nombre', 'Nombre', 'text', true], ['iniciales', 'Iniciales', 'text', true], ['correo', 'Correo', 'email', true], ['clave', 'Clave para entrar', 'text', true], ['permiso', 'Qué puede ver', 'select', ROLES], ['desde', 'No puede entrar antes del', 'date']], { clave: easyKey() }, async o => {
      await accounts({ accion: 'crear', ...o }); await store.sync(); render(true); toast(`${o.nombre} ya tiene cuenta, todavía sin acceso.`, copyKey(o.correo, o.clave));
    }, html`<p class="dim">No se envía ningún correo. Anotá la clave: después no se puede volver a ver, solo cambiar.</p>`); $('#f-clave').autocomplete = 'off';
  },
  newKey(m) { form(`Clave de ${m.display_name}`, [['clave', 'Clave nueva', 'text', true]], { clave: easyKey() }, async o => { await accounts({ accion: 'clave', persona: m.user_id, ...o }); toast('Clave cambiada.', copyKey(null, o.clave)); }, html`<p class="dim">La anterior deja de servir para entrar. No se envía ningún correo.</p>`); $('#f-clave').autocomplete = 'off'; },
  backup() {
    form('Conectar Dropbox', [['app_key', 'App key de la app de Dropbox', 'text', true]], {}, async o => {
      const { url } = await backup({ accion: 'conectar', ...o });
      setTimeout(() => { form('Conectar Dropbox', [['codigo', 'Código que muestra Dropbox', 'text', true]], {}, async x => { await backup({ accion: 'codigo', ...x }); render(true); toast('Conectado. El primer respaldo empieza en unos minutos.'); }, html`<p class="dim">Abrí Dropbox, tocá Permitir y pegá acá el código. Vence a los pocos minutos.</p><a class="btn ghost" href="${url}" target="_blank" rel="noopener noreferrer">Abrir Dropbox</a>`); $('#f-codigo').autocomplete = 'off'; });
    }, html`<p class="dim">Está en la configuración de la app que creaste en Dropbox. No es una clave secreta.</p>`); $('#f-app_key').autocomplete = 'off';
  },
  link() { form('Vincular una cuenta', [['email', 'Correo de la cuenta', 'email', true], ['name', 'Nombre', 'text', true], ['initials', 'Iniciales', 'text', true], ['role', 'Permiso', 'select', ROLES], ['from', 'No puede entrar antes del', 'date']], {}, async o => { await db.rpc('link_member', { p_email: o.email, p_name: o.name, p_initials: o.initials, p_role: o.role, p_from: o.from }); await store.sync(); render(true); toast('Cuenta vinculada, todavía sin acceso.'); }); },
};
const pendingLog = async () => { try { return await db.list('change_log', 'select=*&reconciled_at=is.null&order=id.desc&limit=50'); } catch { return []; } };
const locate = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => no(Error('No se pudo obtener la ubicación.')), { timeout: 12000, maximumAge: 60000 }) : no(Error('Este teléfono no informa la ubicación.')));
async function nearby(cid) {
  const el = $('#nearby'), n = nextEvent(S.events), left = n ? D.duration(Date.now(), n.at) : ''; let at = null; try { at = await locate(); } catch { /* se ordena sin distancia */ }
  const l = S.places.filter(p => p.city_id === cid).map(p => ({ p, d: at && p.lat != null ? km(at, p) : null })).sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9)).slice(0, 5);
  el.innerHTML = String(html`<section class="tip">${n ? html`<p>Hasta <b>${n.e.title}</b> faltan ${left}.</p>` : ''}${l.length ? l.map(x => V.placeRow(x.p, x.d == null ? 'Sin distancia' : `A ${showKm(x.d)} en línea recta`)) : html`<p>No hay lugares guardados en esta ciudad.</p>`}<p class="dim">${at ? 'Tu ubicación no se guarda. ' : 'Sin ubicación: no se ordenan por cercanía. '}Los horarios de apertura no están verificados.</p></section>`);
}
async function slides() {
  const l = S.journal.filter(j => j.photo_path && j.scope === 'family').sort((a, b) => a.day.localeCompare(b.day)); let i = 0; const d = sheet('Nuestro viaje', ''); d.classList.add('full'); d.addEventListener('close', () => d.classList.remove('full'), { once: true });
  const draw = async () => { const j = l[i], u = await store.fileUrl(j.photo_path); $('.sheet-body', d).innerHTML = String(html`<img src="${u}" alt="${j.body || ''}"><p><b>${V.city(j.city_id)?.name || ''}</b> ${D.dayMonth(j.day)}</p><p>${j.body || ''}</p><div class="row"><button class="btn ghost" data-s="-1">Anterior</button><span>${i + 1} / ${l.length}</span><button class="btn" data-s="1">Siguiente</button></div>`); d.querySelectorAll('[data-s]').forEach(b => { b.onclick = () => { i = (i + +b.dataset.s + l.length) % l.length; draw(); }; }); }; draw();
}

// ---------- Acciones ----------
const find = (t, id) => S[t].find(x => x.id === id);
const A = {
  ...valija.acciones(quick),
  back: () => volver.back(S), close: closeSheet, tab: b => { sessionStorage.setItem('tab', b.v); render(true); },
  photo: async b => { (await viewer()).open(b.t, b.id, +b.n, V.admin(), () => render(true)); },
  'add-photos': async b => { const l = await pick('image/*', true); if (!l.length) return; await (await viewer()).add(b.t, b.id, l); render(true); },
  copy: async b => { await navigator.clipboard.writeText(b.v); toast('Copiado.'); },
  update: checkUpdate, 'fact-pause': () => { sessionStorage.getItem('dato-pausa') ? sessionStorage.removeItem('dato-pausa') : sessionStorage.setItem('dato-pausa', '1'); showPause(); },
  vote: async b => { const m = { place_id: b.id, user_id: me().user_id }, on = S.place_votes.some(v => v.place_id === m.place_id && v.user_id === m.user_id); const p = change(on ? { op: 'delete', table: 'place_votes', match: m } : { op: 'insert', table: 'place_votes', row: m }); render(true); await p; render(true); },
  mission: async b => {
    const j = S.journal.find(x => x.mission_id === b.id && x.user_id === me().user_id);
    if (j) { if (V.plain(j) || await ask('¿Quitar el sello?', 'También se quitan su foto y su anécdota.', 'Quitar')) await unmark(j, 'Sello quitado.'); return; }
    const row = entry('mision', { mission_id: b.id, city_id: find('missions', b.id).city_id || here() || null }); await quick({ op: 'insert', table: 'journal', row });
    $(`.tick[data-id="${CSS.escape(b.id)}"]`, main)?.classList.add('pop'); toast('¡Misión cumplida!', { label: 'Deshacer', ms: 6000, run: () => quick({ op: 'delete', table: 'journal', match: { id: row.id } }) });
  },
  'pint-add': async () => { const row = entry('pinta'); await quick({ op: 'insert', table: 'journal', row }); $('.counter output', main)?.classList.add('pop'); toast('¡Salud!', { label: 'Agregar foto o pub', ms: 6000, run: () => F.memory(find('journal', row.id) || row) }); },
  'pint-less': async () => {
    const l = S.journal.filter(x => x.kind === 'pinta' && x.user_id === me().user_id).sort((a, c) => String(c.created_at).localeCompare(String(a.created_at))), j = l.find(V.plain) || l[0]; if (!j) return;
    if (V.plain(j) || await ask('¿Quitar la última?', 'También se quitan su foto y su anécdota.', 'Quitar')) await unmark(j, 'Pinta quitada.');
  },
  'edit-memory': b => F.memory(find('journal', b.id)), 'drop-memory': b => unmark(find('journal', b.id), 'Eliminado.'), shoot: () => memories(true), gallery: () => memories(false),
  say: b => {
    if (!window.speechSynthesis) return toast('Este teléfono no puede leer en voz alta.');
    const u = new SpeechSynthesisUtterance(b.v), l = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith(b.lang)); u.lang = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE' }[b.lang] || b.lang; u.voice = l.find(v => v.lang.replace('_', '-') === u.lang) || l[0] || null; u.rate = 0.85;
    u.onerror = e => { if (!['canceled', 'interrupted'].includes(e.error)) toast('No hay una voz instalada para este idioma.'); }; speechSynthesis.cancel(); speechSynthesis.speak(u);
  },
  translate: () => { const t = $('#tr-text').value.trim(); if (!t) return $('#tr-text').focus(); window.open(`https://translate.google.com/?sl=es&tl=${$('#tr-to').value}&op=translate&text=${encodeURIComponent(t)}`, '_blank', 'noopener'); },
  del: async b => { if (await ask('¿Eliminar?', 'No se puede deshacer.', 'Eliminar')) { await A.drop(b); if (route().p[1] === b.id) volver.back(S); } },
  drop: async b => { done(await change({ op: 'delete', table: b.t, match: { id: b.id } })); render(true); },
  dato: b => F.dato(find('events', b.id), b.campo), 'new-event': () => F.event(), 'edit-event': b => F.event(find('events', b.id)), 'new-lodging': () => F.lodging(), 'edit-lodging': b => F.lodging(find('lodgings', b.id)), 'new-place': () => F.place(), 'edit-place': b => F.place(find('places', b.id)),
  'new-memory': b => { const e = b.event && find('events', b.event); F.memory(entry('recuerdo', e ? { event_id: e.id, city_id: e.city_id || null, day: e.day <= today() ? e.day : today() } : {})); }, 'new-expense': () => F.expense(), 'shoot-expense': b => ticket(!b.galeria), 'edit-expense': b => F.expense(find('expenses', b.id)), 'edit-doc': b => F.doc(find('documents', b.id)),
  'new-receipt': () => F.receipt(), 'new-reminder': () => F.reminder(), 'link-member': () => F.link(), 'new-account': () => F.account(), 'new-key': b => F.newKey(V.person(b.id)), 'edit-member': b => F.member(V.person(b.id)), show: slides, nearby: b => nearby(b.city),
  'new-task': () => F.task(), task: b => F.task(find('tasks', b.id)), 'task-done': b => F.taskDone(find('tasks', b.id)), 'task-open': async b => { const t = find('tasks', b.id); await quick({ op: 'update', table: 'tasks', match: { id: t.id }, version: t.version, patch: { state: 'abierta' } }); toast('Volvió a la lista.'); },
  'bed-pick': async b => {
    const l = find('lodgings', b.id), rest = choices(S).find(g => g.opts.includes(l))?.opts.filter(x => x !== l).map(x => x.name).join(' y '); if (!rest) return;
    if (await ask(`¿Te quedás con ${l.name}?`, `El itinerario pasa a mostrar solo ${l.name}. La reserva de ${rest} sigue activa: la cancelás vos, y la app te lo recuerda hasta que lo marques. Podés volver a decidir mientras no la canceles.`, 'Elegir')) await bed(l.id, 'elegir', 'Elegido. Ahora falta cancelar la otra reserva.');
  },
  'bed-done': async b => { const l = find('lodgings', b.id); if (await ask(`¿Ya cancelaste ${l.name}?`, 'Marcalo solo si te llegó la confirmación de la cancelación. La app no cancela la reserva. La ficha queda guardada como cancelada.', 'Sí, ya está')) { await bed(l.id, 'cancelada', 'Listo. Queda guardada como cancelada.'); if (location.hash.startsWith('#/elegir/')) volver.open('#/ciudad/' + l.city_id, true); } },
  'bed-undo': async b => { await bed(b.id, 'reabrir', 'Vuelven a estar las dos para elegir.'); },
  'new-mission': () => form('Nueva misión', [['title', 'Misión', 'text', true], ['hint', 'Pista (opcional)'], { mas: ['city_id'] }, ['city_id', 'Ciudad', 'select', cities()], ['secret', 'Secreta hasta llegar a la ciudad', 'check']], {}, o => save('missions', { ...o, scope: scopeOf(o.city_id), position: 100 })),
  'edit-budget': b => { const x = S.budgets.find(y => y.scope === b.v); form('Presupuesto inicial', [['initial', 'Importe', 'number', true], ['currency', 'Moneda', 'select', cur]], x || { currency: 'USD' }, async o => { await change(x ? { op: 'update', table: 'budgets', match: { scope: b.v }, patch: o } : { op: 'insert', table: 'budgets', row: { scope: b.v, ...o } }); render(true); }); },
  'toggle-member': async b => { const m = V.person(b.id); if (!await ask(m.active ? '¿Quitar el acceso?' : '¿Habilitar el acceso?', m.active ? `${m.display_name} deja de ver el viaje. La copia sin conexión de su teléfono se borra la próxima vez que la app se conecte.` : `${m.display_name} va a poder ver el viaje ${m.access_from ? 'desde el ' + D.longDay(m.access_from) : 'desde ahora'}.`, m.active ? 'Quitar' : 'Habilitar')) return; await db.update('members', { user_id: b.id }, { active: !m.active }); await store.sync(); render(true); },
  'upload-docs': async () => { await uploadDocs(); render(true); }, 'upload-media': async () => { await uploadMedia(); render(true); }, import: async () => { await importData(); render(true); },
  reconcile: async b => {
    const [l] = await db.list('change_log', `select=*&id=eq.${+b.n}`); if (!l) return;
    if (l.action !== 'DELETE') await db.update(l.tbl, { id: l.row_id }, { sync_state: 'conciliado' });
    await db.update('change_log', { row_id: l.row_id }, { reconciled_at: new Date().toISOString() }); // incluye los cambios previos de la misma fila
    await store.sync(); render(true);
  },
  'stage-wait': () => stage.play(true), 'stage-now': () => stage.play(false), 'stage-sound': () => stage.sound(),
  'backup-connect': () => F.backup(),
  'sincro-now': async b => {
    b.disabled = true; b.textContent = 'Comparando…';
    try { const r = await call('/functions/v1/sincro', { method: 'POST', body: {}, slow: true }); toast(r.ocupado ? 'Ya se está comparando. Probá en un momento.' : r.error ? r.error : 'Listo. Ya está comparado.'); await refresh(); } finally { render(true); }
  },
  'backup-now': async b => {
    b.disabled = true; b.textContent = 'Copiando…'; let r;
    try { for (let i = 0; i < 12; i++) { r = await backup({ accion: 'ahora' }); if (!r.sigue) break; b.textContent = `Faltan ${r.sigue}…`; } } finally { render(true); }
    toast(r.ok ? 'Respaldo completo.' : 'Ya se está copiando. Fijate en unos minutos.');
  },
  'noche-prueba': async b => {
    const antes = await noche.ultima(), id = Date.now(); if (antes?.id && !antes.llego) await renewPush(); // la anterior no llegó
    const r = await call('/functions/v1/resumen', { method: 'POST', body: { dia: b.dia, clima: b.clima, vista: b.vista, id } }); if (r.error) throw new Error(r.error);
    prefs.set({ prueba: id }); render(true); toast('Sale en 10 segundos. Bloqueá el teléfono y esperá.');
  },
  // Sin internet de por medio: si esta tampoco se ve, son los ajustes del teléfono y no el envío.
  'prueba-local': async () => { const r = await navigator.serviceWorker.ready; toast('Sale en 10 segundos. Bloqueá el teléfono y esperá.'); r.active.postMessage('prueba-local'); },
  ensayar: b => { sessionStorage.setItem('dia', b.dia); sessionStorage.removeItem('tab'); location.hash = '#/inicio'; }, 'ensayo-fin': () => { sessionStorage.removeItem('dia'); render(true); toast('Volviste a la fecha real.'); },
  'test-flights': async () => { const r = await call('/functions/v1/vuelos', { method: 'POST', body: {} }); if (r.error) throw new Error(r.error + '.'); await store.sync(); render(true); toast('El servicio de vuelos responde.'); },
  'copy-log': async () => { const l = await pendingLog(); await navigator.clipboard.writeText(l.map(c => `- ${c.at} · ${V.person(c.by_user)?.display_name || ''} · ${c.tbl} · ${c.action} · ${(c.after || c.before).title || (c.after || c.before).name || (c.after || c.before).concept} · ${V.diff(c)}`).join('\n')); toast('Resumen copiado.'); },
  download: async () => { prefs.set({ mantener: true }); const say = t => { const e = $('#dl'); if (e) e.textContent = t; }, go = $('[data-act=download]', main); $('progress', main)?.classList.add('busy'); if (go) go.disabled = true; say('Descargando…'); try { await store.learnSizes().catch(() => {}); const st = await store.offlineState(), r = await store.downloadAll((n, t, bytes) => { const p = $('#dl') && $('progress', main); if (p) { p.max = st.bytes || t; p.value = st.bytes ? bytes : n; } say(`Descargando: ${V.size(bytes)} de ${V.size(st.bytes, st.approx)}.`); }); toast(r.failed ? `Descarga incompleta: fallaron ${r.failed} de ${r.total}.` : 'Viaje descargado.'); } catch { toast('Se cortó la conexión. Lo descargado queda guardado.'); } render(true); },
  retry: async b => { await store.retry(+b.n); render(true); }, discard: async b => { await store.discard(+b.n); await store.sync(); render(true); },
  code: async b => { const d = find('documents', b.id), f = await store.file(d.path), el = sheet(d.passenger || d.title, html`<div id="code"></div>`); el.classList.add('full', 'white'); el.addEventListener('close', () => el.classList.remove('full', 'white'), { once: true }); await (await import('./pdf.js')).crop(f, d.code_box, $('#code')); navigator.wakeLock?.request('screen').catch(() => {}); },
  'mark-code': async b => { const d = find('documents', b.id), f = await store.file(d.path), el = sheet('Marcá el código', html`<p class="dim">Tocá una esquina del código y después la opuesta.</p><div id="mark"></div>`); el.classList.add('full'); el.addEventListener('close', () => el.classList.remove('full'), { once: true }); const box = await (await import('./pdf.js')).mark(f, $('#mark')); closeSheet(); await save('documents', { code_box: box }, d); },
  'save-doc': async b => { const d = find('documents', b.id), f = await store.file(d.path), name = `${d.title}.${d.path.split('.').pop()}`, F1 = new File([f], name, { type: f.type }); if (navigator.canShare?.({ files: [F1] })) { try { await navigator.share({ files: [F1] }); } catch { /* cancelado */ } return; } const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); },
  install: async () => { if (!prompt) return; prompt.prompt(); await prompt.userChoice; prompt = null; render(true); }, 'welcome-done': () => { prefs.set({ bienvenida: 'lista' }); volver.open('#/inicio', true); },
  'doc-kind': b => { const l = $('#doc-list'); l.dataset.tipo = b.v; document.querySelectorAll('[data-act=doc-kind]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === b.v))); searchDocs(); },
  'my-photo': async () => { const [f] = await pick('image/*'); if (f && await (await import('./perfil.js')).change(f)) { render(true); toast('Tu foto ya está.'); } },
  'my-photo-off': async () => { if (!await ask('¿Quitar tu foto?', 'Vuelven a aparecer tus iniciales.', 'Quitar')) return; await (await import('./perfil.js')).drop(); render(true); toast('Foto quitada.'); },
  'meet-share': async () => { await G.share(); render(true); }, 'meet-seek': async () => { await G.seek(); render(true); }, 'meet-stop': async b => { await G.stop(b.v); render(true); },
  'push-on': pushOn, 'push-off': async () => { prefs.set({ push: false }); await pushOff(); render(true); },
  logout: async () => { const q = await store.queued(); if (q.length && !await ask('Hay cambios sin enviar', `Si salís ahora se pierden ${q.length} cambios guardados en este teléfono.`, 'Salir igual')) return; await leave(); },
};
let lastTap = {}; const running = new Set(), ONCE = ['mission', 'vote', 'task-done', 'task-open'];
document.addEventListener('click', async e => {
  const k = e.target.closest('a[data-cat]'); if (k) { e.preventDefault(); return pickCategory(k); }
  const l = e.target.closest('a[href^="#/"]'); if (l && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); volver.open(l.hash); return; }
  const w = e.target.closest('a[data-pase]'); if (w) { if (!pase.listo(w)) { e.preventDefault(); toast(await pase.firmar(w) ? 'Listo: tocá otra vez para agregarlo.' : 'Para agregar el pase hace falta conexión. La entrada original se abre igual, desde Docs.'); } return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const tap = b.dataset.act + (b.dataset.id || ''); if (running.has(tap) || (ONCE.includes(b.dataset.act) && tap === lastTap.k && e.timeStamp - lastTap.t < 400)) return; lastTap = { k: tap, t: e.timeStamp }; running.add(tap); // un doble toque cuenta una vez
  try { await A[b.dataset.act]?.({ ...b.dataset }); } catch (x) { toast(x instanceof Offline ? 'Necesitás conexión para hacer esto.' : x.message || 'Algo falló.'); } finally { running.delete(tap); }
});
function searchDocs() { const l = $('#doc-list'); l.style.minHeight = Math.min(l.offsetHeight, innerHeight) + 'px'; l.innerHTML = String(html`${V.docList({ ...l.dataset, texto: $('#doc-q').value })}`); }
document.addEventListener('submit', e => { if (!e.target.matches('.sumar')) return; e.preventDefault(); A['valija-sumar']({ ...e.target.dataset, texto: $('#cosa').value }).catch(x => toast(x.message || 'Algo falló.')); });
document.addEventListener('input', e => { if (e.target.id === 'doc-q') searchDocs(); else if (e.target.closest('.conv')) fx(); });
document.addEventListener('toggle', e => { if (e.target.matches?.('.rubro')) V.abierto(e.target); if (e.target.matches?.('.city-docs') && !$('#doc-q').value && !$('#doc-list').dataset.tipo) sessionStorage.setItem('docs', JSON.stringify([...document.querySelectorAll('.city-docs[open]')].map(d => d.dataset.c))); }, true);
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.pref) prefs.set({ [t.dataset.pref]: t.value });
  if (t.dataset.flag) { const m = V.person(t.dataset.id); try { await db.update('members', { user_id: m.user_id }, { flags: { ...m.flags, [t.dataset.flag]: t.checked } }); await store.sync(); toast('Función actualizada.'); } catch { t.checked = !t.checked; toast('No se pudo cambiar. Revisá la conexión.'); } }
  if ('keep' in t.dataset) { prefs.set({ mantener: t.checked }); if (t.checked) keepDownloaded().then(() => location.hash === '#/mas/offline' && render(true)); }
  if ('ensayo' in t.dataset) location.replace(`#/resumen/${t.value}?ensayo=${t.dataset.clima}${t.dataset.vista ? '&vista=familia' : ''}`);
  if ('day' in t.dataset) { t.value ? sessionStorage.setItem('dia', t.value) : sessionStorage.removeItem('dia'); toast(t.value ? 'Simulando ese día. Mirá Inicio.' : 'Volviste a la fecha real.'); }
});
$('#sheet').addEventListener('cancel', e => { e.preventDefault(); closeSheet(); });

// ---------- Sesión ----------
function gateOn(msg = '') { document.body.className = 'out'; main.replaceChildren(); gate.hidden = false; $('#status').textContent = msg; document.title = 'Acceso privado'; }
function enter() { document.body.className = ''; gate.hidden = true; document.title = settings().title || 'Portal'; if (V.pays()) loadRates(); newCover().then(greet).catch(() => false).then(go => go || render()); }
async function leave(msg) { try { await Promise.race([pushOff(), new Promise(r => setTimeout(r, 2000))]); } catch { /* sin conexión */ } await store.wipe(); sessionStorage.clear(); localStorage.removeItem('avisos'); localStorage.removeItem('prefs'); await auth.logout(); await store.wipe(); volver.forget(); gateOn(msg); } // la segunda vez, por si una sincronización en cola alcanzó a empezar
const denied = 'Tu cuenta todavía no tiene acceso habilitado.';
/** Con “Mantener viaje descargado”, trae en silencio los archivos que falten. */
let fetching = null;
const keepDownloaded = () => fetching ||= (async () => {
  if (V.pays()) loadRates(); // para que Presupuesto funcione sin conexión aunque no se haya abierto antes
  await store.learnSizes().catch(() => {}); // para decir cuánto falta también sin conexión
  const st = await store.offlineState(); if (prefs.get().mantener === undefined && st.total && st.have >= st.total * 0.8) prefs.set({ mantener: true }); // ya lo había descargado
  if (prefs.get().mantener && !navigator.connection?.saveData) { if (st.have < st.total) await store.downloadAll(); if (V.pays()) await (await import('./leer.js')).traer(); } // el lector de tickets, para que ande sin conexión
})().catch(() => {}).finally(() => { fetching = null; });
async function refresh(first, now) {
  if (trying && Date.now() - trying < 3e4) { again ||= !!now; return; } trying = Date.now(); fresh();
  const old = S, before = store.shape(true), off = document.body.classList.contains('off');
  // Solo se redibuja si algo cambió: así no se cierran secciones ni se pierde el lugar cada vez que se vuelve a la app.
  try {
    await store.sync(); await opening; trying = 0; document.body.classList.remove('off'); const moved = S !== old && store.shape(true) !== before;
    if (!gate.hidden) enter(); else if (off || moved || location.hash === '#/mas/offline') paint();
    fresh(); if (first || off || moved) { document.title = settings().title || 'Portal'; keepDownloaded(); } keepPush().catch(() => {});
  } catch (e) {
    trying = 0; if (e instanceof store.NoAccess) return leave(denied);
    if (!auth.user) return; // la sesión venció: ya se muestra el ingreso
    document.body.classList.add('off'); fresh(); if (first && gate.hidden === false) gateOn(e instanceof Offline ? 'Sin conexión y sin una copia guardada en este teléfono.' : 'No se pudo cargar. Probá de nuevo.');
  } finally { if (again) { again = false; if (auth.user) refresh(); } } // volvió a la pantalla o la señal mientras se comprobaba
}
auth.onExpire(async () => { const n = await store.lock(); gateOn(`Tu sesión venció. Ingresá de nuevo.${n ? ' Lo que no se llegó a enviar sigue guardado en este teléfono.' : ''}`); });
$('#form').onsubmit = async e => {
  e.preventDefault(); const go = $('#go'), pw = $('#pw').value; go.disabled = true; $('#pw').value = ''; $('#status').textContent = 'Verificando…';
  try { await auth.login($('#email').value.trim(), pw); await store.claim(); await store.sync(); enter(); keepPush().catch(() => {}); }
  catch (x) { if (auth.user) await auth.logout(); gateOn(x instanceof store.NoAccess ? denied : x instanceof Offline ? 'No hay conexión.' : x instanceof ApiError && x.status < 500 ? 'No se pudo ingresar. Verificá tus datos.' : 'El servicio no responde. Probá más tarde.'); } finally { go.disabled = false; }
};
addEventListener('online', () => { refresh(false, true); pase.preparar(main); }); addEventListener('offline', () => { document.body.classList.add('off'); fresh(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) pase.preparar(main); }); document.addEventListener('visibilitychange', tick); addEventListener('pageshow', e => { if (e.persisted) tick(); });

document.addEventListener('visibilitychange', () => { if (document.hidden) portada.pause(); else if (portada.rested() && auth.user && gate.hidden) newCover(true).then(() => { if (['', 'inicio'].includes(route().p[0] || '') && !$('#sheet').open && !$('#stage')) render(true); }); });

/** Con «¿Dónde están?» a la vista se consulta cada 15 segundos; en el resto de la app, solo al abrirla o volver a ella. */
const group = async force => { if (!auth.user || gate.hidden === false || S.legacy || document.hidden || document.body.classList.contains('off')) return; const at = route().p[0] || 'inicio'; if (!['inicio', 'grupo'].includes(at)) return; if (await G.load(force).catch(() => false) && (route().p[0] || 'inicio') === at && !$('#sheet').open && !$('#stage')) { if (at === 'grupo') render(true); else V.showBanner(main); } };
setInterval(() => { if (route().p[0] === 'grupo') group(); }, 15500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) group(true); });

// ---------- Versiones ----------
// iOS retoma la app sin recargarla, así que se busca una versión nueva cada vez que vuelve a la pantalla.
// Se aplica sola al abrir o al salir; si hay algo a medio escribir, se ofrece con un botón.
let worker = null; const born = Date.now();
const busy = () => $('#sheet').open || $('#viewer') || $('#stage') || document.body.classList.contains('map-open') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
const activate = () => worker?.waiting?.postMessage('activar');
function newVersion() {
  if (!worker?.waiting || !navigator.serviceWorker.controller) return;
  if (!busy() && (document.hidden || Date.now() - Math.max(born, resumed) < 15000)) activate(); else toast('Hay una versión nueva.', { label: 'Actualizar', run: activate });
}
async function checkUpdate() {
  if (!worker) return toast('Este navegador no guarda versiones.');
  try { await worker.update(); } catch { return toast('Necesitás conexión para buscar una versión nueva.'); }
  if (worker.waiting) activate(); else toast(worker.installing ? 'Bajando la versión nueva…' : `Tenés la última versión: ${VERSION}.`);
}
let resumed = born;
const enEnsayo = () => { if (!document.hidden && /^#\/resumen\/.*ensayo=/.test(location.hash) && !busy()) render(true); }; // al volver, muestra si el aviso de prueba llegó
document.addEventListener('visibilitychange', enEnsayo); navigator.serviceWorker?.addEventListener('message', e => { if (e.data === 'aviso-prueba') enEnsayo(); });
document.addEventListener('visibilitychange', () => { if (!worker) return; if (document.hidden) { if (!busy()) activate(); } else { resumed = Date.now(); newVersion(); worker.update().catch(() => {}); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { type: 'module' }).then(r => {
  worker = r; newVersion();
  r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') newVersion(); }); });
  let had = !!navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
}).catch(() => {});

// Código impreso: avisa a la pantalla que espera. No muestra ni pide nada, tenga o no una cuenta.
function signalPage() {
  document.body.className = 'out'; gate.hidden = false; gate.innerHTML = String(html`<h1>Listo<b class="dot">.</b></h1><button class="btn">Empezar</button><p role="status"></p>`);
  const [b, p] = [$('button', gate), $('p', gate)]; b.onclick = async () => { b.disabled = true; try { const ok = await signal(location.hash.slice(4)); p.textContent = ok ? 'Mirá la pantalla.' : 'Todavía no.'; b.hidden = ok; } catch { p.textContent = 'No hay conexión. Probá de nuevo.'; } b.disabled = false; };
}
if (location.hash.startsWith('#/s/')) { addEventListener('hashchange', () => location.reload(), { once: true }); signalPage(); } else if (auth.load()?.user) { if (await store.loadCache()) enter(); await refresh(true); } else gateOn();
