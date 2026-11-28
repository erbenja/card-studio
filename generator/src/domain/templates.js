// Frame templates and card geometry (pure data, shared by every layer).
// pack: Card Conjurer frame pack used by autoFrame; version: the card version its "Load Frame Version" sets.
// artBounds mirror each pack's art window (fractions of the card) so callers can check art resolution.
export const TEMPLATES = {
  regular: { pack: 'M15Regular-1', version: 'm15Regular', artBounds: { x: 0.0767, y: 0.1129, width: 0.8476, height: 0.4429 } },
  borderless: { pack: 'Borderless', version: 'borderless', artBounds: { x: 0, y: 0, width: 1, height: 0.9224 } },
};
export const CARD_SIZE = [2010, 2814];
export const templateOr = (t, fallback = 'regular') => (TEMPLATES[t] ? t : fallback);
/** Art window size in card px. */
export const artBox = (template) => { const b = TEMPLATES[template].artBounds; return [Math.round(CARD_SIZE[0] * b.width), Math.round(CARD_SIZE[1] * b.height)]; };
