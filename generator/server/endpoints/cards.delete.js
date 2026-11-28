// Delete a saved card.
export default { method: 'DELETE', path: '/api/cards/:id', handler: ({ params, services }) => services.cards.delete(params.id) };
