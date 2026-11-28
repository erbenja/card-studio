// Build the Apple Vision OCR helper (bin/ocr) from tools/ocr.swift. macOS only: text extraction needs it,
// rendering and generating don't.
// Usage: node tools/build-ocr.js [--optional] [--universal]
//   --optional (used by npm postinstall): skip on other systems and only warn if the build fails, so
//   `npm install` still succeeds for render-only use.
//   --universal (used by the desktop build): one binary for Apple Silicon and Intel Macs (arm64 + x86_64, lipo).
// On Windows nothing is built: tools/ocr.ps1 uses the OCR built into Windows.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const optional = process.argv.includes('--optional');
const universal = process.argv.includes('--universal');

if (process.platform !== 'darwin') {
  console.log(process.platform === 'win32' ? 'OCR on Windows uses tools/ocr.ps1 (built into Windows); nothing to build.'
    : 'Skipping OCR helper: it uses Apple Vision and only builds on macOS. Rendering and generating work; text extraction needs macOS or Windows.');
  process.exit(0);
}
fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
const swiftc = (out, target) => spawnSync('swiftc', ['-O', ...(target ? ['-target', target] : []), 'tools/ocr.swift', '-o', out], { cwd: root, stdio: 'inherit' });
let r;
if (universal) {
  r = swiftc('bin/ocr-arm64', 'arm64-apple-macos12');
  if (r.status === 0) r = swiftc('bin/ocr-x86_64', 'x86_64-apple-macos12');
  if (r.status === 0) r = spawnSync('lipo', ['-create', 'bin/ocr-arm64', 'bin/ocr-x86_64', '-output', 'bin/ocr'], { cwd: root, stdio: 'inherit' });
  for (const f of ['bin/ocr-arm64', 'bin/ocr-x86_64']) fs.rmSync(path.join(root, f), { force: true });
} else r = swiftc('bin/ocr');
if (r.status === 0) process.exit(0);
const why = r.error ? `swiftc not found (install Xcode Command Line Tools: xcode-select --install)` : `swiftc exited with code ${r.status}`;
console[optional ? 'warn' : 'error'](`OCR helper not built: ${why}. Text extraction won't work until \`npm run build:ocr\` succeeds.`);
process.exit(optional ? 0 : 1);
