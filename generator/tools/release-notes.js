// Release notes for a version: the short summary at the top of its CHANGELOG.md section (repo root) — the text between
// the "## vX.Y.Z — date" heading and the first "### " subsection — followed by a link to the full changelog when
// GITHUB_REPOSITORY is set. A section without a summary gives its whole body.
// Usage: node tools/release-notes.js v1.1.0 [path/to/CHANGELOG.md]   → Markdown on stdout (used by the desktop workflow
// as the GitHub release body; also handy for `gh release edit v1.1.0 --notes-file …` on older releases).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The summary of `version`'s section ('1.1.0' or 'v1.1.0') in changelog text (its whole body when it has no summary),
 *  or null when there is no section. With `repo` ('owner/name'), a link to the full changelog at that tag is added. */
export function releaseNotes(changelog, version, repo) {
  const v = String(version).replace(/^v/, '').replace(/[.]/g, '\\.');
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^## v?${v}(\\s|$)`).test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  const body = lines.slice(start + 1, end);
  const sub = body.findIndex((l) => /^### /.test(l));
  const summary = sub > 0 ? body.slice(0, sub).join('\n').trim() : '';
  const notes = summary || body.join('\n').trim();
  if (!notes) return null;
  if (!summary || !repo) return notes;
  const tag = `v${String(version).replace(/^v/, '')}`;
  return `${notes}\n\n[Full changelog](https://github.com/${repo}/blob/${tag}/CHANGELOG.md)`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [version, file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'CHANGELOG.md')] = process.argv.slice(2);
  if (!version) { console.error('usage: node tools/release-notes.js <version> [CHANGELOG.md]'); process.exit(2); }
  const notes = releaseNotes(fs.readFileSync(file, 'utf8'), version, process.env.GITHUB_REPOSITORY);
  if (!notes) { console.error(`no section for ${version} in ${file}`); process.exit(1); }
  process.stdout.write(`${notes}\n`);
}
