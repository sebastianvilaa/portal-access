// Entiende un ticket ya leído: importe, moneda, fecha, comercio y rubro. Todo es una propuesta que la persona confirma.
/** Transporte es ir de una ciudad a otra; Traslados, moverse dentro de una, también hasta el aeropuerto. */
export const RUBROS = ['Comidas', 'Traslados', 'Transporte', 'Actividades', 'Alojamiento', 'Compras', 'Otros'];
/** Como se guardaba antes, o como puede llegar escrito, y su nombre de hoy. */
export const actual = c => ({ Comida: 'Comidas', Traslado: 'Traslados', Transportes: 'Transporte', Excursiones: 'Actividades', 'Excursiones y actividades': 'Actividades', Alojamientos: 'Alojamiento' })[c] || c;
export const MONEDAS = ['EUR', 'GBP', 'CHF', 'USD', 'ARS'];
const PAIS = { GB: 'GBP', CH: 'CHF', LI: 'CHF', AR: 'ARS', US: 'USD', AD: 'EUR', AT: 'EUR', BE: 'EUR', CY: 'EUR', DE: 'EUR', EE: 'EUR', ES: 'EUR', FI: 'EUR', FR: 'EUR', GR: 'EUR', HR: 'EUR', IE: 'EUR', IT: 'EUR', LT: 'EUR', LU: 'EUR', LV: 'EUR', MC: 'EUR', MT: 'EUR', NL: 'EUR', PT: 'EUR', SI: 'EUR', SK: 'EUR' };
/** La moneda que se usa en una ciudad, o null si no se conoce. */
export const monedaDe = c => PAIS[c?.country_code] || null;
const llano = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Un importe como lo escribe cualquiera: «12,50», «1.234,50», «1,234.50», «12». Lo que no se entiende es null, nunca 0. */
export function importe(t) {
  let s = String(t ?? '').replace(/[^\d.,'’\s-]/g, '').replace(/['’\s]/g, ''); if (!/^\d[\d.,]*$/.test(s)) return null;
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(',')), dec = last < 0 ? 0 : s.length - last - 1, both = s.includes('.') && s.includes(','), many = (s.match(/[.,]/g) || []).length > 1;
  // Tres cifras después del único separador son miles («1.500»); si no, son centavos.
  if (last >= 0 && dec > 0 && dec < 3 && (both || !many || /^\d{1,3}([.,]\d{3})+[.,]\d\d$/.test(s))) s = s.slice(0, last).replace(/[.,]/g, '') + '.' + s.slice(last + 1); else if (last >= 0 && dec !== 3 && dec !== 0) return null; else s = s.replace(/[.,]/g, '');
  const n = Math.round(Number(s) * 100) / 100; return n > 0 && n < 1e8 ? n : null;
}

// Palabras de los tickets en los idiomas del viaje y algunos vecinos. Van sin tildes y en minúscula.
const TOTAL = [[/\b(grand total|total (to pay|due|a pagar|a payer|ttc|eur|gbp|chf|importe|factura|general|geral|net|amount|payable|fare|price|cost|paid|dovuto|complessivo)|importe total|total importe|amount (due|payable|paid)|balance (due|to pay)|balance|to pay|a pagar|a payer|net a payer|montant (du|ttc|total)|te betalen|totaal te betalen|zu zahlen|zu bezahlen|gesamtbetrag|gesamtsumme|rechnungsbetrag|endbetrag|endsumme|totale complessivo|da pagare)\b/, 5], [/\b(total|totaal|totale|summe|gesamt|betrag|importe|montant|amount|somme|suma)\b|^t[o0]ta[l1i]\b|^s ?u ?m ?m ?e\b/, 4]];
const NO = /\b(sub ?-?total\w*|sous ?-?total|subtotaal|zwischensumme|parcial|imponibile|imponible|base|neto|netto\w*|net 1|total (ht|items?|savings?|saved|articulos|articles|iva|vat|tax|tva|mwst|btw|h\.?t|sans|sin|excl\w*|number|discount|descuento|points)|ohne|excl\w*|hors|ahorro|you saved|savings?|ruckgeld|rueckgeld|cambio|change|rendu|monnaie|retour|wisselgeld|resto|vuelto|entregado|tendered|recibido|recu|gegeben|tip|gratuity|propina|suggested|gift aid|per person|por persona|deposit|pfand)\b/;
const IMPUESTO = /\b(vat|iva|tva|mwst|mw-?steuer|ust|btw|tax|taxe|impuesto|steuer|omzet|igic|service charge|servicio|service)\b|%/;
const PAGO = /\b(visa|master ?card|maestro|amex|american express|debit|credit|card|contactless|carte( bancaire)?|cb|tarjeta|karte|girocard|ec-?cash|elv|pin(betaling)?|bankpas|bancontact|carta|twint|apple pay|google pay|sale|payment|paid|paye|pagado|zahlung|bezahlt|importe)\b/;
const EFECTIVO = /\b(ontvangen|received|cash|efectivo|bar|especes|contanti|kontant|contant|entregado|recibido|tendered|gegeben|recu)\b/, VUELTO = /\b(change|cambio|ruckgeld|rueckgeld|rendu|monnaie|wisselgeld|retour kontant|resto|vuelto|a devolver|devolucion|zuruck)\b/;
const NUM = /(?<![\d.,:/-])(\d{1,3}(?:[.,' ]\d{3})+[.,]\d{2}|\d{1,6} ?[.,] ?\d{2})(?![\d]|[.,:/]\d)/g;
/** Importes con centavos de un renglón, con lo que el lector suele confundir ya corregido. */
function numeros(t) {
  const s = t.replace(/(\d)[.,:;]{2,}(\d\d)\b/g, '$1.$2').replace(/(?<=[\d.,])[oO](?=[\d.,\s]|$)|(?<=^|[\s£€$])[oO](?=[.,]\d)/g, '0').replace(/(?<=\d)[lI](?=[\d.,])/g, '1').replace(/([\d.,]\d)\s*%/g, ' % ').replace(/(\d)([€£$])(\d\d)\b/g, '$1.$3');
  return [...s.matchAll(NUM)].map(m => importe(m[1].replace(/ (?=[.,])|(?<=[.,]) /g, ''))).filter(n => n != null);
}
function total(filas) {
  const v = new Map(), add = (n, p, i) => { const o = v.get(n) || { n, p: 0, i }; o.p += p; o.i = i; v.set(n, o); }, veces = {}; let bar = [], back = [], sub = [];
  const l = filas.map((f, i) => ({ i, k: llano(f.t).replace(/_/g, ' '), n: numeros(f.t), alto: f.alto || 0 })), alto = [...l].map(f => f.alto).sort((a, b) => a - b)[l.length >> 1] || 1;
  for (const f of l) for (const n of new Set(f.n)) veces[n] = (veces[n] || 0) + 1;
  l.forEach((f, j) => {
    if (EFECTIVO.test(f.k)) bar.push(...f.n); if (VUELTO.test(f.k)) back.push(...f.n); if (/\bsub ?-?tota|zwischens|sous/.test(f.k)) sub.push(...f.n);
    const kind = TOTAL.find(([r]) => r.test(f.k)), no = NO.test(f.k), tax = IMPUESTO.test(f.k) && !/incl|ttc|c\/iva|con iva/.test(f.k);
    if (kind && !no) {
      // El importe puede haber quedado en el renglón de abajo o en el de arriba, si el papel está torcido.
      let n = f.n, p = kind[1] - (tax ? 2.5 : 0); if (!n.length) { const s = l[j + 1], q = l[j - 1]; if (s?.n.length === 1 && !/[a-z]{3}/.test(s.k.replace(/eur|gbp|chf|usd/g, ''))) { n = s.n; p -= 0.5; } else if (q?.n.length === 1 && !/[a-z]{3}/.test(q.k)) { n = q.n; p -= 1; } }
      if (n.length) add(n.at(-1), p + (f.alto > alto * 1.3 ? 1 : 0), j);
    } else if (PAGO.test(f.k) && !no && f.n.length) add(f.n.at(-1), 2, j);
    else if (f.n.length === 1 && f.alto > alto * 1.45 && !no && !tax) add(f.n[0], 1.5, j);
  });
  for (const o of v.values()) { if (veces[o.n] > 1) o.p += 0.75; if (sub.includes(o.n)) o.p -= 0.25; for (const a of bar) for (const b of back) if (Math.abs(a - b - o.n) < 0.005) o.p += 3; }
  // Sin la palabra «total», lo pagado menos el vuelto; y si no, lo más grande, sin ninguna seguridad.
  if (![...v.values()].some(o => o.p >= 3)) for (const a of bar) for (const b of back) if (a > b) add(Math.round((a - b) * 100) / 100, 4, 0);
  const best = [...v.values()].sort((a, b) => b.p - a.p || b.n - a.n)[0], all = l.flatMap(f => NO.test(f.k) || EFECTIVO.test(f.k) ? [] : f.n);
  if (!best) return all.length ? { n: Math.max(...all), seguro: false } : null;
  const rival = [...v.values()].filter(o => o !== best && o.p > best.p - 1.25);
  return { n: best.n, seguro: best.p >= 4 && !rival.length && filas[best.i].fe > 0.75 };
}

const SIGNO = [['GBP', /£|\bgbp\b|\bpounds?\b/g], ['CHF', /\bchf\b|\bsfr\b|\bfr\.(?= ?\d)/g], ['ARS', /\bars\b|\bcuit\b/g], ['EUR', /€|\beuros?\b|\beur\b/g], ['USD', /\busd?\b|us\$|u\$s/g]];
function moneda(t, local) {
  const c = SIGNO.map(([m, r]) => [m, (t.match(r) || []).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]); if (!c.length) return /\$/.test(t) && !local ? 'USD' : null;
  // En Suiza muchos tickets agregan el equivalente en euros: si aparece la moneda del lugar, es esa.
  return c.find(x => x[0] === local)?.[0] || c[0][0];
}

const MES = ['jan|ene|gen|janv', 'feb|fev|fevr', 'mar|mrz|marz|mars|maa', 'apr|abr|avr|avril', 'may|mai|mei|mag|mayo', 'jun|juin|giu|junio', 'jul|juil|lug|julio', 'aug|ago|aout', 'sep|sept|set', 'oct|okt|ott', 'nov', 'dec|dic|dez'].map(r => new RegExp(`^(${r})`));
/** La fecha del ticket, si es creíble: no puede ser futura ni de hace más de dos meses. */
function fecha(t, hoy) {
  const out = [], dia = (y, m, d) => { y = +y; if (y < 100) y += 2000; const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, x = new Date(s + 'T12:00:00Z'); if (!isNaN(x) && x.toISOString().slice(0, 10) === s) { const n = (Date.parse(hoy) - Date.parse(s)) / 864e5; if (n >= -1 && n <= 60) out.push(s); } };
  for (const m of t.matchAll(/(?<!\d)(20\d\d)[-/.](\d\d?)[-/.](\d\d?)(?!\d)/g)) dia(m[1], m[2], m[3]);
  for (const m of t.matchAll(/(?<!\d)(\d\d?) ?[-/.,] ?(\d\d?) ?[-/.,] ?(20\d\d|\d\d)(?!\d)/g)) dia(m[3], m[2], m[1]);
  for (const m of t.matchAll(/(?<!\d)(\d\d) (\d\d) (20\d\d)(?!\d)/g)) dia(m[3], m[2], m[1]);
  for (const m of t.matchAll(/(?<!\d)(\d\d?)(?:st|nd|rd|th|\.)?[ \-/.]*(?:de )?([a-z]{3,9})\.?[ \-/.,']*(?:de )?(20\d\d|\d\d)(?!\d)/g)) { const n = MES.findIndex(r => r.test(m[2])); if (n >= 0) dia(m[3], n + 1, m[1]); }
  for (const m of t.matchAll(/\b([a-z]{3,9})\.? (\d\d?)(?:st|nd|rd|th)?,? (20\d\d)(?!\d)/g)) { const n = MES.findIndex(r => r.test(m[1])); if (n >= 0) dia(m[3], n + 1, m[2]); }
  return out[0] || null;
}

const PISTAS = [ // con igual puntaje gana la primera: «taxi al hotel» es un traslado
  ['Traslados', /\b(taxi|cab|uber|bolt|freenow|cabify|metro|subte|underground|tube|tfl|bus|autobus|tram|tranvia|luas|dart|emt|leap|oyster|traslado|transfer|shuttle|al aeropuerto|airport express|heathrow express|gatwick express|stansted express|aerobus|aircoach|airlink)\b/],
  ['Alojamiento', /\b(hotel|hostel|hostal|b&b|guest ?house|airbnb|booking|apartment|apart\w*|auberge|room charge|city tax|kurtaxe|taxe de sejour)\b/],
  ['Transporte', /\b(train|trains|rail\w*|tren|coach|flixbus|megabus|irish rail|sbb|cff|bls|sncf|ter|cfl|renfe|lner|avanti|scotrail|northern|gare|bahn\w*|seilbahn|fahrkarte|parking|parkhaus|garage|peaje|peage|maut|toll|petrol|diesel|gasolina|benzin|essence|fuel|ferry|vuelo|flight|airlines?|iberia|ryanair|easyjet|volotea|vueling|aer lingus)\b/],
  ['Actividades', /\b(museum|museo|musee|gallery|galeria|castle|castillo|chateau|cathedral|catedral|abbey|minster|palace|palacio|tour|tours|excursion|entradas?|admission|admit|exhibition|theatre|teatro|cinema|cine|zoo|tower|stadium|distillery|experience)\b/],
  ['Comidas', /\b(restaurante?|ristorante|brasserie|bistro\w*|cafe|cafeteria|caffe|coffee|costa|starbucks|pret|greggs|pub|bar|inn|tavern\w*|tapas|cerveceria|pizz\w*|trattoria|burger|mcdonald\w*|kfc|nando\w*|five guys|subway|bakery|boulangerie|panaderia|backerei|baeckerei|konditorei|patisserie|gelat\w*|helad\w*|grill|kitchen|food|takeaway|deli|sushi|noodle|fish|chips|pint|lager|ale|beer|bier|biere|cerveza|cana|vino|wine|wein|menu|table|tisch|mesa|couverts?|covers|comensales|gaste|tesco|sainsbury\w*|waitrose|asda|morrisons|co-?op|lidl|aldi|marks & spencer|m&s|spar|centra|supervalu|dunnes|mercadona|carrefour\w*|monoprix|franprix|casino|auchan|leclerc|dia|ahorramas|migros\w*|denner|volg|cactus|delhaize|albert heijn|supermar\w*|supermercado|alimentacion|grocer\w*|groceries|brot|kase|fromage|sandwich|almuerzo|cena|desayuno|merienda|comida|lunch|dinner|breakfast|helado|birra|empanadas?|super)\b/],
  ['Compras', /\b(shop|store|tienda|boutique|souvenir\w*|gift|regalos?|h&m|zara|primark|uniqlo|decathlon|boots|superdrug|pharma\w*|farmacia|apoth\w*|drogerie|dm|fnac|ikea|hema|media ?markt|bookshop|libreria|waterstones|ropa|remera)\b/]];
/** El rubro según las palabras que aparecen. Las primeras líneas, donde está el nombre, pesan más. */
export function rubro(texto, nombre = '') {
  const a = llano(nombre), b = llano(texto), l = PISTAS.map(([k, r]) => { const g = new RegExp(r.source, 'g'); return [k, (a.match(g) || []).length * 4 + Math.min(3, new Set(b.match(g) || []).size)]; }).sort((x, y) => y[1] - x[1]);
  return l[0][1] ? l[0][0] : null;
}

const DATO = /\d{4,}|\b(tel|telf|telefono|phone|fax|www|http|vat|iva|nif|cif|tva|siret|ust|mwst|btw|receipt|recibo|rekening|kopie|ticket|factura|rechnung|quittung|kassenbon|invoice|facture|bill|check|date|fecha|datum|time|hora|table|mesa|tisch|server|cashier|caja|kasse|caisse|store|filiaal|welcome|bienvenid\w*|bienvenue|willkommen|thank\w*|gracias|merci|danke|customer|cliente|copy|copia|merchant|original|duplicate|simplificada)\b|@|\.(com|co|es|fr|ch|de|ie|lu|uk|nl)\b/, CALLE = /\b(street|st|road|rd|lane|ln|avenue|ave|square|sq|place|calle|c\/|plaza|avda|avenida|paseo|rue|quai|strasse|str|gasse|platz|weg|straat|bvd|boulevard)\b|strasse|straat|\d{1,3}\s*$|^\d/;
/** El nombre del comercio: entre los primeros renglones, el que mejor parece un nombre. El tamaño de la letra ayuda. */
function comercio(filas) {
  const top = filas.slice(0, 8), hs = filas.map(f => f.alto || 1).sort((a, b) => a - b), m = hs[hs.length >> 1] || 1; let best = null;
  top.forEach((f, i) => { const k = llano(f.t), letras = (k.match(/[a-z]/g) || []).length; if (letras < 3 || letras < k.replace(/\s/g, '').length * 0.6 || f.fe < 0.8 || DATO.test(k) || numeros(f.t).length) return; const p = 3 - i * 0.6 + Math.min(3, (f.alto || 1) / m - 1) * 2 - (CALLE.test(k) ? 2.5 : 0); if (p > 0 && (!best || p > best.p)) best = { p, t: f.t }; });
  if (!best) return null; const t = best.t.replace(/\s+/g, ' ').replace(/^[^\p{L}\d]+|[^\p{L}\d.)]+$/gu, '').slice(0, 60);
  return t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s\-/&('.])(\p{L})/gu, (a, b, c) => b + c.toUpperCase()).replace(/'S\b/g, "'s") : t;
}

/** `filas`: renglones del lector. `local`: la moneda del lugar. `hoy`: AAAA-MM-DD.
 *  `seguro` dice si el total está respaldado por el propio ticket; si no, hay que mirarlo con más atención. */
export function entender(filas, { local = null, hoy }) {
  const t = llano(filas.map(f => f.t).join('\n')), s = total(filas), nombre = comercio(filas);
  return { importe: s?.n ?? null, seguro: !!s?.seguro, moneda: moneda(t, local), fecha: fecha(t, hoy), nombre, rubro: rubro(t, nombre || '') };
}
