// Where art goes on a card: found on the source card image (cached, ~1 s per search), fitted to the frame's
// art window, adjusted by the user (zoom / offset), and edges the art doesn't reach filled from the source.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { placeArt } from '../engines/place-art.js';
import { fillArtWindow, fitPlacement, adjustPlacement, artGaps } from '../engines/art-window.js';

export const MIN_MATCH = 0.6; // placeArt score below which the art is treated as "not on this card"

export class ArtPlacementService {
  constructor({ tmpDir }) {
    this.tmpDir = tmpDir;
    fs.mkdirSync(tmpDir, { recursive: true });
    this.cache = new Map(); // key -> placement
  }

  /** Remember a placement found elsewhere (art matching verifies with placeArt too) so the next render reuses it. */
  remember(key, placement) { if (key) this.cache.set(key, placement); }

  /** Placement of artFile on sourceFile: {placement, score}; placement is null below MIN_MATCH. */
  async findOnSource(sourceFile, artFile, template, key) {
    let p;
    if (key && this.cache.has(key)) p = this.cache.get(key);
    else { p = await placeArt(sourceFile, artFile, template); this.remember(key, p); } // misses are cached too
    return { placement: p && p.score >= MIN_MATCH ? p : null, score: p ? p.score : null };
  }

  /** Art plus the source card underneath where the art doesn't reach the window edge. Call cleanup() after rendering. */
  async fillFromSource({ source, artFile, template, placement, outFile }) {
    const tmp = outFile || path.join(this.tmpDir, `${crypto.randomBytes(8).toString('hex')}.png`);
    const filled = await fillArtWindow({ source, artFile, template, placement, outFile: tmp });
    return { ...filled, cleanup: () => { if (filled.artFile === tmp) fs.rmSync(tmp, { force: true }); } };
  }

  /**
   * Art for a Studio card. card: artMode ('match' | 'fit'), artScale, artOffsetX/Y, artId, cropId, sourceTemplate.
   * @returns {{artPath, artPlacement, notes: string[], cleanup()}}  artPlacement null = Card Conjurer auto-fits
   */
  async forCard(card, template, { artFile, sourceFile, key }) {
    const notes = [];
    let artPath = artFile, artPlacement = null, cleanup = () => {};
    const m = await sharp(artFile).metadata();
    // base placement: where the art sits on the original card ("match"), else fit to the art window
    let base = null, matched = false;
    if (card.artMode === 'match' && sourceFile && card.artId !== card.cropId && template === (card.sourceTemplate || 'regular')) {
      const { placement, score } = await this.findOnSource(sourceFile, artFile, template, key);
      if (placement) { base = placement; matched = true; }
      else notes.push(`Couldn't find this art on the original card (match ${score ?? 'none'}); fitted to the art window instead.`);
    }
    // user adjustment on top: zoom (1 = base size) around the art window center, offset in card px
    const zoom = Math.min(10, Math.max(0.1, Number(card.artScale) || 1));
    const dx = Number(card.artOffsetX) || 0, dy = Number(card.artOffsetY) || 0;
    const adjusted = zoom !== 1 || dx || dy;
    let effScale = fitPlacement(template, m.width, m.height).scale; // card px per art px as rendered
    if (matched || adjusted) {
      artPlacement = adjustPlacement(template, base || fitPlacement(template, m.width, m.height), { zoom, dx, dy });
      effScale = artPlacement.scale;
      if (matched) {
        const filled = await this.fillFromSource({ source: sourceFile, artFile, template, placement: artPlacement });
        cleanup = filled.cleanup;
        if (filled.gaps.length) { artPath = filled.artFile; artPlacement = filled.placement; notes.push(`Art doesn't reach the art window edge (${filled.gaps.join(', ')}); filled from the original card.`); }
      } else {
        const gaps = artGaps(template, artPlacement, m.width, m.height);
        if (gaps.length) notes.push(`Art doesn't cover the art window (${gaps.join(', ')}); those edges are empty. Scale up or move the art to fill them.`);
      }
    } // otherwise artPlacement stays null and Card Conjurer auto-fits (same result as fitPlacement)
    if (effScale > 1.05) notes.push(`Art is ${m.width}×${m.height}, shown at ${effScale.toFixed(1)}× — upload a larger image for a sharp print.`);
    return { artPath, artPlacement, notes, cleanup };
  }
}
