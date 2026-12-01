// Runtime settings for the Studio, from flags and environment. The only place paths are decided.
//   --port 4300 | PORT        --jobs 2 | JOBS (Card Conjurer renderers)
//   WORKSPACE=<dir>           uploads, saved cards, art library (default ./workspace)
//   CHANGELOG_FILE=<file>     the changelog shown in the app (default ../CHANGELOG.md; the desktop app sets it)
//   records live in <workspace>/studio.db (SQLite); images are files in the workspace
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The app version, from package.json (the release bumps it): the server reports it and stamps it into the web UI. */
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  const opt = (name, def) => { const i = argv.indexOf(name); return i < 0 ? def : argv[i + 1]; };
  const workspace = path.resolve(opt('--workspace', env.WORKSPACE || path.join(ROOT, 'workspace')));
  return {
    port: parseInt(opt('--port', env.PORT || '4300'), 10),
    jobs: parseInt(opt('--jobs', env.JOBS || '2'), 10),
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
    files: { sqlite: path.join(workspace, 'studio.db'), settings: path.join(workspace, 'settings.json'),
      changelog: env.CHANGELOG_FILE || path.join(ROOT, '..', 'CHANGELOG.md') }, // the repo's, or next to the packaged app
  };
}
