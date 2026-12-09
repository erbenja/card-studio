// Re-rendering saved cards whose image is out of date: each card keeps the app version that rendered its image and the
// symbol the image shows. Cards made with an older version, or whose image shows another symbol than the card shows
// now (an Assigned symbol or the Default symbol changed, a Theme was deleted), can be rendered again, in the
// background, one at a time, through a
// queue (background renders wait while the user renders, see RenderService; cards someone waits for go first). Started on
// request (the user confirms, or the automatic setting is on: the UI decides), after a symbol change or a save without
// rendering, and at start for cards saved without rendering that the last run didn't get to.
import fs from 'node:fs';
import { compareVersions } from '../util/version.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('rerender');
const MAX_CHANGES = 12; // lines of "what changed" shown at most
const PAUSE_MS = 200;   // between two cards, so the machine breathes even when nobody renders
const isOld = (old) => old.version || old.unrendered || old.symbol;

export class RerenderService {
  /** @param {{cards: import('./card-service.js').CardService, version: string, changesFile: string}} deps */
  constructor({ cards, version, changesFile }) {
    Object.assign(this, { cards, version, changesFile });
    this.queue = [];           // card ids waiting, in the order they will be rendered
    this.urgent = new Set();   // ids someone is waiting for (print, download): at the front, rendered without waiting
    this.current = null;       // id being rendered now
    this.recheck = new Set();  // ids asked for while being rendered: queued again afterwards if still out of date
    this.run = null;           // {id, total, done, failed, stopped, running}: since the queue last started from empty
    this.worker = null;
  }

  /** Cards whose image is out of date, most recently edited first: [{...record, old: {version, unrendered, symbol}}]. */
  async outdated() {
    return (await this.cards.listOutdated()).filter((r) => isOld(r.old));
  }

  /** What changed in rendering after `since` up to this version: [{version, changes: [text]}], newest first. */
  changesSince(since) {
    let all = {};
    try { all = JSON.parse(fs.readFileSync(this.changesFile, 'utf8')); } catch (e) { log.warn('render changes unreadable', { error: e.message }); }
    const out = [];
    let left = MAX_CHANGES;
    const versions = Object.keys(all).filter((v) => /^\d/.test(v)).sort((a, b) => compareVersions(b, a));
    for (const v of versions) {
      if (compareVersions(v, since) <= 0 || compareVersions(v, this.version) > 0 || !Array.isArray(all[v]) || !all[v].length || left <= 0) continue;
      out.push({ version: v, changes: all[v].slice(0, left) });
      left -= all[v].length;
    }
    return out;
  }

  /**
   * {version, outdated, reasons, since, changes, job, pending}: reasons = {version: cards made with another version,
   * unrendered: cards saved without rendering (a patch), symbol: cards whose image shows another symbol} (a card can
   * count for two); since = oldest version among the cards made with another version (null: unknown);
   * job = the queue's progress; pending = how many of `ids` are still queued or being rendered; waiting = the ids of
   * every card queued or being rendered (the Library shows them as "Re-rendering…").
   */
  async status(ids = null) {
    const all = await this.outdated(), old = all.filter((r) => r.old.version);
    const since = old.reduce((min, r) => (min === undefined || compareVersions(r.renderVersion, min) < 0 ? r.renderVersion : min), undefined) ?? null;
    const r = this.run;
    const job = r && { id: r.id, total: r.total, done: r.done, failed: r.failed, running: r.running, stopped: r.stopped, queued: this.queue.length, urgent: this.urgent.size };
    const waiting = new Set(this.queue); if (this.current) waiting.add(this.current);
    const pending = Array.isArray(ids) ? ids.filter((id) => waiting.has(id)).length : undefined;
    const reasons = { version: old.length, symbol: all.filter((r) => r.old.symbol).length, unrendered: all.filter((r) => r.old.unrendered).length };
    return { version: this.version, outdated: all.length, reasons, since, changes: old.length ? this.changesSince(since) : [], job, pending, waiting: [...waiting] };
  }

  /**
   * Queue outdated cards for re-rendering: all of them, or those of `only` (ids). urgent: someone waits for these
   * (print, download), so they go to the front of the queue, even when it is already running, and render without
   * waiting for a quiet moment. reason 'symbol': only cards whose image shows an old symbol (after an Assigned symbol
   * or the Default symbol changed; cards only made with another version wait for the user). reason 'unrendered': only
   * cards saved without rendering (at start: the last run quit before its job got to them). Cards already queued are
   * not added twice.
   */
  async start(only = null, { urgent = false, reason = null } = {}) {
    const wanted = (old) => (reason === 'symbol' ? old.symbol : reason === 'unrendered' ? old.unrendered : isOld(old));
    // the given cards in the order given (e.g. print order; looked up one by one, so a batch edit queuing its cards
    // one at a time doesn't read the whole library each time), else every old card, most recently edited first
    let old;
    if (Array.isArray(only)) {
      old = [];
      for (const id of new Set(only)) { const o = await this.cards.outdatedOf(id); if (o && wanted(o)) old.push(id); }
    } else old = (await this.outdated()).filter((r) => wanted(r.old)).map((r) => r.id);
    // the card being rendered: looked at again once it's done (saved meanwhile, it may still be out of date)
    if (this.current && old.includes(this.current)) this.recheck.add(this.current);
    const ids = old.filter((id) => id !== this.current);
    if (!ids.length && !this.run?.running) return this.status(only); // nothing to do: the last run stays as it ended
    if (!this.run?.running) this.run = { id: (this.run?.id || 0) + 1, total: 0, done: 0, failed: 0, stopped: false, running: true };
    const queued = new Set(this.queue);
    this.run.total += ids.filter((id) => !queued.has(id)).length;
    if (urgent) {
      const front = new Set(ids);
      this.queue = [...ids, ...this.queue.filter((id) => !front.has(id))];
      for (const id of ids) this.urgent.add(id);
    } else this.queue.push(...ids.filter((id) => !queued.has(id)));
    if (!this.queue.length && !this.current) this.run.running = false;
    else this.worker ??= this.work();
    return this.status(only);
  }

  /**
   * At start: queue the cards saved without rendering whose re-render the last run didn't get to (the queue lives in
   * memory). The user asked for those changes, so they're re-rendered without asking; cards only made with another
   * version wait for the user.
   */
  resumeUnrendered() { return this.start(null, { reason: 'unrendered' }); }

  /** Empty the queue; the card being rendered finishes. */
  stop() {
    if (this.run?.running) { this.run.stopped = true; this.queue = []; this.urgent.clear(); this.recheck.clear(); }
    return { ok: true };
  }

  async work() {
    const t0 = performance.now();
    log.info('re-rendering cards', { cards: this.queue.length, version: this.version });
    while (this.queue.length) {
      const id = this.current = this.queue.shift();
      const urgent = this.urgent.delete(id);
      // a background card stops waiting for quiet as soon as someone waits for cards: they go next
      try { await this.cards.rerender(id, { background: !urgent, until: () => this.urgent.size > 0 }); }
      catch (e) { this.run.failed++; log.warn('re-render failed', { id, error: e.message }); }
      this.run.done++;
      this.current = null;
      if (this.recheck.delete(id)) {
        const o = await this.cards.outdatedOf(id).catch(() => null);
        if (o && isOld(o) && !this.queue.includes(id)) { this.queue.push(id); this.run.total++; }
      }
      if (!urgent && !this.urgent.size) await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
    this.run.running = false;
    this.worker = null;
    log.info(this.run.stopped ? 're-render stopped' : 're-render done', { done: this.run.done, failed: this.run.failed, s: Math.round((performance.now() - t0) / 1000) });
  }
}
