import { file } from '../http.js';
// The web UI.
export default [
  { method: 'GET', path: '/', handler: async ({ services }) => file(await services.assets.ui('')) },
  { method: 'GET', path: '/ui/*', handler: async ({ params, services }) => file(await services.assets.ui(params.rest)) },
];
