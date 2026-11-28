import { file } from '../http.js';
// An uploaded file.
export default { method: 'GET', path: '/api/file/:id', handler: async ({ params, services }) => file(await services.uploads.file(params.id)) };
