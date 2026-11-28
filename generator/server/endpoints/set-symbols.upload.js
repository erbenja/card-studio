import { readBody } from '../http.js';
// Upload into a set symbol set: one image (<design>-<rarity>.svg|png|webp|jpg) or a ZIP of them. ?set= the set's name
// (created on first use), ?name= the file name.
export default { method: 'POST', path: '/api/set-symbols/upload',
  handler: async ({ req, query, services }) => services.symbols.addFile(query.get('set'), query.get('name') || '', await readBody(req)) };
