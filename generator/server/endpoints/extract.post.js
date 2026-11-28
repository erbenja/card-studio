import { readJson } from '../http.js';
// Read an uploaded card image: text, art crop and matching library art.
export default { method: 'POST', path: '/api/extract',
  handler: async ({ req, services }) => services.extract.extract((await readJson(req)).id) };
