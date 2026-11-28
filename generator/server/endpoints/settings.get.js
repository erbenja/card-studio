// Studio preferences (table columns, library view…), kept in the workspace.
export default { method: 'GET', path: '/api/settings', handler: ({ services }) => services.settings.get() };
