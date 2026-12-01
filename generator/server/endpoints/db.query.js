import { readJson } from '../http.js';
// SQL on the Studio's database (Database window): {sql, params?, allowWrite?} → rows or the number of changes.
export default { method: 'POST', path: '/api/db/query', handler: async ({ req, services }) => services.dbQuery.query(await readJson(req)) };
