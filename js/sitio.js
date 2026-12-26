// Cuando llega información nueva, la pantalla se vuelve a dibujar en el mismo lugar: lo que se leía sigue a la vista,
// las secciones abiertas siguen abiertas, las fotos en la misma lámina y lo escrito en los buscadores no se pierde.
const label = e => (e.querySelector('summary') || e).textContent.replace(/\s+/g, ' ').trim().slice(0, 80);
/** Nombre estable de cada elemento: su etiqueta más el número de orden entre los que se llaman igual. */
function named(root, sel, key) { const n = new Map(), m = new Map(); for (const e of root.querySelectorAll(sel)) { const k = key(e), i = n.get(k) || 0; n.set(k, i + 1); m.set(`${k}#${i}`, e); } return m; }
const ROWS = '.slides,.fact-row,.pills', LINES = 'h1,h2,h3,li,summary,p,dt,.line,.stop,.btn', FIELDS = 'input[id]:not([type=file]),textarea[id],select[id]';
const kind = e => e.className || e.tagName, line = e => e.tagName + label(e);
/** Anota cómo está la pantalla. Devuelve la función que la deja igual después de redibujarla. */
export function holdView(main) {
  const open = new Map([...named(main, 'details', label)].map(([k, e]) => [k, e.open])), rows = new Map([...named(main, ROWS, kind)].map(([k, e]) => [k, e.scrollLeft]));
  const fields = new Map([...main.querySelectorAll(FIELDS)].map(e => [e.id, e.value])), near = [];
  if (scrollY > 0) for (const [k, e] of named(main, LINES, line)) { const r = e.getBoundingClientRect(); if (r.height && r.top >= 0 && r.top < innerHeight) near.push([k, r.top]); }
  return () => {
    for (const [k, e] of named(main, 'details', label)) if (open.has(k)) e.open = open.get(k);
    for (const [k, e] of named(main, ROWS, kind)) if (rows.has(k)) e.scrollLeft = rows.get(k);
    for (const e of main.querySelectorAll(FIELDS)) if (fields.has(e.id) && e.value !== fields.get(e.id)) { e.value = fields.get(e.id); e.dispatchEvent(new Event('input', { bubbles: true })); }
    const now = named(main, LINES, line), hit = near.find(([k]) => now.get(k)?.getClientRects().length); // lo primero que se veía y sigue estando
    if (hit) scrollTo({ top: scrollY + now.get(hit[0]).getBoundingClientRect().top - hit[1], behavior: 'instant' });
  };
}
