// Remembered values (GLOSSARY.md, docs/adr/0001-remembered-values-are-a-stored-list.md): the Set code, Language, Artist
// and Copyright lists the Studio suggests, kept in the settings (rememberedValues). Every card save records its values.
// A workspace whose lists were never filled gets them from its saved cards once (rememberedValuesFilled marks it done).
import { rememberCard, listsFromCards } from '../domain/remembered-values.js';

export class RememberedValuesService {
  /** @param {{settings: import('./settings-service.js').SettingsService, cards}} deps  cards: the card repository */
  constructor({ settings, cards }) { Object.assign(this, { settings, cards }); this.filling = null; }

  /** Fill the lists from the saved cards if that was never done. */
  async ensureFilled() {
    if (this.settings.get().rememberedValuesFilled) return;
    this.filling ??= (async () => {
      const records = await this.cards.list();
      if (!this.settings.get().rememberedValuesFilled) this.settings.update({ rememberedValues: listsFromCards(records), rememberedValuesFilled: true });
    })().finally(() => { this.filling = null; });
    await this.filling;
  }

  /** A card was saved: its values go to the top of the lists. */
  async record(card) {
    await this.ensureFilled();
    this.settings.update({ rememberedValues: rememberCard(this.settings.get().rememberedValues || {}, card) });
  }
}
