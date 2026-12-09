// SQLite database (built-in node:sqlite, Node >= 22.13) with versioned schema migrations.
import { DatabaseSync } from 'node:sqlite';

// Each entry upgrades the schema by one version (PRAGMA user_version). Append only — never edit a shipped step.
const MIGRATIONS = [
  `CREATE TABLE cards (
     id        TEXT PRIMARY KEY,
     name      TEXT NOT NULL DEFAULT '',
     art_id    TEXT,
     source_id TEXT,
     data      TEXT NOT NULL,          -- the full card record as JSON
     updated   TEXT NOT NULL           -- ISO 8601
   );
   CREATE INDEX cards_updated ON cards (updated DESC);
   CREATE INDEX cards_art ON cards (art_id);
   CREATE TABLE art (
     id     TEXT PRIMARY KEY,          -- file key in the uploads directory
     name   TEXT NOT NULL,
     width  INTEGER NOT NULL,
     height INTEGER NOT NULL,
     hash   TEXT NOT NULL UNIQUE,      -- sha1 of the file, for de-duplication
     added  TEXT NOT NULL
   );`,
  // the app version that rendered the card's stored image (NULL: rendered before versions were kept)
  `ALTER TABLE cards ADD COLUMN render_version TEXT;`,
  // the symbol the stored image shows (src/domain/card-symbol.js symbolKey; NULL: rendered before symbols were kept)
  `ALTER TABLE cards ADD COLUMN render_symbol TEXT;`,
];

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const { user_version: version } = db.prepare('PRAGMA user_version').get();
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try { db.exec(MIGRATIONS[v]); db.exec(`PRAGMA user_version = ${v + 1}`); db.exec('COMMIT'); }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  return db;
}
