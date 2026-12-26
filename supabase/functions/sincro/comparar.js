// Compara el contenido del documento maestro con el de la app. No usa fechas de modificación ni toca nada: recibe los dos y devuelve
// las diferencias. Tres controles que se complementan:
//  1. Tablas del maestro (calendario, transportes, alojamientos, actividades, gastos) contra las filas de la app, campo por campo.
//  2. Actividades de la app contra lo que el maestro dice en prosa.
//  3. Frases nuevas, cambiadas o quitadas del maestro desde la última vez: si traen un dato, ese dato tiene que estar en la app.
// "firme": un dato concreto no coincide. Si no es firme, es algo para mirar, y no genera avisos.
// La prosa solo da algo firme cuando un mismo tramo nombra entero a un registro y lo contradice, o cuenta una compra que la app no tiene.
export const plano = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function huella(s) { // cyrb53
  let a = 0xdeadbeef, b = 0x41c6ce57; for (const c of String(s)) { const k = c.codePointAt(0); a = Math.imul(a ^ k, 2654435761); b = Math.imul(b ^ k, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const limpio = s => s.replace(/\\([^\w\s])/g, '$1').replace(/!?\[([^\]]*)\]\([^)\s]*(?:\s"[^"]*")?\)/g, '$1').replace(/\*\*|__|~~|`/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/https?:\/\/\S+/g, '').replace(/[\u00a0\s]+/g, ' ').trim();
// Los nombres de ciudades en otro idioma llegan de la base (private.sincro_config.alias): acá no va nada del viaje.
const GENERICO = { flughafen: 'aeropuerto', airport: 'aeropuerto', castle: 'castillo', church: 'iglesia', museum: 'museo' }; let ALIAS = GENERICO;
const COMUN = new Set('the and del las los por para con sin una uno free tour visita paseo castillo museo vuelo tren hotel hostel apartments apartment club vivo entradas entrada pasajes pasaje lugares personas adultos dia pass experience experiencia studio street estacion station aeropuerto airport civitatis actividad equipaje guardado dejar retirar desde hasta pagar comprar reservar'.split(' '));
const palabras = s => [...new Set((plano(s).match(/[a-z0-9]{3,}/g) ?? []).map(w => ALIAS[w] ?? w))];
const horas = s => [...String(s ?? '').matchAll(/(?<![\d:,.])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g)].map(m => m[1].padStart(2, '0') + ':' + m[2]);
const dos = n => String(n).padStart(2, '0');
const fechas = (s, y) => [...String(s ?? '').matchAll(/(?<![\d/,.£€])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/g)].filter(m => +m[1] <= 31 && +m[2] <= 12 && +m[1] && +m[2]).map(m => `${m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : y}-${dos(m[2])}-${dos(m[1])}`);
const MONEDA = { '£': 'GBP', '€': 'EUR', 'US$': 'USD', U$S: 'USD', $: 'USD' };
const importes = s => [...String(s ?? '').matchAll(/(£|€|US\$|U\$S|\$|USD|EUR|GBP|CHF)\s?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d)/g)]
  .map(m => (MONEDA[m[1]] ?? m[1]) + ' ' + (+(/^\d{1,3}(\.\d{3})+/.test(m[2]) ? m[2].replace(/\./g, '').replace(',', '.') : m[2].replace(',', '.'))).toFixed(2));
/** "02–07/03", "31/03–03/04" o "03/04" → [desde, hasta]. */
export function rango(s, y) {
  const m = /(\d{1,2})(?:\/(\d{1,2}))?(?:\/\d{4})?\s*[–—-]\s*(\d{1,2})\/(\d{1,2})/.exec(s); if (m) return [`${y}-${dos(m[2] ?? m[4])}-${dos(m[1])}`, `${y}-${dos(m[4])}-${dos(m[3])}`];
  const f = fechas(s, y)[0]; return f ? [f, null] : [null, null];
}
const ESTADO = [['cancelado', /\b(cancelad[oa]s?|anulad[oa]s?)\b/], ['confirmado', /\b(comprad[oa]s?|confirmad[oa]s?|reservad[oa]s?|pagad[oa]s?)\b/], ['pendiente', /\b(pendientes?|sin comprar|no compradas?|no reservad[oa]s?)\b/], ['descartado', /\b(descartad[oa]s?|suspendid[oa]s?)\b/]];
const estados = s => { const t = plano(s).replace(/\bno (comprad|confirmad|reservad|pagad)[oa]s?\b/g, 'pendiente'); return ESTADO.filter(([, r]) => r.test(t)).map(e => e[0]); };
const MOMENTO = /\b(manana|mediodia|tarde|atardecer|noche|temprano|primero|antes|despues|no|sin|ya|cambi\w*|reemplaz\w*|elimin\w*|agreg\w*|suma\w*)\b/g;
const TENTATIVO = /orientativ|tentativ|aprox|alternativ|opcional|referencia|propuesta|posible|sujeto|cotizaci|estimad|evaluar|candidat/;
// Mayúsculas que no abren la frase: nombres de lugares y prestadores.
const nombres = s => [...new Set([...s.matchAll(/(?<=[\p{L}\d,;:)»”]\s(?:[«“(])?)\p{Lu}[\p{L}'’]{2,}/gu)].map(m => plano(m[0]).replace(/['’]s?$/, '')).map(w => ALIAS[w] ?? w))].filter(w => !COMUN.has(w) && !SIGLAS.has(w));

// Siglas, monedas y medios de pago que también van en mayúsculas, y frases sobre cómo se trabaja: no son lugares ni planes.
const SIGLAS = new Set('usd eur gbp chf amex american express visa mastercard maestro paypal pdf pwa chatgpt claude supabase dropbox google maps whatsapp email web bank holiday get your guide getyourguide booking airbnb tripadvisor'.split(' '));
const GESTION = /\b(criterio|app|aplicacion|supabase|chatgpt|claude|dropbox|sincroniz\w*|notificaci\w*|fuentes?|captura|cargar|cargad[oa]s?|registrad[oa]s?|documento maestro|conciliar|revalidar|consultad[oa])\b/;
// Horas que no son la de la actividad: cierres, límites, encuentros.
const AJENA = /(hasta|antes de|cierr\w*|cierre|abre\w*|apertura|desde|llegar|llegada|estar|encuentro|ingreso|puertas|cancel\w*|reembolso|cocina|pedidos?|salida|salir)\D{0,25}$/;

/** Separa el documento en tablas y frases. */
export function leer(md) {
  const tablas = [], frases = []; let sec = '', sub = '', t = null, cod = false;
  const frase = (texto, contexto = '', datos) => {
    const antes = []; for (const p of texto.split(/(?<=[.!?;])(?<!\b(?:aprox|etc|vs|St|N|n|pág|Sr|Sra)\.)\s+(?=[\p{L}\d«“(£€])/u)) {
      const x = p.trim(); if (!/[\p{L}\d]/u.test(x)) continue; frases.push({ sec, sub, parrafo: texto.slice(0, 60), texto: x, contexto: contexto || antes.slice(-2).join(' ') || sub, fila: !!contexto, datos, viva: !/^(historial|protocolo)/.test(plano(sec)) }); antes.push(x);
    }
  };
  for (const cruda of String(md).replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(cruda)) { cod = !cod; continue; }
    const l = cruda.trim(); if (!l) { continue; }
    if (/^\|/.test(l) && !cod) {
      const c = l.replace(/^\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/).map(limpio); if (c.every(x => /^:?-*:?$/.test(x))) continue;
      if (!t) tablas.push(t = { sec, sub, cab: c.map(plano), filas: [] }); else t.filas.push(c); continue;
    }
    t = null; const h = /^(#{1,6})\s+(.*)/.exec(l); if (h) { const x = limpio(h[2]); if (h[1].length === 1) { sec = x; sub = ''; } else sub = x; continue; }
    const x = limpio(l.replace(/^(?:[-*+]|\d+\.)\s+(?:\[[ x]\]\s*)?|^>\s*/, '')); if (/^ultima actualizacion/.test(plano(x)) || !x) continue;
    frase(x);
  }
  // El historial y las reglas de trabajo cuentan lo que pasó: no describen el viaje vigente. De ahí solo se miran las frases nuevas.
  const viva = s => !/^(historial|protocolo)/.test(plano(s));
  const col = (t, ...r) => t.cab.findIndex(c => r.some(x => x.test(c))), out = { calendario: [], transportes: [], alojamientos: [], actividades: [], gastos: [] };
  for (const t of tablas.filter(t => viva(t.sec))) {
    const alcance = /individual/.test(plano(t.sub)) ? 'solo' : /familiar/.test(plano(t.sub)) ? 'family' : null;
    const tipo = col(t, /^trayecto/) >= 0 && col(t, /llegada/) >= 0 ? 'transportes' : col(t, /^alojamiento/) >= 0 ? 'alojamientos' : col(t, /^(excursion|actividad)/) >= 0 && col(t, /^hora/) >= 0 ? 'actividades' : col(t, /^concepto/) >= 0 ? 'gastos' : col(t, /^destino/) >= 0 && col(t, /^estancia/) >= 0 ? 'calendario' : null;
    for (const f of t.filas) {
      const v = (...r) => f[col(t, ...r)] ?? '';
      if (tipo === 'calendario') out.calendario.push({ nombre: v(/^destino/), fecha: v(/^estancia/), texto: f.join(' | ') });
      if (tipo === 'transportes') { out.transportes.push({ alcance, fecha: v(/^fecha/), trayecto: v(/^trayecto/), servicio: v(/^operador|servicio/), horario: v(/llegada/), estado: v(/^estado/), texto: f.join(' | ') }); }
      if (tipo === 'alojamientos') out.alojamientos.push({ ciudad: v(/^ciudad/), nombre: v(/^alojamiento/), detalle: v(/^estado/), texto: f.join(' | ') });
      if (tipo === 'actividades') out.actividades.push({ fecha: v(/^fecha/), titulo: v(/^(excursion|actividad)/), hora: v(/^hora/), texto: f.join(' | ') });
      if (tipo === 'gastos') out.gastos.push({ concepto: v(/^concepto/), pago: v(/^pago/), texto: f.join(' | ') });
      sec = t.sec; sub = t.sub; const ctx = f.slice(0, tipo === 'transportes' || tipo === 'actividades' ? 2 : tipo === 'gastos' ? 1 : 2).join(' · ');
      // Lo que ya se compara campo por campo no se repite como frase.
      const resto = f.filter((_, i) => tipo === 'transportes' ? i >= 2 && i !== col(t, /llegada/) : tipo === 'actividades' ? i >= 2 && i !== col(t, /^hora/) : tipo === 'calendario' ? false : tipo === 'gastos' ? i >= 1 : tipo ? i >= 2 : i >= 1);
      for (const x of resto) frase(x, ctx, tipo);
    }
  }
  return { ...out, frases };
}
const lados = s => String(s).split(/→|->/).map(palabras);
const comparte = (a = [], b = []) => a.some(x => b.includes(x));
const codigos = s => (String(s).toUpperCase().match(/\b(?=[A-Z0-9]{2}\s?\d{3,4}\b)[A-Z][A-Z0-9]\s?\d{3,4}\b|\b\d[A-Z]\s?\d{3,4}\b/g) ?? []).map(x => x.replace(/\s/g, '').replace(/^(..)0+/, '$1'));
/** Empareja de mayor a menor puntaje, uno con uno. */
function pares(a, b, puntos, minimo) {
  const l = []; a.forEach((x, i) => b.forEach((y, j) => { const p = puntos(x, y); if (p >= minimo) l.push([p, i, j]); })); l.sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  const ia = new Map(), ib = new Set(); for (const [, i, j] of l) if (!ia.has(i) && !ib.has(j)) { ia.set(i, j); ib.add(j); }
  return a.map((x, i) => [x, ia.has(i) ? b[ia.get(i)] : null]);
}
const NOMBRE = { day: 'fecha', starts: 'hora de inicio', ends: 'hora de fin', status: 'estado', arrives: 'llegada', departs: 'salida', checkin_date: 'fecha de entrada', checkout_date: 'fecha de salida', checkin_time: 'hora de entrada', checkout_time: 'hora de salida', amount: 'importe', combinacion: 'horarios de la combinación' };

/**
 * app: { cities, events, lodgings, expenses, tasks, guides, documents, places, pendientes }  base: { frases: [[clave, texto, contexto]], valores } | null
 * Devuelve { difs, base, conciliar, resumen }. Lanza Error si el documento no se puede interpretar.
 */
export function comparar(md, app, base, descartadas = []) {
  ALIAS = { ...GENERICO, ...app.alias };
  const m = leer(md), y = (app.cities[0]?.arrives ?? '').slice(0, 4), difs = [], valores = { ...(base?.valores ?? {}) }, vistos = new Set(), nuevo = !base, fuera = new Set(descartadas);
  const falta = ['calendario', 'transportes', 'alojamientos'].filter(k => !m[k].length); if (falta.length) throw new Error(`No reconozco en el maestro la tabla de ${falta.join(' ni la de ')}. No comparé nada para no dar por bueno lo que no pude leer.`);
  const agrega = d => { const x = { firme: true, auto: false, maestro: null, app: null, campo: null, ...d }; x.huella = huella(JSON.stringify([x.maestro, x.app])); if (!difs.some(e => e.clave === x.clave)) difs.push(x); };
  const quien = (tbl, r) => tbl === 'cities' ? r.name : r.title ?? r.name ?? r.concept;
  /** Compara un campo y decide de qué lado cambió, contra el último valor en que coincidían. */
  const campo = (tbl, r, c, vm, va, extra = {}) => {
    const k = `${tbl}:${r.id}:${c}`, igual = extra.igual ?? (vm ?? '') === (va ?? ''); vistos.add(`${tbl}:${r.id}`); if (igual) { valores[k] = va ?? ''; return true; }
    const b = valores[k], origen = b === undefined ? 'revisar' : b === (va ?? '') ? 'maestro' : b === (vm ?? '') ? 'app' : 'conflicto';
    agrega({ clave: k, tipo: 'dato', origen, tbl, row_id: r.id, campo: c, titulo: `${quien(tbl, r)}: ${NOMBRE[c] ?? c}`, maestro: vm ?? null, app: va ?? null, version: r.version ?? null, antes: b ?? null, ...extra.mas }); return false;
  };
  const estadoOk = (em, ea) => em === 'confirmado' ? ea === 'confirmado' : em === 'cancelado' ? ea === 'cancelado' : !['confirmado', 'cancelado'].includes(ea);
  const faltaApp = (k, titulo, texto, firme = true) => agrega({ clave: `falta-app:${k}`, tipo: 'falta en la app', origen: 'maestro', titulo, maestro: texto.slice(0, 400), firme });
  const faltaMaestro = (tbl, r, firme = true) => agrega({ clave: `falta-maestro:${tbl}:${r.id}`, tipo: 'falta en el maestro', origen: 'app', tbl, row_id: r.id, titulo: quien(tbl, r), app: [r.day ?? r.checkin_date, r.starts, r.amount && `${r.currency} ${r.amount}`, r.status].filter(Boolean).join(' · '), firme });

  // 1a. Calendario
  const vivos = l => l.filter(r => r.status !== 'cancelado');
  for (const [f, c] of pares(m.calendario, app.cities, (f, c) => (comparte(palabras(f.nombre.replace(/\(.*?\)/, '')), palabras(c.name)) ? 5 : 0) + (/individual/.test(plano(f.nombre)) ? (c.scope === 'solo' ? 2 : -9) : /famil/.test(plano(f.nombre)) ? (c.scope === 'family' ? 2 : -9) : 0), 5)) {
    if (!c) { faltaApp('ciudad:' + plano(f.nombre), f.nombre, f.texto); continue; } const [a, b] = rango(f.fecha, y); campo('cities', c, 'arrives', a, c.arrives); campo('cities', c, 'departs', b, c.departs);
  }
  for (const c of app.cities) if (!vistos.has('cities:' + c.id)) faltaMaestro('cities', c);
  // 1b. Transportes
  const viajes = app.events.filter(e => ['vuelo', 'tren', 'traslado', 'bus', 'barco'].includes(e.kind) && /→/.test(e.title)), simples = [], juntos = new Set();
  for (const f of m.transportes) {
    f.dia = rango(f.fecha, y)[0]; const h = horas(f.horario); f.h = h;
    if (h.length <= 2) { simples.push(f); continue; }
    // Una compra con varios tramos: cada horario tiene que estar en alguno de los tramos de ese día.
    const l = viajes.filter(e => e.day === f.dia && (!f.alcance || e.scope === f.alcance)), hay = new Set(l.flatMap(e => [e.starts, e.ends])), k = 'fila:' + plano(f.trayecto); for (const e of l) { juntos.add(e.id); vistos.add('events:' + e.id); }
    const va = l.map(e => `${e.starts ?? '?'}→${e.ends ?? '?'}`).join('; ');
    if (!l.length) faltaApp(k, f.trayecto, f.texto); else if (h.some(x => !hay.has(x))) agrega({ clave: `events:${l[0].id}:combinacion`, tipo: 'dato', origen: valores[k] === undefined ? 'revisar' : valores[k] === va ? 'maestro' : 'app', tbl: 'events', row_id: l[0].id, campo: 'combinacion', titulo: `${f.trayecto}: ${NOMBRE.combinacion}`, maestro: f.horario, app: va }); else valores[k] = va;
  }
  const libres = viajes.filter(e => !juntos.has(e.id));
  for (const [f, e] of pares(simples, libres, (f, e) => {
    if (f.alcance && f.alcance !== e.scope) return 0; const a = lados(f.trayecto), b = lados(e.title), mismo = comparte(codigos(f.servicio), codigos(JSON.stringify(e.details ?? {})));
    const puntas = (comparte(a[0], b[0]) ? 3 : 0) + (comparte(a.at(-1), b.at(-1)) ? 3 : 0); return puntas < 6 && !mismo ? 0 : puntas + (mismo ? 5 : 0) + (e.day === f.dia ? 3 : 0) + (e.starts === f.h[0] ? 1 : 0) + (e.status === 'cancelado' ? -1 : 0);
  }, 5)) {
    if (!e) { if (!estados(f.estado).includes('cancelado')) faltaApp('transporte:' + plano(f.trayecto) + (f.dia ?? ''), f.trayecto, f.texto); continue; }
    const dia = campo('events', e, 'day', f.dia, e.day), em = estados(f.estado)[0], est = !em || campo('events', e, 'status', em, e.status, { igual: estadoOk(em, e.status) });
    const auto = dia && est && e.sync_state === 'conciliado';
    for (const [c, v] of [['starts', f.h[0]], ['ends', f.h[1]]]) campo('events', e, c, v ?? null, e[c], { mas: { auto: auto && !!v && !!e[c] } });
  }
  for (const e of vivos(viajes)) if (!vistos.has('events:' + e.id)) faltaMaestro('events', e);
  // 1c. Actividades en tabla
  const otras = app.events.filter(e => !viajes.includes(e));
  for (const [f, e] of pares(m.actividades, otras, (f, e) => {
    const a = palabras(f.titulo).filter(w => w !== 'free' && w !== 'gratuito'), b = palabras(e.title), n = a.filter(w => b.includes(w)).length; return n && a.some(w => b.includes(w) && w !== 'tour') ? n / Math.max(a.length, 1) * 5 + (rango(f.fecha, y)[0] === e.day ? 3 : 0) + (horas(f.hora)[0] === e.starts ? 1 : 0) : 0;
  }, 4)) {
    const d = fechas(f.fecha, y)[0]; if (!e) { faltaApp('actividad:' + plano(f.titulo), f.titulo, f.texto); continue; }
    const dia = campo('events', e, 'day', d, e.day), em = estados(f.titulo + ' ' + f.hora)[0], est = !em || campo('events', e, 'status', em, e.status, { igual: estadoOk(em, e.status) }); if (!em && e.status === 'cancelado') campo('events', e, 'status', 'vigente', 'cancelado');
    campo('events', e, 'starts', horas(f.hora)[0] ?? null, e.starts, { mas: { auto: dia && est && e.sync_state === 'conciliado' && !!e.starts && horas(f.hora).length === 1 } });
  }
  // 1d. Alojamientos: una fila puede traer dos alternativas.
  const filaDe = new Map(), conCiudad = l => palabras(app.cities.find(c => c.id === l.city_id)?.name ?? '');
  for (const f of m.alojamientos) {
    const [a, b] = rango(f.ciudad, y), n = palabras(f.nombre), lugar = palabras(f.ciudad);
    const l = app.lodgings.filter(l => { const q = palabras(l.name).filter(w => !COMUN.has(w)), c = q.filter(w => n.includes(w)).length; return c && c >= q.length / 2 && comparte(conCiudad(l), lugar); });
    if (!l.length) { faltaApp('alojamiento:' + plano(f.nombre), f.nombre, f.texto); continue; }
    for (const x of l) {
      filaDe.set(x.id, f); campo('lodgings', x, 'checkin_date', a, x.checkin_date); campo('lodgings', x, 'checkout_date', b, x.checkout_date);
      const hs = new Set(horas(f.detalle)), t = f.detalle; if (l.length === 1) campo('lodgings', x, 'status', /\b(reserva|alojamiento)?\s*cancelad[oa]\b/.test(plano(t)) ? 'cancelado' : 'vigente', x.status, { igual: /\bcancelad[oa]\b/.test(plano(t)) === (x.status === 'cancelado') });
      for (const [c, r] of [['checkin_time', /check-?in\D{0,30}(?:\d\d\/\d\d\D{0,12})?(\d\d:\d\d(?:\s*[–-]\s*\d\d:\d\d)?)/i], ['checkout_time', /(?:salida|check-?out)\D{0,30}(?:\d\d\/\d\d\D{0,12})?(\d\d:\d\d(?:\s*[–-]\s*\d\d:\d\d)?)/i]]) {
        const dicho = r.exec(t)?.[1] ?? null; if (l.length > 1 && !x[c]) continue; if (dicho || x[c]) campo('lodgings', x, c, dicho, x[c], { igual: !!x[c] && horas(x[c]).every(h => hs.has(h)), mas: dicho && x[c] ? {} : { firme: false } });
      }
    }
  }
  for (const l of vivos(app.lodgings)) if (!filaDe.has(l.id)) faltaMaestro('lodgings', l);
  // 1e. Gastos: el importe de la app tiene que estar en el maestro, y al revés.
  const cobros = app.expenses.filter(x => x.amount != null && x.status !== 'estimado' && x.status !== 'cancelado'), escritos = x => [`${x.currency} ${(+x.amount).toFixed(2)}`, x.usd_charged != null && `USD ${(+x.usd_charged).toFixed(2)}`].filter(Boolean), todo = new Set(importes([...m.frases.filter(f => f.viva).map(f => f.texto)].join(' \n ')));
  const claves = s => palabras(s).filter(w => !COMUN.has(w));
  for (const x of cobros) {
    const mio = escritos(x)[0], lod = app.lodgings.find(l => { const q = claves(l.name); return filaDe.has(l.id) && q.length && q.every(w => claves(x.concept).includes(w)); });
    if (lod) { const v = importes(filaDe.get(lod.id).detalle); campo('expenses', x, 'amount', v.find(i => i.startsWith(x.currency)) ?? v[0] ?? null, mio, { igual: v.includes(mio), mas: v.length ? {} : { firme: false } }); }
    else if (todo.has(mio)) { valores[`expenses:${x.id}:amount`] = mio; vistos.add('expenses:' + x.id); }
  }
  for (const f of m.gastos) {
    const v = importes(f.pago); if (!v.length || /estimaci|segun proyecto|con creditos/.test(plano(f.texto))) continue; if (cobros.some(x => escritos(x).some(i => v.includes(i)))) continue;
    const q = claves(f.concepto), x = cobros.filter(x => !vistos.has('expenses:' + x.id)).map(x => [x, claves(x.concept).filter(w => q.includes(w)).length]).filter(x => x[1] >= 2).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (x) campo('expenses', x, 'amount', v[0], escritos(x)[0]); else faltaApp('gasto:' + plano(f.concepto), f.concepto, f.texto, false);
  }
  for (const x of cobros) if (!vistos.has('expenses:' + x.id)) { const b = valores[`expenses:${x.id}:amount`]; if (b !== undefined) agrega({ clave: `expenses:${x.id}:amount`, tipo: 'dato', origen: b === escritos(x)[0] ? 'maestro' : 'app', tbl: 'expenses', row_id: x.id, campo: 'amount', titulo: `${x.concept}: importe`, maestro: null, app: escritos(x)[0], antes: b }); else faltaMaestro('expenses', x, false); }

  // Con qué registros de la app se relaciona un texto: por nombre, y por el día si lo dice.
  const ciudades = new Set(app.cities.flatMap(c => palabras(c.name)));
  const fichas = [...app.events.map(r => ({ tbl: 'events', r, dia: r.day })), ...app.lodgings.map(r => ({ tbl: 'lodgings', r, dia: r.checkin_date })), ...app.tasks.map(r => ({ tbl: 'tasks', r, dia: r.day ?? r.due_on })), ...app.expenses.map(r => ({ tbl: 'expenses', r }))].map(x => {
    const n = quien(x.tbl, x.r), w = claves(n).filter(p => !ciudades.has(p)); return { ...x, w: w.length || x.tbl !== 'events' ? w : claves(x.r.provider ?? '').filter(p => !ciudades.has(p)), frase: /→/.test(n) ? null : plano(/\p{L}.*\p{Lu}/u.test(n.split(/[:,]/)[0]) || !/[:,]/.test(n) ? n : n.replace(/[:,]/g, ' ')).replace(/^the /, '').replace(/\(.*?\)/g, '').split(/[:,]/)[0].trim(), ruta: /→/.test(n) ? lados(n) : null, texto: JSON.stringify(x.r) };
  });
  const toca = (x, t, p, ds) => {
    if (x.ruta) { const s = new Set(p); return x.ruta[0].some(w => s.has(w)) && x.ruta.at(-1).some(w => s.has(w)) && /→/.test(t) ? 1 : 0; }
    const f = x.frase && x.frase.length > 6 && plano(t).includes(x.frase) ? 1 : 0, n = x.w.filter(w => p.includes(w)).length; return Math.max(f, n && n >= x.w.length / 2 ? n / x.w.length : 0) && Math.max(f, n / (x.w.length || 1)) + (x.dia && ds.includes(x.dia) ? .3 : 0);
  };
  const relacion = (t, tbls) => { const p = palabras(t), ds = fechas(t, y), l = fichas.filter(x => !tbls || tbls.includes(x.tbl)).map(x => [x, toca(x, t, p, ds)]).filter(x => x[1]); const max = Math.max(0, ...l.map(x => x[1])); return l.filter(x => x[1] >= max - .01).map(x => x[0]); };
  // 2. Actividades de la app que el maestro cuenta en prosa
  for (const e of vivos(otras)) {
    if (vistos.has('events:' + e.id) || (['libre', 'opcional', 'planificado', 'comida'].includes(e.status) && !e.starts)) continue;
    const x = fichas.find(f => f.r === e), dice = m.frases.map((f, i) => [f, i]).filter(([f]) => { if (!f.viva) return false; const t = f.fila ? f.contexto + ' ' + f.texto : f.texto; return toca(x, t, palabras(t), []); }), firme = ['confirmado', 'pendiente'].includes(e.status);
    if (!dice.length) { faltaMaestro('events', e, firme); continue; }
    const propio = dice.map(([f]) => f.texto).join(' '), sigue = dice.map(([f, i]) => m.frases[i + 1]?.sec === f.sec && !m.frases[i + 1].fila ? m.frases[i + 1].texto : '').join(' '), hs = [...new Set(horas(propio).length ? horas(propio) : horas(sigue))], ds = fechas(propio, y);
    if (e.starts) campo('events', e, 'starts', hs.join(' / ') || null, e.starts, { igual: hs.includes(e.starts), mas: { firme: firme && hs.length > 0 } });
    if (ds.length) campo('events', e, 'day', [...new Set(ds)].join(' / '), e.day, { igual: ds.includes(e.day), mas: { firme } });
  }
  // 3. Frases que cambiaron desde la última vez
  const clave = f => huella(plano(f.fila ? f.contexto + '|' + f.texto : f.texto)), ahora = new Map(m.frases.map(f => [clave(f), f])), antes = new Map((base?.frases ?? []).map(f => [f[0], f])), guardadas = []; let editoriales = 0, reflejadas = 0; const notas = [];
  const quitadas = [...antes.values()].filter(f => !ahora.has(f[0])).map(f => ({ k: f[0], texto: f[1], contexto: f[2], w: palabras(f[1]) })), usadas = new Set();
  const universo = plano(JSON.stringify([app.events, app.lodgings, app.tasks, app.guides, app.documents, app.places, app.cities].map(l => l ?? []))), datos = t => ({ h: horas(tramos(t).join('; ')), d: tramos(t).flatMap(x => fechas(x, y).filter(d => enViaje(d) || plazo(x))), i: importes(t), e: estados(t), n: nombres(t), q: (plano(t).match(MOMENTO) ?? []) });
  // Las fechas de afuera del viaje cuentan cuándo se compró o se decidió algo; la hora que las acompaña, también. Un plazo para cancelar sí importa.
  const primero = app.cities.map(c => c.arrives).sort()[0], ultimo = app.cities.map(c => c.departs).sort().at(-1), enViaje = d => d >= primero && d <= ultimo, plazo = t => /\b(hasta|vence\w*|limite|cancelacion)\b/.test(plano(t)), tramos = t => t.split(/;\s*|(?<=[^\d])\.\s+/).filter(x => { const d = fechas(x, y); return !d.length || d.some(enViaje) || plazo(x); });
  const propias = t => [...new Set([...t.matchAll(/(?<![\d:,.])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g)].filter(m => !AJENA.test(plano(t.slice(0, m.index)))).map(m => m[1].padStart(2, '0') + ':' + m[2]))];
  const entero = (x, t) => { const p = palabras(t); return (x.frase?.length > 6 && plano(t).includes(x.frase)) || (x.w.length > 1 && x.w.every(w => p.includes(w))); };
  /** Un tramo que nombra a una sola actividad y dice de ella otra hora, otro día u otro estado. */
  const contradice = t => {
    for (const todo of tramos(t)) {
      if (TENTATIVO.test(plano(todo))) continue; const l = fichas.filter(f => f.tbl === 'events' && !f.ruta && f.r.status !== 'cancelado' && entero(f, todo)); if (l.length !== 1) continue;
      // Si abre el tramo, todo lo que sigue habla de ella; en medio de una lista, solo su parte.
      const partes = todo.split(/,\s+/), x = partes.length <= 5 && entero(l[0], partes[0]) ? todo : partes.find(p => entero(l[0], p)); if (!x) continue;
      const { r } = l[0], h = propias(x), d = [...new Set(fechas(x, y).filter(enViaje))], e = estados(x), suyo = horas(l[0].texto), que = [];
      if (r.starts && h.length === 1 && !suyo.includes(h[0])) que.push('starts'); if (d.length === 1 && r.status === 'confirmado' && d[0] !== r.day && !AJENA.test(plano(x.slice(0, x.search(/\d{1,2}\/\d/))))) que.push('day');
      if (e.length === 1 && ['confirmado', 'cancelado'].includes(e[0]) && !estadoOk(e[0], r.status)) que.push('status');
      if (que.length) return { x: l[0], tramo: x.trim(), que };
    }
    return null;
  };
  const menos = (a, b) => a.filter(x => !b.includes(x));
  for (const [k, f] of ahora) {
    const fila = [k, f.texto, f.contexto]; if (nuevo || antes.has(k) || fuera.has('frase:' + k)) { guardadas.push(fila); if (!nuevo && !antes.has(k)) cierra(f); continue; }
    const w = palabras(f.texto), v = quitadas.filter(q => !usadas.has(q.k)).map(q => { const c = q.w.filter(p => w.includes(p)).length; return [q, c / Math.max(1, new Set([...q.w, ...w]).size) + (q.contexto && q.contexto === f.contexto ? .2 : 0)]; }).sort((a, b) => b[1] - a[1])[0], previa = v?.[1] >= .4 ? v[0] : null; if (previa) usadas.add(previa.k);
    const a = datos(f.texto), b = previa ? datos(previa.texto) : { h: [], d: [], i: [], e: [], n: [], q: [] }, trae = { h: menos(a.h, b.h), d: menos(a.d, b.d), i: menos(a.i, b.i), e: menos(a.e, b.e), n: menos(a.n, b.n), q: previa ? menos(a.q, b.q) : a.q.filter(x => /cambi|reemplaz|elimin|agreg/.test(x)) }, saca = previa ? { h: menos(b.h, a.h), d: menos(b.d, a.d), i: menos(b.i, a.i), n: menos(b.n, a.n), q: menos(b.q, a.q) } : { h: [], d: [], i: [], n: [], q: [] };
    if (![...Object.values(trae), ...Object.values(saca)].some(x => x.length)) { editoriales++; notas.push(f.texto.slice(0, 160)); guardadas.push(fila); continue; }
    const t = f.texto; let rel = relacion(f.fila ? f.contexto + ' ' + t : t, { alojamientos: ['lodgings'], transportes: ['events'], actividades: ['events'] }[f.datos] ?? ['events', 'lodgings', 'tasks']); if (!rel.length && !f.fila) rel = relacion(f.contexto, ['events', 'lodgings', 'tasks']);
    const suyo = rel.map(x => x.texto).join(' '), gastos = new Set(app.expenses.flatMap(x => x.amount == null ? [] : escritos(x))), ev = rel.filter(x => x.tbl === 'events'), enApp = new Set(horas(suyo)), choque = contradice(t), esta = x => !previa && universo.includes(x);
    const sinH = trae.h.filter(h => !enApp.has(h) && !esta(h)), sinD = trae.d.filter(d => !suyo.includes(d) && !fechaDicha(suyo, d) && !esta(d)), pagado = estados(t).includes('confirmado') && !/referencia|anterior|original|descartad|estimad|\bno pagad|sin compra/.test(plano(t)), sinI = !pagado || importes(t).some(i => gastos.has(i)) ? [] : trae.i.filter(i => !gastos.has(i) && !importes(suyo).includes(i)), em = trae.e[0];
    const malE = !!em && ev.some(x => entero(x, t)) && !ev.some(x => estadoOk(em === 'descartado' ? 'cancelado' : em, x.r.status)), sinN = trae.n.filter(n => !universo.includes(n)), momento = !!previa && trae.q.length + saca.q.length > 0, sacaN = saca.n.filter(n => universo.includes(n) && !m.frases.some(g => plano(g.texto).includes(n)));
    // El mismo dato, dicho en otra frase que ya estaba: no es nuevo para el maestro ni para la app.
    if (!choque && !sinH.length && !sinD.length && !sinI.length && !malE && !sinN.length && !sacaN.length && !(momento && !(trae.h.length + trae.d.length + trae.i.length + trae.e.length))) { reflejadas++; guardadas.push(fila); continue; }
    const alta = !choque && !ev.length && tramos(t).some(x => { const d = fechas(x, y).filter(enViaje), p = plano(x); return d.length === 1 && estados(x)[0] === 'confirmado' && !TENTATIVO.test(p) && !fichas.some(f => f.tbl !== 'expenses' && toca(f, x, palabras(x), []) >= .5); }), firme = !!choque || alta;
    if (!firme && GESTION.test(plano(t))) { editoriales++; guardadas.push(fila); continue; }
    const r = choque?.x ?? ev[0] ?? rel[0], que = choque ? choque.que.map(c => NOMBRE[c]) : [sinH.length && 'horario', sinD.length && 'fecha', sinI.length && 'importe', malE && 'estado', (sinN.length || sacaN.length) && 'lugar o prestador', momento && 'orden o condición'].filter(Boolean);
    if (previa) guardadas.push([previa.k, previa.texto, previa.contexto]); // sigue siendo la referencia hasta que se resuelva
    // Lo que ya marcó la comparación de ese mismo registro no se repite.
    const mias = difs.filter(d => d.tipo === 'dato' && rel.some(x => x.r.id === d.row_id || (d.tbl === 'expenses' && x.tbl === 'lodgings'))), dichos = mias.map(d => `${d.maestro}`).join(' ');
    if (mias.length && [...sinH, ...sinI, ...sinD].every(x => dichos.includes(x)) && !sinN.length && !sacaN.length && (!malE || mias.some(d => d.campo === 'status'))) continue;
    const ciudad = app.cities.find(c => plano(f.parrafo).includes(plano(c.name))), suelto = !sinH.length && !sinD.length && !sinI.length && !malE;
    agrega({ clave: 'frase:' + k, tipo: alta ? 'falta en la app' : 'texto del maestro', origen: 'maestro', tbl: r?.tbl ?? null, row_id: r?.r.id ?? null, campo: que.join(', '), titulo: alta ? t.split(/[:,(]/)[0].slice(0, 60) : choque ? quien('events', r.r) : `${suelto && ciudad ? 'Itinerario de ' + ciudad.name : r ? quien(r.tbl, r.r) : f.sec}: ${que.join(', ')}`, maestro: (choque?.tramo ?? t).slice(0, 600), antes: previa?.texto.slice(0, 600) ?? null, app: r && r.tbl === 'events' ? [r.r.day, r.r.starts, r.r.ends, r.r.status].filter(Boolean).join(' · ') : null, detalle: [...sinH, ...sinD, ...sinI, ...sinN].join(', ') || null, firme });
  }
  function cierra(f) { const w = palabras(f.texto), v = quitadas.filter(q => !usadas.has(q.k)).find(q => q.w.filter(p => w.includes(p)).length / Math.max(1, new Set([...q.w, ...w]).size) >= .4); if (v) usadas.add(v.k); }
  function fechaDicha(t, d) { return new RegExp(`(?<!\\d)0?${+d.slice(8)}/0?${+d.slice(5, 7)}(?!\\d)`).test(t); }
  for (const q of quitadas) if (!usadas.has(q.k)) {
    const d = datos(q.texto), queda = m.frases.map(f => f.contexto + ' ' + f.texto).join(' \n '), hs = horas(queda + ' ' + m.transportes.concat(m.actividades).map(f => f.texto).join(' ')), pierde = [...d.h.filter(h => !hs.includes(h)), ...d.n.filter(n => universo.includes(n) && !plano(queda).includes(n)), ...d.i.filter(i => !todo.has(i) && cobros.some(x => escritos(x).includes(i)))];
    if (pierde.length && !fuera.has('quitada:' + q.k)) { const r = relacion(q.texto, ['events', 'lodgings', 'tasks'])[0]; agrega({ clave: 'quitada:' + q.k, tipo: 'texto quitado del maestro', origen: 'maestro', tbl: r?.tbl ?? null, row_id: r?.r.id ?? null, titulo: `${r ? quien(r.tbl, r.r) : 'Texto del maestro'}: ya no figura`, antes: q.texto.slice(0, 600), detalle: pierde.join(', '), firme: false }); guardadas.push([q.k, q.texto, q.contexto]); } else editoriales++;
  }
  // 4. Cambios hechos en la app sin conciliar: si el maestro ya dice lo mismo, se cierran; si no, quedan a la vista.
  const conciliar = [], COMPARADOS = { events: ['day', 'starts', 'ends', 'status', 'end_day'], lodgings: ['checkin_date', 'checkout_date', 'checkin_time', 'checkout_time', 'status'], expenses: ['amount', 'currency', 'usd_charged'] }, INTERNO = ['version', 'sync_state', 'updated_by', 'updated_at', 'previous'], grupos = new Map();
  for (const c of app.pendientes ?? []) { const k = `${c.tbl}:${c.row_id}`; grupos.set(k, [...(grupos.get(k) ?? []), c]); }
  for (const [k, l] of grupos) {
    const { tbl, row_id } = l[0], a = l[0].before, z = l.at(-1).after, campos = z ? Object.keys(z).filter(c => !INTERNO.includes(c) && JSON.stringify(z[c] ?? null) !== JSON.stringify(a?.[c] ?? null)) : ['(eliminado)'], mal = difs.filter(d => d.tbl === tbl && d.row_id === row_id && d.tipo !== 'texto del maestro');
    if (mal.length) { for (const d of mal) if (d.origen === 'revisar') d.origen = 'app'; continue; }
    if (a && z && vistos.has(k) && campos.every(c => COMPARADOS[tbl]?.includes(c))) { conciliar.push(...l.map(c => c.id)); continue; }
    if (a && z && !campos.length) { conciliar.push(...l.map(c => c.id)); continue; }
    agrega({ clave: `app:${k}`, tipo: 'cambio desde la app', origen: 'app', tbl, row_id, campo: campos.slice(0, 6).join(', '), titulo: `${quien(tbl, z ?? a ?? {}) ?? tbl}: ${!a ? 'agregado en la app' : !z ? 'eliminado en la app' : 'editado en la app'}`, antes: a && z ? campos.slice(0, 6).map(c => `${c}: ${JSON.stringify(a[c] ?? null)}`).join(' · ').slice(0, 600) : null, app: z ? campos.slice(0, 6).map(c => `${c}: ${JSON.stringify(z[c])}`).join(' · ').slice(0, 600) : null, firme: tbl in COMPARADOS || tbl === 'cities' });
  }
  for (const d of difs) if (d.auto) { // sin cruzar la medianoche: ahí la fecha de llegada también podría cambiar
    const e = app.events.find(e => e.id === d.row_id), v = c => difs.find(o => o.clave === `events:${e.id}:${c}`)?.maestro ?? e[c]; if (v('ends') && v('ends') <= v('starts') && !(e.end_day > e.day)) d.auto = false;
  }
  for (const d of difs) if (d.auto) d.auto = d.origen === 'maestro' && difs.every(o => o.row_id !== d.row_id || o === d || o.auto || o.tipo === 'texto del maestro');
  const quedan = difs.filter(d => !(fuera.has(d.clave + '#' + d.huella)));
  return { difs: quedan, conciliar, base: { frases: [...new Map(guardadas.map(f => [f[0], f])).values()], valores }, resumen: { filas: m.transportes.length + m.alojamientos.length + m.actividades.length + m.gastos.length + m.calendario.length, frases: m.frases.length, registros: app.events.length + app.lodgings.length + app.expenses.length + app.cities.length, comparados: vistos.size, editoriales, reflejadas, notas: notas.slice(0, 5), inicial: nuevo } };
}
