// Run the desktop app from source and restart it when its code changes (desktop/, server/, src/).
// Usage: npm run desktop:dev   (WORKSPACE=dir to use another workspace; extra arguments go to Electron)
// The web UI (ui/) is read from disk on every request: after a UI change, reload the window (View → Reload, Cmd/Ctrl+R).
// Closing the app ends this script too; Ctrl+C quits both.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
const electron = createRequire(import.meta.url)('electron'); // the electron package exports its binary's path
const WATCH = ['desktop', 'server', 'src'];
const CODE = /\.(c|m)?js$|\.json$/;

let child = null, restarting = false, stopping = false, timer = null;

function start() {
  child = spawn(electron, ['.', ...process.argv.slice(2)], { cwd: ROOT, stdio: 'inherit', env: process.env });
  child.on('exit', (code) => {
    child = null;
    if (restarting) { restarting = false; start(); } // the old app is gone (it holds a single-instance lock)
    else process.exit(stopping ? 0 : code ?? 0); // the app was closed: stop watching
  });
}

/** Quit the running app: SIGTERM lets it close the Studio server and render windows; force it after 8 s. */
function stop() {
  if (!child) return;
  const c = child;
  c.kill('SIGTERM');
  setTimeout(() => { if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL'); }, 8000).unref();
}

function changed(dir, file) {
  if (!file || !CODE.test(file)) return;
  clearTimeout(timer);
  timer = setTimeout(() => { // editors write a file in several steps: restart once
    console.log(`\n[desktop:dev] ${path.join(dir, file)} changed, restarting…`);
    if (child) { restarting = true; stop(); } else start();
  }, 300);
}

for (const dir of WATCH) fs.watch(path.join(ROOT, dir), { recursive: true }, (_, file) => changed(dir, file));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopping = true; if (child) stop(); else process.exit(0); });
start();
