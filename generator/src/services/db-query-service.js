// SQL queries on the Studio's own database, from the Database window (settings menu). Read-only unless the user turns
// on "Allow changes": reads go through a second connection with PRAGMA query_only, so a query can't change anything
// even by accident; changes run on the Studio's connection.
import { DatabaseSync } from 'node:sqlite';
import { badRequest } from '../domain/errors.js';

const MAX_ROWS = 1000;      // rows sent back at most (the count says when there were more)
const MAX_CELL = 20000;     // characters of one value sent back at most

/** A value as JSON can carry it: blobs as a note, big integers as text, long text cut. */
function cell(v) {
  if (v instanceof Uint8Array) return `<blob, ${v.length} bytes>`;
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'string' && v.length > MAX_CELL) return `${v.slice(0, MAX_CELL)}… (${v.length} characters)`;
  return v;
}

export class DbQueryService {
  /** @param {{file: string, db: import('node:sqlite').DatabaseSync}} deps  file: studio.db, db: the Studio's connection */
  constructor({ file, db }) { Object.assign(this, { file, db }); this.reader = null; }

  readConnection() {
    if (!this.reader) { this.reader = new DatabaseSync(this.file); this.reader.exec('PRAGMA query_only = ON'); }
    return this.reader;
  }

  /**
   * Run one SQL statement with ? parameters. → {columns, rows (arrays), rowCount, truncated, ms} for statements that
   * return rows, {changes, lastInsertRowid, ms} for others. allowWrite: run on the Studio's connection (changes allowed).
   */
  query({ sql, params = [], allowWrite = false } = {}) {
    if (typeof sql !== 'string' || !sql.trim()) throw badRequest('write a SQL statement');
    if (!Array.isArray(params)) throw badRequest('params must be a list');
    const conn = allowWrite ? this.db : this.readConnection();
    const t0 = performance.now();
    let stmt;
    try { stmt = conn.prepare(sql); } catch (e) { throw badRequest(e.message); }
    try {
      const columns = stmt.columns().map((c) => c.name);
      if (columns.length) {
        stmt.setReadBigInts?.(false);
        const rows = []; let rowCount = 0;
        for (const r of stmt.iterate(...params)) { if (rowCount++ < MAX_ROWS) rows.push(columns.map((c) => cell(r[c]))); }
        return { columns, rows, rowCount, truncated: rowCount > MAX_ROWS, ms: Math.round(performance.now() - t0) };
      }
      const r = stmt.run(...params);
      return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid), ms: Math.round(performance.now() - t0) };
    } catch (e) {
      if (!allowWrite && /readonly|query_only|attempt to write/i.test(e.message)) throw badRequest('This statement changes the database. Turn on “Allow changes” to run it.');
      throw badRequest(e.message);
    }
  }

  close() { this.reader?.close(); this.reader = null; }
}
