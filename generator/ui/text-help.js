// "Text codes" reference shown in the editor: how to write card text for Card Conjurer, every symbol and code that
// works in the rules, flavor and mana fields, and what the Studio does to the text by itself. Every code was checked
// on rendered cards; codes that don't work through the Studio (or only confuse) are left out.
// Clicking a code or symbol inserts it into the text field that was last edited (see app.js). textHelpText() is the
// same reference as plain text (Markdown), for the dialog's Copy all button.

/** [code to insert, symbol file in /symbols/, label] */
const SYMBOL_GROUPS = [
  ['Colored mana', [['{W}', 'w', 'White'], ['{U}', 'u', 'Blue'], ['{B}', 'b', 'Black'], ['{R}', 'r', 'Red'], ['{G}', 'g', 'Green'], ['{C}', 'c', 'Colorless']]],
  ['Generic mana', [['{0}', '0', 'Zero'], ['{1}', '1', 'One'], ['{2}', '2', 'Two'], ['{3}', '3', 'Three'], ['{10}', '10', 'Ten (0–20 all work)'],
    ['{X}', 'x', 'X'], ['{Y}', 'y', 'Y'], ['{Z}', 'z', 'Z'], ['{inf}', 'inf', 'Infinity']]],
  ['Hybrid mana', [['{W/U}', 'wu', 'White or blue'], ['{U/B}', 'ub', 'Blue or black'], ['{B/R}', 'br', 'Black or red'], ['{R/G}', 'rg', 'Red or green'],
    ['{G/W}', 'gw', 'Green or white'], ['{W/B}', 'wb', 'White or black'], ['{U/R}', 'ur', 'Blue or red'], ['{B/G}', 'bg', 'Black or green'],
    ['{R/W}', 'rw', 'Red or white'], ['{G/U}', 'gu', 'Green or blue'], ['{2/W}', '2w', 'Two generic or white ({2/U} {2/B} {2/R} {2/G} too)'],
    ['{C/W}', 'cw', 'Colorless or white ({C/U} {C/B} {C/R} {C/G} too)']]],
  ['Phyrexian mana', [['{W/P}', 'wp', 'White or 2 life'], ['{U/P}', 'up', 'Blue or 2 life'], ['{B/P}', 'bp', 'Black or 2 life'], ['{R/P}', 'rp', 'Red or 2 life'],
    ['{G/P}', 'gp', 'Green or 2 life'], ['{P}', 'p', 'Generic Phyrexian'], ['{G/W/P}', 'gwp', 'Hybrid Phyrexian (any two colors)']]],
  ['Other symbols', [['{T}', 't', 'Tap'], ['{Q}', 'untap', 'Untap (also {untap})'], ['{S}', 's', 'Snow'], ['{E}', 'e', 'Energy'], ['{A}', 'a', 'Acorn'],
    ['{chaos}', 'chaos', 'Chaos (Planechase)'], ['{tk}', 'tk', 'Ticket'], ['{planeswalker}', 'planeswalker', 'Planeswalker'],
    ['{oldtap}', 'oldtap', 'Old tap symbol'], ['{originaltap}', 'originaltap', 'Original tap symbol'], ['{alchemy}', 'alchemy', 'Alchemy']]],
  ['Loyalty (planeswalker abilities)', [['{+1}', '+1', 'Plus one (+0 … +9)'], ['{+0}', '+0', 'Zero'], ['{-1}', '-1', 'Minus one (−1 … −9)'], ['{-3}', '-3', 'Minus three']]],
];

/** [code or example, what it does] — `code` is inserted when clicked; text in example is shown only. */
const SECTIONS = [
  { title: 'Writing the text', rows: [
    ['Enter', 'A new paragraph: one ability per line, with a small gap between them, as on printed cards.', null],
    ['{lns}', 'A new line without the paragraph gap (e.g. a long ability you want to break by hand).', '{lns}'],
    ['Flavor text field', 'Goes under a thin divider bar, in italics. Leave it empty for no bar.', null],
    ['~', 'The card’s name (also {cardname}). “When ~ enters” → “When Lumbering Giant enters”.', '~'],
    [' - ', 'A hyphen with spaces on both sides becomes a long dash: “Landfall - ” → “Landfall — ”. {-} gives a dash anywhere.', ' - '],
    ['• ', 'Bullets for modal spells (“Choose one —”): start each choice with • and a space. Copy it from here.', '• '],
  ] },
  { title: 'Text style', rows: [
    ['{i}text{/i}', 'Italics. Writing {i} anywhere turns off the automatic italics for the rules text (see below).', '{i}{/i}'],
    ['{bold}text{/bold}', 'Bold.', '{bold}{/bold}'],
    ['{fontcolor#c00000}', 'Text color from here on: any CSS color, like #c00000 or red. {fontcolorblack} goes back.', '{fontcolor#c00000}'],
    ['{fontsize10}', 'Bigger by 10 (card pixels; normal rules text is about 100). {fontsize-10} makes it smaller again.', '{fontsize10}'],
    ['{fontbelerenb}', 'Another font from here on (names below). {fontmplantin} goes back to the rules font.', '{fontbelerenb}'],
    ['{kerning4}', 'Letter spacing in card pixels, until {kerning0}.', '{kerning4}'],
  ] },
  { title: 'Alignment and spacing', rows: [
    ['{center}', 'Center the following lines (also {right}, and {left} to go back). The flavor text starts left again.', '{center}'],
    ['• {indent}text{/indent}', 'Hanging indent: lines that wrap line up under where {indent} stands, e.g. after a bullet.', '{indent}{/indent}'],
    ['{up10}', 'Move the rest of the text up by 10 card pixels ({down10} moves it down).', '{up10}'],
    ['{right20}', 'Move the rest of the line right by 20 card pixels ({left20} moves it left).', '{right20}'],
  ] },
  { title: 'More effects (rarely needed)', rows: [
    ['{outline4}{outlinecolor#ffffff}', 'An outline around the letters: width in card pixels, then its color. {outline0} turns it off.', '{outline4}{outlinecolor#ffffff}'],
    ['{shadow4}{shadowcolor#000000}', 'A drop shadow: offset in card pixels, then its color ({shadowblur6} softens it). {shadow0} turns it off.', '{shadow4}{shadowcolor#000000}'],
  ] },
];

const FONTS = 'mplantin (rules text), mplantini (its italic), belerenb (card names), belerenbsc (small caps), gothammedium (collector line), matrix, matrixb, plantinsemibold, goudymedieval, palatino, souvenir, gillsans, neosans, invocation, phyrexian';

const AUTOMATIC = [
  'Reminder text in parentheses — “(This creature can block creatures with flying.)” — is set in italics.',
  'Ability words before a dash — “Landfall — …”, “Raid — …” — are set in italics (keywords like Cycling are not).',
  'Paragraph gaps and the space around the flavor bar are tightened to match printed cards.',
  'Text that doesn’t fit is made smaller until it fits; the Text size slider sets how big it may get.',
  'On creatures, rules text that would run into the power/toughness box is shrunk to stay clear of it.',
  'A long name is narrowed to fit beside the mana cost; the editor tells you when it gets small.',
  '{Q} from Oracle text is drawn as the untap symbol.',
];

const PITFALLS = [
  ['//', 'Two slashes become a line break, three (///) start flavor text. Avoid them in normal text.'],
  [' - ', 'Any hyphen with a space on both sides becomes a long dash.'],
  ['{…}', 'Codes and symbols ignore upper/lower case ({w} = {W}). A word in braces that isn’t a code shows as typed — check the spelling.'],
  ['Mana cost field', 'Takes mana symbols only, e.g. {2}{G}{G} or {X}{R}. Text style codes belong in the rules and flavor fields.'],
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const codes = (text) => esc(text).replace(/\{[^}\s]*\}/g, '<code>$&</code>'); // codes inside descriptions
const ins = (code, inner, title = `Insert ${code}`) => `<button type="button" class="th-code" data-insert="${esc(code)}" title="${esc(title)}">${inner}</button>`;

/** The reference as HTML (static content plus insert buttons). */
export function textHelpHtml() {
  const symbols = SYMBOL_GROUPS.map(([title, list]) => `<h4>${esc(title)}</h4><div class="th-symbols">${list.map(([code, file, label]) =>
    ins(code, `<img src="/symbols/${encodeURIComponent(file)}.svg" alt=""><code>${esc(code)}</code>`, `${label} — click to insert ${code}`)).join('')}</div>`).join('');
  const table = (rows) => `<table class="th-table"><tbody>${rows.map(([code, text, insert]) =>
    `<tr><td>${insert ? ins(insert, `<code>${esc(code)}</code>`) : `<span class="th-plain">${esc(code)}</span>`}</td><td>${codes(text)}</td></tr>`).join('')}</tbody></table>`;
  return `
    <p class="th-intro">Card text is plain text with codes in curly braces: <code>{G}</code> draws a green mana symbol, <code>{i}</code> starts italics.
      Click any code or symbol below to insert it where you were typing.</p>
    <section><h3>Symbols</h3>${symbols}</section>
    ${SECTIONS.map((s) => `<section><h3>${esc(s.title)}</h3>${table(s.rows)}</section>`).join('')}
    <section><h3>Font names for {font…}</h3><p>${esc(FONTS)}.</p></section>
    <section><h3>What the Studio does by itself</h3><ul>${AUTOMATIC.map((a) => `<li>${codes(a)}</li>`).join('')}</ul></section>
    <section><h3>Watch out for</h3>${table(PITFALLS.map(([c, t]) => [c, t, null]))}</section>
    <section><h3>Example</h3><pre class="th-example">${esc(TEXT_HELP_EXAMPLE)}</pre>
      <button type="button" class="btn small" data-insert-example>Use this example as the rules text</button></section>`;
}

export const TEXT_HELP_EXAMPLE = "Flying\nWhen ~ enters, draw a card.\n{2}{U}, {T}: Tap target creature. (It can't attack or block.)\nChoose one —\n• {indent}~ deals 2 damage to any target.{/indent}\n• {indent}Scry 2.{/indent}";

/** The whole reference as plain text (Markdown), e.g. to paste into notes or give to someone writing card text. */
export function textHelpText() {
  // words ("Enter", "Mana cost field") stay plain; codes and characters to type are set as code
  const item = (code) => (/^[A-Za-z ]+$/.test(code) ? `**${code}**` : `\`${code.trim()}\``);
  const table = (rows) => rows.map(([code, text]) => `- ${item(code)} — ${text}`).join('\n');
  return [
    '# Card Studio text codes',
    'Card text is plain text with codes in curly braces: {G} draws a green mana symbol, {i} starts italics. They work in the rules and flavor text; the mana cost takes mana symbols only.',
    '## Symbols',
    ...SYMBOL_GROUPS.map(([title, list]) => `### ${title}\n${list.map(([code, , label]) => `- \`${code}\` — ${label}`).join('\n')}`),
    ...SECTIONS.map((s) => `## ${s.title}\n${table(s.rows)}`),
    `## Font names for {font…}\n${FONTS}.`,
    `## What the Studio does by itself\n${AUTOMATIC.map((a) => `- ${a}`).join('\n')}`,
    `## Watch out for\n${table(PITFALLS)}`,
    `## Example\n\`\`\`\n${TEXT_HELP_EXAMPLE}\n\`\`\``,
  ].join('\n\n') + '\n';
}
