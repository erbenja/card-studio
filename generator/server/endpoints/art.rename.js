import { readJson } from '../http.js';
// Rename art in the library ({name}); cards using it get the new name too. → the art item
export default { method: 'POST', path: '/api/art/:id/rename', handler: async ({ params, req, services }) => services.library.rename(params.id, (await readJson(req)).name) };
