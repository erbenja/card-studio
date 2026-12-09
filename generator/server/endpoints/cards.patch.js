import { readJson } from '../http.js';
// Change text, template, set symbol or collector fields of one card (Bulk Edit, Cards table, CSV import): saved at
// once, without rendering, and queued for the background re-render job.
export default { method: 'POST', path: '/api/cards/:id/patch',
  handler: async ({ params, req, services }) => services.cards.patch(params.id, await readJson(req)) };
