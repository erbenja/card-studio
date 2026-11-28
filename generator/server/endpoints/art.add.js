import { readBody } from '../http.js';
// Add an image to the art library. ?name= gives the file name.
export default { method: 'POST', path: '/api/art',
  handler: async ({ req, query, services }) => services.library.add(await readBody(req), query.get('name') || undefined) };
