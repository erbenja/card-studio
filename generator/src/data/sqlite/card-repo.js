// Card records in SQLite (CardRepository, see src/data/index.js).
export class SqliteCardRepo {
  constructor(db) {
    this.q = {
      list: db.prepare('SELECT id, data, updated FROM cards ORDER BY updated DESC'),
      get: db.prepare('SELECT data, updated FROM cards WHERE id = ?'),
      put: db.prepare(`INSERT INTO cards (id, name, art_id, source_id, data, updated) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, art_id = excluded.art_id, source_id = excluded.source_id,
        data = excluded.data, updated = excluded.updated`),
      delete: db.prepare('DELETE FROM cards WHERE id = ?'),
    };
  }
  async list() { return this.q.list.all().map((r) => ({ id: r.id, card: JSON.parse(r.data), updated: r.updated })); }
  async get(id) { const r = this.q.get.get(id); return r ? { card: JSON.parse(r.data), updated: r.updated } : null; }
  async put(id, card, updated = new Date().toISOString()) {
    this.q.put.run(id, card.name || '', card.artId || null, card.sourceId || null, JSON.stringify(card), updated);
    return updated;
  }
  async delete(id) { this.q.delete.run(id); }
}
