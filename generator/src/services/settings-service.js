// Studio preferences kept in the workspace (settings.json), so they survive app restarts. The desktop app runs the
// Studio on a new port at every start, and the browser keeps localStorage per port, so it can't hold them.
// Settings are a flat object of small JSON values; an update replaces the keys it names (null removes a key).
import fs from 'node:fs';
import { badRequest } from '../domain/errors.js';

const MAX_BYTES = 64 * 1024;

/**
 * Settings from an older version brought up to date: "setDefaultSymbols" (Set code → Set symbol id) is now
 * "assignedSymbols" (Assigned symbols). The old key is dropped; its value is kept when there is no new key.
 * → the same object when nothing changes.
 */
export function upgradeSettings(s) {
  if (!Object.hasOwn(s, 'setDefaultSymbols')) return s;
  const { setDefaultSymbols: old, ...rest } = s;
  const valid = old && typeof old === 'object' && !Array.isArray(old) && Object.keys(old).length;
  return rest.assignedSymbols === undefined && valid ? { ...rest, assignedSymbols: old } : rest;
}
const KEY = /^[A-Za-z][\w.-]{0,63}$/;

export class SettingsService {
  constructor({ file }) { this.file = file; }

  get() {
    let s;
    try { s = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return {}; } // missing or damaged: start over with defaults
    if (!s || typeof s !== 'object' || Array.isArray(s)) return {};
    const up = upgradeSettings(s); // an older version's settings (a restored backup too): upgraded once, and saved
    if (up !== s) this.write(up);
    return up;
  }

  update(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw badRequest('settings must be an object');
    const next = this.get();
    for (const [k, v] of Object.entries(patch)) {
      if (!KEY.test(k)) throw badRequest(`bad setting name "${k}"`);
      if (v === null) delete next[k]; else next[k] = v;
    }
    return this.write(next);
  }

  write(next) {
    const json = JSON.stringify(next, null, 2);
    if (json.length > MAX_BYTES) throw badRequest('settings too large');
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, this.file); // whole file or nothing, even if the app quits mid-write
    return next;
  }
}
