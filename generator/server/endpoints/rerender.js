import { readJson } from '../http.js';
// Re-rendering cards made with an older version: how many there are, what changed, the background run's progress;
// POST {action: 'start', ids?, urgent?, reason?} queues cards (ids: only these; urgent: someone waits, so they go first;
// reason 'symbol': only cards whose image shows an old symbol; at start the server queues cards saved without rendering itself),
// {action: 'status', ids} also tells how many of ids are still waiting, {action: 'stop'} empties the queue.
export default [
  { method: 'GET', path: '/api/rerender', handler: ({ services }) => services.rerender.status() },
  { method: 'POST', path: '/api/rerender', handler: async ({ req, services }) => {
    const { action, ids, urgent, reason } = await readJson(req);
    if (action === 'stop') return services.rerender.stop();
    if (action === 'status') return services.rerender.status(ids);
    return services.rerender.start(ids, { urgent: urgent === true, reason: reason === 'symbol' ? 'symbol' : null });
  } },
];
