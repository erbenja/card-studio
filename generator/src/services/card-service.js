// Saved cards: each save renders the card (a patch doesn't: see patch) and keeps the record, the full PNG and a 300 px thumbnail together.
import crypto from 'node:crypto';
import sharp from 'sharp';
import { applyPatch, summary } from '../domain/card.js';
import { withUpperCaseCodes } from '../domain/remembered-values.js';
import { cardsToCsv, planImport } from '../domain/card-table.js';
import { badRequest, notFound } from '../domain/errors.js';
import { CARD_SIZE } from '../domain/templates.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('cards');

const CARD_ID = /^[a-f0-9]{16}$/;
export const isCardId = (id) => CARD_ID.test(id || '');
const assertId = (id) => { if (!isCardId(id)) throw badRequest('bad card id'); return id; };
const newId = () => crypto.randomBytes(8).toString('hex');

export class CardService {
  /** @param {{cards, cardImages, renderer: import('./render-service.js').RenderService, version: string,
   *   remembered?: import('./remembered-values-service.js').RememberedValuesService}} deps */
  constructor({ cards, cardImages, renderer, version = null, remembered = null }) { Object.assign(this, { cards, cardImages, renderer, version, remembered }); this.locks = new Map(); }

  /** Run fn with the card's writes serialized: a save and a background re-render of one card never interleave. */
  async locked(id, fn) {
    const prev = this.locks.get(id) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    this.locks.set(id, tail);
    tail.then(() => { if (this.locks.get(id) === tail) this.locks.delete(id); });
    return run;
  }

  /** Library summaries; renderSymbol: the symbol the stored image shows, symbolOutdated: the card shows another one now. */
  async list() {
    return (await this.cards.list()).map((r) => ({ ...summary(r.id, r.card, r.updated, r.renderVersion), renderSymbol: r.renderSymbol ?? null, symbolOutdated: this.outdated(r).symbol }));
  }

  /** {card, updated, renderVersion, renderSymbol, symbolOutdated}; 404 when missing. */
  async get(id) {
    const rec = await this.cards.get(assertId(id));
    if (!rec) throw notFound();
    return { ...rec, symbolOutdated: this.outdated(rec).symbol };
  }

  /**
   * Render and store; Set code and Language are stored in upper case, and the card's collector-line values are
   * remembered (Remembered values). A missing or malformed id creates a new card. → {id, notes}
   */
  async save(id, card) {
    id = isCardId(id) ? id : newId();
    card = withUpperCaseCodes(card);
    const { png, notes, symbol } = await this.renderer.render(card);
    await this.locked(id, async () => {
      await this.writeImages(id, png);
      await this.cards.put(id, card, undefined, this.version, symbol ?? null);
    });
    try { await this.remembered?.record(card); } catch (e) { log.warn('remembering values failed', { id, error: e.message }); } // the card is saved anyway
    return { id, notes };
  }

  /** The key of the symbol the card shows with the settings as they are now (null: the renderer doesn't tell). */
  symbolOf(card) { return this.renderer?.symbolOf?.(card) ?? null; }

  /** Whether the stored image is out of date: another version rendered it, or it shows another symbol than the card does now. */
  outdated(rec) { return { version: rec.renderVersion !== this.version, symbol: (rec.renderSymbol ?? null) !== this.symbolOf(rec.card) }; }

  async writeImages(id, png) {
    await this.cardImages.write(`${id}.png`, png);
    await this.cardImages.write(`${id}.webp`, await sharp(png).resize(300).webp({ quality: 80 }).toBuffer());
  }

  /**
   * Keep a render the editor made of a saved card, unchanged, with this version (the card was opened and its stored
   * image was out of date): it becomes the stored image, without rendering again. `updated` is the card's as the editor
   * opened it; if it was saved since, nothing changes. → 'ok' | 'current' (already up to date) | 'changed'
   */
  async storeRender(id, png, updated) {
    assertId(id);
    let meta;
    try { meta = await sharp(png).metadata(); } catch { throw badRequest('not an image'); }
    if (meta.format !== 'png' || meta.width !== CARD_SIZE[0] || meta.height !== CARD_SIZE[1]) throw badRequest('not a full-size card render');
    return this.locked(id, async () => {
      const rec = await this.cards.get(id);
      if (!rec) throw notFound();
      if (rec.updated !== updated) return 'changed';
      const old = this.outdated(rec);
      if (!old.version && !old.symbol) return 'current';
      await this.writeImages(id, png);
      await this.cards.setRenderVersion(id, this.version, this.symbolOf(rec.card));
      return 'ok';
    });
  }

  /**
   * Render a saved card again with this version's engine and the settings as they are now; background: it waits while the user renders (until() → true
   * ends the wait early).
   * Its data and `updated` stay as they are. → 'ok' | 'gone' (deleted) | 'changed' (saved meanwhile: already new)
   * A card patched meanwhile (saved without rendering) is rendered again with its new data.
   */
  async rerender(id, { background = true, until = null } = {}) {
    const rec = await this.cards.get(assertId(id));
    if (!rec) return 'gone';
    const { png, symbol } = await this.renderer.render(rec.card, { background, until });
    const result = await this.locked(id, async () => {
      const now = await this.cards.get(id);
      if (!now) return 'gone';
      if (now.updated !== rec.updated) return this.outdated(now).version ? 'again' : 'changed';
      await this.writeImages(id, png);
      await this.cards.setRenderVersion(id, this.version, symbol ?? null);
      return 'ok';
    });
    return result === 'again' ? this.rerender(id, { background, until }) : result;
  }

  /**
   * Bulk edit / Cards table / CSV import (text, template, set symbol, collector fields): saved at once, without
   * rendering, so many cards never wait for renders. The stored image is then out of date, for the background re-render
   * job (RerenderService) to draw again. Set code and Language are stored in upper case, collector-line values remembered.
   */
  async patch(id, patch) {
    const { card: old } = await this.get(id);
    const card = withUpperCaseCodes(applyPatch(old, patch));
    await this.locked(id, async () => {
      await this.cards.put(id, card);
      await this.cards.clearRenderVersion(id);
    });
    try { await this.remembered?.record(card); } catch (e) { log.warn('remembering values failed', { id, error: e.message }); }
    return { ok: true };
  }

  /** Every card's data as CSV (the Cards table): {name, data}. */
  async exportCsv() {
    const records = await this.cards.list();
    return { name: `cards-${new Date().toISOString().slice(0, 10)}.csv`, data: Buffer.from(cardsToCsv(records)) };
  }

  /** What importing this CSV would change (nothing is written): see planImport. */
  async planImport(text) { return planImport(await this.cards.list(), text); }

  async delete(id) {
    assertId(id);
    await this.cards.delete(id);
    for (const ext of ['png', 'webp']) this.cardImages.delete(`${id}.${ext}`);
    return { ok: true };
  }

  /** Rendered image: kind 'png' (full size) or 'thumb' (webp). */
  async image(id, kind) {
    const key = `${assertId(id)}.${kind === 'png' ? 'png' : 'webp'}`;
    if (!this.cardImages.exists(key)) throw notFound();
    return { data: await this.cardImages.read(key), type: kind === 'png' ? 'image/png' : 'image/webp' };
  }
}
