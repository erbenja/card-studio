// Page driver over Playwright + the installed Google Chrome (CLIs, tests, `npm run studio`).
// A driver opens pages for the Card Conjurer renderer: openPage({base, viewport, onError}) → {evaluate, waitFor, close}.
import { chromium } from 'playwright';

// Headless Chrome rasterizes canvases through SwiftShader (software GL) by default: ~2 s per 2010x2814 card.
// Use the real GPU instead (~0.3 s, visually identical; edge anti-aliasing differs slightly): Metal on macOS,
// Direct3D 11 on Windows. Override with CC_CHROME_ARGS (e.g. CC_CHROME_ARGS=" " for Chrome's defaults).
const GPU_ARGS = { darwin: '--use-angle=metal', win32: '--use-angle=d3d11' };
export const chromeArgs = () => (process.env.CC_CHROME_ARGS !== undefined ? process.env.CC_CHROME_ARGS
  : GPU_ARGS[process.platform] ? `${GPU_ARGS[process.platform]} --enable-gpu-rasterization --ignore-gpu-blocklist` : '').split(' ').filter(Boolean);

// handleSignals: let Playwright close Chrome and exit (code 130) on Ctrl+C / SIGTERM. Right for the CLIs, which
// have no shutdown of their own; a long-running app that closes its renderers itself (the Studio) passes false,
// otherwise Playwright exits before the app's own shutdown has finished.
export function createPlaywrightDriver({ handleSignals = true } = {}) {
  return {
  name: 'chrome',
  async openPage({ base, viewport, onError }) {
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: chromeArgs(), handleSIGINT: handleSignals, handleSIGTERM: handleSignals });
    try {
      const page = await browser.newPage({ viewport });
      page.on('pageerror', (e) => onError(e.message));
      await page.route('**/*', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
      await page.goto(`${base}/`, { waitUntil: 'load' });
      return {
        evaluate: (fn, arg) => page.evaluate(fn, arg),
        waitFor: (fn, timeout = 30000) => page.waitForFunction(fn, null, { timeout }),
        close: () => browser.close(),
      };
    } catch (e) { await browser.close(); throw e; }
  },
  };
}
export const playwrightDriver = createPlaywrightDriver();
