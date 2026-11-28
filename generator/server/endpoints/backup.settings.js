import { binary, attachment, readJson } from '../http.js';
// Export the settings (preferences, custom card types and subtypes) as a JSON file, or import one.
export default [
  { method: 'GET', path: '/api/backup/settings', handler: ({ services }) => {
    const { name, data } = services.backup.settingsFile();
    return binary(data, 'application/json', attachment(name));
  } },
  { method: 'POST', path: '/api/backup/settings', handler: async ({ req, services }) => services.backup.importSettings(await readJson(req)) },
];
