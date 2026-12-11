// The text engine: Card Conjurer's writeText, ported to a Skia canvas, with every Text tag it supports except
// {elemid…} (dropped before the card gets here: see dropUndrawableTags). It lays a text box out word by word, shrinking
// the text 1 px at a time until it fits, and records what it drew for the layout facts: the text of each line and
// where its ink is.
//
// A text box (Card Conjurer's text object): {text, x, y, width, height, size (card fractions), font, color, align,
// oneLine, manaCost, manaSpacing, lineSpacing, shadowX/Y, shadowBlur, outlineWidth, outlineColor, kerning, arcRadius,
// arcStart, rotation, fontSize, allCaps, noVerticalCenter}.
import { createCanvas } from '@napi-rs/canvas';
import { scaleWidth, scaleHeight } from '../../domain/card-layout.js';

const scaleX = scaleWidth, scaleY = scaleHeight; // no card margins
const FONT_HEIGHT_RATIO = 0.7;
/** Belerenb draws these letters at a word's end as its own end-of-word glyphs. */
const BELEREN_ENDS = [[/f(?:\s|$)/g, ''], [/h(?:\s|$)/g, ''], [/m(?:\s|$)/g, ''], [/n(?:\s|$)/g, ''], [/k(?:\s|$)/g, '']];
const SPLIT = '6GJt7eL8';

const pinlineColors = (color) => color.replace('white', '#fcfeff').replace('blue', '#0075be').replace('black', '#272624').replace('red', '#ef3827').replace('green', '#007b43');

/**
 * The state the text of one card shares (Card Conjurer keeps it in globals): {cardName (the name {cardname} and ~
 * stand for), frameNames (the card's frames, for {conditionalcolor} and {ptshift}), manaSymbol(code), saved: {x, x2,
 * font}, betweenFrames: set when a {roll} table is drawn (it goes between the frames, under the P/T box)}.
 */
export function textState({ cardName, frameNames, manaSymbol }) {
  return { cardName, frameNames: frameNames.map((n) => n.toLowerCase()), manaSymbol, saved: { x: 0, x2: 0, font: null }, betweenFrames: false };
}

let measurer;
const measureContext = () => (measurer ??= createCanvas(4, 4).getContext('2d'));

/**
 * Write a text box. target: the context to draw on, or null to measure only (nothing is drawn); prePT: where a {roll}
 * table goes instead (drawn between the frames). → {lines: the text of each line (symbols as {code}), size: the final
 * text size in px, box: {x, y, width, height} in px, ink: the boxes of what was drawn, in card px, toPrePT: drawn to
 * prePT}.
 */
export function writeText(textObject, target, state, { prePT = null } = {}) {
  const startSize = scaleHeight(textObject.size) || scaleHeight(0.038);
  const words = prepare(textObject, state);
  // find the size it fits at without drawing, then draw it at that size
  let size = startSize, out;
  for (;;) {
    out = layout(textObject, words, state, { size, startSize });
    if (out.fits) break;
    size = out.retry;
  }
  if (target) {
    // drawn straight on the target where the measuring put each line, unless the text needs the line and paragraph
    // canvases: a {roll} table (shaded rows under the text) or turned text
    const direct = !out.roll && !out.rotation ? out.place : null;
    out = layout(textObject, words, state, { size, startSize, target, prePT, direct });
  }
  return {
    lines: out.lines.map((l) => l.text.trimEnd()), size: size + parseInt(textObject.fontSize || '0'), toPrePT: out.toPrePT, ink: out.ink,
    box: { x: scaleX(textObject.x || 0), y: scaleY(textObject.y || 0), width: scaleWidth(textObject.width), height: scaleHeight(textObject.height) },
  };
}

/** The text as words and Text tags, after Card Conjurer's replacements. */
function prepare(textObject, state) {
  let rawText = textObject.text || '';
  if (textObject.allCaps) rawText = rawText.toUpperCase();
  if (rawText.toLowerCase().includes('{cardname}') || rawText.toLowerCase().includes('~')) rawText = rawText.replace(/{cardname}|~/ig, state.cardName);
  if (rawText.includes('///')) rawText = rawText.replace(/\/\/\//g, '{flavor}');
  if (rawText.includes('//')) rawText = rawText.replace(/\/\//g, '{lns}');
  rawText = rawText.replace(/ - /g, ' — ');
  let splitText = rawText.replace(/\n/g, '{line}').replace(/{-}/g, '—').replace(/{divider}/g, '{/indent}{lns}{bar}{lns}{fixtextalign}');
  if (rawText.trim().startsWith('{flavor}') || rawText.trim().startsWith('{oldflavor}')) splitText = splitText.replace(/{flavor}/g, '{i}').replace(/{oldflavor}/g, '{i}');
  else splitText = splitText.replace(/{flavor}/g, '{/indent}{lns}{bar}{lns}{fixtextalign}{i}').replace(/{oldflavor}/g, '{/indent}{lns}{lns}{up30}{i}');
  let words = splitText.replace(/{/g, SPLIT + '{').replace(/}/g, '}' + SPLIT).replace(/ /g, SPLIT + ' ' + SPLIT).split(SPLIT).filter((w) => w);
  if (textObject.manaCost) words = words.filter((w) => w !== ' ');
  words.push('');
  return words;
}

/**
 * One try at a text size (Card Conjurer's outer loop): size, the box's own text size startSize (the line canvas's
 * height comes from it). Without a target nothing is drawn; prePT: where a {roll} table goes. direct: where the measuring
 * put the paragraph ({dx, dy}): each line is drawn there on the target, with no line or paragraph canvas. → {fits:
 * false, retry: the next size} or {fits: true, lines, ink, toPrePT, roll: a {roll} table was laid out, rotation,
 * place: {dx, dy}}.
 */
function layout(textObject, splitText, state, { size: startingTextSize, startSize, target = null, prePT = null, direct = null }) {
  const draw = !!target;
  const textX = scaleX(textObject.x) || scaleX(0);
  const textY = scaleY(textObject.y) || scaleY(0);
  const textWidth = scaleWidth(textObject.width) || scaleWidth(1);
  const textHeight = scaleHeight(textObject.height) || scaleHeight(1);
  const textOneLine = textObject.oneLine || false;
  const textManaCost = textObject.manaCost || false;
  const textManaSpacing = scaleWidth(textObject.manaSpacing) || 0;
  const textBounded = true;

  let textColor = textObject.color || 'black';
  let textFont = textObject.font || 'mplantin';
  let textAlign = textObject.align || 'left';
  let textJustify = textObject.justify || 'left';
  let textArcRadius = scaleHeight(textObject.arcRadius) || 0;
  let manaSymbolColor = textObject.manaSymbolColor || null;
  let textRotation = textObject.rotation || 0;
  const canvasMargin = 300 + Math.max(0, textArcRadius);
  let textArcStart = textObject.arcStart || 0;
  let currentX = 0, startingCurrentX = 0, currentY = 0, lineY = 0, newLine = false;
  let textFontExtension = '', textFontStyle = textObject.fontStyle || '';
  let realTextAlign = textAlign;
  let savedRollYPosition = null, savedRollColor = 'black';
  let drawToPrePTCanvas = false, widestLineWidth = 0;
  let textSize = startingTextSize;
  let newLineSpacing = (textObject.lineSpacing || 0) * textSize;
  const ptShift = [0, 0];
  let permaShift = [0, 0];

  // the line and paragraph canvases (drawn only when there is a target)
  let lineCanvas, lineContext, paragraphCanvas, paragraphContext, roll = false;
  if (direct) lineContext = lineRecorder(measureContext());
  else if (draw) {
    paragraphCanvas = createCanvas(textWidth + 2 * canvasMargin, textHeight + 2 * canvasMargin);
    paragraphContext = paragraphCanvas.getContext('2d');
    lineCanvas = createCanvas(textWidth + 2 * canvasMargin, startSize + 2 * canvasMargin);
    lineContext = lineCanvas.getContext('2d');
  } else lineContext = measureContext();
  const lc = lineContext;
  let font = '';
  const setFont = () => { font = textFontStyle + textSize + 'px ' + textFont.toLowerCase() + textFontExtension; lc.font = font; };

  lc.letterSpacing = (scaleWidth(textObject.kerning) || 0) + 'px';
  textSize += parseInt(textObject.fontSize || '0');
  setFont();
  let textOutlineWidth = scaleHeight(textObject.outlineWidth) || 0;
  if (draw) {
    lc.fillStyle = textColor;
    lc.shadowColor = textObject.shadow || 'black';
    lc.shadowOffsetX = scaleWidth(textObject.shadowX) || 0;
    lc.shadowOffsetY = scaleHeight(textObject.shadowY) || 0;
    lc.shadowBlur = scaleHeight(textObject.shadowBlur) || 0;
    lc.strokeStyle = textObject.outlineColor || 'black';
    lc.lineWidth = textOutlineWidth;
  }

  const lines = []; // {text, ink: [{x0, y0, x1, y1}] in paragraph px}
  let lineText = '', lineInk = [];
  const inkAt = (x0, y0, x1, y1) => lineInk.push({ x0, y0, x1, y1 });

  for (let w = 0; w < splitText.length; w++) {
    const word = splitText[w];
    const last = w === splitText.length - 1;
    let wordToWrite = word;
    if ((wordToWrite.includes('{') && wordToWrite.includes('}')) || textManaCost || state.saved.font) {
      let possibleCode = wordToWrite.toLowerCase().replace('{', '').replace('}', '');
      wordToWrite = null;
      if (possibleCode === 'line') {
        newLine = true;
        startingCurrentX = 0;
        newLineSpacing = textSize * 0.35;
      } else if (possibleCode === 'lns' || possibleCode === 'linenospace') {
        newLine = true;
      } else if (possibleCode === 'bar') {
        const barWidth = textWidth * 0.96, barHeight = scaleHeight(0.03);
        realTextAlign = textAlign;
        textAlign = 'left';
        const bx = canvasMargin + (textWidth - barWidth) / 2, by = canvasMargin;
        if (draw) lc.drawImage(state.manaSymbol('bar').image, bx, by, barWidth, barHeight);
        lineText += '{bar}';
        inkAt(bx, by, bx + barWidth, by + barHeight);
      } else if (possibleCode === 'i') {
        if (textFont === 'gilllsans' || textFont === 'neosans') {
          textFontExtension = 'italic';
        } else if (textFont === 'mplantin') {
          textFontExtension = 'i';
          textFontStyle = textFontStyle.replace('italic ', '');
        } else {
          textFontExtension = '';
          if (!textFontStyle.includes('italic')) textFontStyle += 'italic ';
        }
        setFont();
      } else if (possibleCode === '/i') {
        textFontExtension = '';
        textFontStyle = textFontStyle.replace('italic ', '');
        setFont();
      } else if (possibleCode === 'bold') {
        if (textFont === 'gillsans') textFontExtension = 'bold';
        else if (!textFontStyle.includes('bold')) textFontStyle += 'bold ';
        setFont();
      } else if (possibleCode === '/bold') {
        if (textFont === 'gillsans') textFontExtension = '';
        else textFontStyle = textFontStyle.replace('bold ', '');
        setFont();
      } else if (possibleCode === 'left') {
        textAlign = 'left';
      } else if (possibleCode === 'center') {
        textAlign = 'center';
      } else if (possibleCode === 'right') {
        textAlign = 'right';
      } else if (possibleCode === 'justify-left') {
        textJustify = 'left';
      } else if (possibleCode === 'justify-center') {
        textJustify = 'center';
      } else if (possibleCode === 'justify-right') {
        textJustify = 'right';
      } else if (possibleCode.includes('conditionalcolor')) {
        const codeParams = possibleCode.split(':');
        for (let eligibleFrame of (codeParams[1] || '').split(',')) {
          eligibleFrame = eligibleFrame.replace(/_/g, ' ');
          if (state.frameNames.some((n) => n.includes(eligibleFrame))) {
            textColor = codeParams[2];
            if (draw) lc.fillStyle = textColor;
          }
        }
      } else if (possibleCode.includes('fontcolor')) {
        textColor = possibleCode.replace('fontcolor', '');
        if (draw) lc.fillStyle = textColor;
      } else if (possibleCode.includes('fontsize')) {
        if (possibleCode.slice(-2) === 'pt') textSize = (parseInt(possibleCode.replace('fontsize', '').replace('pt', '')) * 600 / 72) || 0;
        else textSize += parseInt(possibleCode.replace('fontsize', '')) || 0;
        setFont();
      } else if (possibleCode.includes('font') || state.saved.font) {
        textFont = word.replace('{font', '').replace('}', '');
        if (state.saved.font) {
          textFont = state.saved.font;
          wordToWrite = word;
        }
        textFontExtension = '';
        textFontStyle = '';
        setFont();
        state.saved.font = null;
      } else if (possibleCode.includes('outlinecolor')) {
        if (draw) lc.strokeStyle = possibleCode.replace('outlinecolor', '');
      } else if (possibleCode.includes('outline')) {
        textOutlineWidth = parseInt(possibleCode.replace('outline', ''));
        if (draw) lc.lineWidth = textOutlineWidth;
      } else if (possibleCode.includes('upinline')) {
        lineY -= parseInt(possibleCode.replace('upinline', '')) || 0;
      } else if (possibleCode.substring(0, 2) === 'up' && possibleCode !== 'up') {
        currentY -= parseInt(possibleCode.replace('up', '')) || 0;
      } else if (possibleCode.includes('down')) {
        currentY += parseInt(possibleCode.replace('down', '')) || 0;
      } else if (possibleCode.includes('left')) {
        currentX -= parseInt(possibleCode.replace('left', '')) || 0;
      } else if (possibleCode.includes('right')) {
        currentX += parseInt(possibleCode.replace('right', '')) || 0;
      } else if (possibleCode.includes('shadow')) {
        if (draw) {
          if (possibleCode.includes('color')) lc.shadowColor = possibleCode.replace('shadowcolor', '');
          else if (possibleCode.includes('blur')) lc.shadowBlur = parseInt(possibleCode.replace('shadowblur', '')) || 0;
          else if (possibleCode.includes('shadowx')) lc.shadowOffsetX = parseInt(possibleCode.replace('shadowx', '')) || 0;
          else if (possibleCode.includes('shadowy')) lc.shadowOffsetY = parseInt(possibleCode.replace('shadowy', '')) || 0;
          else { lc.shadowOffsetX = parseInt(possibleCode.replace('shadow', '')) || 0; lc.shadowOffsetY = lc.shadowOffsetX; }
        }
      } else if (possibleCode === 'planechase') {
        const planechaseHeight = textSize * 1.8;
        const px = currentX + canvasMargin, py = canvasMargin;
        if (draw) lc.drawImage(state.manaSymbol('chaos').image, px, py, planechaseHeight * 1.2, planechaseHeight);
        lineText += '{chaos}';
        inkAt(px, py, px + planechaseHeight * 1.2, py + planechaseHeight);
        currentX += planechaseHeight * 1.3;
        startingCurrentX += planechaseHeight * 1.3;
      } else if (possibleCode === 'indent') {
        startingCurrentX += currentX;
        currentY -= 10;
      } else if (possibleCode === '/indent') {
        startingCurrentX = 0;
      } else if (possibleCode === 'savex') {
        state.saved.x = currentX;
      } else if (possibleCode === 'loadx') {
        if (state.saved.x > currentX) currentX = state.saved.x;
      } else if (possibleCode === 'savex2') {
        state.saved.x2 = currentX;
      } else if (possibleCode === 'loadx2') {
        if (state.saved.x2 > currentX) currentX = state.saved.x2;
      } else if (possibleCode.includes('ptshift')) {
        if (state.frameNames.some((n) => n.includes('power/toughness'))) {
          ptShift[0] = scaleWidth(parseFloat(possibleCode.replace('ptshift', '').split(',')[0]));
          ptShift[1] = scaleHeight(parseFloat(possibleCode.split(',')[1]));
        }
      } else if (possibleCode.includes('rollcolor')) {
        savedRollColor = possibleCode.replace('rollcolor', '') || 'black';
      } else if (possibleCode.includes('roll')) {
        state.betweenFrames = true;
        drawToPrePTCanvas = true;
        roll = true;
        savedRollYPosition = savedRollYPosition === null ? currentY : -1;
        state.saved.font = textFont;
        font = textFontStyle + textSize + 'px ' + 'belerenb' + textFontExtension;
        lc.font = font;
        wordToWrite = possibleCode.replace('roll', '');
      } else if (possibleCode.includes('permashift')) {
        permaShift = [parseFloat(possibleCode.replace('permashift', '').split(',')[0]), parseFloat(possibleCode.split(',')[1])];
      } else if (possibleCode.includes('arcradius')) {
        textArcRadius = parseInt(possibleCode.replace('arcradius', '')) || 0;
      } else if (possibleCode.includes('arcstart')) {
        textArcStart = parseFloat(possibleCode.replace('arcstart', '')) || 0;
      } else if (possibleCode.includes('rotate')) {
        textRotation = parseInt(possibleCode.replace('rotate', '')) % 360;
      } else if (possibleCode === 'manacolordefault') {
        manaSymbolColor = null;
      } else if (possibleCode.includes('manacolor')) {
        manaSymbolColor = possibleCode.replace('manacolor', '') || 'white';
      } else if (possibleCode.includes('fixtextalign')) {
        textAlign = realTextAlign;
      } else if (possibleCode.includes('kerning')) {
        lc.letterSpacing = possibleCode.replace('kerning', '') + 'px';
      } else if (state.manaSymbol(possibleCode.replaceAll('/', '')) || state.manaSymbol(possibleCode.replaceAll('/', '').split('').reverse().join(''))) {
        possibleCode = possibleCode.replaceAll('/', '');
        const manaSymbol = state.manaSymbol(possibleCode) || state.manaSymbol(possibleCode.split('').reverse().join(''));
        let color = manaSymbolColor;
        if (manaSymbol.matchColor && !color && textColor !== 'black') color = textColor;
        const manaSymbolSpacing = textSize * 0.04 + textManaSpacing;
        const manaSymbolWidth = manaSymbol.width * textSize * 0.78;
        const manaSymbolHeight = manaSymbol.height * textSize * 0.78;
        const manaSymbolX = currentX + canvasMargin + manaSymbolSpacing;
        const manaSymbolY = canvasMargin + textSize * 0.34 - manaSymbolHeight / 2;
        if (draw) {
          if (textArcRadius > 0) drawImageArc(lc, manaSymbol.image, manaSymbolX, manaSymbolY, manaSymbolWidth, manaSymbolHeight, textArcRadius, textArcStart, currentX);
          else if (color) fillImage(lc, manaSymbol.image, manaSymbolX, manaSymbolY, manaSymbolWidth, manaSymbolHeight, color);
          else lc.drawImage(manaSymbol.image, manaSymbolX, manaSymbolY, manaSymbolWidth, manaSymbolHeight);
        }
        lineText += `{${manaSymbol.name}}`;
        if (textArcRadius <= 0) inkAt(manaSymbolX, manaSymbolY, manaSymbolX + manaSymbolWidth, manaSymbolY + manaSymbolHeight);
        currentX += manaSymbolWidth + manaSymbolSpacing * 2;
      } else {
        wordToWrite = word;
      }
    }

    const original = wordToWrite;
    if (wordToWrite && font.endsWith('belerenb')) for (const [re, glyph] of BELEREN_ENDS) wordToWrite = wordToWrite.replace(re, glyph);

    // a word past the line's end goes to the next line (one-line text shrinks instead)
    const metrics = wordToWrite ? lc.measureText(wordToWrite) : null;
    if (wordToWrite && metrics.width + currentX >= textWidth && textArcRadius === 0) {
      if (textOneLine && startingTextSize > 1) return { fits: false, retry: startingTextSize - 1 };
      newLine = true;
    }
    if ((newLine && !textOneLine) || last) {
      let horizontalAdjust = 0;
      if (textAlign === 'center') horizontalAdjust = (textWidth - currentX) / 2;
      else if (textAlign === 'right') horizontalAdjust = textWidth - currentX;
      if (currentX > widestLineWidth) widestLineWidth = currentX;
      if (direct) lineContext.drawOn(target, direct.dx + horizontalAdjust, direct.dy + currentY);
      else if (draw) {
        paragraphContext.drawImage(lineCanvas, horizontalAdjust, currentY);
        lineContext.clearRect(0, 0, lineCanvas.width, lineCanvas.height);
      }
      lines.push({ text: lineText, ink: lineInk.map((b) => ({ x0: b.x0 + horizontalAdjust, x1: b.x1 + horizontalAdjust, y0: b.y0 + currentY, y1: b.y1 + currentY })) });
      lineText = ''; lineInk = [];
      lineY = 0;
      // the shaded rows of {roll} tables
      if (savedRollYPosition !== null && (newLineSpacing !== 0 || !(newLine && !textOneLine))) {
        if (savedRollYPosition !== -1) {
          if (draw && !direct) {
            paragraphContext.globalCompositeOperation = 'destination-over';
            paragraphContext.globalAlpha = 0.25;
            paragraphContext.fillStyle = savedRollColor;
            paragraphContext.fillRect(canvasMargin - textSize * 0.1, savedRollYPosition + canvasMargin - textSize * 0.28, paragraphCanvas.width - 2 * canvasMargin + textSize * 0.2, currentY - savedRollYPosition + textSize * 1.3);
            paragraphContext.globalCompositeOperation = 'source-over';
            paragraphContext.globalAlpha = 1;
          }
          savedRollYPosition = -1;
        } else savedRollYPosition = null;
      }
      currentX = startingCurrentX;
      currentY += textSize + newLineSpacing;
      newLineSpacing = (textObject.lineSpacing || 0) * textSize;
      newLine = false;
    }
    // write the word, unless it is a space at a line's start
    if (wordToWrite && (currentX !== startingCurrentX || wordToWrite !== ' ') && !textManaCost) {
      const x = currentX + canvasMargin, y = canvasMargin + textSize * FONT_HEIGHT_RATIO + lineY;
      if (textArcRadius > 0) {
        if (draw) fillTextArc(lc, wordToWrite, x, y, textArcRadius, textArcStart, currentX, textOutlineWidth);
      } else {
        if (draw) {
          if (textOutlineWidth >= 1) lc.strokeText(wordToWrite, x, y);
          lc.fillText(wordToWrite, x, y);
        }
        if (wordToWrite.trim()) inkAt(x - metrics.actualBoundingBoxLeft, y - metrics.actualBoundingBoxAscent, x + metrics.actualBoundingBoxRight, y + metrics.actualBoundingBoxDescent);
      }
      lineText += original;
      currentX += metrics.width;
    }
    if (currentY > textHeight && textBounded && !textOneLine && startingTextSize > 1 && textArcRadius === 0) return { fits: false, retry: startingTextSize - 1 };
    if (last) {
      const verticalAdjust = textObject.noVerticalCenter ? 0 : (textHeight - currentY + textSize * 0.15) / 2;
      let finalHorizontalAdjust = 0;
      const unit = (textWidth - widestLineWidth) / 2;
      if (textJustify === 'right' && textAlign !== 'right') finalHorizontalAdjust = textAlign === 'center' ? unit : 2 * unit;
      else if (textJustify === 'center' && textAlign !== 'center') finalHorizontalAdjust = textAlign === 'right' ? -unit : unit;
      const dx = textX - canvasMargin + ptShift[0] + permaShift[0] + finalHorizontalAdjust;
      const dy = textY - canvasMargin + verticalAdjust + ptShift[1] + permaShift[1];
      if (draw && !direct) {
        const to = drawToPrePTCanvas && prePT ? prePT : target;
        if (textRotation) {
          to.save();
          to.translate(textX + ptShift[0], textY + ptShift[1]);
          to.rotate(Math.PI * textRotation / 180);
          to.drawImage(paragraphCanvas, permaShift[0] - canvasMargin + finalHorizontalAdjust, verticalAdjust - canvasMargin + permaShift[1]);
          to.restore();
        } else to.drawImage(paragraphCanvas, dx, dy);
      }
      if (direct) lineContext.end();
      const ink = lines.flatMap((l) => l.ink.map((b) => ({ x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy })));
      return { fits: true, lines, ink, toPrePT: drawToPrePTCanvas, roll, rotation: textRotation, place: { dx, dy } };
    }
  }
  throw new Error('unreachable: the text has no last word');
}

/**
 * A stand-in line context that keeps what is drawn on the line (and the drawing state set for it), measuring with a
 * real context. drawOn(target, x, y) draws the line on the target, its origin at (x, y), and starts the next one; the
 * drawing state carries on from line to line, as on a line canvas.
 */
function lineRecorder(measure) {
  let ops = [];
  const values = new Map(), started = [];
  const ctx = new Proxy({}, {
    get(_, k) {
      if (k === 'measureText') return (t) => measure.measureText(t);
      if (k === 'drawOn') {
        return (target, x, y) => {
          if (!started.includes(target)) { started.push(target); target.save(); }
          target.translate(x, y);
          for (const [kind, key, v] of ops) { if (kind === 'set') target[key] = v; else target[key](...v); }
          target.translate(-x, -y);
          ops = [];
        };
      }
      if (k === 'end') return () => { for (const t of started.splice(0)) t.restore(); };
      if (values.has(k)) return values.get(k);
      return (...a) => { ops.push(['call', k, a]); };
    },
    set(_, k, v) {
      values.set(k, v);
      ops.push(['set', k, v]);
      if (k === 'font' || k === 'letterSpacing') measure[k] = v;
      return true;
    },
  });
  return ctx;
}

/** Card Conjurer's fillTextArc: letters along an arc. */
function fillTextArc(ctx, text, x, y, radius, startRotation, distance = 0, outlineWidth = 0) {
  ctx.save();
  ctx.translate(x - distance + scaleWidth(0.5), y + radius);
  ctx.rotate(startRotation + distance / radius);
  for (const letter of text) {
    if (outlineWidth >= 1) ctx.strokeText(letter, 0, -radius);
    ctx.fillText(letter, 0, -radius);
    ctx.rotate(ctx.measureText(letter).width / radius);
  }
  ctx.restore();
}

/** Card Conjurer's drawImageArc: a symbol on an arc. */
function drawImageArc(ctx, image, x, y, width, height, radius, startRotation, distance = 0) {
  ctx.save();
  ctx.translate(x - distance + scaleWidth(0.5), y + radius);
  ctx.rotate(startRotation + distance / radius);
  ctx.drawImage(image, 0, -radius, width, height);
  ctx.restore();
}

/** Card Conjurer's fillImage: a symbol filled with one color ({manacolor…}). */
function fillImage(ctx, image, x, y, width, height, color = 'white', margin = 10) {
  const canvas = createCanvas(Math.max(1, Math.ceil(width + margin * 2)), Math.max(1, Math.ceil(height + margin * 2)));
  const c = canvas.getContext('2d');
  c.drawImage(image, margin, margin, width, height);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = pinlineColors(color);
  c.fillRect(0, 0, width + margin * 2, height + margin * 2);
  ctx.drawImage(canvas, x - margin, y - margin, width + margin * 2, height + margin * 2);
}
