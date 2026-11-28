import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linesFromTesseract } from '../src/engines/ocr-tesseract.js';

// minimal Tesseract block tree: one line of words, each word with per-character symbols
const sym = (text, x0) => ({ text, bbox: { x0, y0: 10, x1: x0 + 8, y1: 30 } });
const word = (text, x0) => ({ text, bbox: { x0, y0: 10, x1: x0 + 10 * text.length, y1: 30 }, symbols: [...text].map((c, k) => sym(c, x0 + 10 * k)) });
const tree = (words, confidence = 90) => [{ paragraphs: [{ lines: [{ text: '', confidence, bbox: { x0: words[0].bbox.x0, y0: 10, x1: words.at(-1).bbox.x1, y1: 30 }, words }] }] }];

test('words become one line with per-character boxes, normalized to the whole image', () => {
  const [line] = linesFromTesseract(tree([word('Ab', 100), word('cd', 130)]), 1000, 500, 50, 20);
  assert.equal(line.text, 'Ab cd');
  assert.equal(line.confidence, 0.9);
  assert.deepEqual(line.box, [0.15, 0.06, 0.05, 0.04]); // x 100+50, y 10+20, w 50, h 20
  assert.deepEqual(line.chars.map((c) => [c.i, c.c]), [[0, 'A'], [1, 'b'], [3, 'c'], [4, 'd']]); // space skipped, indexes kept
  assert.deepEqual(line.chars[1].box, [0.16, 0.06, 0.008, 0.04]);
});

test('a wide gap splits the line (name | mana cost)', () => {
  const lines = linesFromTesseract(tree([word('Name', 0), word('3', 300)]), 1000, 500); // gap 260 px > 1.2 × 20 px
  assert.deepEqual(lines.map((l) => l.text), ['Name', '3']);
  assert.equal(lines[1].chars[0].i, 0);
});

test('low-confidence lines (frame texture, art) are dropped', () => {
  assert.deepEqual(linesFromTesseract(tree([word('~~', 0)], 20), 100, 100), []);
});

test('words whose symbols do not match the text share the word box', () => {
  const w = { ...word('fi', 0), symbols: [sym('ﬁ', 0)] };
  const [line] = linesFromTesseract(tree([w]), 100, 100);
  assert.equal(line.text, 'fi');
  assert.deepEqual(line.chars.map((c) => c.box), [[0, 0.1, 0.2, 0.2], [0, 0.1, 0.2, 0.2]]);
});
