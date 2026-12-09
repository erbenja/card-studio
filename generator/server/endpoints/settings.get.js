// Studio preferences (table columns, library view…) and the Remembered values, kept in the workspace.
export default { method: 'GET', path: '/api/settings', handler: ({ services }) => services.remembered.settingsWithLists() };
