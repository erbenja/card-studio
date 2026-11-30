// Release notes for a version: its section of CHANGELOG.md (repo root), without the "## vX.Y.Z — date" heading.
// Usage: node tools/release-notes.js v1.1.0 [path/to/CHANGELOG.md]   → Markdown on stdout (used by the desktop workflow
// as the GitHub release body; also handy for `gh release edit v1.1.0 --notes-file …` on older releases).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The body of `version`'s section ('1.1.0' or 'v1.1.0') in changelog text, or null when there is none. */
export function releaseNotes(changelog, version) {
  const v = String(version).replace(/^v/, '').replace(/[.]/g, '\\.');
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^## v?${v}(\\s|$)`).test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim() || null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [version, file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'CHANGELOG.md')] = process.argv.slice(2);
  if (!version) { console.error('usage: node tools/release-notes.js <version> [CHANGELOG.md]'); process.exit(2); }
  const notes = releaseNotes(fs.readFileSync(file, 'utf8'), version);
  if (!notes) { console.error(`no section for ${version} in ${file}`); process.exit(1); }
  process.stdout.write(`${notes}\n`);
}
