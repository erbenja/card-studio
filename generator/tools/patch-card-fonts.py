#!/usr/bin/env python3
"""Add the Czech and Turkish letters Card Conjurer's card fonts lack.

Card Conjurer's mplantin.ttf / mplantin-i.ttf (rules and flavor text) map ý ž č ř ě ť ď ň ů ğ ş İ and their capitals
to empty glyphs: the browser draws nothing for them instead of falling back to another font. Beleren (card name, type
line, small caps for the artist and P/T) and Gotham (collector line) don't have č ř ě ť ď ň ů ğ ş İ at all, so the
browser borrows them from a system font that looks different. This script builds each missing letter from glyphs the
font draws well: the base letter plus an accent taken from a letter that has it (the caron of š/Š, the acute of á/Á,
the ring of å/Å, the cedilla of ç/Ç, one dot of the diaeresis of Ö, the apostrophe-style caron of ť/ď from ’) or, where
no letter has it, the font's spacing accent (˘ for ğ/Ğ; ¸ when the cedilla of ç is drawn as one outline with the c).
A font without š or ˘ (Beleren small caps) gets its caron, and its breve, by turning the circumflex of â/Â upside
down; in small caps ť/ď take a caron on top, like the capitals, and ı is a copy of the small-caps i (which has no dot).
Each accent keeps the height, depth and centering it has on the reference letter, so the new letters match the font's
own accented letters. Glyph names in these fonts are unreliable (the glyph named "caron" is a capital letter), so
everything is found through the character map. Re-running is safe: letters that already have outlines are left alone.

Usage: python3 tools/patch-card-fonts.py <font.ttf> [...]     (needs fontTools: pip install fonttools)
Run by tools/compact-cardconjurer.js on the compact copy's fonts.
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.reverseContourPen import ReverseContourPen

# target: (base letter, accent kind, reference accented letter, reference base letter)
#   caron / acute / ring: the accent above the reference's base letter, same offset and height
#   apostrophe: ť ď, the ’ scaled down beside the stem
#   breve: ˘ placed like the circumflex of the reference (â/Â) over its base
#   dot: one dot of the reference's diaeresis (Ö), same height
#   cedilla: the part of the reference (ç/Ç) below its base letter, same depth
#   dotless: the base letter without the contours above its body (the dot of i)
LETTERS = {
    # Czech
    'č': ('c', 'caron', 'š', 's'), 'ď': ('d', 'apostrophe', None, None), 'ě': ('e', 'caron', 'š', 's'),
    'ň': ('n', 'caron', 'š', 's'), 'ř': ('r', 'caron', 'š', 's'), 'ť': ('t', 'apostrophe', None, None),
    'ů': ('u', 'ring', 'å', 'a'), 'ý': ('y', 'acute', 'á', 'a'), 'ž': ('z', 'caron', 'š', 's'),
    'Č': ('C', 'caron', 'Š', 'S'), 'Ď': ('D', 'caron', 'Š', 'S'), 'Ě': ('E', 'caron', 'Š', 'S'),
    'Ň': ('N', 'caron', 'Š', 'S'), 'Ř': ('R', 'caron', 'Š', 'S'), 'Ť': ('T', 'caron', 'Š', 'S'),
    'Ů': ('U', 'ring', 'Å', 'A'), 'Ý': ('Y', 'acute', 'Á', 'A'), 'Ž': ('Z', 'caron', 'Š', 'S'),
    # Turkish (ç ö ü â î û are in every font already)
    'ğ': ('g', 'breve', 'â', 'a'), 'Ğ': ('G', 'breve', 'Â', 'A'),
    'ş': ('s', 'cedilla', 'ç', 'c'), 'Ş': ('S', 'cedilla', 'Ç', 'C'),
    'İ': ('I', 'dot', 'Ö', 'O'), 'ı': ('i', 'dotless', None, None),
}


def contours(glyphset, name):
    """The glyph's outline as a list of contours, each a list of (operator, points) pen calls."""
    pen = DecomposingRecordingPen(glyphset)
    glyphset[name].draw(pen)
    out, cur = [], []
    for op, args in pen.value:
        cur.append((op, args))
        if op in ('closePath', 'endPath'):
            out.append(cur)
            cur = []
    return out


def bounds_of(glyphset, calls):
    pen = BoundsPen(glyphset)
    for op, args in calls:
        getattr(pen, op)(*args)
    return pen.bounds


def glyph_bounds(glyphset, name):
    pen = BoundsPen(glyphset)
    glyphset[name].draw(pen)
    return pen.bounds


def has_outline(glyphset, name):
    return glyph_bounds(glyphset, name) is not None


def patch(path):
    font = TTFont(path, recalcTimestamp=False)  # same input, same file
    cmap = font.getBestCmap()
    gs = font.getGlyphSet()
    order = font.getGlyphOrder()
    added = []

    upm = font['head'].unitsPerEm
    drawn = lambda c: ord(c) in cmap and has_outline(gs, cmap[ord(c)])

    def accent(ref, ref_base):
        """Contours of `ref` that sit above its base letter (the accent), and their offset from the base's center."""
        rb = glyph_bounds(gs, cmap[ord(ref_base)])
        parts = [c for c in contours(gs, cmap[ord(ref)]) if bounds_of(gs, c)[1] > rb[3] - 5 * upm / 1000]
        return parts, (rb[0] + rb[2]) / 2, rb[3]

    # small caps (lowercase d as tall as t): ť ď get a caron on top like the capitals, not the apostrophe
    small_caps = abs(glyph_bounds(gs, cmap[ord('d')])[3] - glyph_bounds(gs, cmap[ord('t')])[3]) < 10 * upm / 1000
    ascender = glyph_bounds(gs, cmap[ord('d')])[3]

    def bounds_all(parts):
        bs = [bounds_of(gs, c) for c in parts]
        return min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs)

    def draw(pen, parts, transform=(1, 0, 0, 1, 0, 0), reverse=False):
        tp = TransformPen(pen, transform)
        if reverse:  # a mirrored outline: reversed keeps the winding
            tp = ReverseContourPen(tp)
        for c in parts:
            for op, args in c:
                getattr(tp, op)(*args)

    for ch, (base, kind, ref, ref_base) in LETTERS.items():
        if drawn(ch):
            continue  # the font draws it already
        if kind == 'apostrophe' and small_caps:
            kind, ref, ref_base = 'caron', 'š', 's'
        flip = False
        if kind == 'caron' and not drawn(ref):  # no š: the circumflex of â, upside down
            ref, ref_base, flip = ('Â', 'A', True) if ref == 'Š' else ('â', 'a', True)
        if kind == 'breve' and not drawn('˘'):  # no breve: the circumflex upside down, like the caron above
            kind, flip = 'caron', True
        bname = cmap[ord(base)]
        bb = glyph_bounds(gs, bname)
        base_parts = contours(gs, bname)
        if kind == 'dotless':  # drop what sits above the letter's lowest contour (the dot); small-caps i has none
            body_top = min(bounds_of(gs, c)[3] for c in base_parts)
            base_parts = [c for c in base_parts if bounds_of(gs, c)[1] < body_top]
        pen = TTGlyphPen(gs)
        draw(pen, base_parts)
        if kind == 'apostrophe':
            # ť ď: a small apostrophe right of the stem, its top at the stem's top (the apostrophe ’ scaled down)
            a = cmap[0x2019]
            ab = glyph_bounds(gs, a)
            s, u = 0.8, upm / 1000
            dx = (bb[2] - (8 if base == 'd' else 30) * u) - ab[0] * s
            dy = max(bb[3], ascender) - ab[3] * s  # top at the ascender (the top of d)
            draw(pen, contours(gs, a), (s, 0, 0, s, dx, dy))
        elif kind == 'cedilla':
            rb = glyph_bounds(gs, cmap[ord(ref_base)])
            ref_bottom = glyph_bounds(gs, cmap[ord(ref)])[1]
            below = [c for c in contours(gs, cmap[ord(ref)]) if bounds_of(gs, c)[3] < rb[1] + 5 * upm / 1000]
            # the cedilla of ç as its own contours, or (drawn as one outline with the c) the spacing cedilla ¸
            parts = below or contours(gs, cmap[0xB8])
            pb = bounds_all(parts)
            shift = (pb[0] + pb[2]) / 2 - (rb[0] + rb[2]) / 2 if below else 0
            dx = (bb[0] + bb[2]) / 2 + shift - (pb[0] + pb[2]) / 2
            dy = bb[1] + (ref_bottom - rb[1]) - pb[1]  # as deep below the letter as on ç
            draw(pen, parts, (1, 0, 0, 1, dx, dy))
        elif kind != 'dotless':
            parts, ref_cx, ref_top = accent(ref, ref_base)
            if not parts:
                raise SystemExit(f'{path}: no accent found on {ref}')
            ab = bounds_all(parts)
            shift = (ab[0] + ab[2]) / 2 - ref_cx  # the accent's offset from the letter's center (italics lean it)
            if kind == 'dot':  # one dot of the diaeresis, centered where the pair is
                parts = [min(parts, key=lambda c: bounds_of(gs, c)[0])]
            elif kind == 'breve':  # the spacing breve, sitting where the circumflex of the reference sits
                parts = contours(gs, cmap[0x2D8])
            pb = bounds_all(parts)
            dx = (bb[0] + bb[2]) / 2 + shift - (pb[0] + pb[2]) / 2
            dy = bb[3] - ref_top + ab[1] - pb[1]  # the accent's bottom the same distance above the letter
            if flip:  # mirror the circumflex top to bottom within its own height: a caron
                draw(pen, parts, (1, 0, 0, -1, dx, pb[1] + pb[3] + dy), reverse=True)
            else:
                draw(pen, parts, (1, 0, 0, 1, dx, dy))
        name = f'uni{ord(ch):04X}'
        while name in order:
            name += '.cz'
        font['glyf'][name] = pen.glyph()  # also adds the name to the glyph order
        if name not in order:
            order.append(name)
        font['hmtx'][name] = (font['hmtx'][bname][0], 0)  # lsb recalculated on save
        for table in font['cmap'].tables:
            if table.isUnicode():
                table.cmap[ord(ch)] = name
        added.append(ch)

    if added:
        font.setGlyphOrder(list(dict.fromkeys(order)))
        for tag in ('hdmx', 'LTSH', 'VDMX'):  # per-glyph caches that would be stale
            if tag in font:
                del font[tag]
        font.save(path)
    print(f'{path}: added {"".join(added) or "nothing (already patched)"}')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    for p in sys.argv[1:]:
        patch(p)
