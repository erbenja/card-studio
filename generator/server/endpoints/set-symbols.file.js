import { file } from '../http.js';
// One ready-made set symbol SVG.
export default { method: 'GET', path: '/api/set-symbols/:set/:name', handler: async ({ params, services }) => file(await services.symbols.file(params.set, params.name), 3600) };
