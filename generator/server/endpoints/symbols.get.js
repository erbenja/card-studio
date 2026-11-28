import { file } from '../http.js';
// Card Conjurer's mana symbols, for the editor's symbol buttons.
export default { method: 'GET', path: '/symbols/:name.svg',
  handler: async ({ params, services }) => file(await services.assets.symbol(params.name), 86400) };
