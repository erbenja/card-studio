import { readBody } from '../http.js';
// Plan a CSV import (body: the file): which saved cards it pairs with and what changes. Writes nothing; the UI
// applies the planned patches card by card through /api/cards/:id/patch.
export default { method: 'POST', path: '/api/cards/import/preview',
  handler: async ({ req, services }) => services.cards.planImport((await readBody(req, 8 << 20)).toString('utf8')) };
