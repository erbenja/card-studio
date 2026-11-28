// Desktop smoke test: renders cards with Electron's Chromium (the desktop app's renderer) and reads one back with OCR.
// Used by CI on macOS and Windows and as a local check.
//   electron desktop/smoke.js                              render one card, OCR it, check the name; exit 0/1
//   electron desktop/smoke.js --cards cards.json --out dir render every card of a cli/generate.js manifest
import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyRenderSwitches } from './switches.js';

applyRenderSwitches(app);
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };

async function main() {
  await app.whenReady();
  const { openCardConjurer } = await import('../src/engines/cardconjurer.js');
  const { electronDriver } = await import('../src/engines/browsers/electron.js');
  const { ocrAvailable, ocrOnce } = await import('../src/engines/ocr.js');
  const cc = await openCardConjurer({ driver: electronDriver, jobs: 2 });
  try {
    if (opt('--cards')) {
      const out = path.resolve(opt('--out') || 'electron-renders');
      fs.mkdirSync(out, { recursive: true });
      const cards = JSON.parse(fs.readFileSync(opt('--cards'), 'utf8'));
      await Promise.all(cards.map(async (c) => fs.promises.writeFile(path.join(out, c.file), await cc.render(c, { template: c.template || 'regular' }))));
      console.log(`rendered ${cards.length} card(s) to ${out}`);
      return 0;
    }
    const card = { name: 'Smoke Test Knight', mana: '{1}{W}', type: 'Creature — Human Knight', rules: 'Vigilance', pt: '2/2', artist: 'CI' };
    const t0 = Date.now();
    const png = await cc.render(card, { template: 'regular' });
    const file = path.join(os.tmpdir(), `card-studio-smoke-${process.pid}.png`);
    fs.writeFileSync(file, png);
    console.log(`render: ${png.length} bytes in ${Date.now() - t0} ms (${process.platform}, Chromium ${process.versions.chrome})`);
    if (!ocrAvailable()) { console.log('ocr: not available on this machine'); return 0; }
    const lines = await ocrOnce(file);
    fs.rmSync(file, { force: true });
    const read = lines.map((l) => l.text);
    console.log('ocr:', JSON.stringify(read.slice(0, 6)));
    if (!read.some((t) => /smoke test knight/i.test(t))) { console.error('FAIL: card name not read back'); return 1; }
    console.log('OK');
    return 0;
  } finally { await cc.close(); }
}

main().then((code) => app.exit(code), (e) => { console.error(e); app.exit(1); });
