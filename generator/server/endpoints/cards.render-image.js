import { readBody } from '../http.js';
// The editor's render of a saved, unchanged card that was rendered with an older version: stored as its image.
// Body: the PNG; ?updated= the card's "updated" when the editor opened it (if it was saved since, nothing changes).
export default { method: 'POST', path: '/api/cards/:id/render',
  handler: async ({ req, params, query, services }) => ({ result: await services.cards.storeRender(params.id, await readBody(req), query.get('updated')) }) };
