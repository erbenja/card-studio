import { binary, attachment } from '../http.js';
// One art library original, as a download named as it was added.
export default { method: 'GET', path: '/api/art/:id/download', handler: async ({ params, services }) => {
  const { name, type, data } = await services.exports.artFile(params.id);
  return binary(data, type, attachment(name));
} };
