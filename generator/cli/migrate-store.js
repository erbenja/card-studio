// Copy the Studio's records from one store backend to another (default: files → sqlite). Images are files for
// every backend and stay where they are. Safe to run again: cards are upserted, art already present is skipped.
// The Studio imports a files store by itself when it creates studio.db; this is for re-syncing or going back.
// Usage: node cli/migrate-store.js [--from files] [--to sqlite] [--workspace dir]
import { loadConfig } from '../src/config.js';
import { createStore } from '../src/data/index.js';
import { copyRecords } from '../src/data/copy-records.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('migrate', { plain: true });

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : args[i + 1]; };
const from = opt('--from', 'files'), to = opt('--to', 'sqlite');
if (from === to) { log.error('--from and --to must differ'); process.exit(1); }
const config = loadConfig(args);
const src = await createStore(config, from), dst = await createStore(config, to);

const { cards, art, skipped } = await copyRecords(src, dst);
src.close(); dst.close();
log.info(`Copied ${cards} card(s) and ${art} art item(s) from ${from} to ${to} in ${config.workspace}${skipped ? ` (${skipped} art item(s) already there)` : ''}.`);
if (to === 'files') log.info('Start the Studio with STORE=files (or --store files) to use it.');
