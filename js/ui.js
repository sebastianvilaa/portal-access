class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);
export const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const val = v => v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(val).join('') : v instanceof Raw ? v.s : esc(v);
/** Plantilla que escapa todo valor salvo otra plantilla. */
export const html = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? val(v[i]) : ''), ''));
export const $ = (s, r = document) => r.querySelector(s);
export const uuid = () => crypto.randomUUID();
const P = {
  home: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 2.5V7M16 2.5V7"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>', folder: '<path d="M3 6.5a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  grid: '<g fill="currentColor" stroke="none"><circle cx="5" cy="5" r="1.7"/><circle cx="12" cy="5" r="1.7"/><circle cx="19" cy="5" r="1.7"/><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/><circle cx="5" cy="19" r="1.7"/><circle cx="12" cy="19" r="1.7"/><circle cx="19" cy="19" r="1.7"/></g>',
  bell: '<path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>', back: '<path d="m15 4-8 8 8 8"/>', next: '<path d="m9 5 7 7-7 7"/>', arrow: '<path d="M4 12h16M13 5l7 7-7 7"/>',
  pin: '<path d="M12 21s7-6.3 7-11.5a7 7 0 0 0-14 0C5 14.700 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.400"/>', ticket: '<path d="M3 7h18v3.500a1.500 1.500 0 0 0 0 3V17H3v-3.500a1.500 1.500 0 0 0 0-3zM14.500 7v10" stroke-dasharray="none"/>',
  nav: '<path d="M21 3 3 10.500l7.500 3L13.500 21z"/>', mark: '<path d="M6 3h12v18l-6-4.500L6 21z"/>', bed: '<path d="M3 19v-6h18v6M3 16.500h18M5 13V6h14v7M8 13v-2.500h8V13"/>',
  plane: '<path d="M10.500 13.500 3 11l1.500-1.500 7.500.500 4.500-4.500c1-1 2.700-1.300 3.200-.800s.200 2.200-.800 3.200L14.500 12.400l.500 7.100L13.500 21z"/>', train: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8 21l2-4M16 21l-2-4M8.500 14h.010M15.500 14h.010"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.500-4.500 3.500-7 8-7s7.500 2.500 8 7"/>', sos: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M7 12h10"/>', chat: '<path d="M4 4h16v12H10l-4 4v-4H4z"/>', search: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>', pint: '<path d="M6 3h12l-1.500 18h-9zM6.500 8h11"/>', swap: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>',
  star: '<path d="m12 3 2.700 5.800 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3.100 1.200-6.200L3 9.600l6.300-.800z"/>', plus: '<path d="M12 4v16M4 12h16"/>', x: '<path d="M5 5l14 14M19 5 5 19"/>', edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/>',
  minus: '<path d="M4 12h16"/>', pause: '<path d="M8 5v14M16 5v14"/>', play: '<path d="M7 4v16l13-8z"/>', sound: '<path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.500 8.500 0 0 1 0 12"/>', image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="m4 18 5.500-5 3.500 3 3-2.500 4 4"/>',
  down: '<path d="M12 3v12M6 10l6 6 6-6M4 21h16"/>', check: '<path d="m4 12.500 5.500 5.500L20 6.500"/>', cam: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>', lock: '<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7.500a4 4 0 0 1 8 0V11"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', cloud: '<path d="M7 18a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.600 1.200A3.500 3.500 0 0 1 17.500 18z"/>', rain: '<path d="M7 14a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.600 1.200A3.500 3.500 0 0 1 17.500 14zM8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  snow: '<path d="M7 14a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.600 1.200A3.500 3.500 0 0 1 17.500 14zM8 18h.010M12 20h.010M16 18h.010"/>',
};
export const icon = (n, cls = '') => raw(`<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || P.mark}</svg>`);
/** Preferencias de este teléfono. No incluyen datos del viaje. */
export const prefs = { get: () => { try { return JSON.parse(localStorage.getItem('prefs')) || {}; } catch { return {}; } }, set: v => { try { localStorage.setItem('prefs', JSON.stringify({ ...prefs.get(), ...v })); } catch { /* modo privado */ } } };
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let tt;
export function toast(msg, action) {
  const t = $('#toast'); t.replaceChildren(document.createTextNode(msg)); t.hidden = false; clearTimeout(tt);
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { t.hidden = true; action.run(); }; t.append(b); }
  if (!action || action.ms) tt = setTimeout(() => { t.hidden = true; }, action?.ms || 4500);
}
let last;
export function sheet(title, body) {
  last = document.activeElement; const d = $('#sheet');
  d.innerHTML = String(html`<header><h2 id="sheet-t">${title}</h2><button class="round" data-act="close" aria-label="Cerrar">${icon('x')}</button></header><div class="sheet-body">${body}</div>`);
  if (!d.open) d.showModal(); return d;
}
export function closeSheet() { const d = $('#sheet'); if (d.open) d.close(); d.replaceChildren(); last?.focus?.(); }
/** Pregunta dentro de la app, sin diálogos del navegador. */
export const ask = (title, text, yes) => new Promise(ok => {
  const d = sheet(title, html`<p>${text}</p><div class="row"><button class="btn ghost" data-v="0">Cancelar</button><button class="btn hot" data-v="1">${yes}</button></div>`);
  d.querySelectorAll('[data-v]').forEach(b => { b.onclick = () => { closeSheet(); ok(b.dataset.v === '1'); }; }); d.addEventListener('close', () => ok(false), { once: true });
});
/** Elegir una foto: cámara o galería, con vista previa. `now` es la foto que ya estaba guardada. */
const photoField = (n, now) => html`<div class="photo" data-photo="${n}"><img alt="Foto elegida" hidden>${now ? html`<p class="dim">Ya tiene una foto. Si elegís otra, la reemplaza.</p>` : ''}<div class="row"><label class="btn ghost cam">${icon('cam')} Sacar foto<input class="vh" type="file" accept="image/*" capture="environment"></label><label class="btn ghost">${icon('image')} Galería<input class="vh" type="file" name="${n}" accept="image/*"></label></div></div>`;
/** Formulario declarativo. fields: [nombre, etiqueta, tipo, opciones|obligatorio] */
export function form(title, fields, values = {}, submit, extra = '') {
  const d = sheet(title, html`<form class="form">${fields.map(([n, l, t = 'text', o]) => {
    const v = values[n] ?? '', id = 'f-' + n;
    if (t === 'check') return html`<label class="check"><input type="checkbox" name="${n}" ${v ? raw('checked') : ''}> ${l}</label>`;
    return html`${t === 'photo' ? html`<span class="lab-t">${l}</span>` : html`<label for="${id}">${l}</label>`}${t === 'select' ? html`<select id="${id}" name="${n}">${o.map(x => { const [k, s] = Array.isArray(x) ? x : [x, x]; return html`<option value="${k}" ${String(k) === String(v) ? raw('selected') : ''}>${s}</option>`; })}</select>`
      : t === 'area' ? html`<textarea id="${id}" name="${n}" rows="4" maxlength="4000">${v}</textarea>`
        : t === 'photo' ? photoField(n, values.photo_path) : html`<input id="${id}" name="${n}" type="${t}" value="${v}" ${t === 'number' ? raw('step="any" min="0" inputmode="decimal"') : ''} ${o === true ? raw('required') : ''}>`}`;
  })}<p class="err" role="alert"></p><button class="btn">Guardar</button>${extra}</form>`);
  const f = $('form', d), chosen = {};
  f.querySelectorAll('[data-photo]').forEach(box => {
    const img = $('img', box), put = file => { if (!file) return; chosen[box.dataset.photo] = file; URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(file); img.hidden = false; };
    box.onchange = e => put(e.target.files[0]); put(values[box.dataset.photo]);
  });
  f.onsubmit = async e => {
    e.preventDefault(); const out = {}, b = $('button', f); b.disabled = true;
    for (const [n, , t] of fields) { const i = f.elements[n]; out[n] = t === 'check' ? i.checked : t === 'photo' ? chosen[n] || null : i.value.trim() === '' ? null : t === 'number' ? Number(i.value) : i.value.trim(); }
    try { await submit(out); closeSheet(); } catch (x) { $('.err', f).textContent = x.message || 'No se pudo guardar.'; } finally { b.disabled = false; }
  };
}
/** Reduce la foto antes de subirla. Volver a codificarla también quita la ubicación y demás metadatos. */
export async function shrink(f, max = 1600) {
  const b = await createImageBitmap(f, { imageOrientation: 'from-image' }), s = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * s); c.height = Math.round(b.height * s); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Error('No se pudo leer la foto.')), 'image/jpeg', 0.82));
}
/** Día en que se sacó la foto (AAAA-MM-DD) según la propia imagen, o null. */
export async function takenOn(f) {
  const v = new DataView(await f.slice(0, 131072).arrayBuffer()), text = (o, n) => { let s = ''; for (let i = 0; i < n && o + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(o + i)); return s; };
  try {
    if (v.getUint16(0) !== 0xffd8) return null;
    for (let o = 2; o < v.byteLength - 10; o += 2 + v.getUint16(o + 2)) {
      if (v.getUint16(o) !== 0xffe1 || text(o + 4, 4) !== 'Exif') continue;
      const t = o + 10, le = v.getUint16(t) === 0x4949, u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
      const find = (dir, tag) => { for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return u32(dir + 10 + i * 12); return null; };
      const sub = find(t + u32(t + 4), 0x8769), at = sub && find(t + sub, 0x9003), m = at && /^(\d{4}):(\d\d):(\d\d)/.exec(text(t + at, 10));
      return m && +m[1] > 1990 ? `${m[1]}-${m[2]}-${m[3]}` : null;
    }
  } catch { /* imagen sin esos datos */ }
  return null;
}
