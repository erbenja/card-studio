import { readJson, binary } from '../http.js';
// Render a card (live preview). Notes about the art come back in X-Render-Notes.
export default { method: 'POST', path: '/api/render',
  handler: async ({ req, services }) => {
    const { png, notes, ms } = await services.render.render((await readJson(req)).card);
    return binary(png, 'image/png', { 'X-Render-Notes': encodeURIComponent(JSON.stringify(notes)), 'X-Render-Ms': String(ms) });
  } };
