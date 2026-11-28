// Art library records in one JSON file: [{ id, name, width, height, hash, added }] (the Studio's original format).
import fs from 'node:fs';

export class FileArtRepo {
  constructor(file) {
    this.file = file;
    this.items = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  }
  #save() { fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2)); }
  async list() { return [...this.items].sort((a, b) => b.added.localeCompare(a.added)); }
  async get(id) { return this.items.find((i) => i.id === id) || null; }
  async findByHash(hash) { return this.items.find((i) => i.hash === hash) || null; }
  async add(item) { this.items.push(item); this.#save(); return item; }
  async remove(id) { this.items = this.items.filter((i) => i.id !== id); this.#save(); }
  async rename(id, name) { const i = this.items.find((x) => x.id === id); if (!i) return null; i.name = name; this.#save(); return i; }
}
