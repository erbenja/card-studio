import { binary, attachment } from '../http.js';
// Every saved card's data (the Cards table) as a CSV download.
export default { method: 'GET', path: '/api/cards/export/csv', handler: async ({ services }) => {
  const { name, data } = await services.cards.exportCsv();
  return binary(data, 'text/csv; charset=utf-8', attachment(name));
} };
