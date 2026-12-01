// Developer tool: look into and change the Studio's database (workspace/studio.db) from the command line.
//
// Usage: npm run db -- [--workspace <dir>] [--json] [--yes] <command> [args]
//        (or WORKSPACE=<dir>; default ./workspace. Needs Node 22.13+ for node:sqlite.)
//
// Cards
//   cards [text]                    list cards (id, name, type, frame, rendered with, last edited); text filters
//   card <id>                       one card's full record
//   card:new <file.json | ->        create a card from JSON (a card object, or {card: {...}}); prints its id
//   card:set <id> key=value…        change fields; dot paths reach inside (footer.set=ABC). A value that is valid
//                                   JSON is used as JSON (pt="2/2" stays text, rulesScale=90 is a number, x=null)
//   card:unset <id> key…            remove fields
//   card:replace <id> <file | ->    replace the whole card with JSON
//   card:delete <id>… --yes         delete cards and their rendered images
//
// Art library
//   art [text]                      list art (id, name, size, added)
//   art:show <id>                   one item, and the cards that use it
//   art:add <image> [name]          add an image file (duplicates are found by content)
//   art:rename <id> <name>
//   art:delete <id>… --yes          remove art from the library (cards using it are counted first); like in the
//                                   Studio, the image file stays, since saved cards may still use it
//
// SQL
//   tables                          tables and row counts
//   schema [table]                  CREATE statements
//   sql "<statement>" [param…]      any SQL with ? parameters. Rows print as a table (--json: JSON); other
//                                   statements print the number of changed rows. UPDATE/DELETE without WHERE,
//                                   DROP and ALTER need --yes. A card's data is the JSON in cards.data (name, art_id
//                                   and source_id are copies for lookups): change it with card:set, or in SQL with
//                                   json_set(data, '$.name', ?) and the copy alongside.
//
// Card changes made here don't render the card: its stored image keeps the old look and the card is marked as
// needing a re-render (settings menu → Re-render old cards, in the Studio). The Studio can keep running meanwhile
// (SQLite WAL); art changes are picked up by its art matching after a restart.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { createStore } from '../src/data/index.js';
import { ArtLibraryService } from '../src/services/art-library-service.js';

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); if (i < 0) return false; argv.splice(i, 1); return true; };
const JSON_OUT = flag('--json'), YES = flag('--yes');
{ const i = argv.indexOf('--workspace'); if (i >= 0) { process.env.WORKSPACE = argv[i + 1]; argv.splice(i, 2); } }
const [cmd, ...args] = argv;

const fail = (msg) => { console.error(`db: ${msg}`); process.exit(1); };
const CARD_ID = /^[a-f0-9]{16}$/;

/** Rows as an aligned text table (long values cut), or JSON with --json. */
function print(rows, { cut = 48 } = {}) {
  if (JSON_OUT) return console.log(JSON.stringify(rows, null, 2));
  if (!rows.length) return console.log('(no rows)');
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) => { const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); const one = s.replace(/\s+/g, ' '); return one.length > cut ? `${one.slice(0, cut - 1)}…` : one; };
  const w = cols.map((c) => Math.max(c.length, ...rows.map((r) => cell(r[c]).length)));
  const line = (vals) => vals.map((v, i) => v.padEnd(w[i])).join('  ').trimEnd();
  console.log(line(cols)); console.log(line(w.map((n) => '-'.repeat(n))));
  for (const r of rows) console.log(line(cols.map((c) => cell(r[c]))));
  console.log(`(${rows.length} row${rows.length === 1 ? '' : 's'})`);
}
const show = (obj) => console.log(JSON.stringify(obj, null, 2));
const readJsonArg = (src) => {
  if (!src) fail('give a JSON file, or - to read standard input');
  try { return JSON.parse(src === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(src, 'utf8')); }
  catch (e) { fail(`can't read JSON from ${src}: ${e.message}`); }
};
const parseValue = (v) => { try { return JSON.parse(v); } catch { return v; } };
function setPath(obj, key, value) {
  const parts = key.split('.'); let o = obj;
  for (const p of parts.slice(0, -1)) { if (typeof o[p] !== 'object' || o[p] === null) o[p] = {}; o = o[p]; }
  o[parts.at(-1)] = value;
}
function unsetPath(obj, key) {
  const parts = key.split('.'); let o = obj;
  for (const p of parts.slice(0, -1)) { o = o?.[p]; if (typeof o !== 'object' || o === null) return; }
  delete o[parts.at(-1)];
}
const needYes = (what) => { if (!YES) fail(`${what}: add --yes to confirm`); };

const config = loadConfig([], process.env);
if (!fs.existsSync(config.files.sqlite) && cmd && cmd !== 'help') console.error(`db: no database yet at ${config.files.sqlite}: it will be created`);
for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
const store = await createStore(config);
const { db } = store;
const library = new ArtLibraryService({ art: store.art, uploads: store.blobs.uploads, artThumbs: store.blobs.artThumbs, cards: store.cards });

async function getCard(id) {
  if (!CARD_ID.test(id || '')) fail(`not a card id: ${id ?? '(none)'} (16 hex characters; see: npm run db -- cards)`);
  return (await store.cards.get(id)) || fail(`no card ${id}`);
}
/** Write card data changed here: a new `updated`, and no render version (the stored image is now out of date). */
async function writeCard(id, card) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) fail('a card must be a JSON object');
  await store.cards.put(id, card);
  await store.cards.setRenderVersion(id, null);
}
const cardRow = (r) => ({ id: r.id, name: r.card.name || '', type: r.card.type || '', frame: r.card.template || 'regular', rendered: r.renderVersion ?? '—', updated: r.updated });
const match = (text, ...fields) => !text || fields.join('\n').toLowerCase().includes(text.toLowerCase());

const commands = {
  async cards(text) { print((await store.cards.list()).filter((r) => match(text, r.card.name, r.card.type, r.card.oracle)).map(cardRow)); },
  async card(id) { const r = await getCard(id); show({ id, updated: r.updated, renderVersion: r.renderVersion, card: r.card }); },
  async 'card:new'(src) {
    const json = readJsonArg(src), card = json?.card && typeof json.card === 'object' ? json.card : json;
    const id = crypto.randomBytes(8).toString('hex');
    await writeCard(id, card);
    console.log(id);
    console.error('db: created (not rendered yet: Re-render old cards in the Studio, or open and save it)');
  },
  async 'card:set'(id, ...pairs) {
    const { card } = await getCard(id);
    if (!pairs.length) fail('give key=value pairs');
    for (const p of pairs) { const i = p.indexOf('='); if (i < 1) fail(`not key=value: ${p}`); setPath(card, p.slice(0, i), parseValue(p.slice(i + 1))); }
    await writeCard(id, card);
    show(card);
  },
  async 'card:unset'(id, ...keys) {
    const { card } = await getCard(id);
    if (!keys.length) fail('give the keys to remove');
    for (const k of keys) unsetPath(card, k);
    await writeCard(id, card);
    show(card);
  },
  async 'card:replace'(id, src) { await getCard(id); const json = readJsonArg(src); await writeCard(id, json?.card && typeof json.card === 'object' ? json.card : json); console.error(`db: replaced ${id}`); },
  async 'card:delete'(...ids) {
    if (!ids.length) fail('give card ids');
    const recs = []; for (const id of ids) recs.push([id, await getCard(id)]);
    if (!YES) { print(recs.map(([id, r]) => cardRow({ id, ...r }))); needYes(`delete ${ids.length} card${ids.length === 1 ? '' : 's'}`); }
    for (const [id] of recs) { await store.cards.delete(id); for (const ext of ['png', 'webp']) store.blobs.cardImages.delete(`${id}.${ext}`); }
    console.error(`db: deleted ${recs.length} card${recs.length === 1 ? '' : 's'}`);
  },

  async art(text) { print((await store.art.list()).filter((a) => match(text, a.name, a.id)).map((a) => ({ id: a.id, name: a.name, size: `${a.width}x${a.height}`, added: a.added }))); },
  async 'art:show'(id) {
    const item = (await store.art.get(id)) || fail(`no art ${id}`);
    const users = (await store.cards.list()).filter((r) => r.card.artId === id).map((r) => ({ id: r.id, name: r.card.name || '' }));
    show({ ...item, file: store.blobs.uploads.path(item.id), usedBy: users });
  },
  async 'art:add'(file, name) {
    if (!file || !fs.existsSync(file)) fail(`no such file: ${file ?? '(none)'}`);
    const ext = path.extname(file); // the type comes from the extension: keep it on a given name
    const res = await library.add(fs.readFileSync(file), name ? (path.extname(name) ? name : name + ext) : path.basename(file));
    show(res);
  },
  async 'art:rename'(id, ...name) { if (!name.length) fail('give the new name'); (await store.art.get(id)) || fail(`no art ${id}`); show(await library.rename(id, name.join(' '))); },
  async 'art:delete'(...ids) {
    if (!ids.length) fail('give art ids');
    const items = []; for (const id of ids) items.push((await store.art.get(id)) || fail(`no art ${id}`));
    const cards = await store.cards.list();
    if (!YES) {
      print(items.map((a) => ({ id: a.id, name: a.name, usedByCards: cards.filter((r) => r.card.artId === a.id).length })));
      needYes(`delete ${ids.length} art item${ids.length === 1 ? '' : 's'} (cards using them lose their art)`);
    }
    for (const a of items) await library.remove(a.id);
    console.error(`db: deleted ${items.length} art item${items.length === 1 ? '' : 's'}`);
  },

  async tables() {
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
    print(names.map((name) => ({ table: name, rows: db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n })));
    if (!JSON_OUT) console.log(`schema version ${db.prepare('PRAGMA user_version').get().user_version}`);
  },
  async schema(table) {
    const rows = db.prepare(`SELECT sql FROM sqlite_master WHERE sql IS NOT NULL${table ? ' AND tbl_name = ?' : ''} ORDER BY tbl_name, type DESC`).all(...(table ? [table] : []));
    if (!rows.length) fail(table ? `no table ${table}` : 'empty database');
    console.log(rows.map((r) => `${r.sql};`).join('\n\n'));
  },
  async sql(statement, ...params) {
    if (!statement) fail('give a SQL statement, e.g. npm run db -- sql "SELECT id, name FROM cards LIMIT 5"');
    const s = statement.trim(), upper = s.toUpperCase();
    if ((/^(UPDATE|DELETE)\b/.test(upper) && !/\bWHERE\b/.test(upper)) || /^(DROP|ALTER)\b/.test(upper)) needYes('this changes every row or the schema');
    const stmt = db.prepare(s), values = params.map(parseValue);
    if (stmt.columns().length) return print(stmt.all(...values));
    const r = stmt.run(...values);
    console.log(`${r.changes} row${r.changes === 1 ? '' : 's'} changed${r.lastInsertRowid ? ` (last rowid ${r.lastInsertRowid})` : ''}`);
  },
};

if (!cmd || cmd === 'help' || cmd === '--help' || !commands[cmd]) {
  const head = fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.replace(/^\/\/ ?/, ''));
  console.log(head.join('\n'));
  store.close();
  process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? 1 : 0);
}
try { await commands[cmd](...args); }
catch (e) { fail(e.message); }
finally { store.close(); }
