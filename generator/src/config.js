// Runtime settings for the Studio, from flags and environment. The only place paths and backends are decided.
//   --port 4300 | PORT        --jobs 2 | JOBS (Card Conjurer renderers)
//   WORKSPACE=<dir>           uploads, saved cards, art library (default ./workspace)
//   STORE=sqlite|files        where card + art records live (default sqlite; images are files either way)
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  const opt = (name, def) => { const i = argv.indexOf(name); return i < 0 ? def : argv[i + 1]; };
  const workspace = path.resolve(opt('--workspace', env.WORKSPACE || path.join(ROOT, 'workspace')));
  const store = opt('--store', env.STORE || 'sqlite');
  if (!['files', 'sqlite'].includes(store)) throw new Error(`STORE must be "files" or "sqlite" (got "${store}")`);
  return {
    port: parseInt(opt('--port', env.PORT || '4300'), 10),
    jobs: parseInt(opt('--jobs', env.JOBS || '2'), 10),
    store,
    workspace,
    uiDir: path.join(ROOT, 'ui'),
    setSymbolsDir: path.join(ROOT, 'set-symbols'),
    dirs: {
      uploads: path.join(workspace, 'uploads'),
      cards: path.join(workspace, 'cards'),
      artThumbs: path.join(workspace, 'art-thumbs'),
      crops: path.join(workspace, 'crops'),
      tmp: path.join(workspace, 'tmp'),
      logs: path.join(workspace, 'logs'),
      setSymbols: path.join(workspace, 'set-symbols'), // uploaded set symbol sets
    },
    files: { artIndex: path.join(workspace, 'art-library.json'), sqlite: path.join(workspace, 'studio.db'), settings: path.join(workspace, 'settings.json') },
  };
}
