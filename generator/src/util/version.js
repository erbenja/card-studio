// Version numbers like 1.10.2: compared part by part as numbers (so 1.10.0 is newer than 1.9.0).

/** < 0 when a is older than b, 0 when equal, > 0 when newer. A missing version (null) is older than any. */
export function compareVersions(a, b) {
  if (!a || !b) return (a ? 1 : 0) - (b ? 1 : 0);
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0), pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}
