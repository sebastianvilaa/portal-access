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

const uk = {
  source: 'National Rail', name: 'Reino Unido',
  // Darwin solo muestra las dos horas siguientes, contadas desde ahora.
  pedir: (t, key, at, base) => ({ url: `${base || 'https://api1.raildata.org.uk/1010-live-departure-board-dep1_2/LDBWS/api/20220120'}/GetDepBoardWithDetails/${encodeURIComponent(t.desde)}?numRows=10&filterCrs=${encodeURIComponent(t.hasta)}&filterType=to&timeOffset=${Math.max(-119, Math.min(119, Math.round((new Date(t.at) - at) / 6e4) - 20))}&timeWindow=60`, headers: { 'x-apikey': key } }),
  leer(body, t) {
    const b = JSON.parse(body), s = (b.trainServices || []).find(x => x.std === t.starts); if (!s || local(b.generatedAt, t.tz)?.slice(0, 10) !== t.day) return null;
    const when = v => v === 'On time' ? null : HM.test(v ?? '') ? v : undefined, set = `${t.day}T${t.starts}`, etd = when(s.etd);
    const stop = (s.subsequentCallingPoints || []).flatMap(l => l.callingPoint || []).find(c => c.crs === t.hasta), st = HM.test(stop?.st ?? '') ? later(t.day, t.starts, stop.st) : null, et = when(stop?.et);
    const off = s.isCancelled === true || s.etd === 'Cancelled';
    return { status: off ? 'cancelled' : 'scheduled', unknown: !off && s.etd === 'Delayed', dep: side(set, off || s.etd === 'Delayed' ? null : etd ? later(t.day, t.starts, etd) : set, s.platform), arr: side(st, off || !st || stop.et === 'Delayed' || stop.et === 'Cancelled' ? null : et ? later(st.slice(0, 10), stop.st, et) : st) };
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

const plain = s => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), hhmm = v => /^\d{6}$/.test(v ?? '') ? `${v.slice(0, 2)}:${v.slice(2, 4)}` : null;
const fr = {
  source: 'SNCF', name: 'Francia',
  pedir: (t, key) => { const z = d => d.toISOString().replace(/[-:]|\.\d+/g, ''), a = new Date(t.at); return { url: `https://api.sncf.com/v1/coverage/sncf/vehicle_journeys?headsign=${encodeURIComponent(t.numero)}&since=${z(new Date(a - 6 * 36e5))}&until=${z(new Date(+a + 12 * 36e5))}&count=20&disable_geojson=true`, headers: { Authorization: 'Basic ' + btoa(key + ':') } }; },
  leer(body, t) {
    const b = JSON.parse(body), at = (l, n) => (l || []).find(s => plain(s.stop_point?.name).includes(plain(n)));
    for (const v of b.vehicle_journeys || []) {
      const a = at(v.stop_times, t.desde), z = at(v.stop_times, t.hasta); if (!a || !z || hhmm(a.departure_time) !== t.starts) continue;
      const mine = (b.disruptions || []).filter(d => (v.disruptions || []).some(r => r.id === d.id) && (d.application_periods || []).some(p => (p.begin || '').slice(0, 8) <= t.day.replaceAll('-', '') && (p.end || '9').slice(0, 8) >= t.day.replaceAll('-', '')));
      const hits = mine.flatMap(d => d.impacted_objects || []).filter(o => !o.pt_object?.trip || !v.trip || o.pt_object.trip.id === v.trip.id).flatMap(o => o.impacted_stops || []), ia = at(hits, t.desde), iz = at(hits, t.hasta);
      const off = mine.some(d => d.severity?.effect === 'NO_SERVICE') || ia?.departure_status === 'deleted' || iz?.arrival_status === 'deleted', set = `${t.day}T${t.starts}`, end = hhmm(z.arrival_time) && later(t.day, t.starts, hhmm(z.arrival_time));
      const dep = hhmm(ia?.amended_departure_time), arr = hhmm(iz?.amended_arrival_time);
      return { status: off ? 'cancelled' : 'scheduled', unknown: false, dep: side(set, off ? null : dep ? later(t.day, t.starts, dep) : set), arr: side(end, off || !end ? null : arr ? later(end.slice(0, 10), end.slice(11), arr) : end) };
    }
    return null;
  },
};
export const REDES = { uk, ch, fr };
