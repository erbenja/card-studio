// Art library records in SQLite (ArtRepository, see src/data/index.js).
const row = (r) => (r ? { id: r.id, name: r.name, width: r.width, height: r.height, hash: r.hash, added: r.added } : null);

export class SqliteArtRepo {
  constructor(db) {
    this.q = {
      list: db.prepare('SELECT * FROM art ORDER BY added DESC'),
      get: db.prepare('SELECT * FROM art WHERE id = ?'),
      byHash: db.prepare('SELECT * FROM art WHERE hash = ?'),
      add: db.prepare('INSERT INTO art (id, name, width, height, hash, added) VALUES (?, ?, ?, ?, ?, ?)'),
      remove: db.prepare('DELETE FROM art WHERE id = ?'),
      rename: db.prepare('UPDATE art SET name = ? WHERE id = ?'),
    };
  }
  async list() { return this.q.list.all().map(row); }
  async get(id) { return row(this.q.get.get(id)); }
  async findByHash(hash) { return row(this.q.byHash.get(hash)); }
  async add(item) { this.q.add.run(item.id, item.name, item.width, item.height, item.hash, item.added); return item; }
  async remove(id) { this.q.remove.run(id); }
  async rename(id, name) { this.q.rename.run(name, id); return this.get(id); }
}
