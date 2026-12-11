// Card Conjurer's frame versions (what its "Load Frame Version" sets), by version name (TEMPLATES[t].version): the art
// window, the set symbol box, the text boxes in the order they are drawn, and the collector footer's text color. Copied
// from Card Conjurer's frame packs (js/frames/pack*.js), in card fractions; the layout module then adjusts the boxes.
// A template whose version is not here can't be drawn by the built-in renderer yet.
import { TEMPLATES } from '../../domain/templates.js';

export const FRAME_VERSIONS = {
  // packM15Regular-1.js
  m15Regular: {
    artBounds: { x: 0.0767, y: 0.1129, width: 0.8476, height: 0.4429 },
    setSymbolBounds: { x: 0.9213, y: 0.5910, width: 0.12, height: 0.0410, vertical: 'center', horizontal: 'right' },
    bottomInfoColor: 'white',
    text: {
      mana: { name: 'Mana Cost', y: 0.0613, width: 0.9292, height: 71 / 2100, oneLine: true, size: 71 / 1638, align: 'right', shadowX: -0.001, shadowY: 0.0029, manaCost: true, manaSpacing: 0 },
      title: { name: 'Title', x: 0.0854, y: 0.0522, width: 0.8292, height: 0.0543, oneLine: true, font: 'belerenb', size: 0.0381 },
      type: { name: 'Type', x: 0.0854, y: 0.5664, width: 0.8292, height: 0.0543, oneLine: true, font: 'belerenb', size: 0.0324 },
      rules: { name: 'Rules Text', x: 0.086, y: 0.6303, width: 0.828, height: 0.2875, size: 0.0362 },
      pt: { name: 'Power/Toughness', x: 0.7928, y: 0.902, width: 0.1367, height: 0.0372, size: 0.0372, font: 'belerenbsc', oneLine: true, align: 'center' },
    },
  },
};

/** The templates the built-in renderer can draw (the others fail with a clear error): each added once it passes the golden cards. */
export const SKIA_TEMPLATES = ['regular'];
for (const t of SKIA_TEMPLATES) if (!FRAME_VERSIONS[TEMPLATES[t].version]) throw new Error(`no frame version for the "${t}" template`);
