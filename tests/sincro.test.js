// Control entre el maestro y la app, de punta a punta: Postgres de prueba, un Dropbox simulado y un maestro inventado.
import { test, before, after, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { as, ids, pool } from './support/pg.js'; import { handle } from '../supabase/functions/sincro/manejar.js'; import { leer, rango } from '../supabase/functions/sincro/comparar.js';
const json = (b, status = 200) => Response.json(b, { status }), TREN = '20000000-0000-4000-8000-0000000000a1', TOUR = '20000000-0000-4000-8000-000000000002', FARO = '20000000-0000-4000-8000-0000000000a2', CASA = '10000000-0000-4000-8000-000000000001';
const MAESTRO = `# Viaje de prueba
Última actualización: 01/01/2040.

# Resumen y calendario
| Destino | Estancia (check-in → check-out) | Noches |
| --- | --- | --- |
| Ciudad Uno | 02–05/03 | 3 |
| Ciudad Dos | 05–08/03 | 3 |
| Ciudad Tres (individual) | 08–10/03 | 2 |

# Transportes
## Transportes familiares
| Fecha 2040 | Trayecto | Operador / servicio | Salida → llegada local | Estado |
| --- | --- | --- | --- | --- |
| 05/03 | Ciudad Uno → Ciudad Dos | Rápido ZZ0123 | **18****:20 → 22:****00** | Comprado, **horario modificado** |

# Alojamientos
| Ciudad / fechas | Alojamiento | Estado e importe registrado |
| --- | --- | --- |
| Ciudad Uno 02–05/03 | Casa Prueba | Confirmado: £500, cancelación gratis hasta 20/02 23:59. Check-in 15:00, salida 11:00. |
| Ciudad Tres 08–10/03 | Hotel Solo | Confirmado. Check-in 15:00, salida 11:00. |

# Actividades reservadas
| Fecha | Excursión | Hora | Personas | Punto de encuentro |
| --- | --- | --- | --- | --- |
| 03/03/2040 | [Paseo guiado](https://example.test/x) | 10:30 | 4 | Plaza Central |

El vuelo de prueba sale el 02/03 a las 09:00. **04/03/2040 · Isla del Faro, 13****:00, 4 adultos:** compra confirmada, salida del puerto. Caminata sola, 09/03 a las 10:00.

# Gastos
| Concepto | Pago confirmado / importe | Observaciones |
| --- | --- | --- |
| Tren (4) | €100 | Pagado |
| Pase (1) | CHF 52 | Pagado |

# Pendientes y decisiones
- Ciudad Uno, itinerario aprobado: 04/03 a la mañana Mercado Viejo y murallas, después Museo Naval y cena en el puerto.
- Confirmar equipaje según los prestadores antes del viaje.
`;
let doc = MAESTRO, caida = null, secret, bajadas = 0;
async function net(u, o = {}) {
  u = new URL(u); const p = u.pathname;
  if (u.hostname === 'base') {
    if (caida === 'base') return json({}, 503); const f = p.split('/').pop(), b = JSON.parse(o.body), v = Object.values(b).map(x => x && typeof x === 'object' ? JSON.stringify(x) : x), q = `select public.${f}(${Object.keys(b).map((n, i) => `${n}=>$${i + 1}`)}) v`;
    try {
      if (o.headers.Authorization !== 'Bearer service') return json((await as(o.headers.Authorization, q, v)).rows[0].v);
      const c = await pool.connect(); try { await c.query('begin'); await c.query('set local role service_role'); const r = await c.query(q, v); await c.query('commit'); return json(r.rows[0].v); } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
    } catch (e) { return json({ message: e.message }, 400); }
  }
  if (caida === 'dropbox') throw new TypeError('sin red'); if (p === '/oauth2/token') return caida === 'permiso' ? json({}, 400) : json({ access_token: 'at' });
  if (p === '/2/files/export') { bajadas++; if (caida === 'falta') return json({ error_summary: 'path/not_found/' }, 409); assert.deepEqual(JSON.parse(o.headers['Dropbox-API-Arg']), { path: 'id:prueba', export_format: 'markdown' }); return new Response(doc, { headers: { 'dropbox-api-result': '{"file_metadata":{"rev":"r1"}}' } }); }
  return json({}, 500);
}
const ask = async headers => { const r = await handle(new Request('http://x', { method: 'POST', headers, body: '{}' }), { url: 'http://base', service: 'service', anon: 'anon', fetch: net, espera: 1 }); return { status: r.status, body: await r.json() }; };
const correr = () => ask({ 'x-cron-secret': secret }).then(r => r.body), q = (s, v) => pool.query(s, v).then(r => r.rows), ver = async () => (await q('select private.sincro_ver() v'))[0].v, dif = async () => (await ver()).diferencias, evento = async id => (await q('select * from events where id=$1', [id]))[0];
const pasan = min => q(`update private.sincro_diferencias set detectada = detectada - make_interval(mins => $1) where estado='abierta'`, [min]), cambia = (a, b) => { assert.ok(doc.includes(a), a); doc = doc.replace(a, b); };
const huella = async () => JSON.stringify(await q(`select (select jsonb_agg(to_jsonb(e) order by id) from events e) e, (select jsonb_agg(to_jsonb(e) order by id) from lodgings e) l, (select jsonb_agg(to_jsonb(e) order by id) from expenses e) x, (select count(*) from change_log) c`));
before(async () => {
  secret = (await q('select cron_secret s from private.push_config'))[0].s;
  await q(`insert into events(id,scope,city_id,kind,title,status,day,starts,ends,tz,provider,details,sync_state) values ('${TREN}','family','dos','tren','Ciudad Uno → Ciudad Dos','confirmado','2040-03-05','18:20','22:00','Europe/Madrid','Rápido','{"servicio":"ZZ123"}','conciliado'), ('${FARO}','family','uno','actividad','Isla del Faro','confirmado','2040-03-04','13:00',null,'Europe/London',null,'{}','conciliado')`);
  await q(`insert into guides(id,scope,kind,position,title,body) values ('dia-prueba','family','dia',9,'Mercado Viejo','{"ciudad":"uno","dia":"2040-03-04","resumen":"Murallas, Museo Naval y cena en el puerto."}')`);
  await q(`update expenses set concept='Casa Prueba' where concept='Casa'`); await q(`update change_log set reconciled_at = now() where reconciled_at is null`); await q(`update private.respaldo_config set app_key='k', refresh_token='rt'`);
});
// Cada caso arranca de cero, con los dos lados iguales y la referencia tomada.
beforeEach(async () => {
  doc = MAESTRO; caida = null; await q(`update events set starts='18:20', ends='22:00', status='confirmado', day='2040-03-05', previous=null, sync_state='conciliado' where id='${TREN}'`); await q(`update events set starts='10:30', sync_state='conciliado' where id='${TOUR}'`); await q(`update events set starts='13:00', sync_state='conciliado' where id='${FARO}'`); await q(`update lodgings set checkin_time='15:00', sync_state='conciliado' where id='${CASA}'`);
  await q('update change_log set reconciled_at = now() where reconciled_at is null'); await q('truncate private.sincro_diferencias, private.sincro_historial'); await q(`update private.sincro_config set file_id='id:prueba', auto=true, base=null, error=null, error_desde=null, ocupado_hasta=null, avisado_en=null, ultimo_ok=null`);
  const r = await correr(); assert.deepEqual(r, { ok: true, abiertas: 0, nuevas: 0, resueltas: 0, aplicadas: 0, conciliadas: 0 }, JSON.stringify([r, await dif()]));
});
after(() => pool.end());

test('lee las tablas aunque las negritas partan los horarios, y las fechas en rango', () => {
  const m = leer(MAESTRO); assert.equal(m.transportes[0].horario, '18:20 → 22:00'); assert.equal(m.transportes[0].alcance, 'family'); assert.equal(m.actividades[0].titulo, 'Paseo guiado');
  assert.deepEqual(rango('31/03–03/04', '2040'), ['2040-03-31', '2040-04-03']); assert.deepEqual(rango('05–08/03', '2040'), ['2040-03-05', '2040-03-08']);
});
test('1. cambio de horario en el maestro: se detecta, espera una segunda lectura y recién ahí se carga', async () => {
  cambia('**18****:20 → 22:****00**', '18:35 → 22:10'); assert.equal((await correr()).nuevas, 2); let l = await dif(); assert.deepEqual(l.map(d => [d.origen, d.campo, d.maestro, d.app, d.firme]).sort(), [['maestro', 'ends', '22:10', '22:00', true], ['maestro', 'starts', '18:35', '18:20', true]]);
  assert.equal((await correr()).aplicadas, 0); assert.equal((await evento(TREN)).starts, '18:20'); await pasan(30); const v = (await evento(TREN)).version, r = await correr(); assert.equal(r.aplicadas, 1); assert.equal(r.abiertas, 0);
  const e = await evento(TREN); assert.deepEqual([e.starts, e.ends, e.version, e.sync_state, e.status, e.previous.starts], ['18:35', '22:10', v + 1, 'conciliado', 'confirmado', '18:20']); const [c] = await q(`select via, reconciled_at from change_log where row_id='${TREN}' order by id desc limit 1`); assert.equal(c.via, 'Sincronización automática'); assert.ok(c.reconciled_at);
  assert.equal((await correr()).abiertas, 0); // y no la vuelve a encontrar
});
test('1b. un dato que no es horario, o que está en prosa, se señala pero no se toca', async () => {
  const a = await huella(); cambia('Isla del Faro, 13****:00', 'Isla del Faro, 14****:00'); cambia('| Comprado, **horario', '| Cancelado, **horario'); cambia('£500', '£550'); cambia('Check-in 15:00, salida 11:00. |\n| Ciudad Tres', 'Check-in 16:00, salida 11:00. |\n| Ciudad Tres'); await correr(); await pasan(60); await correr();
  const l = await dif(); assert.equal(await huella(), a); for (const [campo, maestro] of [['status', 'cancelado'], ['amount', 'GBP 550.00'], ['checkin_time', '16:00']]) assert.ok(l.some(d => d.campo === campo && d.maestro === maestro && d.firme && d.origen === 'maestro'), campo + JSON.stringify(l, ['campo', 'maestro', 'app', 'titulo', 'origen'])); assert.ok(l.some(d => d.row_id === FARO && /14:00/.test(d.maestro) && d.firme));
});
test('2. cambio de itinerario en el maestro: queda para revisar hasta que la app lo tenga', async () => {
  cambia('después Museo Naval', 'después Jardín Botánico'); assert.equal((await correr()).nuevas, 1); const [d] = await dif(); assert.equal(d.origen, 'maestro'); assert.equal(d.firme, false); assert.match(d.titulo, /Itinerario de Ciudad Uno/); assert.match(d.maestro, /Botánico/); assert.match(d.antes, /Museo Naval/);
  await q(`update guides set body = body || '{"resumen":"Murallas, Jardín Botánico y cena en el puerto."}' where id='dia-prueba'`); const r = await correr(); assert.equal(r.resueltas, 1); assert.equal(r.abiertas, 0); await q(`update guides set body = body || '{"resumen":"Murallas, Museo Naval y cena en el puerto."}' where id='dia-prueba'`);
});
test('2b. actividad comprada que falta en la app, y fila que desaparece del maestro', async () => {
  const a = await huella(); cambia('- Confirmar equipaje', '- Torre Alta: comprado para el 06/03/2040 14:30, cuatro adultos, €60.\n- Confirmar equipaje'); cambia('| 03/03/2040 | [Paseo guiado](https://example.test/x) | 10:30 | 4 | Plaza Central |\n', ''); await correr(); await pasan(60); await correr(); const l = await dif();
  assert.ok(l.some(d => /Torre Alta/.test(d.titulo) && d.firme && d.origen === 'maestro')); assert.ok(l.some(d => d.row_id === TOUR && d.tipo === 'falta en el maestro')); assert.equal(await huella(), a); // ni la crea ni cancela nada
});
test('3. cambio desde la app: se detecta y se concilia solo cuando el maestro dice lo mismo', async () => {
  await as(ids.admin, `update events set starts='11:15' where id='${TOUR}'`, [], { keep: true }); assert.equal((await evento(TOUR)).sync_state, 'pendiente'); await correr(); await pasan(60); await correr(); const [d, ...z] = await dif(); assert.deepEqual([z.length, d.origen, d.maestro, d.app, d.antes], [0, 'app', '10:30', '11:15', '10:30']); assert.equal((await evento(TOUR)).starts, '11:15');
  cambia('| 10:30 | 4', '| 11:15 | 4'); const r = await correr(); assert.equal(r.conciliadas, 1); assert.equal(r.abiertas, 0); assert.equal((await evento(TOUR)).sync_state, 'conciliado');
});
test('3b. un cambio en la app que el maestro no puede confirmar queda a la vista', async () => {
  await as(ids.admin, `update events set place='Otra plaza' where id='${TOUR}'`, [], { keep: true }); await correr(); const [d] = await dif(); assert.equal(d.tipo, 'cambio desde la app'); assert.match(d.app, /Otra plaza/);
});
test('4. solo redacción: no genera diferencias y queda en el historial', async () => {
  const a = await huella(); cambia('Confirmar equipaje según los prestadores antes del viaje.', 'Confirmar el equipaje con cada uno de los prestadores, antes del viaje.'); cambia('Última actualización: 01/01/2040', 'Última actualización: 09/01/2040'); cambia('compra confirmada, salida del puerto', '**compra confirmada**, salida desde el puerto');
  const r = await correr(); assert.deepEqual([r.abiertas, r.nuevas], [0, 0], JSON.stringify(await dif())); assert.equal(await huella(), a); assert.match((await q(`select texto from private.sincro_historial where tipo='texto'`))[0].texto, /de redacción/);
});
test('5. cambio simultáneo en los dos lados: conflicto, sin tocar nada', async () => {
  cambia('**18****:20 → 22:****00**', '18:35 → 22:00'); await q(`update events set starts='18:50', version=version+1 where id='${TREN}'`); await correr(); await pasan(60); await correr(); const [d] = await dif(); assert.deepEqual([d.origen, d.maestro, d.app, d.antes], ['conflicto', '18:35', '18:50', '18:20']); assert.equal((await evento(TREN)).starts, '18:50');
});
test('5b. si la app cambia entre la lectura y la escritura, no la pisa', async () => {
  cambia('**18****:20 → 22:****00**', '18:35 → 22:00'); await correr(); const [d] = await q(`select * from private.sincro_diferencias where estado='abierta'`), { base } = (await q('select base from private.sincro_config'))[0]; await pasan(60); await q(`update events set place='Andén 9', version=version+1 where id='${TREN}'`);
  const [{ v }] = await q('select public.sincro_cerrar($1) v', [JSON.stringify({ difs: [d], conciliar: [], base, resumen: {} })]); assert.equal(v.aplicadas, 0); assert.equal((await evento(TREN)).starts, '18:20'); assert.match((await dif())[0].detalle, /No se pudo aplicar sola/);
});
test('6 y 8. sin Dropbox o sin base: no da nada por verificado, conserva lo abierto y se recupera', async () => {
  cambia('£500', '£550'); await correr(); const antes = await ver(); assert.equal(antes.diferencias.length, 1);
  for (const [c, m] of [['dropbox', /no respondió/], ['permiso', /volver a conectarlo/], ['falta', /No encuentro/]]) { caida = c; assert.match((await correr()).error, m); const v = await ver(); assert.match(v.error, m); assert.equal(v.ultima_comprobacion, antes.ultima_comprobacion); assert.equal(v.diferencias.length, 1); assert.ok(v.error_desde); }
  caida = 'base'; assert.match((await correr()).error, /base no respondió/); caida = null; doc = '# Vacío\n'; assert.match((await correr()).error, /No reconozco/); assert.equal((await dif()).length, 1);
  doc = MAESTRO; const r = await correr(); assert.equal(r.resueltas, 1); assert.equal(r.abiertas, 0); const v = await ver(); assert.equal(v.error, null); assert.ok(v.ultima_comprobacion > antes.ultima_comprobacion); assert.ok((await q(`select 1 from private.sincro_historial where tipo='recuperado'`)).length);
});
test('7. repetir no duplica nada, y de a una por vez', async () => {
  cambia('£500', '£550'); cambia('después Museo Naval', 'después Jardín Botánico'); await correr(); const n = await q('select count(*)::int d, (select count(*)::int from private.sincro_historial) h from private.sincro_diferencias'), a = await huella(), b = (await q('select base from private.sincro_config'))[0]; const k = bajadas; for (let i = 0; i < 4; i++) assert.equal((await correr()).nuevas, 0); assert.equal(bajadas, k + 4);
  assert.deepEqual(await q('select count(*)::int d, (select count(*)::int from private.sincro_historial) h from private.sincro_diferencias'), n); assert.equal(await huella(), a); assert.deepEqual((await q('select base from private.sincro_config'))[0], b);
  await q(`update private.sincro_config set ocupado_hasta = now() + interval '1 minute'`); assert.deepEqual(await correr(), { ocupado: true });
});
test('9. permisos: solo quien administra', async () => {
  for (const u of [ids.family, ids.budget, ids.later, null]) for (const f of ['public.sincro_estado()', 'public.sincro_abrir()', `public.sincro_cerrar('{}')`, 'private.sincro_ver()', `private.sincro_descartar(1,'porque sí')`, 'public.sincro_clave()']) await assert.rejects(as(u, `select ${f}`), { code: '42501' }, f);
  for (const f of ['public.sincro_abrir()', 'public.sincro_clave()', 'private.sincro_ver()']) await assert.rejects(as(ids.admin, `select ${f}`), { code: '42501' }); for (const t of ['config', 'diferencias', 'historial']) await assert.rejects(as(ids.admin, `select * from private.sincro_${t}`), { code: '42501' });
  for (const h of [{ authorization: ids.family }, { authorization: ids.budget }, { 'x-cron-secret': 'malo' }, {}]) assert.equal((await ask(h)).status, 403); assert.equal((await ask({ authorization: ids.admin })).body.ok, true);
  const v = (await as(ids.admin, 'select sincro_estado() v')).rows[0].v; assert.equal(v.conectado, true); assert.ok(v.historial.length); assert.doesNotMatch(JSON.stringify(v), /"rt"|id:prueba|frases":\[/);
});
test('descartar con motivo: no vuelve, salvo que el maestro cambie otra vez', async () => {
  cambia('£500', '£550'); cambia('después Museo Naval', 'después Jardín Botánico'); await correr(); await assert.rejects(q(`select private.sincro_descartar(${(await dif())[0].id}, '')`), /motivo/); for (const d of await dif()) await q('select private.sincro_descartar($1,$2)', [d.id, 'No corresponde cargarlo']);
  assert.equal((await correr()).abiertas, 0); assert.equal((await correr()).nuevas, 0); cambia('£550', '£575'); assert.equal((await correr()).nuevas, 1); cambia('Jardín Botánico', 'Palacio Real'); assert.equal((await correr()).nuevas, 1);
});
test('la prosa no inventa contradicciones: fechas de compra, planes largos, precios de referencia y criterios', async () => {
  const antes = await huella(); cambia('- Confirmar equipaje', `- Decisión del 26/12/2039 a las 18:45: Isla del Faro queda como está. Criterio de la app para Ciudad Uno: las actividades elegidas figuran en Itinerario, aunque no estén reservadas, registrado el 27/12/2039.
- Ciudad Uno, base acordada: 02/03 llegada y casco viejo; 04/03 desayuno 09:15, Isla del Faro 13:00, puerto 17:40 y cena 21:30; 04/03 paseo cancelado 10:15, almuerzo, Isla del Faro y cena; 05/03 salida 18:20.
- Isla del Faro: encuentro 12:45 en el muelle, cancelación hasta 03/03 13:00, cierra 19:00. Otro tour a la isla, descartado por precio, USD 99,50. Isla del Faro, €80 de referencia para cuatro, Amex.
- Confirmar equipaje`);
  await correr(); const l = await dif(); assert.deepEqual(l.filter(d => d.firme), []); assert.ok(l.length <= 2, JSON.stringify(l.map(d => [d.titulo, d.maestro, d.detalle]))); assert.equal(await huella(), antes);
});
test('la prosa que sí contradice: otra hora, otro día o cancelada, y dice el tramo justo', async () => {
  for (const [frase, campo, re] of [['Isla del Faro pasa a las 15:20; el resto sigue igual.', 'hora de inicio', /15:20/], ['Isla del Faro: compra confirmada para el 03/03/2040.', 'fecha', /03\/03/], ['Isla del Faro: cancelada, no vamos.', 'estado', /cancelada/]]) {
    doc = MAESTRO + '\n' + frase + '\n'; await correr(); const l = (await dif()).filter(d => d.firme); assert.equal(l.length, 1, frase + JSON.stringify(l)); assert.equal(l[0].row_id, FARO); assert.equal(l[0].titulo, 'Isla del Faro'); assert.equal(l[0].campo, campo); assert.match(l[0].maestro, re); assert.doesNotMatch(l[0].maestro, /sigue igual/); doc = MAESTRO; await correr(); assert.equal((await dif()).length, 0);
  }
});
test('un plazo de cancelación que cambia no se pierde, aunque caiga antes del viaje', async () => {
  cambia('hasta 20/02 23:59', 'hasta 12/02 23:59'); await correr(); const [d, ...z] = await dif(); assert.equal(z.length, 0); assert.equal(d.row_id, CASA); assert.match(d.detalle, /2040-02-12/); assert.equal(d.firme, false);
});
test('avisos: solo si hay algo que decidir o si dejó de funcionar, con el mismo número que la pantalla', async () => {
  const n = async () => (await q(`select title, scope from reminders where title ~ '^(Para decidir|No se puede comparar)' order by created_at`)), hora = +new Date().toLocaleString('en', { timeZone: 'America/Argentina/Buenos_Aires', hour: 'numeric', hourCycle: 'h23' }), dia = hora >= 9 && hora <= 21 ? 1 : 0, control = () => q('select private.sincro_control()'), limpia = () => q(`delete from reminders where title ~ '^(Para decidir|No se puede comparar)'`), tuyas = async () => (await dif()).filter(d => d.para_vos).length;
  await limpia(); await control(); cambia('después Museo Naval', 'después Jardín Botánico'); await as(ids.admin, `update events set place='Otra plaza' where id='${TOUR}'`, [], { keep: true }); await correr(); await pasan(72 * 60); await control(); assert.deepEqual([(await n()).length, await tuyas()], [0, 0]); // redacción y lo que falta anotar en el maestro: nunca
  cambia('£500', '£550'); await correr(); await pasan(5 * 60); await control(); assert.deepEqual([(await n()).length, await tuyas()], [0, 0]); // hay tiempo para que se cargue
  cambia('**18****:20 → 22:****00**', '18:35 → 22:00'); await q(`update events set starts='18:50', version=version+1 where id='${TREN}'`); await correr(); await pasan(200); await control(); assert.equal(await tuyas(), 1); let l = await n(); assert.equal(l.length, dia); if (dia) assert.match(l[0].title, /^Para decidir: Ciudad Uno → Ciudad Dos: hora de inicio$/);
  await q(`update private.sincro_config set avisado_en = avisado_en - interval '21 hours'`); await q(`update private.sincro_diferencias set detectada = detectada - interval '21 hours'`); await control(); assert.equal((await n()).length, dia); // no insiste con lo mismo
  await pasan(48 * 60); await q('update private.sincro_config set avisado_en = null'); await control(); assert.equal(await tuyas(), 2); l = await n(); assert.equal(l.length, dia * 2); if (dia) assert.equal(l[1].title, 'Para decidir: 2 datos del viaje');
  await q(`update private.sincro_config set avisado_en = null, ultimo_ok = now() - interval '25 hours'`); await control(); l = await n(); assert.equal(l.length, dia * 3); assert.ok(l.every(x => x.scope === 'solo')); await limpia(); await q(`update events set place=null where id='${TOUR}'`);
});
