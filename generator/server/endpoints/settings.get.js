// Studio preferences (table columns, library view…) and the Remembered values, kept in the workspace.
export default { method: 'GET', path: '/api/settings', handler: async ({ services }) => { await services.remembered.ensureFilled(); return services.settings.get(); } };
