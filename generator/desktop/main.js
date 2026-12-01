// Card Studio desktop app (Electron main process): starts the Studio in-process with Electron's own Chromium as the
// card renderer, and shows the Studio UI in a window. Same UI, API, services and data as `npm run studio`.
//   npm run desktop                      development (uses ../cardconjurer-compact, bin/ocr, WORKSPACE if set)
//   npm run dist:mac / dist:win          packaged app (Card Conjurer + OCR helper in the app's resources folder)
import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import path from 'node:path';
import { applyRenderSwitches } from './switches.js';

app.setName('Card Studio');
applyRenderSwitches(app);
if (!app.requestSingleInstanceLock()) app.quit();

// Resources: in the packaged app, Card Conjurer and the OCR helper live next to the app archive (they are read and
// executed from disk). Set before the engines load, which read these once.
if (app.isPackaged) {
  process.env.CC_ROOT = path.join(process.resourcesPath, 'cardconjurer');
  process.env.OCR_BIN = path.join(process.resourcesPath, process.platform === 'win32' ? 'ocr.ps1' : 'ocr');
  process.env.CHANGELOG_FILE = path.join(process.resourcesPath, 'CHANGELOG.md');
}
const workspace = process.env.WORKSPACE || path.join(app.getPath('userData'), 'workspace');

let win = null;
let running = null; // { studio, engine, ocr }

async function start() {
  const [{ loadConfig }, { openCardConjurer }, { electronDriver }, { ocrServer, ocrAvailable, ocrEngineName }, { startStudio }, { createLogger }] = await Promise.all([
    import('../src/config.js'), import('../src/engines/cardconjurer.js'), import('../src/engines/browsers/electron.js'),
    import('../src/engines/ocr.js'), import('../server/app.js'), import('../src/util/logger.js')]);
  const { startLogFiles } = await import('../src/util/log-files.js');
  const log = createLogger('desktop');
  const config = loadConfig([], { ...process.env, WORKSPACE: workspace, PORT: '0' });
  startLogFiles(config.dirs.logs);
  log.info('Card Studio desktop starting', { version: app.getVersion(), electron: process.versions.electron, platform: `${process.platform} ${process.arch}`, packaged: app.isPackaged });
  const engine = await openCardConjurer({ driver: electronDriver, jobs: config.jobs });
  // Chromium's own view of GPU use: "enabled" is hardware; "software"/"disabled_*" mean slow software rendering
  const gpuStatus = app.getGPUFeatureStatus();
  log.info('GPU features', { canvas2d: gpuStatus['2d_canvas'], rasterization: gpuStatus.rasterization, compositing: gpuStatus.gpu_compositing });
  const ocr = ocrAvailable() ? ocrServer() : null;
  const studio = await startStudio({ config, engine, ocr });
  running = { studio, engine, ocr };
  log.info(`Card Studio running at ${studio.url}`, { renderers: engine.jobs, ocr: ocr ? ocrEngineName() : 'off', workspace });
  return studio.url;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 950, minWidth: 900, minHeight: 600, title: 'Card Studio', show: false, backgroundColor: '#1d1f23',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win.show());
  // The hidden render windows don't count: closing the Studio window quits (except on macOS, where apps stay open).
  win.on('closed', () => { win = null; if (process.platform !== 'darwin') app.quit(); });
  win.loadURL('data:text/html,' + encodeURIComponent(`<body style="background:#1d1f23;color:#bbb;font:15px system-ui;display:grid;place-items:center;height:90vh">Starting Card Studio…</body>`));
  return win;
}

// Keep the window on the Studio; anything else (links in docs, external sites) opens in the system browser.
function lockNavigation(url) {
  const ours = (u) => u.startsWith(url + '/') || u === url;
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (!ours(u) && /^https?:/.test(u)) shell.openExternal(u); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!ours(u)) { e.preventDefault(); if (/^https?:/.test(u)) shell.openExternal(u); } });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'Show Workspace Folder', click: () => shell.openPath(workspace) },
      { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [
      { label: 'Download Logs…', click: () => win?.webContents.downloadURL(`${running?.studio.url}/api/logs/download`), enabled: true },
      { label: 'Show Logs Folder', click: () => shell.openPath(path.join(workspace, 'logs')) },
    ] },
  ]));
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(async () => {
  buildMenu();
  createWindow();
  try {
    const url = await start();
    if (!win) createWindow();
    lockNavigation(url);
    await win.loadURL(url);
  } catch (e) {
    dialog.showErrorBox('Card Studio could not start', String(e?.stack || e));
    app.exit(1);
  }
  app.on('activate', async () => {
    if (!win && running) { createWindow(); lockNavigation(running.studio.url); await win.loadURL(running.studio.url); }
  });
});


let quitting = false;
app.on('before-quit', (e) => {
  if (quitting || !running) return;
  e.preventDefault(); quitting = true;
  const { studio, engine, ocr } = running;
  Promise.allSettled([studio.close(), engine.close()]).finally(() => { ocr?.close(); app.quit(); });
});
