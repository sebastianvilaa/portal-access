// Medición de pantallas con letra ampliada, zoom y teléfono acostado. Todo es simulado en Chromium: no reemplaza un teléfono real.
/** Amplía por separado cada tamaño de letra, también los que están en px o vw: así lo hacen Firefox y el WebView de Android. */
export const zoomText = k => {
  document.documentElement.style.setProperty('--tz', k); if (window.zoomed) return; window.zoomed = true;
  const walk = rules => { for (const r of rules) {
    if (r.cssRules?.length) walk(r.cssRules); if (!r.style) continue;
    const m = /^(?:(\d{3}) )?(.+?)(?:\s*\/\s*([\d.a-z]+))? (var\(--(?:big|mid)\)|Barlow.*|ui-mono.*)$/.exec(r.style.getPropertyValue('font').trim()), size = m ? m[2] : r.style.fontSize;
    if (!/rem|px|vw|vmin/.test(size) || /\d%/.test(size)) continue;
    if (m) r.style.setProperty('font', `${m[1] || 400} calc((${size})*var(--tz,1))/${m[3] || 'normal'} ${m[4]}`); else r.style.setProperty('font-size', `calc((${size})*var(--tz,1))`);
  } };
  for (const s of document.styleSheets) try { walk(s.cssRules); } catch { /* hoja de otro origen */ }
};
/** Lista de problemas visibles: contenido que se sale, textos cortados, textos que se pisan y nombres del menú fuera de su lugar. */
export const problems = () => {
  const W = document.documentElement.clientWidth, root = document.querySelector('dialog[open]') || document.body, out = new Set(), items = [];
  const say = (what, e, more = '') => out.add(`${what}: ${e.tagName.toLowerCase()}.${e.className} "${e.textContent.trim().slice(0, 30)}" ${more}`);
  const slider = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return p; return null; };
  if (document.documentElement.scrollWidth > W + 1) say('desborde', document.body, document.documentElement.scrollWidth - W + ' px');
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; n = walk.nextNode();) {
    const e = n.parentElement; if (!n.data.trim() || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest('.vh,option,.maplibregl-map,script,style,#off') || root === document.body && e.closest('dialog')) continue;
    const g = document.createRange(); g.selectNodeContents(n); const rects = [...g.getClientRects()].filter(r => r.width > 1), sc = slider(e), slack = parseFloat(getComputedStyle(e).fontSize) * 0.22 + 1;
    for (const r of rects) {
      if (!sc && (r.right > W + 1.5 || r.left < -1.5)) say('fuera de la pantalla', e);
      for (let p = e; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.position === 'fixed' || p.matches('dialog')) break; if (!/hidden|clip/.test(s.overflowY)) continue; const b = p.getBoundingClientRect(); if (r.top < b.top - slack || r.bottom > b.bottom + slack || !sc && (r.right > b.right + 1.5 || r.left < b.left - 1.5)) say('cortado', e); }
      const a = e.closest('#tabs a')?.getBoundingClientRect(); if (a && (r.left < a.left - 1 || r.right > a.right + 1 || r.bottom > a.bottom + 2)) say('menú', e);
      items.push({ e, sc, fixed: !!e.closest('#tabs,#toast'), l: r.left + 1, r: r.right - 1, t: r.top + r.height * 0.24, b: r.bottom - r.height * 0.24 });
    }
  }
  items.sort((a, b) => a.t - b.t);
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length && items[j].t < items[i].b; j++) {
    const a = items[i], b = items[j]; if (a.e === b.e || a.fixed !== b.fixed || a.sc !== b.sc) continue;
    if ([a.e, b.e].every(e => e.matches('.count strong,.count em'))) continue; // DÍAS sobre el número es parte del diseño
    if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2) say('se pisan', a.e, `con "${b.e.textContent.trim().slice(0, 30)}"`);
  }
  return [...out];
};
