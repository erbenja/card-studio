// Pixel-compare same-named PNGs in two directories. Usage: node tools/imgdiff.js <dirA> <dirB>
import sharp from 'sharp'; import fs from 'node:fs'; import path from 'node:path';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('imgdiff', { plain: true });
const [a, b] = process.argv.slice(2);
let worst = 0;
for (const f of fs.readdirSync(a).filter((f) => f.endsWith('.png')).sort()) {
  if (!fs.existsSync(path.join(b, f))) { log.info(`- ${f}: missing in ${b}`); worst = 255; continue; }
  const [x, y] = await Promise.all([a, b].map((d) => sharp(path.join(d, f)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  if (x.info.width !== y.info.width || x.info.height !== y.info.height) { log.info(`✗ ${f}: size differs`); worst = 255; continue; }
  let max = 0, diff = 0;
  for (let i = 0; i < x.data.length; i++) { const d = Math.abs(x.data[i] - y.data[i]); if (d) { diff++; if (d > max) max = d; } }
  worst = Math.max(worst, max);
  log.info(`${max <= 2 ? '✓' : '✗'} ${f}: max channel diff ${max}, ${(100 * diff / x.data.length).toFixed(3)}% values differ`);
}
log.info(worst <= 2 ? 'IDENTICAL (within 2)' : `DIFFERENT (worst ${worst})`);
