# Card Studio

Card Studio makes custom Magic: The Gathering cards. You edit a card, render it in a real frame, keep it in the Card library, and print or export it.

## Language

### Cards and sets

**Set**:
A group of cards that share the same **Set code**. A card belongs to a set only through its set code.
_Avoid_: Expansion, collection

**Set code**:
The short code (e.g. "ABC") in a card's collector line that says which **Set** the card belongs to.
_Avoid_: Set name, set ID

**Theme**:
A named group of **Set symbols**, built in (e.g. Zesty, Studio) or uploaded. It is artwork only and does not decide which **Set** a card belongs to.
_Avoid_: Symbol set, set (when you mean the group of symbols)

**Set symbol**:
One symbol in a **Theme** (e.g. "Lemon royalty: pals"), with a variant for each rarity. A card shows the variant of its own rarity.
_Avoid_: Symbol design, symbol set, preset, symbol (alone: that also means a mana symbol)

**Default symbol**:
The **Set symbol** (or, if none is chosen, the built-in star) shown by every card whose **Own symbol** is "Use default" and whose **Set** has no **Assigned symbol**.

**Own symbol**:
The symbol one card chose for itself: a **Set symbol**, an uploaded image, or "Use default" (the **Default symbol**). It applies to that card only, and the card shows it only while its **Set** has no **Assigned symbol**.
_Avoid_: Set symbol (for the card's choice), card symbol

**Assigned symbol**:
The **Set symbol** assigned to a **Set**. Every card of the Set, **Tokens** included, shows it, whatever **Own symbol** the card has, until the assignment is removed. A card keeps its Own symbol meanwhile and shows it again once its Set has no assigned symbol (the assignment is removed, or the card moves to another Set). The Own symbol can't be changed on the card meanwhile; the Assigned symbol is changed or removed only on the Set.
The Studio shows it, in its rare variant, next to the Set's code wherever Sets are listed. A Set with no Assigned symbol shows no symbol there.
_Avoid_: Set default symbol, set's symbol, Set's shown symbol

**Token**:
A card made from a token frame. Tokens have no mana cost and do not count toward a **Set**'s card count.

**Text tag**:
A code in curly braces in a card's text, such as `{i}` or `{flavor}`, that changes how the text is drawn or adds a symbol.
_Avoid_: Markup, code, tag (alone)

**Remembered values**:
The values of a collector-line field (**Set code**, Language, Artist, Copyright) that the Studio offers as suggestions: the 50 most recently used, newest first. A value is remembered when a card that has it is saved or imported, and stays remembered after no card has it any more, until 50 newer values push it out. Set code and Language are always upper case.
_Avoid_: History, presets, options

### Card library

**Card library**:
All saved cards, viewed as a Grid, a Table or an **Overview**.

**Shown cards**:
The cards the **Card library** is currently showing: the selected cards when there is a selection, otherwise every card that matches the filter text and the chosen **Set**.
_Avoid_: Visible cards, current cards

**Overview**:
The **Card library** view that summarizes the **Shown cards** with statistics: card count, **Card color**, **Mana curve**, card type and rarity, and a per-**Set** count when the cards come from several Sets.
_Avoid_: Stats, dashboard, report

**Overview panel**:
One box of the **Overview**, holding one statistic: **Card color**, **Mana curve**, card type, rarity or the per-**Set** count.
_Avoid_: Subwindow, widget, card (a card is an MTG card)

### Card statistics

**Card color**:
The color group a non-**Token** card falls into, worked out from the colored symbols in its mana cost: one of W, U, B, R, G, Multicolor (two or more colors) or Colorless (no colored symbols, lands included).
_Avoid_: Color identity (in MTG that also counts the rules text)

**Pip count**:
How many symbols of each color (W U B R G) appear in the mana costs of the counted cards. A hybrid symbol counts once for each of its colors.

**Mana value**:
The total value of a card's mana cost under MTG rules: X counts as 0, {2/W} as 2, and other hybrid and Phyrexian symbols as 1.
_Avoid_: CMC, converted mana cost

**Mana curve**:
How many of the counted cards have each **Mana value**, grouped as 0–6 and 7+. Lands with no cost and **Tokens** are left out.
