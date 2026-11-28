// Build the Apple Vision OCR helper (bin/ocr) from tools/ocr.swift. macOS only: text extraction needs it,
// rendering and generating don't.
// Usage: node tools/build-ocr.js [--optional]
//   --optional (used by npm postinstall): skip on other systems and only warn if the build fails, so
//   `npm install` still succeeds for render-only use.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const optional = process.argv.includes('--optional');

if (process.platform !== 'darwin') {
  console.log(`Skipping OCR helper: it uses Apple Vision and only builds on macOS. Rendering and generating work; text extraction (extract) needs macOS.`);
  process.exit(0);
}
fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
const r = spawnSync('swiftc', ['-O', 'tools/ocr.swift', '-o', 'bin/ocr'], { cwd: root, stdio: 'inherit' });
if (r.status === 0) process.exit(0);
const why = r.error ? `swiftc not found (install Xcode Command Line Tools: xcode-select --install)` : `swiftc exited with code ${r.status}`;
console[optional ? 'warn' : 'error'](`OCR helper not built: ${why}. Text extraction won't work until \`npm run build:ocr\` succeeds.`);
process.exit(optional ? 0 : 1);
