# Remembered values are a stored list, not read from saved cards

The suggestions for Set code, Language, Artist and Copyright (**Remembered values**) are kept as their own list in the workspace settings. They are not worked out from the cards in the Card library. A Set can have no cards for a while, for example when every card has been deleted before new ones are made, and its Set code must still be offered. A value is remembered when a card is saved or imported (CSV, card image, settings file). The list was filled once from the cards saved before it existed. Each field keeps only its 10 most recent values: a value used again moves to the top, so only values that are no longer used drop off. The limit also keeps the settings file small.

## Considered Options

- **Read from saved cards** (no stored list): a value would disappear when its last card did. That's the case this decision exists for.
- **Both, like subtypes** (saved cards plus a stored list): this would put back every value the stored list has dropped. It is turned down so that a planned way to remove remembered values can work without the cards adding them back.
