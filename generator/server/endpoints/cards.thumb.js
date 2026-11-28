import { file } from '../http.js';
// A saved card's thumbnail.
export default { method: 'GET', path: '/api/cards/:id/thumb', handler: async ({ params, services }) => file(await services.cards.image(params.id, 'thumb')) };
