// Install sharp's native binaries for other platforms/architectures next to the local ones, so a desktop build for
// another architecture (e.g. Intel Macs from an Apple Silicon Mac) carries the right ones. sharp picks the matching
// binary at run time. Not saved to package.json; npm removes binaries of other platforms installed earlier, so name all
// the ones one build needs in a single call.
// Usage: node tools/sharp-binaries.js darwin-x64 darwin-arm64 [win32-x64 ...]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const optional = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/sharp/package.json'), 'utf8')).optionalDependencies;
const wanted = process.argv.slice(2);
if (!wanted.length) { console.error('Usage: node tools/sharp-binaries.js <platform-arch>...  e.g. darwin-x64 darwin-arm64'); process.exit(1); }

const pkgs = Object.entries(optional)
  .filter(([name]) => wanted.some((t) => name === `@img/sharp-${t}` || name === `@img/sharp-libvips-${t}`))
  .filter(([name]) => !fs.existsSync(path.join(root, 'node_modules', name, 'package.json')))
  .map(([name, version]) => `${name}@${version}`);
if (!pkgs.length) { console.log('sharp binaries already present'); process.exit(0); }
console.log(`installing ${pkgs.join(' ')}`);
// --force: these packages declare another os/cpu than this machine's.
const r = spawnSync('npm', ['install', '--no-save', '--force', '--ignore-scripts', ...pkgs], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(r.status ?? 1);
