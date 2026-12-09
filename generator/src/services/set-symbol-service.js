// Set symbols: ready-made ones shipped with the Studio (set-symbols/<set>/) and sets uploaded by the user
// (<workspace>/set-symbols/<set>/). Files are <design>-<rarity>.svg|png|webp|jpg, plus options.json with each design's
// title (and "_set": {title} for an uploaded set's name). A card stores the design ("zesty/zest-z", card.setSymbolPreset)
// and is rendered with the variant of its own rarity, so changing a card's rarity changes the symbol's color too.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { badRequest, notFound, unsupported } from '../domain/errors.js';
import { unzip, zip } from '../util/zip.js';

export const RARITY_VARIANT = { C: 'common', U: 'uncommon', R: 'rare', M: 'mythic', S: 'special' };
const VARIANTS = ['common', 'uncommon', 'rare', 'mythic', 'special'];
const FALLBACK = { special: 'mythic' }; // a design without a special variant shows its mythic one
const TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const NAME = /^[a-z0-9-]+$/;
const FILE = /^([a-z0-9-]+)-(common|uncommon|rare|mythic|special)\.(svg|png|webp|jpg)$/;
const RARITY_SUFFIX = { common: 'common', uncommon: 'uncommon', rare: 'rare', mythic: 'mythic', special: 'special', c: 'common', u: 'uncommon', r: 'rare', m: 'mythic', s: 'special' };

/** "My Cool Set!" → "my-cool-set" (folder and design names). */
export const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const titleOf = (s) => s.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/**
 * An uploaded file name → { design, variant } ("Crown_Rare.svg" → crown/rare, "crown-r.png" → crown/rare). A name
 * without a rarity at the end is one design for every rarity (stored as its common variant, which the others fall back to).
 */
export function parseSymbolFile(name) {
  const base = slug(path.basename(name, path.extname(name)));
  const m = base.match(/^(.+)-(common|uncommon|rare|mythic|special|c|u|r|m|s)$/);
  return m ? { design: m[1], variant: RARITY_SUFFIX[m[2]] } : { design: base, variant: 'common' };
}

export class SetSymbolService {
  /** dir: the shipped sets (read-only in the desktop app); userDir: uploaded sets, in the workspace; settings: where the
   *  Assigned symbols are kept (assignedSymbols), so deleting a Theme removes the assignments that use its symbols. */
  constructor({ dir, userDir = null, settings = null }) { Object.assign(this, { dir, userDir, settings }); }

  roots() { return [{ dir: this.dir, custom: false }, ...(this.userDir ? [{ dir: this.userDir, custom: true }] : [])].filter((r) => fs.existsSync(r.dir)); }
  /** Folder of `set` (shipped sets win over an uploaded one of the same name), or null. */
  setDir(set) {
    if (!NAME.test(set || '')) return null;
    for (const r of this.roots()) { const d = path.join(r.dir, set); if (fs.existsSync(d) && fs.statSync(d).isDirectory()) return { dir: d, custom: r.custom }; }
    return null;
  }
  meta(dir) { try { const m = JSON.parse(fs.readFileSync(path.join(dir, 'options.json'), 'utf8')); return m && typeof m === 'object' ? m : {}; } catch { return {}; } }

  /** Every design: [{ id: 'set/design', set, setTitle, custom, title, idea, variants: {common: url, …} }], shipped sets first. */
  list() {
    const out = [], seen = new Set();
    for (const r of this.roots()) {
      for (const set of fs.readdirSync(r.dir).filter((d) => NAME.test(d) && fs.statSync(path.join(r.dir, d)).isDirectory()).sort()) {
        if (seen.has(set)) continue; // a shipped set hides an uploaded one with the same name
        seen.add(set);
        const dir = path.join(r.dir, set), meta = this.meta(dir), files = {};
        for (const f of fs.readdirSync(dir)) { const m = f.match(FILE); if (m) (files[m[1]] ||= {})[m[2]] = f; }
        // options.json order first (newest round first), then any other designs
        const designs = Object.keys(files);
        const order = [...Object.keys(meta).filter((k) => files[k]).sort((a, b) => (meta[b].round || 0) - (meta[a].round || 0)), ...designs.filter((k) => !meta[k]).sort()];
        for (const d of order) {
          const variants = Object.fromEntries(VARIANTS.filter((v) => files[d][v]).map((v) => [v, `/api/set-symbols/${set}/${files[d][v]}`]));
          out.push({ id: `${set}/${d}`, set, setTitle: meta._set?.title || titleOf(set), custom: r.custom, title: meta[d]?.title || titleOf(d), idea: meta[d]?.idea || '', variants });
        }
      }
    }
    return out;
  }

  /** File of design `id` for a card of `rarity` (C/U/R/M/S); falls back to another variant (special: mythic first); null if the design is unknown. */
  path(id, rarity = 'C') {
    const [set, design, extra] = String(id || '').split('/');
    if (extra !== undefined || !NAME.test(design || '')) return null;
    const s = this.setDir(set);
    if (!s) return null;
    const want = RARITY_VARIANT[String(rarity).toUpperCase()] || 'common';
    for (const v of [want, ...(FALLBACK[want] ? [FALLBACK[want]] : []), ...VARIANTS]) for (const ext of Object.keys(TYPES)) {
      const f = path.join(s.dir, `${design}-${v}${ext}`);
      if (fs.existsSync(f)) return f;
    }
    return null;
  }

  /** One symbol file, for the picker and thumbnails. */
  async file(set, name) {
    const s = this.setDir(set);
    if (!s || !FILE.test(name)) throw notFound();
    const f = path.join(s.dir, name);
    if (!fs.existsSync(f)) throw notFound();
    return { data: await fs.promises.readFile(f), type: TYPES[path.extname(name)] };
  }

  /**
   * Add uploaded files to the set named `title` (created on first use): images named <design>-<rarity>, or a ZIP of
   * them. An image with the same design and rarity replaces the old one. → { set, setTitle, designs: [...], skipped: [...] }
   */
  async addFile(title, fileName, buf) {
    if (!this.userDir) throw badRequest('uploading set symbols is not available');
    const set = slug(title);
    if (!set) throw badRequest('give the set a name');
    const shipped = path.join(this.dir, set);
    if (fs.existsSync(shipped)) throw badRequest(`"${title}" is the name of a built-in set: choose another name`);
    let entries = [{ name: fileName, data: buf }];
    if (/\.zip$/i.test(fileName)) {
      try { entries = unzip(buf).filter((e) => !/(^|\/)(__MACOSX|\.)/.test(e.name)); } catch (e) { throw badRequest(e.message); }
    }
    const dir = path.join(this.userDir, set), meta = this.meta(dir), designs = new Set(), skipped = [];
    for (const { name, data } of entries) {
      let ext = path.extname(name).toLowerCase(); if (ext === '.jpeg') ext = '.jpg';
      const { design, variant } = parseSymbolFile(name);
      if (!TYPES[ext] || !design) { skipped.push(path.basename(name)); continue; }
      if (!(await sharp(data).metadata().catch(() => null))) { skipped.push(path.basename(name)); continue; } // not a readable image
      fs.mkdirSync(dir, { recursive: true });
      for (const e of Object.keys(TYPES)) fs.rmSync(path.join(dir, `${design}-${variant}${e}`), { force: true }); // one file per variant
      fs.writeFileSync(path.join(dir, `${design}-${variant}${ext}`), data);
      meta[design] ||= { title: titleOf(design) };
      designs.add(design);
    }
    if (!designs.size) throw unsupported(`no symbol images found${skipped.length ? ` (skipped: ${skipped.slice(0, 5).join(', ')})` : ''}: use SVG, PNG, WebP or JPG files, or a ZIP of them`);
    meta._set = { title: String(title).trim().slice(0, 80) };
    fs.writeFileSync(path.join(dir, 'options.json'), JSON.stringify(meta, null, 2) + '\n');
    return { set, setTitle: meta._set.title, designs: [...designs], skipped };
  }

  /**
   * A set, or one `design` of it, as a ZIP of its symbol files, named as uploads expect (<design>-<rarity>.svg), so the
   * ZIP can be uploaded again. → { name: file name for the download, data }
   */
  async zipSet(set, design = '') {
    const s = this.setDir(set);
    if (!s || (design && !NAME.test(design))) throw notFound();
    const names = fs.readdirSync(s.dir).filter((f) => { const m = f.match(FILE); return m && (!design || m[1] === design); }).sort();
    if (!names.length) throw notFound();
    const files = await Promise.all(names.map(async (f) => ({ name: f, data: await fs.promises.readFile(path.join(s.dir, f)) })));
    return { name: `${design ? `${set}-${design}` : set}-set-symbols.zip`, data: zip(files) };
  }

  /**
   * Delete an uploaded Theme (shipped ones can't be deleted), and the Assigned symbols that use its Set symbols. Cards
   * that chose one of its symbols fall back to the Default symbol. → { deleted, unassigned: [Set codes] }
   */
  deleteSet(set) {
    const s = this.setDir(set);
    if (!s) throw notFound();
    if (!s.custom) throw badRequest('built-in themes can\'t be deleted');
    fs.rmSync(s.dir, { recursive: true, force: true });
    const assigned = this.settings?.get().assignedSymbols || {};
    const unassigned = Object.keys(assigned).filter((code) => String(assigned[code]).split('/')[0] === set).sort();
    if (unassigned.length) {
      const left = Object.fromEntries(Object.entries(assigned).filter(([code]) => !unassigned.includes(code)));
      this.settings.update({ assignedSymbols: Object.keys(left).length ? left : null });
    }
    return { deleted: set, unassigned };
  }
}
