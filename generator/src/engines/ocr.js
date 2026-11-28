// OCR through a platform helper with one protocol (see tools/ocr.swift):
//   macOS:   bin/ocr, Apple Vision (built from tools/ocr.swift by `npm install`)
//   Windows: tools/ocr.ps1, the OCR built into Windows (Windows.Media.Ocr) through Windows PowerShell
//   else / fallback: Tesseract (ocr-tesseract.js, WebAssembly inside this process; less accurate)
// OCR_BIN overrides the helper path (the desktop app points it into its resources folder).
// OCR_ENGINE: auto (default: platform helper, Tesseract if there is none or it can't start) | native | tesseract.
import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTesseractOcr, tesseractAvailable } from './ocr-tesseract.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('ocr');
const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_BIN = { darwin: path.join(here, '../../bin/ocr'), win32: path.join(here, '../../tools/ocr.ps1') };
export const OCR_BIN = process.env.OCR_BIN ? path.resolve(process.env.OCR_BIN) : DEFAULT_BIN[process.platform] || null;
const ENGINE = (process.env.OCR_ENGINE || 'auto').toLowerCase();
if (!['auto', 'native', 'tesseract'].includes(ENGINE)) throw new Error(`OCR_ENGINE must be auto, native or tesseract (got "${ENGINE}")`);
const run = promisify(execFile);

const nativeAvailable = () => ENGINE !== 'tesseract' && !!OCR_BIN && fs.existsSync(OCR_BIN);
const useTesseract = () => ENGINE === 'tesseract' || (ENGINE === 'auto' && !nativeAvailable());

/** Command + leading args that start the helper. */
function command() {
  if (!OCR_BIN) throw new Error(`no OCR helper for ${process.platform}`);
  if (OCR_BIN.endsWith('.ps1')) return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', OCR_BIN]];
  return [OCR_BIN, []];
}

/** Whether OCR can run on this machine (platform helper present, or Tesseract installed). */
export const ocrAvailable = () => nativeAvailable() || (ENGINE !== 'native' && tesseractAvailable());

/** Engine that will be tried first, for logs: vision | windows | tesseract | none. */
export function ocrEngineName() {
  if (!ocrAvailable()) return 'none';
  if (useTesseract()) return 'tesseract';
  return OCR_BIN.endsWith('.ps1') ? 'windows' : 'vision';
}

const fallbackWarning = (err) => log.warn('platform OCR could not start, using Tesseract (less accurate)', { reason: err.message });

/** One process per image. Returns the helper's raw JSON (array of lines). */
export async function ocrOnce(file) {
  if (useTesseract()) return tesseractOnce(file);
  const [cmd, pre] = command();
  let stdout;
  try {
    ({ stdout } = await run(cmd, [...pre, file], { maxBuffer: 64 << 20, windowsHide: true }));
  } catch (e) { // the helper couldn't start or failed on this image
    if (ENGINE === 'native') throw e;
    fallbackWarning(new Error(String(e.stderr || e.message).trim()));
    return tesseractOnce(file);
  }
  return JSON.parse(stdout);
}
let sharedTesseract = null; // ocrOnce: one Tesseract worker for the whole process
const tesseractOnce = (file) => (sharedTesseract ??= createTesseractOcr())(file);

/**
 * Long-running engine: the platform helper (`--serve`, initialized once, images processed in order) or Tesseract.
 * In auto mode a helper that dies before its first result is replaced by Tesseract for all pending and later images.
 * Returns an ocr(file) function with the same result as ocrOnce, plus ocr.close().
 */
export function ocrServer() {
  if (useTesseract()) return createTesseractOcr();
  let fallback = null; // Tesseract, once the helper failed to start
  let started = false; // the helper delivered a result, so later failures are real errors
  const native = nativeServer({
    onFirstResult: () => { started = true; },
    onStartFailure: (err, pending) => {
      if (ENGINE === 'native' || started) return false;
      fallbackWarning(err);
      fallback = createTesseractOcr();
      for (const p of pending) fallback(p.file).then(p.resolve, p.reject);
      return true;
    },
  });
  const ocr = (file) => (fallback ? fallback(file) : native(file));
  ocr.close = () => { native.close(); fallback?.close(); };
  return ocr;
}

function nativeServer({ onFirstResult, onStartFailure }) {
  const [cmd, pre] = command();
  const pending = [];
  let failed = null;
  const fail = (err) => {
    failed = err;
    const waiting = pending.splice(0);
    if (!onStartFailure(err, waiting)) waiting.forEach((p) => p.reject(err));
  };
  let proc;
  // the PowerShell helper takes "serve": PowerShell reads "--serve" as an unknown parameter and exits (tools/ocr.ps1)
  try { proc = spawn(cmd, [...pre, OCR_BIN.endsWith('.ps1') ? 'serve' : '--serve'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); } catch (e) {
    const ocr = (file) => new Promise((resolve, reject) => { pending.push({ file, resolve, reject }); queueMicrotask(() => fail(e)); });
    ocr.close = () => {};
    return ocr;
  }
  // Keep the helper's last error output: the desktop app has no console, so the reason it stopped goes into the error.
  let stderrTail = '';
  proc.stderr.on('data', (d) => { process.stderr.write(d); stderrTail = (stderrTail + d).slice(-2000); });
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const p = pending.shift();
    if (!p) return;
    try {
      const msg = JSON.parse(line);
      if (msg.error) p.reject(new Error(msg.error)); else { onFirstResult(); p.resolve(msg.lines); }
    } catch (e) { p.reject(e); }
  });
  proc.on('error', (e) => fail(new Error(`ocr helper could not start: ${e.message}`)));
  proc.on('exit', (code) => {
    const why = stderrTail.replace(/\s+/g, ' ').trim();
    fail(new Error(`ocr helper exited (code ${code})${why ? `: ${why.slice(-600)}` : ''}`));
  });
  proc.stdin.on('error', () => {}); // writing to a helper that already exited; reported through 'exit'
  const ocr = (file) => new Promise((resolve, reject) => {
    if (failed) return reject(failed);
    if (/[\r\n]/.test(file)) return reject(new Error('file path contains a newline'));
    pending.push({ file, resolve, reject });
    proc.stdin.write(path.resolve(file) + '\n');
  });
  ocr.close = () => { proc.removeAllListeners('exit'); proc.stdin.end(); };
  return ocr;
}
