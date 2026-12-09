// Wires the services together. Each gets only the stores and services it needs.
import { UploadService } from './upload-service.js';
import { ArtPlacementService } from './art-placement-service.js';
import { RenderService } from './render-service.js';
import { CardService } from './card-service.js';
import { ArtLibraryService } from './art-library-service.js';
import { ArtMatchingService } from './art-matching-service.js';
import { PairingService } from './pairing-service.js';
import { ExtractService } from './extract-service.js';
import { ExportService } from './export-service.js';
import { AssetService } from './asset-service.js';
import { StudioInfoService } from './studio-info-service.js';
import { SettingsService } from './settings-service.js';
import { SetSymbolService } from './set-symbol-service.js';
import { LogService } from './log-service.js';
import { BackupService } from './backup-service.js';
import { RerenderService } from './rerender-service.js';
import { RememberedValuesService } from './remembered-values-service.js';
import { DbQueryService } from './db-query-service.js';
import { VERSION, ROOT } from '../config.js';
import path from 'node:path';

/**
 * @param {{config, store, engine, ocr, ccRoot}} deps  engine: Card Conjurer renderer; ocr: OCR server or null
 */
export function createServices({ config, store, engine, ocr, ccRoot }) {
  const { blobs } = store;
  const uploads = new UploadService({ uploads: blobs.uploads });
  const placement = new ArtPlacementService({ tmpDir: config.dirs.tmp });
  const settings = new SettingsService({ file: config.files.settings });
  const symbols = new SetSymbolService({ dir: config.setSymbolsDir, userDir: config.dirs.setSymbols, settings });
  const render = new RenderService({ engine, placement, uploads, symbols, settings });
  const remembered = new RememberedValuesService({ settings, cards: store.cards });
  let rerender = null; // a card saved without rendering (Bulk Edit, Table, CSV import) is queued for the background re-render job
  const cards = new CardService({ cards: store.cards, cardImages: blobs.cardImages, renderer: render, version: VERSION, remembered, onUnrendered: (id) => rerender.start([id]) });
  rerender = new RerenderService({ cards, version: VERSION, changesFile: path.join(ROOT, 'src', 'render-changes.json') });
  let matcher = null;
  const library = new ArtLibraryService({ art: store.art, uploads: blobs.uploads, artThumbs: blobs.artThumbs, cards: store.cards, onRemove: (id) => matcher?.forget(id) });
  matcher = new ArtMatchingService({ library, uploads });
  const pairing = new PairingService({ matcher, library, placement, uploads, cards });
  return {
    uploads, render, cards, library, pairing, symbols,
    dbQuery: new DbQueryService({ file: config.files.sqlite, db: store.db }),
    rerender,
    extract: new ExtractService({ ocr, uploads, pairing, library, workDir: config.workspace, cropsDir: config.dirs.crops }),
    exports: new ExportService({ cards: store.cards, cardImages: blobs.cardImages, art: store.art, uploads: blobs.uploads }),
    assets: new AssetService({ uiDir: config.uiDir, ccRoot, version: VERSION }),
    info: new StudioInfoService({ ocrAvailable: !!ocr, version: VERSION, changelogFile: config.files.changelog }),
    settings, remembered,
    backup: new BackupService({ settings, remembered, cards: store.cards, art: store.art, dirs: config.dirs }),
    logs: new LogService({ dir: config.dirs.logs, info: async () => ({
      studio: { ocr: !!ocr, renderers: engine?.jobs, workspace: config.workspace },
      content: { cards: (await store.cards.list()).length, art: (await store.art.list()).length },
    }) }),
  };
}
