// Store factory: the only module that knows which backend holds the records.
//   cards: CardRepository  list() get(id) put(id, card[, updated]) delete(id)
//   art:   ArtRepository   list() get(id) findByHash(hash) add(item) remove(id) rename(id, name)
//   blobs: images as files for every backend (uploads, card renders, art thumbnails)
import fs from 'node:fs';
import { BlobStore, KEYS } from './blobs.js';
import { FileCardRepo } from './files/card-repo.js';
import { FileArtRepo } from './files/art-repo.js';
import { copyRecords } from './copy-records.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('store');

export function createBlobs(config) {
  return {
    uploads: new BlobStore(config.dirs.uploads, KEYS.upload),
    cardImages: new BlobStore(config.dirs.cards, KEYS.cardImage),
    artThumbs: new BlobStore(config.dirs.artThumbs, KEYS.artThumb),
  };
}

/**
 * Open the record store. `importFiles`: when the SQLite database is created for the first time, copy the records of
 * an existing files store into it (the JSON files are left as they are).
 */
export async function createStore(config, backend = config.store, { importFiles = false } = {}) {
  const blobs = createBlobs(config);
  if (backend === 'sqlite') {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 13)) throw new Error(`STORE=sqlite needs Node 22.13 or newer (built-in node:sqlite); this is Node ${process.versions.node}. Use --store files on older Node.`);
    const [{ openDb }, { SqliteCardRepo }, { SqliteArtRepo }] = await Promise.all([
      import('./sqlite/db.js'), import('./sqlite/card-repo.js'), import('./sqlite/art-repo.js')]);
    const fresh = !fs.existsSync(config.files.sqlite);
    const db = openDb(config.files.sqlite);
    let closed = false; // closing twice would throw "database is not open"
    const store = { backend, cards: new SqliteCardRepo(db), art: new SqliteArtRepo(db), blobs, close: () => { if (!closed) { closed = true; db.close(); } } };
    if (fresh && importFiles) {
      const n = await copyRecords(filesStore(config, blobs), store);
      if (n.cards || n.art) log.info('imported records from the files store', { cards: n.cards, art: n.art, db: config.files.sqlite });
    }
    return store;
  }
  if (backend !== 'files') throw new Error(`unknown store "${backend}"`);
  return filesStore(config, blobs);
}

function filesStore(config, blobs) {
  return { backend: 'files', cards: new FileCardRepo(config.dirs.cards), art: new FileArtRepo(config.files.artIndex), blobs, close: () => {} };
}
