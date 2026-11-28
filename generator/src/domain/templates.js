// Frame templates and card geometry (pure data, shared by every layer).
// pack: Card Conjurer frame pack used by autoFrame; version: the card version its "Load Frame Version" sets.
// artBounds mirror each pack's art window (fractions of the card) so callers can check art resolution.
// ptBox: top-left of the power/toughness box image (each pack's P/T frame bounds), which sits in the rules box's corner.
export const TEMPLATES = {
  regular: { pack: 'M15Regular-1', version: 'm15Regular', artBounds: { x: 0.0767, y: 0.1129, width: 0.8476, height: 0.4429 }, ptBox: { x: 0.7573, y: 0.8848 } },
  borderless: { pack: 'Borderless', version: 'borderless', artBounds: { x: 0, y: 0, width: 1, height: 0.9224 }, ptBox: { x: 1146 / 1500, y: 1861 / 2100 } },
  // modern bordered token: tall art, centered name banner, type line and a short rules box low on the card. Card Conjurer
  // has no autoFrame for it; the renderer picks the frame by token color (TOKEN_FRAMES).
  token: { label: 'Bordered', pack: 'TokenRegularM15', version: 'tokenRegularM15', token: true, artBounds: { x: 0.0767, y: 0.1248, width: 0.8476, height: 0.5143 }, ptBox: { x: 0.7573, y: 0.8848 } },
  // full-art tokens: art behind the whole frame; four packs that differ only in the rules box (none / short / regular /
  // tall). card.tokenText picks one; auto = the smallest box the text fits (the renderer measures it).
  'token-full': { label: 'Full art', pack: 'TokenRegular-1', version: 'tokenRegular', token: true, artBounds: { x: 0.04, y: 0.0286, width: 0.92, height: 0.8953 }, ptBox: { x: 0.7573, y: 0.8848 },
    sizes: [
      { key: 'none', pack: 'TokenTextless-1', version: 'tokenTextless', rulesHeight: 0 },
      { key: 'short', pack: 'TokenShort-1', version: 'tokenShort', rulesHeight: 0.2048 - 59 / 2100 },
      { key: 'regular', pack: 'TokenRegular-1', version: 'tokenRegular', rulesHeight: 0.2048 },
      { key: 'tall', pack: 'TokenTall-1', version: 'tokenTall', rulesHeight: 0.2875 },
    ] },
  // borderless full art, no rules box (vanilla tokens: name, art, type line, P/T)
  'token-borderless': { label: 'Borderless, no text', pack: 'TokenTextlessBorderless', version: 'tokenTextlessBorderless', token: true, textless: true, artBounds: { x: 0, y: 0, width: 1, height: 1 }, ptBox: { x: 0.7573, y: 0.8848 } },
};
export const CARD_SIZE = [2010, 2814];
/** Token frame color → Card Conjurer frame names (token frame + P/T box), the same names in every token pack. */
export const TOKEN_FRAMES = {
  W: { frame: 'White', pt: 'White' }, U: { frame: 'Blue', pt: 'Blue' }, B: { frame: 'Black', pt: 'Black' }, R: { frame: 'Red', pt: 'Red' },
  G: { frame: 'Green', pt: 'Green' }, M: { frame: 'Multicolored', pt: 'Multicolored' }, A: { frame: 'Artifact', pt: 'Artifact' }, L: { frame: 'Land', pt: 'Colorless' },
};
export const TOKEN_TEXT = ['none', 'short', 'regular', 'tall']; // full-art token rules box sizes ('' = auto)
export const isTokenTemplate = (t) => !!TEMPLATES[t]?.token;
export const templateOr = (t, fallback = 'regular') => (TEMPLATES[t] ? t : fallback);
/** Art window size in card px. */
export const artBox = (template) => { const b = TEMPLATES[template].artBounds; return [Math.round(CARD_SIZE[0] * b.width), Math.round(CARD_SIZE[1] * b.height)]; };
