// Store factory: opens the SQLite database that holds the records.
//   cards: CardRepository  list() get(id) put(id, card[, updated]) delete(id) setRenderVersion(id, version, symbol) clearRenderVersion(id)
//   art:   ArtRepository   list() get(id) findByHash(hash) add(item) remove(id) rename(id, name)
//   blobs: images as files (uploads, card renders, art thumbnails)
//   db:    the node:sqlite handle itself (only the dev tool cli/db.js uses it)
import { BlobStore, KEYS } from './blobs.js';

export function createBlobs(config) {
  return {
    uploads: new BlobStore(config.dirs.uploads, KEYS.upload),
    cardImages: new BlobStore(config.dirs.cards, KEYS.cardImage),
    artThumbs: new BlobStore(config.dirs.artThumbs, KEYS.artThumb),
  };
}

/** Open the record store: `workspace/studio.db` (built-in node:sqlite), created on first use. */
export async function createStore(config) {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error(`Card Studio needs Node 22.13 or newer (built-in node:sqlite); this is Node ${process.versions.node}.`);
  const [{ openDb }, { SqliteCardRepo }, { SqliteArtRepo }] = await Promise.all([
    import('./sqlite/db.js'), import('./sqlite/card-repo.js'), import('./sqlite/art-repo.js')]);
  const db = openDb(config.files.sqlite);
  let closed = false; // closing twice would throw "database is not open"
  return { cards: new SqliteCardRepo(db), art: new SqliteArtRepo(db), blobs: createBlobs(config), db, // db: raw handle, for the dev tool (cli/db.js)
    close: () => { if (!closed) { closed = true; db.close(); } } };
}
