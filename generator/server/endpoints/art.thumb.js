import { file } from '../http.js';
// Art library thumbnail.
export default { method: 'GET', path: '/api/art/:id/thumb', handler: async ({ params, services }) => file(await services.library.thumb(params.id), 86400) };
