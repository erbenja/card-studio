// The Studio's log files and a diagnostics summary, downloadable as one ZIP for analyzing problems.
// Also takes errors reported by the web UI (page errors, failed requests), which happen where the user sees them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { zip } from '../util/zip.js';
import { createLogger } from '../util/logger.js';

const ui = createLogger('ui');
const pkg = createRequire(import.meta.url)('../../package.json');
const clip = (v, n) => (v == null ? undefined : String(v).slice(0, n));

export class LogService {
  /** @param {{dir, info: () => object}} deps  info: extra diagnostics (OCR, renderers, counts…) */
  constructor({ dir, info }) { Object.assign(this, { dir, info }); }

  /** An error from the web UI: {level: 'warn'|'error', message, stack?, url?}. */
  client(e = {}) {
    const level = e.level === 'warn' ? 'warn' : 'error';
    ui[level](clip(e.message, 2000) || 'unknown error', { stack: clip(e.stack, 4000), page: clip(e.url, 300), version: clip(e.version, 40) });
    return { ok: true };
  }

  /** ZIP of every log file plus diagnostics.json: {name, data}. */
  async zip() {
    const logs = fs.existsSync(this.dir) ? fs.readdirSync(this.dir).filter((f) => f.endsWith('.log')).sort() : [];
    const diagnostics = {
      created: new Date().toISOString(), app: { name: pkg.productName || pkg.name, version: pkg.version },
      runtime: { node: process.versions.node, electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, arch: process.arch,
        os: `${os.type()} ${os.release()}`, cpus: os.cpus().length, memoryGB: Math.round(os.totalmem() / 2 ** 30), uptimeMin: Math.round(process.uptime() / 60) },
      env: Object.fromEntries(['LOG_LEVEL', 'LOG_FILE_LEVEL', 'CC_CHROME_ARGS'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
      ...(await this.info()),
      logFiles: logs.map((f) => ({ name: f, bytes: fs.statSync(path.join(this.dir, f)).size })),
    };
    const files = [{ name: 'diagnostics.json', data: Buffer.from(JSON.stringify(diagnostics, null, 2)) },
      ...logs.map((f) => ({ name: `logs/${f}`, data: fs.readFileSync(path.join(this.dir, f)) }))];
    return { name: `card-studio-logs-${new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}.zip`, data: zip(files) };
  }
}
