// OCR through a platform helper with one protocol (see tools/ocr.swift):
//   macOS:   bin/ocr, Apple Vision (built from tools/ocr.swift by `npm install`)
//   Windows: tools/ocr.ps1, the OCR built into Windows (Windows.Media.Ocr) through Windows PowerShell
// OCR_BIN overrides the helper path (the desktop app points it into its resources folder).
import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_BIN = { darwin: path.join(here, '../../bin/ocr'), win32: path.join(here, '../../tools/ocr.ps1') };
export const OCR_BIN = process.env.OCR_BIN ? path.resolve(process.env.OCR_BIN) : DEFAULT_BIN[process.platform] || null;
const run = promisify(execFile);

/** Command + leading args that start the helper. */
function command() {
  if (!OCR_BIN) throw new Error(`no OCR helper for ${process.platform}`);
  if (OCR_BIN.endsWith('.ps1')) return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', OCR_BIN]];
  return [OCR_BIN, []];
}

/** Whether OCR can run on this machine (helper present for this platform). */
export const ocrAvailable = () => !!OCR_BIN && fs.existsSync(OCR_BIN);

/** One process per image. Returns the helper's raw JSON (array of lines). */
export async function ocrOnce(file) {
  const [cmd, pre] = command();
  const { stdout } = await run(cmd, [...pre, file], { maxBuffer: 64 << 20, windowsHide: true });
  return JSON.parse(stdout);
}

/**
 * Long-running helper (`--serve`): the OCR engine is initialized once, images are processed in order.
 * Returns an ocr(file) function with the same result as ocrOnce, plus ocr.close().
 */
export function ocrServer() {
  const [cmd, pre] = command();
  const proc = spawn(cmd, [...pre, '--serve'], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const pending = [];
  let failed = null;
  const fail = (err) => { failed = err; while (pending.length) pending.shift().reject(err); };
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const p = pending.shift();
    if (!p) return;
    try {
      const msg = JSON.parse(line);
      if (msg.error) p.reject(new Error(msg.error)); else p.resolve(msg.lines);
    } catch (e) { p.reject(e); }
  });
  proc.on('error', fail);
  proc.on('exit', (code) => fail(new Error(`ocr helper exited (code ${code})`)));
  const ocr = (file) => new Promise((resolve, reject) => {
    if (failed) return reject(failed);
    if (/[\r\n]/.test(file)) return reject(new Error('file path contains a newline'));
    pending.push({ resolve, reject });
    proc.stdin.write(path.resolve(file) + '\n');
  });
  ocr.close = () => { proc.removeAllListeners('exit'); proc.stdin.end(); };
  return ocr;
}
