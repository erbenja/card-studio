import { readJson } from '../http.js';
// Bulk Edit, the Cards table and CSV import: the card is saved at once, without rendering, and queued for the background
// re-render job, which draws its image again.
export default { method: 'POST', path: '/api/cards/:id/patch',
  handler: async ({ params, req, services }) => {
    const r = await services.cards.patch(params.id, await readJson(req));
    await services.rerender.start([params.id]);
    return r;
  } };
