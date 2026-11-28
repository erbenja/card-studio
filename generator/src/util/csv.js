// CSV (RFC 4180) for the Cards table export/import. Writes comma-separated UTF-8 with a BOM (Excel then reads accents
// right); reads comma, semicolon (Excel in many European locales) or tab separated text, quoted cells with commas,
// quotes and line breaks inside them, and \r\n or \n line endings.

const needsQuotes = /[",;\t\r\n]|^\s|\s$/;
const cell = (v) => { const s = v == null ? '' : String(v); return needsQuotes.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** rows: arrays of cell values (the first is the header). → CSV text with BOM and \r\n line ends. */
export function toCsv(rows) {
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** The separator used in the header line: the most frequent of , ; and tab outside quotes. */
function detectSeparator(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && ch in counts) counts[ch]++;
  }
  const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return n ? best : ',';
}

/** CSV text → array of rows (arrays of strings). Blank lines are dropped. */
export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const sep = detectSeparator(text), rows = [];
  let row = [], field = '', quoted = false, i = 0;
  const endField = () => { row.push(field); field = ''; };
  const endRow = () => { endField(); if (row.some((c) => c !== '')) rows.push(row); row = []; };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) endField();
    else if (ch === '\r') { if (text[i + 1] === '\n') i++; endRow(); }
    else if (ch === '\n') endRow();
    else field += ch;
    i++;
  }
  if (field !== '' || row.length) endRow();
  return rows.map((r) => r.map((c) => c.replace(/\r\n?/g, '\n')));
}
