// The Renderer seam: every caller (Studio server, desktop app, CLIs) draws cards through it, never through a renderer
// directly. Which renderer draws is a developer switch: CARD_RENDERER, or the CLIs' --renderer flag. The Studio has
// no setting for it.
//
// The contract. openRenderer({ jobs }) → { name, jobs, templates, render(card, opts), close() }:
//   jobs: how many cards can render at once (renders past that wait their turn); the opened renderer's `jobs` says
//     how many it really has.
//   templates: the templates it can draw (keys of TEMPLATES); render fails with a clear error for the others.
//   render(card, { artPath, template, setSymbolPath, artPlacement }) → a PNG Buffer (lossless, 2010×2814).
//     card: {name, mana, type, rules, pt, artist, tokenColor, tokenText, rulesScale, holoStamp, footer} (src/domain/card.js
//     toRenderText). artPath: the art image file, or null for none. template: a key of TEMPLATES. setSymbolPath: the
//     set symbol image, or null for the built-in one colored by rarity; card.footer turns on the collector footer, the
//     set symbol and, on rare/mythic, the holo stamp. artPlacement: {x, y, scale} places the art exactly (top-left as
//     card fractions, card px per art px) instead of fitting it to the art window.
//     The Buffer carries what the layout decided:
//       nameFit: 1 = the name fits at full size, 0.7 = shrunk to 70% to fit beside the mana cost
//       ptAvoided: the rules text was fitted above the P/T box
//       tokenText: full-art tokens, the rules box used (none / short / regular / tall)
//       textDropped: the frame has no rules box, but the card has rules text
//       prof: per-phase render times in ms
//       pixels (built-in renderer): {data, width, height}, the same image as raw RGBA (not premultiplied), to make a
//         thumbnail from without decoding the PNG
//       layoutFacts: {frames, text, droppedTags}
//         frames: the frames drawn, in drawing order (bottom first): {name, src, masks: mask names}
//         text: per text box drawn (name, type, rules, pt, footer.line1, footer.line2, footer.right):
//           {lines: the text of each line, symbols as {code}; size: the final text size in px; box: {x, y, width, height} in px}
//         droppedTags: the Text tags no renderer draws ({elemid…}), as written in the card
//   close() → stops the renderer.

import { CARD_RENDERER } from '../config.js';
import { TEMPLATES } from '../domain/templates.js';
import { SKIA_TEMPLATES } from './skia/frame-versions.js';

/** The renderers, by the name the switch uses: how to open each, and the templates it can draw. */
const RENDERERS = {
  cardconjurer: { open: async (options) => (await import('./cardconjurer/index.js')).openCardConjurer(options), templates: Object.keys(TEMPLATES) },
  // the built-in renderer: Skia in worker threads, drawing from the card pack (so far the regular template only)
  skia: { open: async ({ jobs }) => (await import('./skia/index.js')).openSkia({ jobs }), templates: SKIA_TEMPLATES },
};
export const RENDERER_NAMES = Object.keys(RENDERERS);
export const DEFAULT_RENDERER = 'cardconjurer';

/** The renderer the switch picks: name (a CLI flag), else CARD_RENDERER, else the default. Throws for an unknown one. */
export function rendererName(name = CARD_RENDERER) {
  const n = name || DEFAULT_RENDERER;
  if (!RENDERERS[n]) throw new Error(`unknown renderer "${n}" (available: ${RENDERER_NAMES.join(', ')})`);
  return n;
}

/** The templates a renderer can draw, without opening it. name: as for rendererName. */
export const rendererTemplates = (name) => RENDERERS[rendererName(name)].templates;

/**
 * Open a renderer (see the contract above). renderer: its name, else the switch's choice (rendererName).
 * handleSignals: false when the caller closes the renderer itself on Ctrl+C / SIGTERM (the Studio).
 */
export async function openRenderer({ renderer, jobs = 1, handleSignals = true } = {}) {
  const name = rendererName(renderer);
  const r = await RENDERERS[name].open({ jobs, handleSignals });
  return { name, jobs: r.jobs, templates: rendererTemplates(name), render: r.render, close: r.close };
}
