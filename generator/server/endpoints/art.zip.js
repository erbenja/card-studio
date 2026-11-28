import { readJson, binary, attachment } from '../http.js';
// Several art library originals in one ZIP.
export default { method: 'POST', path: '/api/art/zip',
  handler: async ({ req, services }) => binary(await services.exports.artZip((await readJson(req)).ids), 'application/zip', attachment('art.zip')) };
