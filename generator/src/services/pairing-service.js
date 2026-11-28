// Pairing card images with their original art from the library: for a freshly uploaded card image, or for a saved
// card that was opened from one. Found placements are remembered so the next render doesn't search again.
import { withArt } from '../domain/card.js';
import { templateOr } from '../domain/templates.js';
import { badRequest } from '../domain/errors.js';
import { placementKey } from './render-service.js';

const artRef = (item, score) => ({ id: item.id, name: item.name, width: item.width, height: item.height, score });

export class PairingService {
  /** @param {{matcher, library, placement, uploads, cards: import('./card-service.js').CardService}} deps */
  constructor({ matcher, library, placement, uploads, cards }) { Object.assign(this, { matcher, library, placement, uploads, cards }); }

  /** Best verified art for an uploaded card image → {art, ranked} (art null when nothing matches). */
  async findForSource(sourceId, template, name) {
    template = templateOr(template);
    if (!(await this.library.size())) return { art: null, ranked: [] };
    const { best, ranked } = await this.matcher.match(this.uploads.path(sourceId), template, name);
    if (!best) return { art: null, ranked };
    this.placement.remember(placementKey(sourceId, best.id, template), best.placement); // first render reuses it
    return { art: artRef(await this.library.get(best.id), best.score), ranked };
  }

  /** Library art ordered by similarity to a card image (fast ranking, no exact placement). */
  async rank(sourceId, template, name) {
    return (await this.matcher.match(this.uploads.path(sourceId), templateOr(template), name, { verify: false })).ranked;
  }

  /** Look for a saved card's original art; on a match the card is updated and re-rendered. → {art} */
  async pairCard(id) {
    const { card } = await this.cards.get(id);
    if (!card.sourceId || !this.uploads.exists(card.sourceId)) throw badRequest('card was not opened from a card image');
    const { art } = await this.findForSource(card.sourceId, card.sourceTemplate, card.name);
    if (art) await this.cards.save(id, withArt(card, art));
    return { art };
  }
}
