import { binary, attachment } from '../http.js';
// Everything (settings, cards, art library, uploaded images, rendered cards) as one ZIP.
export default { method: 'GET', path: '/api/backup/download', handler: async ({ services }) => {
  const { name, data } = await services.backup.backupZip();
  return binary(data, 'application/zip', attachment(name));
} };
