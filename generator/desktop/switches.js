// Chromium switches for rendering, applied before Electron's app is ready (same GPU choice as the Playwright driver).
const GPU = { darwin: 'metal', win32: 'd3d11' };

export function applyRenderSwitches(app) {
  if (GPU[process.platform]) app.commandLine.appendSwitch('use-angle', GPU[process.platform]);
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}
