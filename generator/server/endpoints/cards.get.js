// A saved card record: { card, updated }.
export default { method: 'GET', path: '/api/cards/:id', handler: ({ params, services }) => services.cards.get(params.id) };
