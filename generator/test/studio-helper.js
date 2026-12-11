// Shared by the end-to-end tests: start the Studio on a temporary workspace, and open its page in Chrome.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Start the Studio on a temporary workspace. Returns { ws, port, url(path), json(path, opts), stop }.
 * settings: the workspace's settings.json before the Studio starts (as an older version left it, say).
 * Port 0: the Studio takes any free port and logs it. A fixed port can fail on Windows, which reserves random port
 * ranges at boot (Hyper-V), and when anything else is listening on it.
 */
export async function startStudio({ settings = null } = {}) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'));
  if (settings) fs.writeFileSync(path.join(ws, 'settings.json'), JSON.stringify(settings));
  const proc = spawn(process.execPath, ['server/main.js', '--port', '0', '--jobs', '2'], { cwd: ROOT, env: { ...process.env, WORKSPACE: ws }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  const port = await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => { out += d; const m = out.match(/running at http:\/\/127\.0\.0\.1:(\d+)/); if (m) resolve(Number(m[1])); });
    proc.on('exit', (code) => reject(new Error(`studio exited (${code}):\n${out}`)));
  });
  // Windows keeps a process's files (studio.db, logs) locked until it has exited: wait for that before deleting
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  const stop = async () => {
    proc.kill(); await exited;
    fs.rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  const url = (p) => `http://127.0.0.1:${port}${p}`;
  /** Fetch an endpoint: a JSON body is sent as JSON; the answer's body is parsed JSON or a Buffer. */
  const json = async (p, opts = {}) => {
    const r = await fetch(url(p), opts.body && !(opts.body instanceof Buffer) ? { ...opts, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts.body) } : opts);
    return { status: r.status, body: r.headers.get('content-type')?.startsWith('application/json') ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers };
  };
  return { ws, port, url, json, stop };
}

/**
 * The `skip` option for a long test that a release can do without (feature details the unit tests also cover): false to
 * run it, or why it skips. They skip when SKIP_LONG_TESTS is set, as the release workflow does to keep its tests short.
 */
export const longTestSkip = process.env.SKIP_LONG_TESTS ? 'long tests are off (SKIP_LONG_TESTS)' : false;

/**
 * The renderers a renderer test checks: the one CARD_RENDERER names, or every renderer when it isn't set. → [{name,
 * skip}]: skip is false, or why that renderer's tests skip (Card Conjurer needs Chrome; both are long tests).
 */
export async function renderersUnderTest() {
  const { rendererName, RENDERER_NAMES } = await import('../src/renderers/index.js');
  const names = process.env.CARD_RENDERER ? [rendererName()] : RENDERER_NAMES;
  return Promise.all(names.map(async (name) => ({ name, skip: name === 'cardconjurer' ? await browserTestSkip() : longTestSkip })));
}

/**
 * The `skip` option for a browser (UI) test: false to run it, or why it skips. Browser tests are long tests (see
 * longTestSkip), and they skip when Google Chrome can't be launched.
 */
export async function browserTestSkip() {
  if (longTestSkip) return longTestSkip;
  try { await (await chromium.launch({ channel: 'chrome', headless: true })).close(); return false; } catch { return 'needs Google Chrome'; }
}

/**
 * Open the Studio's page in headless Chrome. Returns { page, errors (page errors so far), close }.
 * First-time tips are turned off first, so they don't cover what a test clicks.
 */
export async function openStudioPage(studio, { viewport = { width: 1400, height: 900 } } = {}) {
  await studio.json('/api/settings', { method: 'POST', body: { tipsOff: true } });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(studio.url('/'), { waitUntil: 'load' });
  return { page, errors, close: () => browser.close() };
}
