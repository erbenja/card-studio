import { readBody } from '../http.js';
// Upload an image (card image, art, set symbol). ?name= gives the file name (for its type).
export default { method: 'POST', path: '/api/upload',
  handler: async ({ req, query, services }) => services.uploads.upload(await readBody(req), query.get('name')) };
