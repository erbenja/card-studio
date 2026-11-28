// Look for a saved card's original art in the library and use it.
export default { method: 'POST', path: '/api/cards/:id/pair', handler: ({ params, services }) => services.pairing.pairCard(params.id) };
