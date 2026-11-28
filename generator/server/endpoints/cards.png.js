import { file } from '../http.js';
// A saved card's full-size PNG.
export default { method: 'GET', path: '/api/cards/:id/png', handler: async ({ params, services }) => file(await services.cards.image(params.id, 'png')) };
