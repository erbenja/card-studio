// Default set symbol (an original four-pointed star) colored by rarity, as an SVG data URL.
// Used when no set symbol image is supplied. White outer outline so it reads on dark frames too.
const FILLS = {
  C: ['#111', '#111', '#111'],
  U: ['#4c6470', '#d7ecf5', '#4c6470'],
  R: ['#7a5a1e', '#f6e3a1', '#7a5a1e'],
  M: ['#b4320f', '#f8a33a', '#b4320f'],
  S: ['#4b2a7a', '#c9a6ea', '#4b2a7a'],
};
const STAR = 'M60 6 L72 38 L106 50 L72 62 L60 94 L48 62 L14 50 L48 38 Z';

export function defaultSetSymbol(rarity = 'C') {
  const [a, b, c] = FILLS[(rarity || 'C').toUpperCase()] || FILLS.C;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="300" viewBox="0 0 120 100">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="0.5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs>
<path d="${STAR}" fill="none" stroke="#fff" stroke-width="12" stroke-linejoin="round"/>
<path d="${STAR}" fill="url(#g)" stroke="#000" stroke-width="5" stroke-linejoin="round"/>
<circle cx="60" cy="50" r="7" fill="#000"/></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
