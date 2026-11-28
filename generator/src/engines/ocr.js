// Apple Vision OCR via the bin/ocr helper (built from tools/ocr.swift).
import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OCR_BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../bin/ocr');
const run = promisify(execFile);

/** One process per image. Returns the helper's raw JSON (array of lines). */
export async function ocrOnce(file) {
  const { stdout } = await run(OCR_BIN, [file], { maxBuffer: 64 << 20 });
  return JSON.parse(stdout);
}

/**
 * Long-running helper (`ocr --serve`): Vision is initialized once, images are processed in order.
 * Returns an ocr(file) function with the same result as ocrOnce, plus ocr.close().
 */
export function ocrServer() {
  const proc = spawn(OCR_BIN, ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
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
