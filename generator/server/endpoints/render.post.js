import { readJson, binary } from '../http.js';
// Render a card (live preview). Notes about the art come back in X-Render-Notes.
export default { method: 'POST', path: '/api/render',
  handler: async ({ req, services }) => {
    const { png, notes, ms, layout } = await services.render.render((await readJson(req)).card);
    // X-Render-Layout: how the text was fitted (name shrink, rules kept clear of the P/T box) and per-phase ms
    return binary(png, 'image/png', { 'X-Render-Notes': encodeURIComponent(JSON.stringify(notes)), 'X-Render-Ms': String(ms), 'X-Render-Layout': JSON.stringify(layout) });
  } };
