// Shared drawing for the ready-made set symbols (set-symbols/<set>/): every design in the five rarity colors, styled
// like printed set symbols (rarity gradient, black outline, thin white outer edge so it reads on dark frames).
//
// A design: { title, idea, round, body: [svg shapes filled with the gradient], detail: [marks on top; INK = black, light
// grey on the black common], ribbon: [{d, w}] stroked bands, group: transform, viewBox, fused: outline the body as one
// silhouette }. Detail lines with stroke="OUTLINED" get the gradient with the same outline as the body.
import fs from 'node:fs';

export const FILLS = { common: ['#151515', '#3a3a3a', '#151515'], uncommon: ['#4c6470', '#d7ecf5', '#4c6470'], rare: ['#7a5a1e', '#f6e3a1', '#7a5a1e'], mythic: ['#b4320f', '#f8a33a', '#b4320f'],
  special: ['#4b2a7a', '#c9a6ea', '#4b2a7a'] }; // special: the purple of the default star
export const P = (cx, cy, r, a) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)].map((v) => v.toFixed(2)).join(' ');
export const sector = (cx, cy, r0, r1, a0, a1) => `M${P(cx, cy, r0, a0)} L${P(cx, cy, r1, a0)} A${r1} ${r1} 0 0 1 ${P(cx, cy, r1, a1)} L${P(cx, cy, r0, a1)} A${r0} ${r0} 0 0 0 ${P(cx, cy, r0, a0)} Z`;
export const arc = (cx, cy, r, a0, a1) => `M${P(cx, cy, r, a0)} A${r} ${r} 0 0 1 ${P(cx, cy, r, a1)}`;

export function svg(opt, rarity) {
  const [a, b, c] = FILLS[rarity];
  const shapes = (opt.body || []).join(''), ink = rarity === 'common' ? '#cfcfcf' : '#000';
  // ribbons: a stroked path drawn as white edge, black outline and gradient core, like the filled shapes
  const ribbon = (opt.ribbon || []).map(({ d, w }) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w + 11}" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path d="${d}" fill="none" stroke="#000" stroke-width="${w + 4.5}" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path d="${d}" fill="none" stroke="url(#g)" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  // OUTLINED: short lines in the rarity color with the same black and white edges as the body
  const detail = opt.detail.map((d) => (d.includes('OUTLINED')
    ? d.replace('stroke="OUTLINED" stroke-width="4"', 'stroke="#fff" stroke-width="13"') + d.replace('stroke="OUTLINED" stroke-width="4"', 'stroke="#000" stroke-width="8.5"') + d.replace('stroke="OUTLINED" stroke-width="4"', 'stroke="url(#g)" stroke-width="4"')
    : d.replace(/#000|INK/g, ink))).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="300" viewBox="${opt.viewBox || '-4 -6 128 110'}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="0.5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs>
<g transform="${opt.group || ''}">
<g fill="none" stroke="#fff" stroke-width="11" stroke-linejoin="round">${shapes}</g>
${opt.fused // one silhouette: outline all shapes first, then fill them without strokes so inner edges vanish
    ? `<g fill="#000" stroke="#000" stroke-width="4.5" stroke-linejoin="round">${shapes}</g><g fill="url(#g)" stroke="none">${shapes}</g>`
    : `<g fill="url(#g)" stroke="#000" stroke-width="4.5" stroke-linejoin="round">${shapes}</g>`}
${ribbon}
${detail}
</g>
</svg>
`;
}

/** Write every design × rarity as <dir>/<design>-<rarity>.svg plus options.json (titles for the picker). */
export function writeSet(dir, designs) {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.svg') || f === 'options.json') fs.rmSync(`${dir}/${f}`);
  for (const [key, opt] of Object.entries(designs)) for (const r of Object.keys(FILLS)) fs.writeFileSync(`${dir}/${key}-${r}.svg`, svg(opt, r));
  fs.writeFileSync(`${dir}/options.json`, JSON.stringify(Object.fromEntries(Object.entries(designs).map(([k, o]) => [k, { title: o.title, idea: o.idea, round: o.round }])), null, 2) + '\n');
  console.log(`${Object.keys(designs).length} designs → ${dir}`);
}
