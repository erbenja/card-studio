// Templates, card size and whether OCR is available.
export default { method: 'GET', path: '/api/config', handler: ({ services }) => services.info.config() };
