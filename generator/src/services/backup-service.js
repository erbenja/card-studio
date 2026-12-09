// Export of everything the user made or chose, for keeping a copy or moving to another computer:
//   settings: preferences (library view, table columns, custom card types and subtypes) as one JSON file, which can
//             be imported again (its Remembered values are added to the current lists, not replacing them);
//   backup:   one ZIP with the settings, every card and art library record (as JSON, whichever store is used), the
//             uploaded images (card images, art, set symbols) and the rendered cards. Thumbnails, temporary files
//             and logs are left out (they are rebuilt or not needed).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { zip } from '../util/zip.js';
import { badRequest } from '../domain/errors.js';
import { upgradeSettings } from './settings-service.js';

const pkg = createRequire(import.meta.url)('../../package.json');
const SETTINGS_FORMAT = 'card-studio-settings';
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

export class BackupService {
  /** @param {{settings, remembered, cards, art, dirs: {uploads, cards}}} deps  cards/art: the record repositories */
  constructor({ settings, remembered, cards, art, dirs }) { Object.assign(this, { settings, remembered, cards, art, dirs }); }

  /** The settings as a file: {name, data}. */
  settingsFile() {
    const doc = { format: SETTINGS_FORMAT, version: 1, app: pkg.version, exported: new Date().toISOString(), settings: this.settings.get() };
    return { name: `card-studio-settings-${stamp()}.json`, data: Buffer.from(JSON.stringify(doc, null, 2) + '\n') };
  }

  /** Import a settings file: its values replace the current ones (keys it doesn't have stay), except Remembered values,
   *  which are merged into the current lists; whether the one-time fill was done stays this workspace's. A file from an
   *  older version is upgraded first (its Set default symbols are Assigned symbols). → all settings */
  async importSettings(doc) {
    if (!doc || doc.format !== SETTINGS_FORMAT || !doc.settings || typeof doc.settings !== 'object' || Array.isArray(doc.settings)) {
      throw badRequest('not a Card Studio settings file (export one with "Export settings")');
    }
    const { rememberedValues, rememberedValuesFilled, ...rest } = upgradeSettings(doc.settings);
    if (rememberedValues) await this.remembered.merge(rememberedValues); // first: if the one-time fill fails, nothing is imported
    return this.settings.update(rest);
  }

  /** Everything as one ZIP: {name, data}. */
  async backupZip() {
    const [cards, art] = await Promise.all([this.cards.list(), this.art.list()]);
    const files = (dir, keep) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(keep).sort() : []);
    const uploads = files(this.dirs.uploads, (f) => !f.startsWith('.'));
    const renders = files(this.dirs.cards, (f) => f.endsWith('.png'));
    const symbolSets = this.dirs.setSymbols ? files(this.dirs.setSymbols, (f) => !f.startsWith('.') && fs.statSync(path.join(this.dirs.setSymbols, f)).isDirectory()) : [];
    const symbolFiles = symbolSets.flatMap((set) => files(path.join(this.dirs.setSymbols, set), (f) => !f.startsWith('.')).map((f) => `${set}/${f}`));
    const manifest = {
      format: 'card-studio-backup', version: 1, app: pkg.version, created: new Date().toISOString(),
      contents: { cards: cards.length, art: art.length, uploads: uploads.length, renders: renders.length, symbolSets: symbolSets.length },
      layout: {
        'settings.json': 'preferences: library view, table columns, custom card types and subtypes',
        'cards.json': 'every saved card: [{id, card, updated}] (the card fields as the editor saves them)',
        'art-library.json': 'the art library: [{id, name, width, height, hash, added}]; id = file in uploads/',
        'uploads/': 'uploaded images: card images, art originals, set symbols (cards refer to them by file name)',
        'cards/': 'rendered cards, <id>.png (2010×2814)',
        'set-symbols/': 'uploaded set symbol sets: <set>/<design>-<rarity>.svg|png|webp|jpg + options.json (titles)',
      },
    };
    const json = (name, v) => ({ name, data: Buffer.from(JSON.stringify(v, null, 2) + '\n') });
    return {
      name: `card-studio-backup-${stamp()}.zip`,
      data: zip([
        json('manifest.json', manifest), json('settings.json', this.settings.get()), json('cards.json', cards), json('art-library.json', art),
        ...uploads.map((f) => ({ name: `uploads/${f}`, data: fs.readFileSync(path.join(this.dirs.uploads, f)) })),
        ...renders.map((f) => ({ name: `cards/${f}`, data: fs.readFileSync(path.join(this.dirs.cards, f)) })),
        ...symbolFiles.map((f) => ({ name: `set-symbols/${f}`, data: fs.readFileSync(path.join(this.dirs.setSymbols, f)) })),
      ]),
    };
  }
}
