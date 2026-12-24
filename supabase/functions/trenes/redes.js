// Una red por país. Cada una arma su pedido (pedir) y entiende la respuesta (leer). Sin el tren exacto, leer devuelve null: nunca otro.
// Tren: { red, desde, hasta, numero, day, starts, tz }. desde y hasta son los códigos o nombres que usa cada red.
const text = v => v == null || v === '' ? null : String(v).slice(0, 20);
/** Hora local AAAA-MM-DDTHH:MM de un instante. */
const local = (iso, tz) => { const d = new Date(iso ?? NaN); return isNaN(+d) ? null : new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(d).replace(' ', 'T'); };
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
/** Minutos entre dos horas locales. Cruza la medianoche hacia el lado más corto. */
const gap = (a, b) => { const d = mins(b.slice(-5)) - mins(a.slice(-5)); return d < -720 ? d + 1440 : d > 720 ? d - 1440 : d; };
const later = (day, from, to) => { const next = gap(from, to) > 0 && mins(to) < mins(from), d = new Date(day + 'T00:00Z'); if (next) d.setUTCDate(d.getUTCDate() + 1); return `${d.toISOString().slice(0, 10)}T${to}`; };
const side = (scheduled, estimated, platform = null, actual = null) => ({ scheduled, estimated, actual, delay: scheduled && (actual || estimated) ? gap(scheduled, actual || estimated) : null, platform: text(platform) });
const HM = /^\d\d:\d\d$/;
/** La base manda en at la hora que interesa: la de salida o, ya en viaje, la de llegada. */
const arriving = t => local(t.at, t.tz) !== `${t.day}T${t.starts}`;

// Tablero de llegadas y salidas de National Rail (Darwin), por Rail Data Marketplace. Cubre desde dos horas antes hasta dos después de ahora.
// Cerca de la salida se mira la estación de origen; cerca de la llegada (at es la hora de llegada), la de destino.
const UK = 'https://api1.raildata.org.uk/1010-live-arrival-and-departure-boards-arr-and-dep1_1/LDBWS/api/20220120';
const why = v => { const s = typeof v === 'string' ? v : v?.value; return s ? s.replace(/\s+/g, ' ').trim().slice(0, 200) : null; };
const uk = {
  source: 'National Rail Enquiries', name: 'Reino Unido',
  pedir(t, key, at, base) {
    const end = arriving(t), from = Math.round((new Date(t.at) - at) / 6e4) - (end ? 60 : 20), [here, there] = end ? [t.hasta, t.desde] : [t.desde, t.hasta];
    return { url: `${base || UK}/GetArrDepBoardWithDetails/${encodeURIComponent(here)}?numRows=10&filterCrs=${encodeURIComponent(there)}&filterType=${end ? 'from' : 'to'}&timeOffset=${Math.max(-119, Math.min(119, from))}&timeWindow=120`, headers: { 'x-apikey': key } };
  },
  leer(body, t) {
    const b = JSON.parse(body); if (!b.generatedAt) throw new Error('formato');
    if (!(Math.abs(new Date(b.generatedAt) - new Date(t.at)) < 12 * 36e5)) return null;
    // Horas: "On time", "10:55", a veces "10:55*", o una palabra (Delayed, Cancelled, No report).
    const end = arriving(t), set = `${t.day}T${t.starts}`, hm = v => HM.test((v ?? '').slice(0, 5)) ? v.slice(0, 5) : null, time = (v, base) => v === 'On time' ? base : hm(v) && base ? later(base.slice(0, 10), base.slice(-5), hm(v)) : null;
    const stops = l => (l || []).flatMap(x => x.callingPoint || []), start = s => stops(s.previousCallingPoints).find(c => c.crs === t.desde && c.st === t.starts), finish = s => stops(s.subsequentCallingPoints).find(c => c.crs === t.hasta);
    // Se reconoce por la hora programada de salida y la parada de destino (el pedido ya filtra por ella: un cancelado puede venir sin paradas); numero (código de empresa o rsid) descarta otra empresa.
    const l = (b.trainServices || []).filter(s => (end ? start(s) && hm(s.sta) : s.std === t.starts && (finish(s) || !stops(s.subsequentCallingPoints).length)) && (!t.numero || s.operatorCode === t.numero || (s.rsid || '').startsWith(t.numero))); if (l.length !== 1) return null;
    const s = l[0], origin = end ? start(s) : { et: s.etd, platform: s.platform }, last = end ? { st: s.sta, et: s.eta, platform: s.platform } : finish(s) || {}, st = hm(last.st) && later(t.day, t.starts, hm(last.st)), gone = v => v === 'Cancelled';
    const off = (!end && s.isCancelled === true) || gone(origin.et) || gone(origin.at) || origin.isCancelled === true, cut = !off && (s.filterLocationCancelled === true && !end || (end && s.isCancelled === true) || gone(last.et) || last.isCancelled === true), no = off || cut;
    const dep = side(set, no ? null : time(origin.et, set), origin.platform, no ? null : time(origin.at, set)), arr = side(st || null, no || !st ? null : time(last.et, st), last.platform), unknown = !no && (end ? last.et : origin.et) === 'Delayed';
    // El motivo de una demora ya recuperada no se muestra. En una cancelación parcial viene en la parada.
    const motivo = no ? why(s.cancelReason) || why(origin.cancelReason) || why(last.cancelReason) : unknown || Math.max(dep.delay, arr.delay) >= 3 ? why(s.delayReason) : null;
    return { status: no ? 'cancelled' : 'scheduled', ...(cut && { corta: true }), ...(end && { tramo: 'arr' }), unknown, ...(motivo && { motivo }), dep, arr };
  },
};

// OJP 2.0 responde XML con prefijos que cambian; alcanza con buscar por nombre de etiqueta.
const all = (xml, tag) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'g'))].map(m => m[1]), one = (xml, tag) => xml && all(xml, tag)[0];
const words = xml => xml == null ? null : xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || null;
const x = s => String(s).replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`);
const ch = {
  source: 'opentransportdata.swiss', name: 'Suiza',
  pedir: (t, key, at) => ({ url: 'https://api.opentransportdata.swiss/ojp20', method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/xml' },
    body: `<?xml version="1.0" encoding="UTF-8"?><OJP xmlns="http://www.vdv.de/ojp" xmlns:siri="http://www.siri.org.uk/siri" version="2.0"><OJPRequest><siri:ServiceRequest><siri:RequestTimestamp>${at.toISOString()}</siri:RequestTimestamp><siri:RequestorRef>portal_prod</siri:RequestorRef><OJPStopEventRequest><siri:RequestTimestamp>${at.toISOString()}</siri:RequestTimestamp><Location><PlaceRef><siri:StopPointRef>${x(t.desde)}</siri:StopPointRef><Name><Text>${x(t.desde)}</Text></Name></PlaceRef><DepArrTime>${new Date(new Date(t.at) - 6e4).toISOString()}</DepArrTime></Location><Params><NumberOfResults>12</NumberOfResults><StopEventType>departure</StopEventType><IncludeOnwardCalls>true</IncludeOnwardCalls><UseRealtimeData>full</UseRealtimeData></Params></OJPStopEventRequest></siri:ServiceRequest></OJPRequest></OJP>` }),
  leer(body, t) {
    const time = (c, k) => { const s = one(c, k); return [local(words(one(s, 'TimetabledTime')), t.tz), local(words(one(s, 'EstimatedTime')), t.tz)]; }, yes = (c, k) => words(one(c, k)) === 'true', set = `${t.day}T${t.starts}`;
    const l = all(body, 'StopEvent').map(e => ({ e, c: one(e, 'ThisCall') })).filter(o => o.c && time(o.c, 'ServiceDeparture')[0] === set && (!t.numero || (words(one(o.e, 'TrainNumber')) || '') === t.numero));
    const goes = o => all(o.e, 'OnwardCall').find(c => (words(one(c, 'StopPointName')) || '').startsWith(t.hasta) || (words(one(c, 'StopPointRef')) || '').includes(t.hasta)), hit = l.find(goes); if (!hit) return null;
    const [ds, de] = time(hit.c, 'ServiceDeparture'), end = goes(hit), [as, ae] = time(end, 'ServiceArrival'), quay = c => words(one(c, 'EstimatedQuay')) || words(one(c, 'PlannedQuay')), off = yes(hit.e, 'Cancelled') || yes(hit.c, 'NotServicedStop');
    return { status: off ? 'cancelled' : 'scheduled', unknown: !off && yes(hit.e, 'UndefinedDelay'), dep: side(ds, off ? null : de || ds, quay(hit.c)), arr: side(as, off ? null : ae || as, quay(end)) };
  },
};

// SNCF publica los trenes de la próxima hora en el punto de acceso nacional de Francia (SIRI Lite), sin clave ni cuenta.
const plain = s => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), bare = s => (s ?? '').replace(/^0+/, '');
const fr = {
  source: 'SNCF, transport.data.gouv.fr', name: 'Francia', libre: true,
  pedir: () => ({ url: 'https://proxy.transport.data.gouv.fr/resource/sncf-siri-lite-estimated-timetable', headers: { Accept: 'application/xml' } }),
  leer(body, t) {
    if (!body.includes('EstimatedTimetableDelivery')) throw new Error('formato');
    const set = `${t.day}T${t.starts}`, at = (c, k) => local(words(one(c, k)), t.tz), quay = (c, k) => { const q = words(one(c, k)); return q === '0' ? null : q; };
    for (const v of body.split('<EstimatedVehicleJourney>').slice(1)) {
      if (!all(v, 'TrainNumberRef').some(n => bare(words(n)) === bare(t.numero))) continue;
      const calls = [...v.matchAll(/<(RecordedCall|EstimatedCall)>([\s\S]*?)<\/\1>/g)].map(m => m[2]), stop = n => calls.findIndex(c => plain(words(one(c, 'StopPointName'))).startsWith(plain(n))), a = stop(t.desde), z = stop(t.hasta);
      if (a < 0 || z <= a || at(calls[a], 'AimedDepartureTime') !== set) continue;
      const from = calls[a], to = calls[z], cut = c => words(one(c, 'Cancellation')) === 'true', off = cut(v.split(/<(?:Recorded|Estimated)Calls>/)[0]) || cut(from) || cut(to), end = at(to, 'AimedArrivalTime');
      return { status: off ? 'cancelled' : 'scheduled', unknown: false, dep: side(set, off ? null : at(from, 'ExpectedDepartureTime') || set, quay(from, 'DeparturePlatformName')), arr: side(end, off ? null : at(to, 'ExpectedArrivalTime') || end, quay(to, 'ArrivalPlatformName')) };
    }
    return null;
  },
};
export const REDES = { uk, ch, fr };
