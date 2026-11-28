import { binary, attachment } from '../http.js';
// The log files and a diagnostics summary as one ZIP, for analyzing problems.
export default { method: 'GET', path: '/api/logs/download', handler: async ({ services }) => {
  const { name, data } = await services.logs.zip();
  return binary(data, 'application/zip', attachment(name));
} };
