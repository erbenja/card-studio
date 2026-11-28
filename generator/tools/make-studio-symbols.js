// "Studio" set symbol designs, drawn from Card Studio itself: cards, frames, the creator's quill, mana, the app's own
// default star. Usage: node tools/make-studio-symbols.js   → set-symbols/studio/<design>-<rarity>.svg + options.json
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeSet } from './set-symbols-lib.js';
const OUT = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'set-symbols', 'studio');

const CARD = (x, y, w, h, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.round(w / 9)}"${extra}/>`;
const STAR = 'M60 6 L72 38 L106 50 L72 62 L60 94 L48 62 L14 50 L48 38 Z'; // the Studio's default set symbol

const DESIGNS = {
  'card-fan': { round: 1,
    title: 'Card Stack', idea: 'Three cards fanned out like a fresh hand: what the Studio makes, many at a time.',
    viewBox: '-6 -4 132 112',
    body: [CARD(32, 12, 56, 80, ' transform="rotate(-20 60 100)"'), CARD(32, 12, 56, 80, ' transform="rotate(20 60 100)"'), CARD(32, 10, 56, 80)],
    detail: ['<rect x="39" y="18" width="42" height="28" rx="2" fill="INK"/>', '<path d="M40 56 H80 M40 64 H80 M40 72 H68" stroke="INK" stroke-width="3.5" stroke-linecap="round"/>'],
  },
  'frame': { round: 1,
    title: 'The Frame', idea: 'A card frame reduced to its parts (title bar, art window, text box): the Studio\'s own mark.',
    body: [CARD(30, 4, 60, 90)],
    detail: ['<rect x="37" y="11" width="46" height="9" rx="3" fill="none" stroke="INK" stroke-width="3"/>', '<rect x="37" y="25" width="46" height="31" rx="2" fill="INK"/>',
      '<path d="M39 66 H81 M39 74 H81 M39 82 H70" stroke="INK" stroke-width="3.5" stroke-linecap="round"/>'],
  },
  'quill-card': { round: 1,
    title: 'Creator\'s Quill', idea: 'A quill writing across a card: for a set we designed and wrote ourselves.',
    body: [CARD(16, 14, 56, 80, ' transform="rotate(-10 44 54)"'), '<path d="M42 98 L47 86 C62 54 86 24 114 4 C110 32 86 64 54 90 Z"/>'],
    detail: ['<path d="M24 64 H52 M25 72 H50" stroke="INK" stroke-width="3.5" stroke-linecap="round" transform="rotate(-10 44 54)"/>',
      '<path d="M46 92 C66 62 88 32 111 7" fill="none" stroke="INK" stroke-width="3" stroke-linecap="round"/>'],
  },
  'mana-gem': { round: 1,
    title: 'Mana Gem', idea: 'A cut gem: the mana every card costs, and the polish every render gets.',
    body: ['<path d="M30 12 H90 L110 36 L60 98 L10 36 Z"/>'],
    detail: ['<path d="M10 36 H110 M30 12 L42 36 L60 12 L78 36 L90 12 M42 36 L60 98 L78 36" fill="none" stroke="INK" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>'],
  },
  'studio-star': { round: 1,
    title: 'Studio Star', idea: 'The Studio\'s built-in star, the symbol every card starts with, standing in front of a card.',
    body: [CARD(36, 6, 54, 78, ' transform="rotate(14 63 45)"'), `<path d="${STAR}"/>`],
    detail: ['<circle cx="60" cy="50" r="6" fill="INK"/>'],
  },
  'zesty-card': { round: 1,
    title: 'Zesty Card', idea: 'A card with a lemon slice for art: the Studio and the Zesty set in one.',
    body: [CARD(30, 4, 60, 90)],
    detail: ['<circle cx="60" cy="36" r="19" fill="none" stroke="INK" stroke-width="3.5"/>',
      ...[0, 60, 120, 180, 240, 300].map((a) => { const r = (a - 90) * Math.PI / 180; return `<path d="M${(60 + 4 * Math.cos(r)).toFixed(1)} ${(36 + 4 * Math.sin(r)).toFixed(1)} L${(60 + 19 * Math.cos(r)).toFixed(1)} ${(36 + 19 * Math.sin(r)).toFixed(1)}" stroke="INK" stroke-width="3" stroke-linecap="round"/>`; }),
      '<path d="M39 68 H81 M39 77 H72" stroke="INK" stroke-width="3.5" stroke-linecap="round"/>'],
  },
};

writeSet(OUT, DESIGNS);
