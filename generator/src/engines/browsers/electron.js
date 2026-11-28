// Page driver over hidden Electron windows (desktop app): Electron's own Chromium renders the cards, so no installed
// Chrome or Playwright is needed. Each page is its own window with its own renderer process (renders run in parallel).
// Must be used from the Electron main process after app 'ready'.
import { BrowserWindow, session } from 'electron';

const PARTITION = 'cardconjurer-render';

export const electronDriver = {
  name: 'electron',
  async openPage({ base, viewport, onError }) {
    // Only the local Card Conjurer server may be reached; everything else (fonts/CDNs/analytics) is cancelled.
    session.fromPartition(PARTITION).webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) =>
      cb({ cancel: !(d.url.startsWith(base) || d.url.startsWith('data:') || d.url.startsWith('blob:')) }));
    const win = new BrowserWindow({
      show: false, width: viewport.width, height: viewport.height,
      webPreferences: { partition: PARTITION, backgroundThrottling: false, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    win.webContents.on('console-message', (e) => { if (e.level === 'error' && e.message.startsWith('Uncaught')) onError(e.message.replace(/^Uncaught /, '')); });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    try {
      await win.loadURL(`${base}/`);
    } catch (e) { win.destroy(); throw e; }
    // Results come back as plain JSON data (like Playwright's serialization); functions and DOM nodes are dropped.
    const evaluate = (fn, arg) => win.webContents.executeJavaScript(
      `Promise.resolve((${fn})(${JSON.stringify(arg ?? null)})).then((v) => v === undefined ? null : JSON.parse(JSON.stringify(v) ?? 'null'))`);
    const truthy = (fn) => win.webContents.executeJavaScript(`Promise.resolve((${fn})()).then((v) => !!v)`);
    return {
      evaluate,
      async waitFor(fn, timeout = 30000) {
        const end = Date.now() + timeout;
        while (!(await truthy(fn))) {
          if (Date.now() > end) throw new Error(`timed out after ${timeout} ms waiting for ${String(fn).slice(0, 80)}`);
          await new Promise((r) => setTimeout(r, 50));
        }
      },
      close: async () => { if (!win.isDestroyed()) win.destroy(); },
    };
  },
};
