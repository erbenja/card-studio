import { binary, attachment } from '../http.js';
import { defaultSetSymbol } from '../../src/engines/setsymbol.js';
import { zip } from '../../src/util/zip.js';
// The default set symbol (the four-pointed star) in a rarity's colors: one SVG for previews in the UI, or all rarities
// as a ZIP to download (star-common.svg …, names an uploaded set expects).
const starSvg = (rarity) => decodeURIComponent(defaultSetSymbol(rarity).split(',').slice(1).join(','));
const RARITIES = { C: 'common', U: 'uncommon', R: 'rare', M: 'mythic', S: 'special' };
export default [
  { method: 'GET', path: '/api/default-set-symbol/:rarity', handler: ({ params }) =>
    binary(Buffer.from(starSvg(params.rarity)), 'image/svg+xml', { 'Cache-Control': 'max-age=3600' }) },
  { method: 'GET', path: '/api/default-set-symbol-zip', handler: () =>
    binary(zip(Object.entries(RARITIES).map(([r, v]) => ({ name: `star-${v}.svg`, data: Buffer.from(starSvg(r)) }))), 'application/zip', attachment('default-star-set-symbols.zip')) },
];
