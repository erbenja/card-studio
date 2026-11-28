// List the Authenticode signatures of the executables in a Windows build folder (.exe, .dll, .node), to check what
// Smart App Control will see. On Windows the signatures are validated (Get-AuthenticodeSignature); elsewhere the
// signature block is only read and its signer printed (openssl), which shows presence and publisher, not validity.
// Usage: node tools/verify-win-signatures.js [dir]   (default: dist/win-unpacked)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(process.argv[2] || path.join(root, 'dist', 'win-unpacked'));
if (!fs.existsSync(dir)) { console.error(`No build folder at ${dir}. Build it with: npm run dist:win-portable`); process.exit(1); }

const files = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) walk(p); else if (/\.(exe|dll|node)$/i.test(e.name)) files.push(p);
});
walk(dir);

// The PKCS#7 blob from the PE security directory (data directory 4), or null when the file is unsigned.
function peSignature(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt16LE(0) !== 0x5a4d) return null; // "MZ"
  const pe = b.readUInt32LE(0x3c);
  if (b.readUInt32LE(pe) !== 0x4550) return null; // "PE\0\0"
  const opt = pe + 24, magic = b.readUInt16LE(opt);
  const dirs = opt + (magic === 0x20b ? 112 : 96); // PE32+ : PE32
  const off = b.readUInt32LE(dirs + 4 * 8), size = b.readUInt32LE(dirs + 4 * 8 + 4);
  if (!off || !size || off + size > b.length) return null;
  const len = b.readUInt32LE(off); // WIN_CERTIFICATE: dwLength, wRevision, wCertificateType, bCertificate
  return b.subarray(off + 8, off + len);
}

function signerOffline(file) {
  const sig = peSignature(file);
  if (!sig) return { status: 'UNSIGNED' };
  const tmp = path.join(os.tmpdir(), `sig-${process.pid}.p7`);
  fs.writeFileSync(tmp, sig);
  try {
    const out = execFileSync('openssl', ['pkcs7', '-inform', 'DER', '-print_certs', '-noout', '-in', tmp], { encoding: 'utf8' });
    // leaf certificates have a subject that isn't also an issuer of another cert in the blob
    const subjects = [...out.matchAll(/^subject=(.*)$/gm)].map((m) => m[1].trim());
    const issuers = new Set([...out.matchAll(/^issuer=(.*)$/gm)].map((m) => m[1].trim()));
    const leaf = subjects.find((s) => !issuers.has(s)) || subjects[0] || '?';
    return { status: 'signed', signer: (leaf.match(/CN ?= ?([^,/]+)/) || [, leaf])[1].trim() };
  } catch { return { status: 'signed', signer: '(could not read signer)' }; } finally { fs.rmSync(tmp, { force: true }); }
}

function signersWindows(list) {
  const ps = `$ErrorActionPreference='SilentlyContinue'; $args | % { $s = Get-AuthenticodeSignature -LiteralPath $_; "$($s.Status)|$($s.SignerCertificate.Subject)" }`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps, ...list], { encoding: 'utf8' }).trim().split(/\r?\n/);
  return out.map((line) => {
    const [status, subject] = line.split('|');
    return { status: status === 'Valid' ? 'signed' : status === 'NotSigned' ? 'UNSIGNED' : `INVALID (${status})`, signer: (subject?.match(/CN=([^,]+)/) || [])[1] };
  });
}

const results = process.platform === 'win32' ? signersWindows(files) : files.map(signerOffline);
let unsigned = 0;
files.forEach((f, i) => {
  const r = results[i];
  if (r.status !== 'signed') unsigned++;
  console.log(`${r.status === 'signed' ? '✓' : '✗'} ${path.relative(dir, f)}  ${r.status === 'signed' ? r.signer : r.status}`);
});
console.log(`\n${files.length - unsigned}/${files.length} signed${process.platform === 'win32' ? ' (validated by Windows)' : ' (signature present; validity is checked on Windows)'}`);
if (unsigned) console.log('Unsigned files are allowed by Smart App Control only if Microsoft\'s cloud service already knows them.');
