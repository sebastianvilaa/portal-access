import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { createRequire } from 'node:module';
import { start, server, blobs, pool } from './support/server.js'; import { ids } from './support/pg.js';
const { chromium } = createRequire(import.meta.url)('playwright'); const U = 'http://localhost:4173/'; let b; const shots = 'capturas'; fs.mkdirSync(shots, { recursive: true });
before(async () => { await start(); b = await chromium.launch(); const p = await b.newPage(); await p.setContent('<h1>PASAJE DE PRUEBA</h1><div style="width:200px;height:200px;background:repeating-linear-gradient(90deg,#000 0 6px,#fff 6px 10px)"></div>'); blobs.set('docs/a.pdf', { type: 'application/pdf', data: await p.pdf() }); await p.close(); });
after(async () => { await b.close(); server.closeAllConnections(); server.close(); await pool.end(); });
async function open(who, when = '2040-01-01T15:00:00Z', { primera, ...opt } = {}) {
  const c = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, ...opt }), p = await c.newPage(); p.setDefaultTimeout(8000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
  await p.route(/open-meteo|er-api|openfreemap/, r => r.request().url().includes('er-api') ? r.fulfill({ json: { result: 'success', time_last_update_unix: 2208988800, rates: { EUR: 0.9, GBP: 0.8, CHF: 0.85, ARS: 1500 } } }) : r.request().url().includes('meteo') ? r.fulfill({ json: { current: { temperature_2m: 16.6, weather_code: 2 }, daily: { time: ['2040-03-03', '2040-03-04'], temperature_2m_max: [19, 18], temperature_2m_min: [11, 10] } } }) : r.abort());
  if (!primera) await p.addInitScript(() => { if (!sessionStorage.getItem('visto')) { sessionStorage.setItem('visto', '1'); localStorage.setItem('prefs', '{"bienvenida":"lista"}'); } });
  await p.clock.install({ time: new Date(when) }); await p.goto(U); if (who) { await p.fill('#email', who + '@example.test'); await p.fill('#pw', 'clave-de-prueba'); await p.click('#go'); } return p;
}
const foto = async t => { const q = await b.newPage({ viewport: { width: 640, height: 400 } }); await q.setContent(`<body style="margin:0;background:linear-gradient(#58a,#a85);font:60px sans-serif">${t}`); const d = await q.screenshot({ type: 'jpeg' }); await q.close(); return d; };
const go = async (p, h) => { await p.evaluate(x => { location.hash = x; }, h); await p.clock.runFor(900); await p.waitForTimeout(250); };
const text = p => p.innerText('#main');
const stored = p => p.evaluate(() => new Promise(ok => { const r = indexedDB.open('portal-private', 1); r.onsuccess = () => { const t = r.result.transaction(['kv', 'blobs', 'outbox']), n = {}; for (const s of ['kv', 'blobs', 'outbox']) t.objectStore(s).getAll().onsuccess = e => { n[s] = e.target.result; }; t.oncomplete = () => { r.result.close(); ok({ n: n.kv.length + n.blobs.length + n.outbox.length, blobs: n.blobs.length, outbox: n.outbox.length, txt: JSON.stringify(n.kv) }); }; }; }));

test('la página pública no revela nada', async () => { const p = await open(); await p.waitForSelector('#gate:not([hidden])'); assert.equal(await p.title(), 'Acceso privado'); assert.match(await p.innerText('body'), /^ACCESO\s+PRIVADO/); await p.screenshot({ path: shots + '/acceso.png' }); assert.deepEqual(p.errs, []); await p.context().close(); });
test('clave incorrecta, cuenta sin membresía y cuenta con fecha futura no entran', async () => {
  const p = await open(undefined, undefined, { primera: true }); await p.fill('#email', 'admin@example.test'); await p.fill('#pw', 'mala'); await p.click('#go'); await p.waitForFunction(() => /No se pudo/.test(document.querySelector('#status').textContent));
  for (const w of ['outsider', 'later']) { await p.fill('#email', w + '@example.test'); await p.fill('#pw', 'clave-de-prueba'); await p.click('#go'); await p.waitForFunction(() => /no tiene acceso/.test(document.querySelector('#status').textContent)); assert.equal((await stored(p)).n, 0); assert.equal(await p.evaluate(() => localStorage.length), 0); } await p.context().close();
});
test('inicio previo, navegación y ausencia de importes para la familia', async () => {
  const p = await open('family'); await p.waitForSelector('.count'); await p.clock.runFor(1000); assert.match(await p.innerText('.count'), /60/); await p.screenshot({ path: shots + '/antes.png' });
  let all = ''; for (const h of ['#/viaje', '#/ciudad/uno', '#/evento/20000000-0000-4000-8000-000000000001', '#/alojamiento/10000000-0000-4000-8000-000000000001', '#/explorar', '#/docs', '#/mas', '#/mas/misiones', '#/mas/pintas', '#/mas/avisos', '#/mas/paises', '#/mas/presupuesto', '#/mas/admin', '#/ciudad/tres']) { await go(p, h); all += await text(p); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'desborde en ' + h); }
  assert.doesNotMatch(all, /Recibo con importe|Cobro casa|Ciudad Tres|Presupuesto\n|secreta\n/i); assert.match(all, /antes 09:30/); assert.match(all, /Pasaje sin importe/);
  assert.doesNotMatch((await stored(p)).txt, /Recibo con importe|Ciudad Tres|"amount"/); assert.deepEqual(p.errs, []); await p.context().close();
});
test('durante: ciudad, clima, línea de tiempo y pestañas', async () => {
  const p = await open('family', '2040-03-03T08:00:00Z'); await p.waitForSelector('.wx strong'); assert.match(await text(p), /DÍA 02 DE 04[\s\S]*SÁB[\s\S]*03 MAR[\s\S]*17°[\s\S]*Próximo: Paseo guiado en 2 h 30 min/); await p.screenshot({ path: shots + '/durante.png' });
  await p.click('text=MAÑANA'); assert.match(await text(p), /04 MAR[\s\S]*Día sin planes fijos/); await p.context().close();
});
test('sin conexión: abre, conserva sesión, muestra el PDF, encola y envía después', async () => {
  const p = await open('family', '2040-03-03T08:00:00Z'); await p.waitForSelector('.tl'); await p.evaluate(() => navigator.serviceWorker.ready); await go(p, '#/mas/offline'); await p.click('[data-act=download]'); await p.waitForFunction(() => /Todo el viaje/.test(document.querySelector('#main').innerText));
  await p.reload(); await p.waitForSelector('#main .pad'); await p.context().setOffline(true); await p.reload(); await p.waitForFunction(() => document.body.classList.contains('off') && document.querySelector('#main .pad')); assert.ok(await p.evaluate(() => localStorage.getItem('portal-access-session-v1')));
  await go(p, '#/doc/30000000-0000-4000-8000-000000000001'); await p.waitForSelector('#pdf canvas'); await p.screenshot({ path: shots + '/sin-conexion.png' });
  await go(p, '#/mas/bitacora'); await p.click('[data-act=new-memory]'); await p.fill('[name=body]', 'Recuerdo sin red'); await p.click('#sheet .form .btn'); await p.waitForFunction(() => /Recuerdo sin red/.test(document.querySelector('#main').innerText)); assert.equal((await stored(p)).outbox, 1);
  await p.context().setOffline(false); await p.waitForFunction(() => !document.body.classList.contains('off')); assert.equal((await pool.query(`select count(*)::int n from journal where body='Recuerdo sin red'`)).rows[0].n, 1); assert.equal((await stored(p)).outbox, 0);
  await go(p, '#/mas/cuenta'); await p.click('[data-act=logout]'); await p.waitForSelector('#gate:not([hidden])'); assert.equal((await stored(p)).n, 0); assert.equal(await p.evaluate(() => localStorage.length), 0);
  const c = await p.evaluate(async () => { const o = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) o.push(r.url); return o; }); assert.equal(c.filter(u => /\/api\//.test(u)).length, 0); assert.deepEqual(p.errs, []); await p.context().close();
});
test('revocar el acceso borra la copia local al reconectar', async () => {
  const p = await open('family'); await p.waitForSelector('.count'); await pool.query('update members set active=false where user_id=$1', [ids.family]); await p.reload(); await p.waitForSelector('#gate:not([hidden])'); await p.waitForFunction(() => /no tiene acceso/.test(document.querySelector('#status').textContent)); assert.equal((await stored(p)).n, 0); await pool.query('update members set active=true where user_id=$1', [ids.family]); await p.context().close();
});
test('cambiar de cuenta no mezcla datos', async () => {
  const p = await open('admin'); await p.waitForSelector('.count'); await go(p, '#/mas/cuenta'); await p.click('[data-act=logout]'); await p.waitForSelector('#gate:not([hidden])'); await p.fill('#email', 'family@example.test'); await p.fill('#pw', 'clave-de-prueba'); await p.click('#go'); await p.waitForSelector('.count,.pad'); assert.doesNotMatch((await stored(p)).txt, /Ciudad Tres|"amount"/); await p.context().close();
});
test('presupuesto: acceso familiar, separación por estado y alta', async () => {
  const p = await open('budget'); await p.waitForSelector('.count'); await go(p, '#/mas/presupuesto'); await p.waitForSelector('.total'); await p.waitForTimeout(300); const t = await text(p); assert.match(t, /PAGADO\s+EUR\s100,00/); assert.match(t, /PENDIENTE DE COBRO\s+GBP\s500,00/); assert.doesNotMatch(t, /CHF/); await p.screenshot({ path: shots + '/presupuesto.png', fullPage: true });
  await p.click('[data-act=new-expense]'); await p.fill('[name=concept]', 'Almuerzo'); await p.fill('[name=amount]', '20'); await p.click('#sheet .form .btn'); await p.waitForFunction(() => /120,00/.test(document.querySelector('#main').innerText)); await p.context().close();
});
test('administración: editar deja anterior y nuevo, conflicto no pisa, habilitar personas', async () => {
  const p = await open('admin'); await p.waitForSelector('.count'); const id = '20000000-0000-4000-8000-000000000002'; await go(p, '#/evento/' + id); await p.click('[data-act=edit-event]'); await p.fill('[name=starts]', '11:15'); await p.fill('[name=source]', 'Aviso'); await p.click('#sheet .form .btn'); await p.waitForFunction(() => /Cambió el horario/.test(document.querySelector('#main').innerText)); assert.match(await text(p), /10:30[\s\S]*11:15[\s\S]*Pendiente de conciliar/);
  await p.click('[data-act=edit-event]'); await p.fill('[name=title]', 'Mi versión'); await pool.query(`update events set version=version+1,title='Otra versión' where id=$1`, [id]); await p.click('#sheet .form .btn'); await p.waitForFunction(() => !document.querySelector('#sheet').open); assert.equal((await pool.query('select title from events where id=$1', [id])).rows[0].title, 'Otra versión');
  await go(p, '#/mas/offline'); assert.match(await text(p), /Otra persona cambió esto antes/); await p.click('[data-act=retry]'); await p.waitForFunction(() => /Está todo enviado/.test(document.querySelector('#main').innerText)); assert.equal((await pool.query('select title from events where id=$1', [id])).rows[0].title, 'Mi versión');
  await go(p, '#/mas/admin'); assert.match(await text(p), /PARA CONCILIAR[\s\S]*Edición · Mi versión/); await p.screenshot({ path: shots + '/admin.png', fullPage: true }); await p.click('[data-act=reconcile]'); await p.waitForFunction(() => !/Mi versión/.test(document.querySelector('#main').innerText));
  await p.click('[data-act=link-member]'); await p.fill('[name=email]', 'outsider@example.test'); await p.fill('[name=name]', 'Olga'); await p.fill('[name=initials]', 'OL'); await p.click('#sheet .form .btn'); await p.waitForFunction(() => /Olga/.test(document.querySelector('#main').innerText)); assert.equal((await pool.query('select active from members where user_id=$1', [ids.outsider])).rows[0].active, false); await pool.query('delete from members where user_id=$1', [ids.outsider]); assert.deepEqual(p.errs, []); await p.context().close();
});
test('documentos: carga, vínculo por huella y repetidos', async () => {
  const p = await open('admin'); await p.waitForSelector('.count'); await go(p, '#/docs'); const f = { name: 'nuevo.pdf', mimeType: 'application/pdf', buffer: blobs.get('docs/a.pdf').data };
  for (const n of [/1 nuevos/, /1 repetidos/]) { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-act=upload-docs]')]); await c.setFiles(f); await p.waitForFunction(x => new RegExp(x).test(document.querySelector('#toast').innerText), n.source); }
  assert.equal((await pool.query(`select has_prices from documents where title='nuevo'`)).rows[0].has_prices, true); await p.context().close();
});
test('votos y misiones alimentan la bitácora sin duplicar', async () => {
  const p = await open('budget', '2040-03-03T08:00:00Z'); await p.waitForSelector('.tl'); await go(p, '#/explorar'); await p.click('[data-act=vote]'); await p.waitForSelector('[data-act=vote][aria-pressed=true]'); await go(p, '#/mas/misiones'); await p.click('[data-act=mission]'); await p.click('#sheet .form .btn'); await p.waitForSelector('.tick.on'); await go(p, '#/mas/bitacora'); assert.equal((await text(p)).match(/Foto con un bus/g).length, 1); await p.context().close();
});
test('contenido anterior sigue visible si la base no está migrada', async () => {
  const c = await b.newContext({ serviceWorkers: 'block' }), p = await c.newPage(); await p.route('**/api/rest/v1/members*', r => r.fulfill({ status: 404, json: { code: 'PGRST205' } })); await p.route('**/api/rest/v1/portal_content*', r => r.fulfill({ json: [{ id: '00', title: 'Resumen', body: [] }, { id: '01', title: 'Uno', body: [{ title: 'Día', detail: 'Detalle' }] }] })); await p.goto(U); await p.fill('#email', 'admin@example.test'); await p.fill('#pw', 'clave-de-prueba'); await p.click('#go'); await p.click('.stop'); await p.waitForSelector('.tl'); assert.match(await text(p), /Detalle/); await c.close();
});
test('texto al doble y pantalla angosta sin desborde', async () => {
  const p = await open('admin', '2040-03-03T08:00:00Z', { viewport: { width: 320, height: 640 } }); await p.waitForSelector('.tl'); await p.addStyleTag({ content: 'html{font-size:200%}' });
  for (const h of ['#/inicio', '#/viaje', '#/evento/20000000-0000-4000-8000-000000000001', '#/docs', '#/mas/presupuesto', '#/mas/admin']) { await go(p, h); assert.deepEqual(await p.evaluate(() => document.documentElement.scrollWidth > 320 ? [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > 321 && !e.closest('.rail,.pills')).map(e => e.tagName + '.' + e.className).slice(0, 6) : []), [], h); } await p.context().close();
});
test('conversor en dos líneas y contador de descarga', async () => {
  const p = await open('admin'); await p.waitForSelector('#tabs:not([hidden])');
  await go(p, '#/mas/cambio'); const [amt, from, to] = await Promise.all(['#amt', '#from', '#to'].map(s => p.locator(s).boundingBox()));
  assert.ok(from.y > amt.y + amt.height); assert.equal(from.y, to.y); assert.equal(amt.height, from.height); assert.equal(from.height, to.height);
  await p.selectOption('#from', 'GBP'); assert.match(await text(p), /ARS/); assert.match(await text(p), /el que convierte no se divierte/); await p.screenshot({ path: shots + '/conversor.png' });
  await go(p, '#/mas/offline'); await p.evaluate(() => { window.seen = []; new MutationObserver(() => { const t = document.querySelector('#dl')?.textContent; if (t) window.seen.push(t); }).observe(document.querySelector('#main'), { childList: true, subtree: true, characterData: true }); });
  await p.click('[data-act="download"]'); await p.waitForFunction(() => window.seen.some(t => /Descargando: \d+ de \d+/.test(t))); await p.waitForFunction(() => !document.querySelector('[data-act="download"]').disabled);
  await p.screenshot({ path: shots + '/descarga.png' }); assert.deepEqual(p.errs, []); await p.context().close();
});
test('explorar: mapa chico que se amplía, y filtros que no mueven la pantalla ni reinician el mapa', async () => {
  await pool.query(`insert into places(city_id,category,name,lat,lng) values('uno','Museo','Museo de prueba',51.51,-0.12)`);
  const p = await open('admin'); await p.waitForSelector('#tabs:not([hidden])'); await go(p, '#/explorar'); await p.waitForSelector('#map .pin');
  const small = await p.locator('#map').boundingBox(); assert.ok(small.height <= 250); const all = await p.locator('#map .pin').count(); assert.ok(all >= 2);
  await p.evaluate(() => { document.querySelector('#map').marca = 1; window.scrollTo(0, 120); }); const y = await p.evaluate(() => scrollY);
  await p.click('a[data-cat="Museo"]'); await p.waitForFunction(n => document.querySelectorAll('#map .pin').length < n, all);
  assert.equal(await p.evaluate(() => scrollY), y); assert.equal(await p.evaluate(() => document.querySelector('#map').marca), 1);
  assert.deepEqual(await p.locator('#places .place b').allInnerTexts(), ['Museo de prueba']); assert.match(p.url(), /tipo=Museo/);
  await p.evaluate(() => window.scrollTo(0, 0)); await p.click('[aria-label="Ampliar el mapa"]'); const big = await p.locator('#map').boundingBox(); assert.deepEqual([big.x, big.y, big.width, big.height], [0, 0, 393, 852]);
  await p.click('#map .pin'); await p.click('.pin-card a:has-text("Ver detalles")'); await p.waitForFunction(() => /Horarios sin verificar/.test(document.querySelector('#main').innerText)); assert.equal(await p.evaluate(() => document.body.classList.contains('map-open')), false);
  await p.goBack(); await p.waitForSelector('#map .pin'); await p.click('[aria-label="Ampliar el mapa"]'); await p.click('[aria-label="Cerrar el mapa"]'); assert.equal((await p.locator('#map').boundingBox()).height, small.height);
  assert.deepEqual(p.errs, []); await p.context().close(); await pool.query(`delete from places where name='Museo de prueba'`);
});
test('la versión se ve al pie de cada pantalla', async () => {
  const p = await open('family'); await p.waitForSelector('#tabs:not([hidden])'); const v = fs.readFileSync('js/config.js', 'utf8').match(/VERSION = '([^']+)'/)[1];
  assert.equal(fs.readFileSync('sw.js', 'utf8').match(/portal-([\d.]+)'/)[1], v);
  for (const h of ['#/inicio', '#/viaje', '#/explorar', '#/docs', '#/mas']) { await go(p, h); assert.equal(await p.innerText('.ver'), 'Versión ' + v); }
  assert.deepEqual(p.errs, []); await p.context().close();
});

test('ciudad: nombre arriba, país una sola vez y fotos que se deslizan', async () => {
  for (const n of ['uno-1', 'uno-2']) blobs.set(`media/family/${n}.jpg`, { data: await foto(n), type: 'image/jpeg' });
  await pool.query(`insert into storage.objects(bucket_id,name) values ('trip','media/family/uno-1.jpg'),('trip','media/family/uno-2.jpg') on conflict do nothing`);
  await pool.query(`update cities set editorial = editorial || '{"photos":[{"path":"media/family/uno-1.jpg","title":"La plaza","credit":"Ana · CC0"},{"path":"media/family/uno-2.jpg","title":"El puente","credit":"Luis · CC0"}]}' where id='uno'`);
  const p = await open('family'); await p.waitForSelector('.count'); assert.doesNotMatch(await text(p), /QUEREMOS VER/); assert.match(await text(p), /SABÍAS QUE/);
  await go(p, '#/ciudad/uno'); await p.waitForFunction(() => document.querySelectorAll('.slides .pic.in').length === 2);
  assert.equal((await text(p)).match(/País A/gi).length, 1); assert.equal(await p.innerText('.top h1'), 'CIUDAD UNO.'); assert.equal(await p.innerText('.cap'), 'La plaza');
  await p.evaluate(() => { const g = document.querySelector('.slides'); g.scrollTo({ left: g.clientWidth, behavior: 'instant' }); }); await p.waitForFunction(() => document.querySelector('.cap').textContent === 'El puente');
  assert.match(await text(p), /La plaza, Ana · CC0; El puente, Luis · CC0/); await p.screenshot({ path: shots + '/ciudad.png' }); assert.deepEqual(p.errs, []); await p.context().close();
});

test('más: tarjetas, emergencias, configuración y laboratorio solo para administrar', async () => {
  const p = await open('family'); await p.waitForSelector('.count'); await go(p, '#/mas/cambio'); await p.waitForFunction(() => /ARS/.test(document.querySelector('#conv').textContent)); await go(p, '#/mas'); const t = await text(p);
  assert.match(t, /CONVERSOR[\s\S]*1 EUR = 1\.667 ARS[\s\S]*PASAPORTE DE AVENTURAS[\s\S]*NUESTROS RECUERDOS[\s\S]*Asistencia y emergencias[\s\S]*Frases útiles[\s\S]*CONFIGURACIÓN[\s\S]*Viaje sin conexión[\s\S]*Notificaciones[\s\S]*Mi cuenta[\s\S]*Preferencias/); assert.doesNotMatch(t, /Laboratorio|Presupuesto/);
  await p.screenshot({ path: shots + '/mas.png', fullPage: true }); await go(p, '#/mas/preferencias'); await p.selectOption('[data-pref=from]', 'GBP'); await go(p, '#/mas/cambio'); assert.equal(await p.inputValue('#from'), 'GBP'); await go(p, '#/mas/cuenta'); assert.match(await text(p), /family@example\.test/); assert.deepEqual(p.errs, []); await p.context().close();
  const a = await open('admin'); await a.waitForSelector('.count'); await go(a, '#/mas'); assert.match(await text(a), /Laboratorio y administración/); await a.context().close();
});
test('documentos: próximo pasaje, ciudades desplegables, buscador y tipos', async () => {
  const p = await open('budget'); await p.waitForSelector('.count'); await go(p, '#/docs'); assert.match(await p.innerText('.next-t'), /PRÓXIMO PASAJE\s+Vuelo de prueba[\s\S]*09:00[\s\S]*Fede/);
  assert.match(await p.innerText('.city-docs'), /Ciudad Uno/); assert.doesNotMatch(await text(p), /Pasaje solo|Ciudad Tres/); await p.fill('#doc-q', 'AEROLÍNEA fede'); assert.equal(await p.locator('#doc-list .doc').count(), 1); assert.match(await p.innerText('#doc-list'), /Pasaje sin importe/);
  await p.fill('#doc-q', 'zzz'); assert.match(await p.innerText('#doc-list'), /Sin resultados/); await p.fill('#doc-q', ''); await p.click('[data-act=doc-kind][data-v=recibo]'); assert.match(await p.innerText('#doc-list'), /Recibo con importe/); assert.doesNotMatch(await p.innerText('#doc-list'), /Pasaje sin importe/);
  await p.click('[data-act=doc-kind][data-v=""]'); await p.screenshot({ path: shots + '/docs.png' }); assert.deepEqual(p.errs, []); await p.context().close();
});
test('bienvenida: aparece la primera vez, guía según el teléfono y se puede volver a abrir', async () => {
  const android = 'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36', ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
  for (const [userAgent, r] of [[android, /Samsung Internet[\s\S]*Pantalla de inicio/], [ios, /Safari[\s\S]*Agregar a inicio/]]) {
    const p = await open('family', undefined, { primera: true, userAgent }); await p.waitForSelector('.steps'); assert.match(await text(p), r); await p.screenshot({ path: shots + `/bienvenida-${userAgent === ios ? 'ios' : 'samsung'}.png` });
    if (userAgent === android) { await p.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.pidio = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); dispatchEvent(e); }); await p.click('[data-act=install]'); assert.equal(await p.evaluate(() => window.pidio), true); }
    await p.click('[data-act=welcome-done]'); await p.waitForSelector('.count'); await p.reload(); await p.waitForSelector('.count'); await go(p, '#/mas/preferencias'); await p.click('text=Instalar y activar'); await p.waitForSelector('.steps'); assert.deepEqual(p.errs, []); await p.context().close();
  }
});
test('vuelo: estado con fuente, hora de consulta y enlace en vivo', async () => {
  const V = '20000000-0000-4000-8000-000000000001', T = '20000000-0000-4000-8000-000000000002';
  await pool.query(`update events set details = details || '{"en_vivo":{"nombre":"Estado en la aerolínea","enlace":"https://example.test/estado"}}' where id=$1`, [V]);
  const p = await open('family', '2040-03-02T10:00:00Z'); await p.waitForSelector('#main .pad'); await go(p, '#/evento/' + V); assert.match(await p.innerText('.live'), /sitio oficial[\s\S]*Estado en la aerolínea/i);
  await pool.query(`insert into flight_status(event_id,scope,data,source,checked_at) values($1,'family',$2,'Aviationstack','2040-03-02T09:50Z')`, [V, { status: 'scheduled', dep: { scheduled: '2040-03-02T09:00', estimated: '2040-03-02T09:40', delay: 40, terminal: 'A', gate: '12' }, arr: { scheduled: '2040-03-02T18:00' } }]);
  await p.reload(); await p.waitForSelector('.live .st'); const t = await p.innerText('.live'); assert.match(t, /Demorado 40 min[\s\S]*09:40[\s\S]*09:00[\s\S]*estimada[\s\S]*Puerta\s+12[\s\S]*Aviationstack · consultado/); assert.doesNotMatch(t, /desactualizado/);
  await p.locator('.live').scrollIntoViewIfNeeded(); await p.screenshot({ path: shots + '/vuelo.png' }); await go(p, '#/evento/' + T); assert.equal(await p.locator('.live').count(), 0); assert.deepEqual(p.errs, []); await p.context().close();
});
test('laboratorio: clave para ChatGPT, prueba de vuelos e importación con vista previa', async () => {
  const p = await open('admin'); await p.route('**/functions/v1/vuelos', r => r.fulfill({ json: { error: 'Falta la clave del servicio' } })); await p.waitForSelector('.count'); await go(p, '#/mas/admin');
  await p.click('[data-act=test-flights]'); await p.waitForFunction(() => /Falta la clave/.test(document.body.innerText));
  await p.click('[data-act=new-key]'); await p.fill('[name=until]', new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)); await p.click('#sheet .form .btn'); await p.clock.runFor(100); assert.match((await p.innerText('.key')).trim(), /^viaje_[0-9a-f]{64}$/); await p.screenshot({ path: shots + '/clave.png' }); await p.click('#sheet [data-act=close]');
  await pool.query(`update private.content_keys set expires_at='2041-01-01'`); await go(p, '#/mas'); await go(p, '#/mas/admin'); // la app de prueba está en 2040
  await p.click('[data-act=revoke-key]'); await p.click('#sheet [data-v="1"]'); await p.waitForFunction(() => /revocada/.test(document.querySelector('#main').innerText));
  const file = o => ({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ operaciones: o })) }), op = { tabla: 'guides', id: 'imp-1', datos: { kind: 'curiosidad', position: 99, title: 'Importada', body: { texto: 'x' } } };
  const send = async o => { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-act=import]')]); await c.setFiles(file(o)); }, n = async () => (await pool.query(`select count(*)::int n from guides where id='imp-1'`)).rows[0].n;
  await send([op, { tabla: 'members', id: 'x', datos: { role: 'admin' } }]); await p.waitForFunction(() => /Operación 2: Tabla no admitida/.test(document.body.innerText)); assert.equal(await n(), 0);
  await send([op]); await p.waitForSelector('#sheet [data-v="1"]'); assert.match(await p.innerText('#sheet'), /1 altas, 0 ediciones/); assert.equal(await n(), 0); await p.click('#sheet [data-v="1"]'); await p.waitForFunction(() => /Cambios aplicados/.test(document.body.innerText)); assert.equal(await n(), 1);
  await p.screenshot({ path: shots + '/laboratorio.png', fullPage: true }); assert.deepEqual(p.errs, []); await p.context().close();
});
