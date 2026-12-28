// Anotar un gasto: una foto del ticket o el importe, y nada más. El resto se deduce, se ve en una línea y se corrige con un toque.
import { html, raw, $, icon, sheet, closeSheet, prefs } from './ui.js';
import { S, me, fileUrl } from './store.js';
import { RUBROS, MONEDAS, importe, monedaDe, rubro, actual } from './ticket.js';
import * as D from './dates.js';
const ICONO = { Comidas: 'fork', Traslados: 'taxi', Transporte: 'train', Compras: 'bag', Actividades: 'ticket', Alojamiento: 'bed', Otros: 'grid' }, ESTADO = [['pagado', 'Ya está pagado'], ['pendiente', 'Falta pagar'], ['estimado', 'Es una estimación']];
const plata = (n, c) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: c, currencyDisplay: 'code' }).format(n);
const escrito = n => n == null ? '' : String(n).replace('.', ',');
const opts = (l, v) => l.map(([k, t]) => html`<option value="${k}" ${String(k) === String(v ?? '') ? raw('selected') : ''}>${t}</option>`);
/** Lo familiar lo paga quien lleva el presupuesto familiar, con cualquier tarjeta. En el tramo individual, quien viaja. */
export const pagador = scope => scope === 'family' ? S.members.find(m => m.role === 'budget')?.display_name || null : me()?.display_name || null;

/** e: el gasto a editar, o nada. foto: una ya elegida. solo: se abrió desde el tramo individual.
 *  usos: { hoy, ciudadDe(día), admin, guardar(datos, foto), borrar } */
export function abrir({ e = null, foto = null, solo = false, usos }) {
  const hoy = usos.hoy(), propio = id => S.cities.find(c => c.id === id)?.scope, mio = !!e; let archivo = null, vista = '', tarea = 0;
  const v = { status: 'pagado', paid_on: hoy, city_id: usos.ciudadDe(hoy), category: null, refunded: 0, covers: [], ...e, ...(e && { category: actual(e.category) }) }, tocado = new Set(mio ? Object.keys(e).filter(k => e[k] != null && e[k] !== '') : []);
  const ambito = () => solo ? 'solo' : propio(v.city_id) || 'family'; if (!mio) v.scope = ambito();
  const local = () => monedaDe(S.cities.find(c => c.id === v.city_id)); if (!mio) { v.currency = local() || prefs.get().moneda || 'EUR'; v.payer = pagador(v.scope); }
  const varias = v.covers?.length > 1, monedas = [...new Set([...MONEDAS, v.currency])], gente = [...new Set([...S.members.map(m => m.display_name), ...S.expenses.map(x => x.payer)].filter(Boolean))], rubros = [...new Set([...RUBROS, v.category].filter(Boolean))];
  const cubre = [['', 'Nada del itinerario'], ...(varias ? [['varias', `${v.covers.length} cosas del itinerario`]] : []), ...S.lodgings.filter(l => l.status !== 'cancelado').map(l => [l.id, l.name]), ...S.events.filter(x => !['cancelado', 'libre'].includes(x.status)).map(x => [x.id, `${x.title} · ${D.dayMonth(x.day)}`])];
  const d = sheet(mio ? 'Editar gasto' : 'Nuevo gasto', html`<form class="form gasto" novalidate autocomplete="off">
    <div class="ticket" hidden><button type="button" class="mini" aria-label="Agrandar la foto"><img alt="Foto del ticket"></button><p role="status"></p></div>
    <div class="shoot"><label class="btn cam">${icon('cam')} <span>Foto del ticket</span><input class="vh" type="file" accept="image/*" capture="environment"></label><label class="btn ghost gal">${icon('image')} Galería<input class="vh" type="file" name="photo" accept="image/*"></label></div>
    <div class="monto"><label class="vh" for="f-amount">Importe</label><input id="f-amount" name="amount" inputmode="decimal" placeholder="0" value="${escrito(v.amount)}"><label class="vh" for="f-currency">Moneda</label><select id="f-currency" name="currency">${opts(monedas.map(c => [c, c]), v.currency)}</select></div>
    <label for="f-concept">¿En qué? <small>opcional</small></label><input id="f-concept" name="concept" maxlength="200" placeholder="Cena, taxi, entradas…" value="${v.concept || ''}">
    <div class="rubros" role="radiogroup" aria-label="Rubro">${rubros.map(r => html`<label><input class="vh" type="radio" name="category" value="${r}" ${r === v.category ? raw('checked') : ''}><span>${icon(ICONO[r] || 'grid')}${r}</span></label>`)}</div>
    <div class="deduce" aria-label="Lo que se completó solo"></div>
    <details class="campos"><summary>Más detalles</summary><div class="form">
      <label for="f-paid_on" data-si="pagado">Fecha de pago</label><input id="f-paid_on" name="paid_on" type="date" value="${v.paid_on || ''}" data-si="pagado">
      <label for="f-city_id">Ciudad</label><select id="f-city_id" name="city_id">${opts([['', 'Sin ciudad'], ...S.cities.map(c => [c.id, c.name])], v.city_id)}</select>
      <label for="f-payer">Quién pagó</label><input id="f-payer" name="payer" list="gente" value="${v.payer || ''}"><datalist id="gente">${gente.map(g => html`<option value="${g}"></option>`)}</datalist>
      <label for="f-status">¿Está pagado?</label><select id="f-status" name="status">${opts(ESTADO, v.status)}</select>
      <label for="f-due_on" data-si="no">Fecha de cobro prevista</label><input id="f-due_on" name="due_on" type="date" value="${v.due_on || ''}" data-si="no">
      ${usos.admin && !mio ? html`<label for="f-scope">Es del viaje</label><select id="f-scope" name="scope">${opts([['family', 'En familia'], ['solo', 'Solo mío: no lo ve nadie más']], v.scope)}</select>` : ''}
      <label for="f-usd_charged">Dólares que debitó la tarjeta</label><input id="f-usd_charged" name="usd_charged" inputmode="decimal" value="${escrito(v.usd_charged)}">
      <label for="f-refunded">Me devolvieron (misma moneda)</label><input id="f-refunded" name="refunded" inputmode="decimal" value="${escrito(Number(v.refunded) || null)}">
      <label for="f-covers">Qué paga del itinerario</label><select id="f-covers" name="covers">${opts(cubre, varias ? 'varias' : v.covers?.[0])}</select>
      <label class="check"><input type="checkbox" name="alternative" ${v.alternative ? raw('checked') : ''}> Es una alternativa: no sumar</label>
      <label for="f-notes">Notas</label><textarea id="f-notes" name="notes" rows="3" maxlength="4000">${v.notes || ''}</textarea></div></details>
    <p class="err" role="alert"></p><button class="btn">Guardar</button>${mio && usos.borrar ? html`<button type="button" class="link quitar">Eliminar este gasto</button>` : ''}</form>`);
  const f = $('form', d), el = f.elements, caja = $('.ticket', f), dice = $('.ticket p', f), mas = $('.campos', f), monto = $('.monto', f), abierta = () => f.isConnected && d.open;
  const poner = (n, x) => { if (n === 'category') f.querySelectorAll('[name=category]').forEach(r => { r.checked = r.value === x; }); else el[n].value = x ?? ''; v[n] = x; };
  /** La línea de lo deducido: cada dato lleva a su campo. */
  function deducir() {
    const c = S.cities.find(x => x.id === v.city_id), dia = v.paid_on, pag = v.status === 'pagado', quien = el.payer.value.trim();
    const l = [['city_id', 'pin', c ? c.name : 'Sin ciudad'], pag ? ['paid_on', 'cal', !dia ? 'Sin fecha' : dia === hoy ? 'Hoy' : D.dayMonth(dia).toLowerCase()] : ['status', 'clock', v.status === 'estimado' ? 'Estimado' : 'Falta pagar'], ...(quien ? [['payer', 'user', `${pag ? 'Pagó' : 'Paga'} ${quien}`]] : pag ? [['payer', 'user', 'Sin pagador']] : []), ...(v.scope === 'solo' && usos.admin && !mio ? [['scope', 'lock', 'Solo mío']] : [])];
    $('.deduce', f).innerHTML = String(html`${l.map(([n, i, t]) => html`<button type="button" data-ir="${n}">${icon(i)}${t}</button>`)}`);
    f.querySelectorAll('[data-si]').forEach(x => { x.hidden = (x.dataset.si === 'pagado') !== pag; });
  }
  /** Al cambiar la ciudad o el día se vuelve a calcular lo que nadie tocó. */
  function encadenar() {
    if (mio) return;
    if (!tocado.has('city_id')) poner('city_id', usos.ciudadDe(v.paid_on || hoy)); if (!tocado.has('scope')) { v.scope = ambito(); if (el.scope) el.scope.value = v.scope; }
    if (!tocado.has('currency')) poner('currency', local() || prefs.get().moneda || 'EUR'); if (!tocado.has('payer')) poner('payer', v.status === 'pagado' ? pagador(v.scope) : null);
  }
  f.addEventListener('input', x => {
    const n = x.target.name; if (!n || n === 'photo') return; tocado.add(n); if (n in v || ['due_on', 'scope'].includes(n)) if (!['amount', 'usd_charged', 'refunded', 'covers', 'alternative'].includes(n)) v[n] = x.target.value || null;
    if (n === 'amount') monto.classList.remove('duda'); if (n === 'concept' && !tocado.has('category')) poner('category', rubro('', x.target.value));
    if (['paid_on', 'city_id', 'scope', 'status', 'payer'].includes(n)) { encadenar(); deducir(); }
  });
  f.addEventListener('click', x => {
    const b = x.target.closest('[data-ir]'); if (b) { mas.open = true; const i = el[b.dataset.ir]; i.focus(); i.scrollIntoView({ block: 'center' }); try { i.showPicker?.(); } catch { /* este teléfono lo abre al tocarlo */ } }
    if (x.target.closest('.mini')) caja.classList.toggle('grande'); if (x.target.closest('.quitar')) usos.borrar();
  });
  f.addEventListener('change', x => { if (x.target.type === 'file') { tomar(x.target.files[0]); x.target.value = ''; } });
  d.addEventListener('close', () => { tarea++; if (vista) URL.revokeObjectURL(vista); }, { once: true });

  async function tomar(file) {
    if (!file) return; const t = ++tarea, sigue = () => t === tarea && abierta(); archivo = file; if (vista) URL.revokeObjectURL(vista); $('img', caja).src = vista = URL.createObjectURL(file); caja.hidden = false; caja.classList.remove('grande'); caja.classList.add('leyendo'); f.classList.add('con-foto'); $('.cam span', f).textContent = 'Otra foto'; $('.err', f).textContent = '';
    const di = (s, extra = '') => { dice.innerHTML = String(html`${s}${extra ? html`<small>${extra}</small>` : ''}`); }; di('Leyendo el ticket…', 'Si querés, andá completando vos.');
    try {
      const { leer } = await import('./leer.js'); let ya = -1;
      const r = await leer(file, { local: tocado.has('currency') ? v.currency : local(), hoy }, (que, n) => { if (!sigue()) return; if (que === 'leyendo') return di('Leyendo el ticket…', 'Si querés, andá completando vos.'); const p = Math.floor((n || 0) * 100); if (p !== ya) di(`Preparando el lector: ${ya = p} %`, 'Es solo la primera vez, unos 15 MB. No hace falta esperar.'); });
      if (!sigue()) return; const hay = r.importe != null;
      if (r.fecha && !tocado.has('paid_on')) { poner('paid_on', r.fecha); encadenar(); }
      if (r.moneda && hay && !tocado.has('currency') && MONEDAS.includes(r.moneda)) poner('currency', r.moneda);
      if (r.nombre && !tocado.has('concept')) { poner('concept', r.nombre); } if (r.rubro && !tocado.has('category')) poner('category', r.rubro);
      const puse = hay && !tocado.has('amount'); if (puse) { poner('amount', r.importe); el.amount.value = escrito(r.importe.toFixed(2).replace(/\.00$/, '')); monto.classList.toggle('duda', !r.seguro); }
      deducir(); di(!hay ? 'No encontré el importe. Escribilo vos.' : !puse ? 'Dejé el importe que pusiste.' : r.seguro ? 'Listo. Mirá que el importe esté bien.' : 'No estoy seguro del importe. Compará con el ticket.', 'Tocá la foto para agrandarla.');
    } catch (x) {
      if (sigue()) di(navigator.onLine === false || /bajar/.test(x?.message) ? 'La primera vez el lector necesita conexión.' : 'No pude leer esta foto.', 'Escribí el importe: la foto se guarda igual.');
    } finally { if (sigue()) caja.classList.remove('leyendo'); }
  }

  f.onsubmit = async x => {
    x.preventDefault(); const err = $('.err', f), b = $('button.btn', f), num = (n, nombre) => { const t = el[n].value.trim(); if (!t) return null; const r = importe(t); if (r == null) throw Object.assign(Error(`No entiendo ${nombre}. Escribilo así: 12,50`), { n }); return r; };
    err.textContent = ''; b.disabled = true;
    try {
      const o = { concept: el.concept.value.trim(), amount: num('amount', 'el importe'), currency: el.currency.value, status: el.status.value, city_id: el.city_id.value || null, payer: el.payer.value.trim() || null, paid_on: el.paid_on.value || null, due_on: el.due_on.value || null, usd_charged: num('usd_charged', 'los dólares debitados'), refunded: num('refunded', 'lo devuelto') || 0, alternative: el.alternative.checked, notes: el.notes.value.trim() || null };
      if (o.amount == null && !archivo && !mio) throw Object.assign(Error('Poné el importe o sacale una foto al ticket.'), { n: 'amount' });
      o.category = f.querySelector('[name=category]:checked')?.value || rubro('', o.concept) || 'Otros'; o.concept ||= o.category === 'Otros' ? 'Gasto' : o.category;
      if (!mio && o.status !== 'pagado') o.paid_on = null;
      o.covers = el.covers.value === 'varias' ? e.covers : el.covers.value ? [el.covers.value] : []; if (!mio) o.scope = el.scope?.value || v.scope;
      if (!mio) prefs.set({ moneda: o.currency }); await usos.guardar(o, archivo); closeSheet();
    } catch (z) { err.textContent = z.message || 'No se pudo guardar.'; if (z.n) { if (mas.contains(el[z.n])) mas.open = true; el[z.n].focus(); } } finally { b.disabled = false; }
  };
  deducir(); if (e?.photo_path) fileUrl(e.photo_path).then(u => { if (abierta() && !archivo) { $('img', caja).src = u; dice.textContent = 'Tocá la foto para agrandarla.'; caja.hidden = false; f.classList.add('con-foto'); $('.cam span', f).textContent = 'Otra foto'; } }).catch(() => {});
  if (foto) tomar(foto);
}
export const resumen = o => o.amount == null ? 'Guardado, sin importe. Completalo cuando puedas.' : `Guardado: ${plata(o.amount, o.currency)}.`;
