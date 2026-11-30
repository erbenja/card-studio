import { binary } from '../http.js';
import { defaultSetSymbol } from '../../src/engines/setsymbol.js';
// The default set symbol (the four-pointed star) in a rarity's colors, for previews in the UI.
export default { method: 'GET', path: '/api/default-set-symbol/:rarity', handler: ({ params }) => {
  const svg = decodeURIComponent(defaultSetSymbol(params.rarity).split(',').slice(1).join(','));
  return binary(Buffer.from(svg), 'image/svg+xml', { 'Cache-Control': 'max-age=3600' });
} };
