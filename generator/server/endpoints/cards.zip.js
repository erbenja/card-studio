import { readJson, binary } from '../http.js';
// Several saved cards' PNGs in one ZIP.
export default { method: 'POST', path: '/api/cards/zip',
  handler: async ({ req, services }) => binary(await services.exports.zip((await readJson(req)).ids), 'application/zip',
    { 'Content-Disposition': 'attachment; filename="cards.zip"' }) };
