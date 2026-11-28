// Remove art from the library (cards using it keep it).
export default { method: 'DELETE', path: '/api/art/:id', handler: ({ params, services }) => services.library.remove(params.id) };
