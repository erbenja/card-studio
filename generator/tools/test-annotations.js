// CI helper: turns the failed tests in a TAP file (node --test --test-reporter=tap) into GitHub Actions error
// annotations, so a failure is readable on the run's summary page and through the API without opening the job log.
// Usage: node tools/test-annotations.js results.tap
import fs from 'node:fs';

const lines = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/);
const escape = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
let shown = 0;
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(/^(\s*)not ok \d+ - (.*)$/);
  if (!m) continue;
  // the YAML block after the test line: "  ---" … "  ..."
  const block = [];
  for (let k = i + 1; k < lines.length && !/^\s*\.\.\.$/.test(lines[k]); k++) if (!/^\s*---$/.test(lines[k])) block.push(lines[k].trim());
  if (block.some((l) => l === "failureType: 'subtestsFailed'")) continue; // its failing subtests get their own annotation
  const detail = block.filter((l) => !/^(duration_ms|type):/.test(l) && !/\(node:|^node:/.test(l)).slice(0, 40).join('\n');
  console.log(`::error title=${escape(`test failed: ${m[2]}`)}::${escape(detail)}`);
  if (++shown === 10) break; // GitHub keeps at most 10 error annotations per step
}
if (!shown) console.log('no failed tests in the TAP output (the runner itself may have failed; see the log above)');
