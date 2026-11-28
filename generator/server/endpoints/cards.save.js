import { readJson } from '../http.js';
// Save (render + store) a card; without a valid id a new card is created.
export default { method: 'POST', path: '/api/cards',
  handler: async ({ req, services }) => { const { id, card } = await readJson(req); return services.cards.save(id, card); } };
