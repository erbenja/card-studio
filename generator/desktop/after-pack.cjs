// electron-builder afterPack hook: give the macOS app a complete ad-hoc signature ("codesign --sign -").
// electron-builder's own signing is off (identity: null) so it never picks a personal certificate from the keychain;
// without any signature the edited Electron bundle would be rejected as "damaged" on Apple Silicon.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
};
