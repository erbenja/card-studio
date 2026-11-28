// The art library, newest first.
export default { method: 'GET', path: '/api/art', handler: ({ services }) => services.library.list() };
