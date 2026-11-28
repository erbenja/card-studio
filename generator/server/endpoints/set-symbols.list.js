// Ready-made set symbol designs (set-symbols/<set>/), each with its rarity variants.
export default { method: 'GET', path: '/api/set-symbols', handler: ({ services }) => services.symbols.list() };
