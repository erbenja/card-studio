// The changelog for What's new (settings menu): {version, text (Markdown)}.
export default { method: 'GET', path: '/api/changelog', handler: ({ services }) => services.info.changelog() };
