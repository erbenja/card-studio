// Ready-made set symbols shipped with the Studio: set-symbols/<set>/<design>-<rarity>.svg (+ options.json with each
// design's title). A card stores the design ("zesty/zest-z", card.setSymbolPreset) and is rendered with the variant
// of its own rarity, so changing a card's rarity changes the symbol's color too.
import fs from 'node:fs';
import path from 'node:path';
import { notFound } from '../domain/errors.js';

export const RARITY_VARIANT = { C: 'common', U: 'uncommon', R: 'rare', M: 'mythic', S: 'mythic' }; // no special variant: mythic
const VARIANTS = ['common', 'uncommon', 'rare', 'mythic'];
const NAME = /^[a-z0-9-]+$/;

export class SetSymbolService {
  constructor({ dir }) { this.dir = dir; }

  /** Every design: [{ id: 'set/design', set, title, idea, variants: {common: url, …} }], sets and designs in folder order. */
  list() {
    if (!fs.existsSync(this.dir)) return [];
    const out = [];
    for (const set of fs.readdirSync(this.dir).filter((d) => NAME.test(d) && fs.statSync(path.join(this.dir, d)).isDirectory()).sort()) {
      const files = new Set(fs.readdirSync(path.join(this.dir, set)));
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(path.join(this.dir, set, 'options.json'), 'utf8')); } catch {}
      const designs = new Set([...files].map((f) => f.match(/^([a-z0-9-]+)-(?:common|uncommon|rare|mythic)\.svg$/)?.[1]).filter(Boolean));
      // options.json order first (newest round first), then any other designs
      const order = [...Object.keys(meta).filter((k) => designs.has(k)).sort((a, b) => (meta[b].round || 0) - (meta[a].round || 0)), ...[...designs].filter((k) => !meta[k]).sort()];
      for (const d of order) {
        const variants = Object.fromEntries(VARIANTS.filter((v) => files.has(`${d}-${v}.svg`)).map((v) => [v, `/api/set-symbols/${set}/${d}-${v}.svg`]));
        out.push({ id: `${set}/${d}`, set, title: meta[d]?.title || d, idea: meta[d]?.idea || '', variants });
      }
    }
    return out;
  }

  /** File of design `id` for a card of `rarity` (C/U/R/M/S); falls back to another variant; null if the design is unknown. */
  path(id, rarity = 'C') {
    const [set, design, extra] = String(id || '').split('/');
    if (extra !== undefined || !NAME.test(set || '') || !NAME.test(design || '')) return null;
    const want = RARITY_VARIANT[String(rarity).toUpperCase()] || 'common';
    for (const v of [want, ...VARIANTS]) {
      const f = path.join(this.dir, set, `${design}-${v}.svg`);
      if (fs.existsSync(f)) return f;
    }
    return null;
  }

  /** One symbol file, for the picker and thumbnails. */
  async file(set, name) {
    const f = path.join(this.dir, set, name);
    if (!NAME.test(set) || !/^[a-z0-9-]+\.svg$/.test(name) || !fs.existsSync(f)) throw notFound();
    return { data: await fs.promises.readFile(f), type: 'image/svg+xml' };
  }
}
