// Remembered values (GLOSSARY.md, docs/adr/0001-remembered-values-are-a-stored-list.md): the Set code, Language, Artist
// and Copyright lists the Studio suggests, kept in the settings (rememberedValues). Every card save records its values;
// an imported settings file adds its values after the current ones.
// A workspace whose lists were never filled gets them from its saved cards once (rememberedValuesFilled marks it done).
import { rememberCard, listsFromCards, mergeLists } from '../domain/remembered-values.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('remembered-values');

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

  /** All settings, the lists filled first if that was never done (a failed fill is logged; the settings still load). */
  async settingsWithLists() {
    try { await this.ensureFilled(); } catch (e) { log.warn('filling remembered values failed', { error: e.message }); }
    return this.settings.get();
  }

  /** A card was saved: its values go to the top of the lists. */
  async record(card) {
    await this.#updateLists((lists) => rememberCard(lists, card));
  }

  /** A settings file's lists were imported: its values not already remembered go after the current ones. */
  async merge(lists) {
    await this.#updateLists((current) => mergeLists(current, lists));
  }

  async #updateLists(change) {
    await this.ensureFilled();
    this.settings.update({ rememberedValues: change(this.settings.get().rememberedValues || {}) });
  }
}
