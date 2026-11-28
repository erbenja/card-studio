// Saved cards: each save renders the card and keeps the record, the full PNG and a 300 px thumbnail together.
import crypto from 'node:crypto';
import sharp from 'sharp';
import { applyPatch, summary } from '../domain/card.js';
import { cardsToCsv, planImport } from '../domain/card-table.js';
import { badRequest, notFound } from '../domain/errors.js';

const CARD_ID = /^[a-f0-9]{16}$/;
export const isCardId = (id) => CARD_ID.test(id || '');
const assertId = (id) => { if (!isCardId(id)) throw badRequest('bad card id'); return id; };
const newId = () => crypto.randomBytes(8).toString('hex');

export class CardService {
  /** @param {{cards, cardImages, renderer: import('./render-service.js').RenderService}} deps */
  constructor({ cards, cardImages, renderer }) { Object.assign(this, { cards, cardImages, renderer }); }

  async list() { return (await this.cards.list()).map(({ id, card, updated }) => summary(id, card, updated)); }

  /** {card, updated}; 404 when missing. */
  async get(id) {
    const rec = await this.cards.get(assertId(id));
    if (!rec) throw notFound();
    return rec;
  }

  /** Render and store. A missing or malformed id creates a new card. → {id, notes} */
  async save(id, card) {
    id = isCardId(id) ? id : newId();
    const { png, notes } = await this.renderer.render(card);
    await this.cardImages.write(`${id}.png`, png);
    await this.cardImages.write(`${id}.webp`, await sharp(png).resize(300).webp({ quality: 80 }).toBuffer());
    await this.cards.put(id, card);
    return { id, notes };
  }

  /** Bulk edit / Cards table (text, template, set symbol, collector fields), re-rendered. */
  async patch(id, patch) {
    const { card } = await this.get(id);
    await this.save(id, applyPatch(card, patch));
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
