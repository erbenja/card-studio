// Card records in SQLite (CardRepository, see src/data/index.js).
export class SqliteCardRepo {
  constructor(db) {
    this.q = {
      list: db.prepare('SELECT id, data, updated, render_version FROM cards ORDER BY updated DESC'),
      get: db.prepare('SELECT data, updated, render_version FROM cards WHERE id = ?'),
      // render_version is kept when not given (a data-only change, e.g. renamed art, doesn't re-render)
      put: db.prepare(`INSERT INTO cards (id, name, art_id, source_id, data, updated, render_version) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, art_id = excluded.art_id, source_id = excluded.source_id,
        data = excluded.data, updated = excluded.updated, render_version = COALESCE(excluded.render_version, cards.render_version)`),
      rendered: db.prepare('UPDATE cards SET render_version = ? WHERE id = ?'),
      delete: db.prepare('DELETE FROM cards WHERE id = ?'),
    };
  }
  async list() { return this.q.list.all().map((r) => ({ id: r.id, card: JSON.parse(r.data), updated: r.updated, renderVersion: r.render_version })); }
  async get(id) { const r = this.q.get.get(id); return r ? { card: JSON.parse(r.data), updated: r.updated, renderVersion: r.render_version } : null; }
  /** renderVersion: the app version that rendered the stored image, when this put comes with a new render. */
  async put(id, card, updated = new Date().toISOString(), renderVersion = null) {
    this.q.put.run(id, card.name || '', card.artId || null, card.sourceId || null, JSON.stringify(card), updated, renderVersion);
    return updated;
  }
  /** The stored image was rendered again (same card data, `updated` unchanged). */
  async setRenderVersion(id, version) { this.q.rendered.run(version, id); }
  async delete(id) { this.q.delete.run(id); }
}
