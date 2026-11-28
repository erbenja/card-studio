// Delete an uploaded set symbol set (built-in sets stay). Cards that used it fall back to the default symbol.
export default { method: 'DELETE', path: '/api/set-symbols/:set', handler: ({ params, services }) => services.symbols.deleteSet(params.set) };
