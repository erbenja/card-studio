// Saved cards, newest first.
export default { method: 'GET', path: '/api/cards', handler: ({ services }) => services.cards.list() };
