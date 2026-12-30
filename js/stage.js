import { auth, db, Offline } from './api.js';
import { kv, file, fileUrl } from './store.js';
import { html, $, icon } from './ui.js';
import { funcion, medios } from './actos.js';
import { mando } from './mando.js';
// Presentación a pantalla completa. El guion, las fotos y la música están en la base y solo los lee quien administra. Si el guion viene por actos, lo reproduce actos.js.
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, ms));
// La ficha liviana permite pintar la pantalla antes de descargar los medios.
// Los bloques se leen con la misma sesión y las mismas políticas que el guion.
const cacheKey = id => 'pack:' + id;
async function packageInfo(id, owner) {
  const key = 'info:' + id;
  try {
    const [r] = await db.list('stage', 'select=id,data:data->meta&id=eq.' + encodeURIComponent(id));
    if (!r?.data?.pack || auth.user?.id !== owner) return null;
    await kv.set(key, r).catch(() => {});
    return r;
  } catch (e) {
    if (!(e instanceof Offline) || auth.user?.id !== owner) throw e;
    return kv.get(key);
  }
}
async function download(r, owner, avance) {
  const { pack, revision } = r.data;
  if (!(Number.isInteger(pack) && pack > 0 && pack <= 64)) throw new Error('Ficha inválida');
  const k = cacheKey(r.id), cached = await kv.get(k).catch(() => null);
  const guard = () => { if (auth.user?.id !== owner || serial !== version) throw new Error('Carga cancelada'); };
  const version = serial;
  if (cached?.revision === revision && cached.parts?.length === pack) {
    guard(); avance(pack, pack); return JSON.parse(cached.parts.join(''));
  }
  const parts = []; let next = 0, done = 0;
  async function worker() {
    while (next < pack) {
      guard();
      const i = next++;
      const [row] = await db.list('stage', 'select=piece:data->>p' + i + ',rev:data->meta->>revision&id=eq.' + encodeURIComponent(r.id));
      guard();
      if (!row?.piece || row.rev !== revision) throw new Error('Contenido incompleto');
      parts[i] = row.piece; avance(++done, pack);
    }
  }
  await Promise.all(Array.from({length: 4}, worker));
  guard();
  const model = JSON.parse(parts.join(''));
  await kv.set(k, {revision, parts}).catch(() => {});
  return model;
}
export async function load(id) {
  if (id?.startsWith('lienzo-')) return packageInfo(id, auth.user?.id);
  try { const [r] = await db.list('stage', `select=id,data&id=eq.${encodeURIComponent(id)}`); if (r) await kv.set('stage', r); return r || null; }
  catch (e) { if (!(e instanceof Offline)) throw e; const r = await kv.get('stage'); return r?.id === id ? r : null; }
}
export const intro = r => html`<div class="pad"><p>${r.data.nota}</p><p id="stage-ready" class="dim" role="status">Preparando fotos y música…</p>
  <button class="btn wide" data-act="stage-wait" disabled>Esperar el código</button><button class="btn ghost wide" data-act="stage-now" disabled>Ver ahora, sin código</button>
  <button class="btn ghost wide" data-act="stage-sound" disabled>Probar el sonido</button>
  <p class="dim">${r.data.pack ? 'Tocá la pantalla o mové el mouse para ver los controles. Espacio o P pausa y sigue. Las flechas saltan 5 segundos, 1 a 4 eligen el acto, R reinicia y Escape sale.' : r.data.actos ? 'Avanza sola. Tocá la pantalla o mové el mouse para ver los controles: pausar, seguir, retroceder, avanzar y salir. Con teclado: espacio pausa y sigue, las flechas cambian de escena y Escape sale.' : 'Tocá la pantalla, la barra espaciadora o las flechas para pasar. Con P se pausa y con Escape se sale.'} Antes de empezar, probá el sonido y subí el volumen con los botones del teléfono.</p>${r.data.creditos ? html`<details class="fold"><summary>Créditos de las fotos</summary><p class="dim">${r.data.creditos.join(' / ')}. Wikimedia Commons.</p></details>` : ''}</div>`;

let ready = null, serial = 0;
export function release() {
  serial++; ready = null;
  if (trial) { trial.close().catch(() => {}); trial = null; session('auto'); }
}
export const credits = () => ready?.engine?.credits;
/** Deja fotos y música listas en memoria, para que nada dependa de la conexión durante la función. */
export async function prepare(r, avance = () => {}) {
  const version = ++serial, owner = auth.user?.id;
  if (ready && ready.owner === owner && !ready.bad && JSON.stringify(ready.r) === JSON.stringify(r)) return 0;
  ready = null;
  if (r.data.pack) {
    try {
      const [{ preparar }, model] = await Promise.all([import('./lienzo.js'), download(r, owner, avance)]);
      if (version !== serial || auth.user?.id !== owner) return 1;
      const engine = await preparar(model);
      if (version !== serial || auth.user?.id !== owner) return 1;
      ready = { owner, r, engine, tunes: { main: engine.track }, img: new Map(), bad: 0 };
      return 0;
    } catch { return 1; }
  }
  const acts = r.data.actos, paths = acts ? medios(r.data) : [...new Set(r.data.escenas.flatMap(s => s.fotos || []).map(f => f.path || f))], img = new Map(), tunes = {}; let bad = 0, hechos = 0;
  const musica = async (n, path) => { tunes[n] = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await (await file(path)).arrayBuffer()); };
  const tareas = [
    ...(acts ? acts.filter(a => a.audio).map(a => () => musica(a.audio, a.audio)) : Object.entries(r.data.musica || {}).map(([n, s]) => () => musica(n, s.path))),
    ...(acts || []).filter(a => a.video).map(a => async () => { img.set(a.video, await fileUrl(a.video)); }),
    ...paths.map(p => async () => { const i = new Image(); i.src = await fileUrl(p); await i.decode(); img.set(p, i.src); }),
  ], total = tareas.length;
  const turno = async () => { for (let t; (t = tareas.shift());) { try { await t(); } catch { bad++; } avance(++hechos, total); } };
  await Promise.all(Array.from({ length: 8 }, turno)); // De a ocho: lo que tarda es la espera de cada pedido, no el peso.
  if (version !== serial || auth.user?.id !== owner) return 1;
  ready = { owner, r, img, tunes, bad }; return bad;
}
// En el iPhone, el sonido web se calla con el interruptor de silencio salvo que la página se declare como reproductor.
const session = t => { try { if (navigator.audioSession) navigator.audioSession.type = t; } catch { /* navegador sin esa opción */ } };
/** Unos segundos de la música, para confirmar que se escucha. */
let trial = null;
export function sound() {
  const b = Object.values(ready?.tunes || {})[0]; trial?.close(); if (!b) return; session('playback');
  const ctx = trial = new AudioContext(), s = ctx.createBufferSource(), g = ctx.createGain(); ctx.resume(); s.buffer = b; s.connect(g).connect(ctx.destination); g.gain.setValueAtTime(1, ctx.currentTime + 5); g.gain.linearRampToValueAtTime(0, ctx.currentTime + 6); s.start(); s.stop(ctx.currentTime + 6);
  s.onended = () => { if (trial === ctx) { ctx.close(); trial = null; session('auto'); } };
}
// La indicación se lee en vertical, incluso cuando el giro automático está bloqueado.
function mostrarGiro(box, portrait, continuar) {
  box.classList.remove('costado');
  const hint = document.createElement('div');
  hint.setAttribute('role', 'status');
  hint.style.cssText = 'position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:5vmin;background:#111;color:#f1efe7';
  hint.innerHTML = '<svg aria-hidden="true" width="200" height="200" viewBox="0 0 200 200" style="width:48vmin;height:48vmin;max-width:28vh;max-height:28vh;overflow:visible" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">' +
    '<path stroke="#d4fa52" d="M102 14 A86 86 0 0 0 16 88 M6 70 L16 88 L34 77"/>' +
    '<g style="transform-origin:100px 100px"><rect x="68" y="38" width="64" height="124" rx="11"/><path stroke-width="4" d="M92 48h16 M89 152h22"/></g></svg>' +
    '<div style="font:400 min(12vmin,8vh) Anton,sans-serif;line-height:1.2">Girá el celular<span style="color:#d4fa52">.</span></div>';
  box.replaceChildren(hint);
  const phone = hint.querySelector('g');
  if (still()) phone.style.transform = 'rotate(-90deg)';
  else {
    phone.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-90deg)' }],
      { delay: 310, duration: 900, easing: 'cubic-bezier(.55,0,.18,1)', fill: 'both' });
    hint.animate([{ opacity: 1 }, { opacity: 0 }], { delay: 2080, duration: 160, fill: 'both' });
  }
  const timer = setTimeout(done, 2250);
  function cancel() {
    clearTimeout(timer);
    portrait.removeEventListener('change', done);
    document.removeEventListener('visibilitychange', done);
    hint.remove();
  }
  function done() {
    if (document.hidden) return;
    cancel();
    continuar();
  }
  portrait.addEventListener('change', done);
  document.addEventListener('visibilitychange', done);
  return cancel;
}

/** Muestra la presentación. Con `coded` espera la señal del código impreso. */
export async function play(coded) {
  if (!ready || ready.owner !== auth.user?.id) return;
  const { r, img, tunes, engine } = ready, scenes = r.data.escenas || [], box = document.createElement('section'); box.id = 'stage'; box.tabIndex = -1; box.setAttribute('aria-label', 'Presentación'); document.body.append(box); box.focus();
  if (trial) { trial.close(); trial = null; } session('playback'); const ctx = new AudioContext(); ctx.resume(); let lock = null, src = null, n = -1, timer = 0, left = 0, since = 0, paused = false, over = false, begun = false, blobs = [], show2 = null, ctl = null; box.classList.toggle('costado', !!r.data.horizontal);
  let cancelHint;
  const portrait = matchMedia('(orientation: portrait) and (pointer: coarse)');
  const horizontal = () => screen.orientation?.lock?.('landscape')?.catch(() => {});
  box.requestFullscreen?.({ navigationUI: 'hide' }).then(() => {
    if (!over && r.data.horizontal && (!engine || show2)) horizontal();
  }).catch(() => {});
  navigator.wakeLock?.request('screen').then(l => { lock = l; if (over) l.release(); }).catch(() => {});
  const tune = name => { if (src) { const [s, g] = src; g.gain.setTargetAtTime(0, ctx.currentTime, 0.5); s.stop(ctx.currentTime + 3); src = null; } if (!tunes[name]) return; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = tunes[name]; s.loop = !!r.data.musica[name].loop; s.connect(g).connect(ctx.destination); s.start(); src = [s, g]; };
  const arm = ms => { clearTimeout(timer); left = ms; since = performance.now(); if (ms) timer = setTimeout(() => show(n + 1), ms); };
  function show(i) {
    if (over || i < 0 || i >= scenes.length) return; n = i; const s = scenes[i]; if (s.musica !== undefined) tune(s.musica);
    const secs = s.seg || 4, pics = s.fotos || [], el = document.createElement('div'); el.className = `scene ${s.tipo || 'texto'} ${s.clase || ''}`; el.style.setProperty('--d', secs + 's');
    let art = ''; if (s.dibujo) { art = URL.createObjectURL(new Blob([s.dibujo], { type: 'image/svg+xml' })); blobs.push(art); }
    el.innerHTML = String(html`${pics.map((f, k) => html`<img class="shot" alt="" src="${img.get(f.path || f) || ''}" style="object-position:${f.pos || '50% 50%'};animation-delay:${(secs / pics.length) * k}s">`)}${pics.length ? html`<i class="veil"></i>` : ''}${art ? html`<img class="art" alt="" src="${art}">` : ''}
      <div class="words">${s.sobre ? html`<small>${s.sobre}</small>` : ''}${s.numero != null ? html`<strong class="num">${still() ? s.numero : 0}</strong>` : ''}${(s.lineas || []).map((l, k) => html`<p style="animation-delay:${(s.retraso || 0) + k * (s.paso ?? 0.9)}s">${l}</p>`)}${s.pie ? html`<em style="animation-delay:${(s.lineas || []).length * (s.paso ?? 0.9)}s">${s.pie}</em>` : ''}</div>`);
    const old = [...box.children]; box.append(el); old.forEach(o => { o.classList.add('out'); setTimeout(() => o.remove(), 700); });
    const num = $('.num', el); if (num && !still()) { const t0 = performance.now(), len = secs * 550, step = t => { const k = Math.min(1, (t - t0) / len); num.textContent = Math.round(s.numero * (1 - (1 - k) ** 3)); if (k < 1 && el.isConnected) requestAnimationFrame(step); }; requestAnimationFrame(step); }
    arm(s.espera || i === scenes.length - 1 ? 0 : secs * 1000);
  }
  const go = d => { if (!begun || cancelHint) return; if (show2) { show2.ir(d); return ctl.ver(); } if (paused) pause(); show(Math.max(0, n + d)); };
  function pause() { if (!begun || cancelHint) return; paused = !paused; box.classList.toggle('paused', paused); if (show2) { show2.pausa(paused); return ctl.ver(); } if (paused) { clearTimeout(timer); if (left) left = Math.max(200, left - (performance.now() - since)); ctx.suspend(); } else { ctx.resume(); if (left) arm(left); } }
  const begin = () => {
    if (over || show2) return;
    cancelHint = null;
    if (engine && r.data.horizontal) {
      box.classList.add('costado');
      if (document.fullscreenElement === box) horizontal();
    }
    if (!engine && !r.data.actos) return show(0); box.replaceChildren(); show2 = engine ? engine.abrir(box, ctx) : funcion({ box, ctx, data: r.data, tunes, url: p => img.get(p) }); show2.empezar(); ctl = mando(box, show2, { go, pause, close, paused: () => paused }); };
  const start = () => {
    if (begun || over) return;
    begun = true;
    if (engine && r.data.horizontal && portrait.matches) cancelHint = mostrarGiro(box, portrait, begin);
    else begin();
  };
  const seguir = () => { if (!paused && show2.donde().espera) { show2.ir(1); return true; } };
  const keys = e => { const k = e.key;
    if (engine && show2 && !e.metaKey && !e.ctrlKey && !e.altKey && /^[1-4rR]$/.test(k)) {
      e.preventDefault(); show2.acto(Number(k) ? Number(k)-1 : 0);
      if (paused) pause(); else ctl.ver(); return;
    }
    if (show2 && [' ', 'Enter'].includes(k)) { if (!seguir()) pause(); } else if ([' ', 'ArrowRight', 'PageDown', 'Enter'].includes(k)) go(1); else if (['ArrowLeft', 'PageUp'].includes(k)) go(-1); else if (k === 'p' || k === 'P') pause(); else if (k === 'Escape') close(); else return; e.preventDefault(); };
  const full = () => { if (!document.fullscreenElement) close(); };
  const tapada = () => { if (document.hidden && show2 && !paused) pause(); };
  let armed = false;
  function close() {
    if (over) return; over = true; cancelHint?.(); clearTimeout(timer); show2?.cerrar(); ctl?.cerrar(); document.removeEventListener('visibilitychange', tapada); removeEventListener('keydown', keys, true); document.removeEventListener('fullscreenchange', full); lock?.release(); ctx.close(); session('auto'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); box.remove(); blobs.forEach(b => URL.revokeObjectURL(b));
    if (armed) db.rpc('stage_arm', { p_id: r.id, p_on: false }).catch(() => {});
  }
  addEventListener('keydown', keys, true); document.addEventListener('fullscreenchange', full); document.addEventListener('visibilitychange', tapada); addEventListener('hashchange', close, { once: true });
  box.onclick = e => { if (!paused && ctx.state !== 'running') ctx.resume(); if (e.target.closest('.leave')) close(); else if (e.target.closest('.mando')) return; else if (show2) { if (!seguir()) ctl.alternar(); } else go(e.clientX < innerWidth * 0.2 ? -1 : 1); };
  if (!coded) return start();
  box.innerHTML = String(html`<div class="scene telon"><div class="words"><p>${r.data.telon || ''}</p></div><button class="leave" aria-label="Salir">${icon('x')}</button></div>`);
  try { await db.rpc('stage_arm', { p_id: r.id, p_on: true }); armed = true; } catch (e) { close(); throw e; }
  if (over) return db.rpc('stage_arm', { p_id: r.id, p_on: false }).catch(() => {});
  while (!over && !begun) { try { const [x] = await db.list('stage', `select=started_at&id=eq.${encodeURIComponent(r.id)}`); if (x?.started_at) start(); } catch { /* sin conexión: sigue esperando */ } await wait(1200); }
}
