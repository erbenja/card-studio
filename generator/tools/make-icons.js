// Generate the desktop app icons (desktop/icons/icon.png, icon.icns, icon.ico) from one SVG.
// icon.icns needs macOS (iconutil); icon.ico is written directly (PNG entries).
// Usage: node tools/make-icons.js
import sharp from 'sharp';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'desktop/icons');
fs.mkdirSync(out, { recursive: true });

// A card on a dark tile: frame, art window, text box, and a green plus (the Studio's "new" button).
const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2f36"/><stop offset="1" stop-color="#16181c"/></linearGradient>
    <linearGradient id="art" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8a33d"/><stop offset="1" stop-color="#9b3d2a"/></linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="url(#bg)"/>
  <g transform="rotate(-8 512 512)">
    <rect x="292" y="168" width="440" height="616" rx="28" fill="#111" stroke="#d9c38f" stroke-width="14"/>
    <rect x="322" y="200" width="380" height="48" rx="8" fill="#d9c38f"/>
    <rect x="322" y="262" width="380" height="250" rx="6" fill="url(#art)"/>
    <rect x="322" y="526" width="380" height="40" rx="8" fill="#d9c38f"/>
    <rect x="322" y="580" width="380" height="170" rx="8" fill="#efe6d0"/>
  </g>
  <circle cx="736" cy="736" r="132" fill="#2f9e57" stroke="#16181c" stroke-width="18"/>
  <path d="M736 670v132M670 736h132" stroke="#fff" stroke-width="34" stroke-linecap="round"/>
</svg>`);

const png = (size) => sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
fs.writeFileSync(path.join(out, 'icon.png'), await png(1024));

// Windows .ico: PNG-compressed entries (supported since Windows Vista).
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = await Promise.all(sizes.map(png));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  header.writeUInt8(s >= 256 ? 0 : s, e); header.writeUInt8(s >= 256 ? 0 : s, e + 1);
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(images[i].length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([header, ...images]));

// macOS .icns through iconutil.
if (process.platform === 'darwin') {
  const set = fs.mkdtempSync(path.join(os.tmpdir(), 'icon-')) + '/icon.iconset';
  fs.mkdirSync(set);
  for (const s of [16, 32, 128, 256, 512]) {
    fs.writeFileSync(path.join(set, `icon_${s}x${s}.png`), await png(s));
    fs.writeFileSync(path.join(set, `icon_${s}x${s}@2x.png`), await png(s * 2));
  }
  const r = spawnSync('iconutil', ['-c', 'icns', set, '-o', path.join(out, 'icon.icns')], { stdio: 'inherit' });
  fs.rmSync(path.dirname(set), { recursive: true, force: true });
  if (r.status !== 0) process.exit(1);
} else console.log('icon.icns not written (needs macOS); icon.png and icon.ico are.');
console.log(`icons written to ${out}`);
