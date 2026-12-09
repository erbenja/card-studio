// Card records in SQLite (CardRepository, see src/data/index.js).
export class SqliteCardRepo {
  constructor(db) {
    this.q = {
      list: db.prepare('SELECT id, data, updated, render_version, render_symbol FROM cards ORDER BY updated DESC'),
      get: db.prepare('SELECT data, updated, render_version, render_symbol FROM cards WHERE id = ?'),
      // render_version and render_symbol are kept when no version is given (a data-only change, e.g. renamed art,
      // doesn't re-render)
      put: db.prepare(`INSERT INTO cards (id, name, art_id, source_id, data, updated, render_version, render_symbol) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, art_id = excluded.art_id, source_id = excluded.source_id,
        data = excluded.data, updated = excluded.updated,
        render_symbol = CASE WHEN excluded.render_version IS NULL THEN cards.render_symbol ELSE excluded.render_symbol END,
        render_version = COALESCE(excluded.render_version, cards.render_version)`),
      rendered: db.prepare('UPDATE cards SET render_version = ?, render_symbol = ? WHERE id = ?'),
      unrendered: db.prepare("UPDATE cards SET render_version = 'unrendered' WHERE id = ?"),
      delete: db.prepare('DELETE FROM cards WHERE id = ?'),
    };
  }
  async list() { return this.q.list.all().map((r) => ({ id: r.id, card: JSON.parse(r.data), updated: r.updated, renderVersion: r.render_version, renderSymbol: r.render_symbol })); }
  async get(id) { const r = this.q.get.get(id); return r ? { card: JSON.parse(r.data), updated: r.updated, renderVersion: r.render_version, renderSymbol: r.render_symbol } : null; }
  /** renderVersion: the app version that rendered the stored image, and renderSymbol: the symbol it shows, when this put
   *  comes with a new render. */
  async put(id, card, updated = new Date().toISOString(), renderVersion = null, renderSymbol = null) {
    this.q.put.run(id, card.name || '', card.artId || null, card.sourceId || null, JSON.stringify(card), updated, renderVersion, renderSymbol);
    return updated;
  }
  /** The stored image was rendered again (same card data, `updated` unchanged), showing `symbol`. */
  async setRenderVersion(id, version, symbol = null) { this.q.rendered.run(version, symbol, id); }
  /** The card was saved without rendering, so its stored image no longer shows its data: render_version becomes
   *  'unrendered' (UNRENDERED in card-service.js) until it is rendered again; the symbol it shows stays recorded. */
  async markUnrendered(id) { this.q.unrendered.run(id); }
  async delete(id) { this.q.delete.run(id); }
}
