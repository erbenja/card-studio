import { readJson } from '../http.js';
// Find and verify the original art for an uploaded card image.
export default { method: 'POST', path: '/api/art/pair',
  handler: async ({ req, services }) => {
    const { sourceId, template, name } = await readJson(req);
    return { art: (await services.pairing.findForSource(sourceId, template, name)).art };
  } };
