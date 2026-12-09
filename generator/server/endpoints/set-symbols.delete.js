// Delete an uploaded Theme (built-in ones stay), and the Assigned symbols that use its Set symbols. Cards that chose one
// of its symbols fall back to the Default symbol. → { deleted, unassigned: [Set codes] }
export default { method: 'DELETE', path: '/api/set-symbols/:set', handler: ({ params, services }) => services.symbols.deleteSet(params.set) };
