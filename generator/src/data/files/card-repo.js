// Card records as JSON files: <dir>/<id>.json = { card, updated } (the Studio's original format).
import fs from 'node:fs';
import path from 'node:path';

export class FileCardRepo {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }
  #file(id) { return path.join(this.dir, `${id}.json`); }
  async list() {
    return fs.readdirSync(this.dir).filter((f) => f.endsWith('.json'))
      .map((f) => ({ id: f.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')) }))
      .sort((a, b) => b.updated.localeCompare(a.updated));
  }
  async get(id) {
    const f = this.#file(id);
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  }
  async put(id, card, updated = new Date().toISOString()) {
    await fs.promises.writeFile(this.#file(id), JSON.stringify({ card, updated }, null, 2));
    return updated;
  }
  async delete(id) { fs.rmSync(this.#file(id), { force: true }); }
}
