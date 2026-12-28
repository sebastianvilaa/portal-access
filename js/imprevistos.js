import { html, icon } from './ui.js';
import * as D from './dates.js';
import * as L from './logic.js';
import { dropped } from './flow.js';
import { S } from './store.js';
import { head, empty, now, city, site, gone, forced } from './views.js';

/**
 * «Algo salió mal»: qué hacer, en orden, con los teléfonos del país donde se está. Funciona sin conexión.
 * Los pasos son generales y viven acá. Los datos salen de la base, así cada persona ve solo los de su tramo:
 *   guides «pais», clave Emergencias: los números de urgencia. No se repiten en ningún otro lado.
 *   guides «contacto»: por país { cc, consulado, policia, medico }, por empresa { empresa, tel, perdido, cancelado, valija, enlace, enlace_valija } o de asistencia al viajero { seguro: true, tel, poliza, nota }.
 *   Un teléfono es { nombre, tel, whatsapp, nota }. `empresa` es el comienzo del proveedor del vuelo o tren.
 */
const REVISADO = '2026-12-28';
const contactos = () => S.guides.filter(g => g.kind === 'contacto');
export const paises = () => [...new Set(S.cities.map(c => c.country_code))].map(cc => ({ cc, g: S.guides.find(g => g.kind === 'pais' && g.body.cc === cc) })).filter(x => x.g).map(({ cc, g }) => ({ cc, nombre: g.title.split(':')[0], g }));
/** «112 general, 117 policía» o «999 o 112»: cada número con lo que atiende. */
export const urgencias = t => [...String(t || '').matchAll(/(\d{2,5})([^\d]*)/g)].map(([, tel, x]) => ({ tel, nombre: x.replace(/[,.;]/g, ' ').replace(/\s+(o|y|u)\s*$/, '').trim() }));
export const marcar = t => 'tel:' + String(t).replace(/[^+\d]/g, '');
/** La empresa de un vuelo o tren. Si dos coinciden, la más específica. */
export const empresa = (e, l) => l.filter(g => g.body.empresa && L.norm(e?.provider).startsWith(L.norm(g.body.empresa))).sort((a, b) => b.body.empresa.length - a.body.empresa.length)[0] || null;
/** De qué vuelo o tren se está hablando: el que salió hace poco o el próximo. Para una valija, el último que se tomó. */
export function cual(events, kind, at, atras) {
  const l = events.filter(e => e.kind === kind && e.status !== 'cancelado').map(e => ({ e, sale: e.starts ? D.instant(e.day, e.starts, e.tz) : D.instant(e.day, '23:59', e.tz) })).sort((a, b) => a.sale - b.sale);
  const antes = l.filter(x => x.sale <= at && at - x.sale < 6 * 864e5).at(-1), sigue = l.find(x => +x.sale + 12 * 36e5 > +at);
  return (atras && antes || sigue || l.at(-1))?.e || null;
}
const momento = noche => forced() ? D.instant(forced(), noche ? '23:00' : '05:00', city(now().city?.id)?.tz || D.HOME_TZ) : new Date();
const TEMAS = {
  vuelo: ['plane', 'Un vuelo', 'Lo perdiste, lo cancelaron o está demorado'], tren: ['train', 'Un tren', 'Lo perdiste, lo cancelaron o está demorado'], valija: ['case', 'Una valija', 'No apareció o llegó rota'],
  pasaporte: ['folder', 'Un pasaporte', 'Se perdió o lo robaron'], celular: ['lock', 'Un celular o las tarjetas', 'Se perdieron o los robaron'], salud: ['sos', 'Un problema de salud', 'A quién llamar y qué decir'],
};
const telefono = (x, cls = '') => html`<a class="llamar ${cls}" href="${marcar(x.tel)}">${icon('phone')}<span>${x.nombre ? html`<small>${x.nombre}</small>` : ''}<b>${x.tel}</b>${x.nota ? html`<small>${x.nota}</small>` : ''}</span></a>`;
const telefonos = l => (l || []).map(x => html`${x.tel ? telefono(x) : ''}${x.whatsapp ? html`<a class="link" href="https://wa.me/${x.whatsapp.replace(/\D/g, '')}" target="_blank" rel="noopener">WhatsApp ${x.whatsapp}</a>` : ''}`);
const urgente = (p, solo) => { const l = urgencias(p?.g.body.Emergencias), v = solo ? l.filter(x => solo.test(x.nombre)) : l; return v.length ? html`<div class="urgencias">${v.map(x => telefono({ tel: x.tel, nombre: x.nombre || 'emergencias' }, 'sos-n'))}</div>` : ''; };
const revisado = (g, t = 'Datos revisados') => g?.checked_on ? html`<p class="credit">${t} el ${D.dateText(g.checked_on)} de ${g.checked_on.slice(0, 4)}.${/^https:/.test(g.source || '') ? html` <a href="${g.source}" target="_blank" rel="noopener">Fuente</a>` : ''}</p>` : '';
const fuentes = l => html`<p class="credit">Pasos revisados el ${D.dateText(REVISADO)} de ${REVISADO.slice(0, 4)}. ${l.map(([t, u], i) => html`${i ? ' · ' : ''}<a href="${u}" target="_blank" rel="noopener">${t}</a>`)}</p>`;
const pasos = l => { let n = 0; return html`<ol class="steps auxilio">${l.filter(Boolean).map(([t, d, extra]) => html`<li><i aria-hidden="true">${++n}</i><div><b>${t}</b>${d ? html`<p>${d}</p>` : ''}${extra || ''}</div></li>`)}</ol>`; };
const seguro = () => contactos().filter(g => g.body.seguro);
const asistencia = () => seguro().map(g => html`<section class="contact"><h2 class="h">${g.title.toUpperCase()}</h2>${telefonos(g.body.tel)}${g.body.poliza ? html`<p>Póliza: <b>${g.body.poliza}</b></p>` : ''}${g.body.nota ? html`<p>${g.body.nota}</p>` : ''}${revisado(g)}</section>`);
const consulado = p => { const g = contactos().find(g => g.body.cc === p?.cc), c = g?.body.consulado; return c ? html`<section class="contact"><h2 class="h">CONSULADO ARGENTINO</h2><p><b>${c.nombre}</b>${c.nota ? html`<br>${c.nota}` : ''}</p>${c.guardia ? telefono({ tel: c.guardia, nombre: 'Guardia para emergencias' }) : ''}${c.tel ? telefono({ tel: c.tel, nombre: 'Consulado', nota: c.horario }) : ''}
  ${c.direccion ? html`<p><a href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(c.direccion)}" target="_blank" rel="noopener">${c.direccion}</a></p>` : ''}${c.correo ? html`<p><a href="mailto:${c.correo}">${c.correo}</a></p>` : ''}${revisado(g)}</section>` : ''; };
const lista = (p, k) => contactos().find(g => g.body.cc === p?.cc)?.body[k];
/** El alojamiento donde se duerme ese día y los que siguen: para que la valija llegue a la ciudad correcta. */
const camas = (dia, n) => S.lodgings.filter(l => l.status !== 'cancelado' && l.status !== 'alternativa' && !dropped(l) && l.checkout_date > dia).sort((a, b) => a.checkin_date.localeCompare(b.checkin_date)).slice(0, n);
const cama = l => html`<a class="line" href="#/alojamiento/${l.id}">${icon('bed')}<span><b>${l.name}</b><small>${D.range(l.checkin_date, l.checkout_date)}${l.address ? html` · ${l.address}` : ''}</small></span>${icon('next')}</a>`;
/** El vuelo o tren del que se habla, con sus pasajes y cómo cambiarlo por otro. */
function viaje(kind, id, atras) {
  const e = S.events.find(x => x.id === id && x.kind === kind) || cual(S.events, kind, momento(atras), atras); if (!e) return null;
  const g = empresa(e, contactos()), docs = L.docsFor(e, L.originals(S.documents)), otros = S.events.filter(x => x.kind === kind && x !== e && x.status !== 'cancelado').sort(L.byTime);
  return { e, g, b: g?.body || {}, nombre: g?.body.empresa || e.provider || 'la empresa', ficha: tema => html`<section class="cual"><a class="line" href="#/evento/${e.id}">${icon(kind === 'tren' ? 'train' : 'plane', 'lime')}<span><b>${e.title}</b><small>${[D.dayMonth(e.day).toLowerCase(), e.starts, e.provider, e.details?.servicio].filter(Boolean).join(' · ')}</small></span>${icon('next')}</a>
    ${docs.length ? html`<div class="row">${docs.map(x => html`<a class="btn ghost" href="#/doc/${x.id}">${icon('ticket')} ${x.passenger || x.title}</a>`)}</div>` : ''}${telefonos(g?.body.tel)}${g?.body.enlace ? site(g.body.enlace) : ''}${revisado(g)}
    ${otros.length ? html`<details class="sitio"><summary><span>Es otro ${kind}</span>${icon('plus')}</summary><div class="mas">${otros.map(x => html`<a class="line" href="#/mas/ayuda/${tema}?ref=${x.id}"><span><b>${x.title}</b><small>${D.dayMonth(x.day).toLowerCase()}${x.starts ? ` · ${x.starts}` : ''}</small></span>${icon('next')}</a>`)}</div></details>` : ''}</section>` };
}
/** Tramos del mismo pasaje: perder uno puede afectar a los demás. */
export function mismo(e, events) {
  const k = x => x.details?.pasaje_de || x.id, l = events.filter(x => x !== e && x.kind === e.kind && x.status !== 'cancelado' && k(x) === k(e)), sale = e.starts && D.instant(e.day, e.starts, e.tz);
  return { otros: l.length > 0, conexion: !!sale && l.some(x => { const t = x.ends && D.instant(x.end_day || x.day, x.ends, x.end_tz || x.tz); return t && t < sale && sale - t < 864e5; }) };
}
const avisar = e => { const l = S.lodgings.find(l => l.city_id === e.city_id && l.checkin_date === e.day && l.status !== 'cancelado' && l.status !== 'alternativa'); return ['Avisá a los que te esperan', l ? 'Si vas a llegar tarde, escribile al alojamiento: puede cerrar el ingreso.' : 'El alojamiento, el traslado y las reservas de ese día.', l ? cama(l) : '']; };
const guardar = ['Guardá todos los comprobantes', 'Pasajes, tickets de comida, taxi y hotel: sirven para reclamar a la empresa y a la asistencia al viajero.'];
const EU = [['Derechos en la Unión Europea', 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX%3A32004R0261'], ['Derechos en el Reino Unido', 'https://www.caa.co.uk/air-passengers/travel-problems-and-rights/flight-delays-and-cancellations/cancellations/']];
const PAGINAS = {
  vuelo(p, q) {
    const v = viaje('vuelo', q.get('ref')); if (!v) return empty('No hay vuelos cargados'); const m = mismo(v.e, S.events);
    return html`${v.ficha('vuelo')}<section><h2 class="h">SI LO PERDISTE O NO LLEGÁS</h2>${pasos([
      [`Andá ya al mostrador de ${v.nombre}`, 'Si todavía no salió, avisá que estás en el aeropuerto. Si ya salió, pedí que te pasen al próximo vuelo.'],
      v.b.perdido && [`Qué hace ${v.nombre}`, v.b.perdido], m.conexion && ['¿Llegó tarde el vuelo anterior?', `Los dos vuelos son del mismo pasaje: si perdiste la conexión por una demora de la aerolínea, ${v.nombre} te tiene que reubicar.`],
      ['No compres otro pasaje sin preguntar', m.otros ? 'Este vuelo comparte pasaje con otros tramos. Preguntá si siguen en pie y pedí que lo dejen anotado.' : 'Primero averiguá cuánto sale cambiar este. Si no hay mostrador, llamá.'], avisar(v.e), guardar])}</section>
    <section><h2 class="h">SI LO CANCELARON O ESTÁ DEMORADO</h2>${pasos([
      ['No lo canceles vos', 'Si lo cancela la aerolínea, elegís: otro vuelo o la devolución de la plata. Si querés seguir viaje, pedí el otro vuelo.'], v.b.cancelado && [`Con ${v.nombre}`, v.b.cancelado],
      ['Pedí comida y, si hay que pasar la noche, hotel', 'Los tiene que dar la aerolínea mientras esperás, también si la causa fue el clima. Si nadie responde, pagá algo razonable y guardá los tickets para reclamarlo.'],
      ['Preguntá el motivo y anotalo', 'Una foto de la pantalla o un mensaje alcanza. Según el motivo y la demora puede corresponder una compensación, que se pide después.'], avisar(v.e)])}</section>${fuentes(EU)}`;
  },
  tren(p, q) {
    const v = viaje('tren', q.get('ref')); if (!v) return empty('No hay trenes cargados');
    return html`${v.ficha('tren')}<section><h2 class="h">SI LO PERDISTE O NO LLEGÁS</h2>${pasos([
      v.b.perdido ? [`Qué pasa con tu pasaje de ${v.nombre}`, v.b.perdido] : ['Preguntá antes de subir a otro', 'Muchos pasajes valen solo para un tren. El personal del andén o la boletería te dicen si sirve para el próximo.'],
      ['Buscá al personal de la estación', 'Mostrales el pasaje y contales qué pasó antes de comprar otro. Si perdiste el tren porque el anterior llegó tarde, decilo primero.'], avisar(v.e), guardar])}</section>
    <section><h2 class="h">SI LO CANCELARON O ESTÁ DEMORADO</h2>${pasos([
      v.b.cancelado ? [`Con ${v.nombre}`, v.b.cancelado] : ['Preguntá en qué tren podés viajar', 'El personal de la estación te indica cuál tomar con el mismo pasaje.'],
      ['El asiento reservado no pasa al otro tren', 'Subí igual si te lo autorizaron y buscá un lugar libre.'], ['Guardá el pasaje', 'Si llegás tarde puede corresponder una devolución, que se pide después en la web de la empresa.'], avisar(v.e)])}</section>`;
  },
  valija(p, q) {
    const v = viaje('vuelo', q.get('ref'), true), dia = v?.e.end_day || v?.e.day || now().day || S.cities[0]?.arrives, l = camas(dia, 3);
    return html`<section>${pasos([
      ['No salgas de la zona de valijas', 'Buscá el mostrador de equipaje de la aerolínea. Si hubo conexión, reclamale a la última con la que volaste.'],
      ['Pedí el número de reclamo (PIR)', 'Sin ese papel es muy difícil reclamar. Sacale una foto, junto con el talón de la valija y la tarjeta de embarque.'],
      ['Dejá dónde vas a estar cada día', 'Una valija puede tardar varios días. Dales estas direcciones y un teléfono que funcione.', l.map(cama)],
      ['Comprá lo necesario y guardá los tickets', 'Ropa, higiene y remedios: se reclaman a la aerolínea con el comprobante.'],
      ['Reclamá por escrito', 'Si llegó rota, hasta 7 días después de recibirla. Si llegó tarde, hasta 21 días después de recibirla. A los 21 días sin aparecer se considera perdida.'],
      v?.b.valija && [`Con ${v.nombre}`, v.b.valija, v.b.enlace_valija ? html`<a class="btn ghost" href="${v.b.enlace_valija}" target="_blank" rel="noopener">Seguir la valija</a>` : '']])}</section>
      ${v ? html`<h2 class="h">EL VUELO</h2>${v.ficha('valija')}` : ''}${asistencia()}${fuentes([['Plazos en Iberia', 'https://www.iberia.com/us/bills/conditions/'], ['Pasos en SWISS', 'https://www.swiss.com/br/en/prepare/baggage/baggage-irregularities']])}`;
  },
  pasaporte: p => html`<section>${pasos([
    ['Hacé la denuncia en la policía', 'También si lo perdiste. Pedí una copia: el consulado te la va a pedir.', html`${urgente(p, /polic/i)}${telefonos(lista(p, 'policia'))}`],
    ['Llamá al consulado argentino', 'Atienden con turno. Fuera de horario, usá la guardia solo si viajás enseguida.'],
    ['Llevá esto', 'DNI si lo tenés, la denuncia y una copia, los pasajes de todo lo que falta del viaje, una tarjeta para pagar y una foto carnet.'],
    ['Pedí el que te sirva', html`<b class="en">Si seguís por otros países o volvés con escala:</b> pasaporte de emergencia. Puede tardar hasta 72 horas.<br><b class="en">Si volvés directo a la Argentina:</b> pasaporte provisorio. Vale 60 días y solo para ese vuelo.`],
    ['Revisá los permisos de entrada', 'La autorización del Reino Unido (ETA) va unida al pasaporte con el que se pidió. Con uno nuevo, preguntá si hace falta otra antes de volver a entrar, y si los demás países aceptan el de emergencia.'],
    ['Avisá a las aerolíneas', 'El número de pasaporte cambió: hay que corregirlo en cada reserva antes del check-in.'],
    ['Si aparece, no lo uses', 'Al denunciarlo queda anulado, aunque lo recuperes.']])}</section>${consulado(p)}${asistencia()}${fuentes([['Consulado en Madrid', 'https://cmadr.cancilleria.gob.ar/es/3-robo-o-extrav%C3%ADo-de-su-documentaci%C3%B3n-en-espa%C3%B1a'], ['ETA', 'https://homeofficemedia.blog.gov.uk/electronic-travel-authorisation-eta-factsheet-november-2025/']])}`,
  celular: p => html`<section>${pasos([
    ['Bloquealo desde otro teléfono', 'Marcalo como perdido. No lo borres todavía: si lo borrás, puede dejar de verse en el mapa.', html`<div class="row"><a class="btn" href="https://www.icloud.com/find" target="_blank" rel="noopener">Es un iPhone</a><a class="btn" href="https://www.google.com/android/find/" target="_blank" rel="noopener">Es un Android</a></div>`],
    ['Bloqueá las tarjetas y las billeteras', 'Desde la app del banco en otro teléfono, o llamando al número de atención desde el exterior de cada tarjeta. También Mercado Pago.'],
    ['Pedí la baja de la línea', 'Tu empresa de celular bloquea el chip o la eSIM, así nadie recibe tus códigos por mensaje.'],
    ['Cambiá la clave del correo', 'Es la que permite recuperar todas las demás.'],
    ['Si lo robaron, hacé la denuncia', 'No vayas a buscarlo aunque lo veas en el mapa: mostrale la ubicación a la policía.', html`${urgente(p, /polic/i)}${telefonos(lista(p, 'policia'))}`],
    ['Seguí usando la app', 'Entrá con tu usuario desde cualquier teléfono. Los pasajes también los tienen los demás en Documentos.']])}</section>${asistencia()}${fuentes([['Apple', 'https://support.apple.com/es-lamr/101593'], ['Google', 'https://support.google.com/accounts/answer/6160491?hl=es-419']])}`,
  salud(p) {
    const n = now(), l = camas(n.day || '', 1).filter(x => n.name === 'durante' && x.checkin_date <= n.day);
    return html`<section><h2 class="h">SI ES GRAVE, LLAMÁ YA</h2>${urgente(p, /^$|general|m[eé]dic|ambul|rescate/i)}<p>Dolor fuerte en el pecho, falta de aire, desmayo, un golpe en la cabeza o mucho sangrado. Decí primero dónde están y después qué pasó.</p>${l.length ? html`<p class="dim">Si están en el alojamiento, la dirección es esta:</p>${l.map(cama)}` : ''}</section>
    ${lista(p, 'medico') ? html`<section><h2 class="h">SI PUEDE ESPERAR UN POCO</h2>${telefonos(lista(p, 'medico'))}</section>` : ''}${asistencia()}
    <section><h2 class="h">ADEMÁS</h2>${pasos([['Avisá a la asistencia al viajero', 'Si la tenés, llamala antes de ir a una clínica o de pagar. Si es una urgencia, primero atendete.'], ['Llevá pasaporte y medicación', 'Mostrá los remedios que tomás y decí si hay alergias.', html`<a class="btn ghost" href="#/mas/frases">Frases para el médico</a>`], ['Pedí factura e informe', 'Sin los dos no se puede pedir el reintegro.']])}</section>${revisado(contactos().find(g => g.body.cc === p?.cc))}`;
  },
};
const pills = (l, p, base) => l.length > 1 ? html`<nav class="pills" aria-label="País">${l.map(x => html`<a href="${base}?pais=${x.cc}" aria-current="${String(x === p)}">${x.nombre}</a>`)}</nav>` : '';
export function page(tema, q) {
  const l = paises(), p = l.find(x => x.cc === q.get('pais')) || l.find(x => x.cc === now().city?.country_code) || l[0], base = '#/mas/ayuda' + (tema ? '/' + tema : ''), con = p && q.get('pais') ? `?pais=${p.cc}` : '';
  if (tema) { if (!Object.hasOwn(TEMAS, tema)) return gone(); return html`${head(TEMAS[tema][1].toUpperCase(), 'QUÉ HACER')}<div class="pad auxilios">${['pasaporte', 'celular', 'salud'].includes(tema) ? pills(l, p, base) : ''}${PAGINAS[tema](p, q)}</div>`; }
  const g = contactos().find(g => g.body.cc === p?.cc);
  return html`${head('ALGO SALIÓ MAL')}<div class="pad auxilios">${pills(l, p, base)}${p ? html`<section><h2 class="h">EMERGENCIAS EN ${p.nombre.toUpperCase()}</h2>${urgente(p)}</section>` : ''}
  <section><h2 class="h">¿QUÉ PASÓ?</h2><div class="list">${Object.entries(TEMAS).map(([k, [i, t, s]]) => html`<a class="line" href="#/mas/ayuda/${k}${con}">${icon(i, 'lime')}<span><b>${t}</b><small>${s}</small></span>${icon('next')}</a>`)}</div></section>
  ${asistencia()}${consulado(p)}${g?.body.policia ? html`<section class="contact"><h2 class="h">DENUNCIAS Y ROBOS</h2>${telefonos(g.body.policia)}</section>` : ''}<p class="dim">Funciona sin conexión. Para llamar hace falta señal; el 112 anda con la de cualquier empresa.</p></div>`;
}
