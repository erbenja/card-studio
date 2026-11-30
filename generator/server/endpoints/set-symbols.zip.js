import { binary, attachment } from '../http.js';
// A set's symbols (or one design's, ?design=) as a ZIP, named so it can be uploaded again.
export default { method: 'GET', path: '/api/set-symbols-zip/:set', handler: async ({ params, query, services }) => {
  const z = await services.symbols.zipSet(params.set, query.get('design') || '');
  return binary(z.data, 'application/zip', attachment(z.name));
} };
