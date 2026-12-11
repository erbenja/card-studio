---
name: mtg-card-layout
description: Rules for how Card Studio lays out Magic: The Gathering cards — card name vs mana cost, type line vs set symbol, rules/flavor text box (insets, italics, text size, holo stamp, P/T box), collector line, set symbols and rarity variants, art window and placement, type line structure, and MTG text templating. Use this skill whenever changing the card renderer (src/renderers/, the layout rules in src/domain/card-layout.js), the editor's card fields, card data (src/domain/card.js, templates.js), set symbols, or when a card renders wrong (clipped or overlapping text, wrong frame, failed render, art in the wrong place), and when writing or checking card text for a set — even if the request only says "the text looks off" or "add a field to the card".
---

# MTG card layout in Card Studio

Card Studio renders cards with Card Conjurer (CC) in a headless page, at 2010×2814 px. CC knows frames and text
drawing; it does **not** know most of the rules printed cards follow, so the renderer adds them. This skill lists those
rules, where each lives, and how to check a change. Values are fractions of the card (x of 2010, y of 2814) unless
marked px.

The guiding principle, from printed cards: **fixed elements never move or shrink; text gives way.** The mana cost,
set symbol, P/T box and holo stamp keep their place and size; the name, type line and rules text get the space that
is left and shrink to fit it. When adding a new element or field, decide which side of that line it is on.

## Where things live

| What | File |
|---|---|
| Frame templates (`regular`, `borderless`, `token`): CC pack, art window `artBounds`, P/T box `ptBox`, `TOKEN_FRAMES` | `generator/src/domain/templates.js` |
| Card record fields, defaults, `toRenderText`, `applyPatch` (bulk edit / table / CSV) | `generator/src/domain/card.js` |
| The real-card layout rules, shared by every renderer: rules text inset/italics/spacing, name vs mana cost, type line vs set symbol, P/T avoidance, holo stamp, footer lines, full-art token box, frame picking | `generator/src/domain/card-layout.js` |
| Applying them in Card Conjurer: text geometry, fitting, layout facts | `generator/src/renderers/cardconjurer/index.js` (inside `page.evaluate`, after `autoFrame()`) |
| Applying them in the built-in renderer: text geometry, fitting, layout facts; Card Conjurer's page code it ports (art fit, set symbol fit, text engine, frame versions' boxes) | `generator/src/renderers/skia/draw-card.js`, `text-engine.js`, `frame-versions.js` |
| Render notes shown to the user (art, name squeeze) | `generator/src/services/render-service.js` |
| Art placement math (fit, match, zoom/offset, inverse) | `generator/src/engines/art-window.js`, `art-placement-service.js` |
| Ready-made set symbols | `generator/set-symbols/<set>/<design>-<rarity>.svg`, `set-symbol-service.js`, generators in `generator/tools/make-*-symbols.js` |

CC replaces `card.text` objects whenever frames load, so **text geometry must be set after `autoFrame()` and frame
loading** — that's why the fitting code sits just before `drawFrames()/drawText()`. Store a box's original size in
`fullWidth`/`fullY`/`fullHeight` (`??=`) before changing it, because the page is reused between renders.

## Title line: name and mana cost

- The mana cost is right-aligned at full size and never moves. Its width is computed exactly like CC lays it out:
  per symbol `sym.width × size × 0.78 + 2 × (size × 0.04 + manaSpacing)` (symbols from `getManaSymbol`, codes
  lowercased, `/` removed, reversed code tried too — so hybrid `{G/U}`, Phyrexian `{B/P}`, `{13}`, `{X}` all measure).
- The name box ends at the cost's left edge minus `TITLE_GAP` (0.012 ≈ a third of a symbol); CC's `oneLine` then
  shrinks the name to fit. No cost → full title bar. Minimum width 0.15.
- If the name is shrunk below `NAME_FIT_WARN` (0.75), the render adds the note "The name is shrunk to N% …" (editor
  notes; batch uploads copy it into the card's warnings). Printed cards condense letters horizontally before
  shrinking; that step isn't implemented (CC has no horizontal text scale).

## Type line

- Structure: `Supertypes CardTypes — Subtypes`, em dash with spaces. Order: supertypes `Legendary Basic Snow World`,
  then types `Kindred Artifact Enchantment Land Creature Battle Planeswalker Instant Sorcery` (that order is how
  printed cards read: "Legendary Artifact Creature"). Custom types/subtypes are allowed (kept in
  `workspace/settings.json`); the card stores the line as plain text.
- The type line ends 0.012 before the set symbol (`card.setSymbolX`) when the collector info is on, and shrinks to fit.
- **"Snow" anywhere in the type line** makes CC switch to snow frame textures, which are not in the bundled compact
  Card Conjurer → the render hung ~15 s and failed. Frames are therefore picked with "snow" removed from the type line,
  then the real text is restored. Keep that if you touch frame selection; the same applies to any CC style keyed on
  type-line words whose images aren't bundled — check `cardconjurer-compact`.
- **Nyx** ("Enchantment Creature" / "Enchantment Artifact" → starry Theros frame): `img/frames/m15/nyx` is bundled
  (compact DIRS). CC asks for `m15FrameLNyx.png` on hybrid enchantment creatures, which doesn't exist even in full CC;
  the renderer swaps any Nyx frame that fails to load for the same frame from `m15/regular`.

## Rules text box

- Text = oracle (one ability per line) + `{flavor}` + flavor (`rulesText` in card.js). Printed-card styling from
  `realCardRules`: reminder text `(…)` and ability words (`Landfall — `) in italics (exempt list for words like
  Cycling, saga chapters), paragraph gaps tightened by `paraUp` px, the flavor bar moved up by `flavorUp` px, flavor
  in italics. Text that already has `{i}` tags is left alone.
- **Czech and Turkish letters**: CC's MPlantin (`fonts/mplantin.ttf`, `mplantin-i.ttf`, rules and flavor) maps
  ý ž č ř ě ť ď ň ů ğ ş İ and capitals to *empty* glyphs, so the browser drew blanks (no fallback). `generator/tools/patch-card-fonts.py`
  (Python + fontTools) adds them from the font's own accents; `tools/compact-cardconjurer.js` runs it. It also patches
  Beleren (`beleren-b`, `beleren-bsc`: name, type line, artist, P/T) and Gotham (`gotham-medium`: collector line), which
  lacked č ř ě ť ď ň ů ğ ş İ entirely (Beleren small caps also ı) (the browser borrowed them from a system font). Tests: rules-ink check in
  `api-smoke.test.js` (blank glyphs) and the character-map check in `domain.test.js` (missing letters).
- Box = CC's rules box inset by `RULES_INSET` (top 0.009, bottom 0.008); base size 0.0364, `lineSpacing` −0.024.
- **Text size**: `card.rulesScale` (0.6–1.4, default 1) multiplies the size. It's a maximum: CC still shrinks text
  that doesn't fit, so nothing is ever cut off.
- **Holo stamp** (rarity R or M, unless `holoStamp` is 'none'): the box ends at `stamp` (0.9055) so text stays above the stamp tab.
- **P/T box** (cards with P/T): the P/T box covers the box's bottom-right corner (`tpl.ptBox`). The rules are first
  drawn on a scratch canvas with CC's `writeText`; if any ink falls in the zone from `ptBox + (0.008, 0.006)` to the
  box's bottom-right, the box ends at `ptBox.y + 0.004` and CC shrinks the text. Text that clears the corner keeps
  the full box (renders stay byte-identical). Reported as `ptAvoided` in `X-Render-Layout`.

## Tokens

- Template `token` = CC's `TokenRegularM15` pack (art window 0.0767/0.1248/0.8476/0.5143, centered gold name banner,
  type line at y 0.65, rules box 0.7143–0.919). CC has **no autoFrame** for tokens: the renderer adds the frames
  itself — the token frame of the color (`img/frames/token/m15/regular/<w|u|b|r|g|m|a|l>.png`) and, with P/T, the M15
  P/T box. CC draws `card.frames[0]` on top, so the P/T box and holo stamps go **before** the token frame in that list
  (pushing them after hides them under the frame). Nyx token frames are not bundled.
- Color: `card.tokenColor` (W U B R G, M multicolored, A colorless/artifact, L land; '' = auto from colored mana,
  then type line). Type lines start with "Token" ("Token Legendary Creature — Zesty Human Scout"); the editor adds or
  removes it when switching to/from the token frame.
- Token cards from rules text: `src/domain/token.js` `tokensInText` (`POST /api/tokens/parse`) reads
  "create [Name, ]a [legendary] P/T colors [legendary] Subtypes types token[s] [named N] [with …]" and
  "… and a Treasure token"; name = subtypes unless named; keywords on one line ("Lifelink, haste"), quoted abilities
  on their own lines; predefined tokens (Treasure, Food, Clue, Blood, Gold, Map, Powerstone) get their standard text.

## Collector line (footer)

- On when `card.footerOn !== false`. Fields `rarity number set language artist year note copyright`; empty fields
  use defaults (`footerDefaults`: year = current, language EN, rarity C). Editing any collector field via patch turns
  the footer on.
- Line 1 (y 0.9377): `rarity number   note`; line 2 (y 0.9548): `set • language  ✒artist`; right side: `© year`
  (or copyright). CC's own trademark / website lines are removed.
- Rare/mythic get the holo stamp (tab colored from the frame's pinline + foil oval: `card.holoStamp` 'blank' → CC's
  `gray.png` outline, 'design' → `stamp.png` pattern, 'none' → no tab and no oval, like other rarities; the frame keeps the name "Gray Holo Stamp", which CC filters on). Two-color cards (gold or hybrid,
  whose pinline is split) get a split tab: left color, right color masked with CC's `maskRightHalf.png`, like the pinline;
  three or more colors use the gold tab.

## Set symbol

- One of: ready-made design `setSymbolPreset: 'set/design'` (drawn in the variant of the card's rarity:
  C common, U uncommon, R rare, M mythic, S special; a design without a special file uses mythic), uploaded image `setSymbolId` (used as is), or neither → the
  default four-point star colored by rarity. Setting one clears the other (`applyPatch`).
- Printed-symbol style for new designs: rarity gradient fill, black outline (4.5), thin white outer edge (11) so it
  reads on dark frames; on the black common variant inner details are light grey. Avoid details smaller than ~1/12 of
  the symbol: at card size the symbol is ~90 px tall, so thin lines and small leaves vanish or read as something else
  (big upright leaves read as bunny ears, three wedges as a radiation sign). Check every design on a real card render.

## Art

- Art window = `artBounds`. **Fit** = cover the window, centered (= CC's autofit). **Match** (cards opened from a
  card image) = where the art sits on the original (`placeArt`, cached), edges the art doesn't reach filled from the
  original. User adjustment on top of either: zoom around the window center (`artScale`, 0.1–10) then offset in card
  px (`artOffsetX/Y`).
- Unlinking a card from its original converts the matched placement to the same zoom/offset on a plain fit
  (`adjustmentFor`, the inverse of `adjustPlacement`) and bakes source-filled edges into a new art image, so the
  card looks identical.

## Writing card text (templating)

When writing or checking card text for a set, follow current Oracle templating so cards read like real ones:
- One ability per line; keywords first, comma-separated on one line, lowercase after the first ("Flying, vigilance").
- Self-reference: "this creature" / "this artifact" (current templating), or the card's name for legendary characters.
- Triggers: "When … enters", "Whenever …", "At the beginning of …"; costs before the colon `{T}: Add {G}.`; mana and
  tap symbols in braces (`{W} {U} {B} {R} {G} {C} {X} {T} {Q}`, hybrid `{G/U}`, Phyrexian `{B/P}`, generic `{2}`).
- Numbers: words for counts ("draw two cards"), digits for P/T and counters ("+1/+1"). Reminder text in parentheses.
- Flavor: in quotes when it's speech, with "— Speaker" attribution.

## Checking a change

Never test against the real `workspace/` — copy it (`cp -R workspace /tmp/ws`) and start the Studio on the copy
(`node server/main.js --port 4391 --workspace /tmp/ws`, Node ≥ 22.13). Then:

1. **Look at it**: `scripts/render-crops.mjs` renders a list of cards and stacks one region (title, type, rules,
   ptbox, footer, art, full) into a strip. Include worst cases: long name + six-symbol cost, `{13}`, hybrid costs,
   long last rules line on a creature, rare (stamp) and borderless variants, empty cost/P/T.
2. **Prove nothing else moved**: render the same cases before and after with `--save-dir` and `cmp` the PNGs; cards
   the change shouldn't touch must be byte-identical (temporarily disable the new code for the "before" run).
3. **Lock it in**: add an assertion to `generator/test/api-smoke.test.js` (it renders real cards; read
   `X-Render-Notes` / `X-Render-Layout`) and run `npm test`.

Card Conjurer source for anything not covered here: `cardconjurer-compact/js/creator-23.js` (`writeText`,
`autoFrame`, `autoM15Frame`, `bottomInfoEdited`) and the frame packs in `cardconjurer-compact/js/frames/`.
