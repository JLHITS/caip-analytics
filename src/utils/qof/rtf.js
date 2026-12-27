/**
 * Reads the tables and text out of a Rich Text Format file, which is what
 * SystmOne's "Print QOF Summary Sheets" makes. Fonts, pictures, headers and
 * document details such as the author are skipped.
 */
const SKIPPED = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'fldinst', 'listtable', 'listoverridetable',
  'rsidtbl', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'nonesttables',
  'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'footnote', 'annotation',
]);
const SYMBOLS = {
  emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•',
  emspace: ' ', enspace: ' ', line: ' ',
};
// A control word, a byte written in hex, an escaped character, a brace, or plain text.
const TOKENS = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)/gi;

const windows1252 = new TextDecoder('windows-1252');
const tidy = (text) => text.replace(/\s+/g, ' ').trim();

export const isRtf = (text) => /^\s*\{\\rtf/.test(text);

/** @returns one array of cells for each table row, and for each line of text outside a table */
export function rtfRows(rtf) {
  const rows = [];
  const groups = [];
  let skipping = false;
  let fallback = 1; // characters that follow \u for readers without Unicode
  let toSkip = 0;
  let inTable = false;
  let row = [];
  let text = '';

  const add = (value) => { if (!skipping) text += value; };
  const addPlain = (value) => {
    const skipped = Math.min(toSkip, value.length);
    toSkip -= skipped;
    add(value.slice(skipped));
  };
  const endLine = () => {
    if (inTable || row.length > 0) add(' ');
    else {
      if (text.trim()) rows.push(text.split('\t').map(tidy));
      text = '';
    }
  };

  TOKENS.lastIndex = 0;
  for (let token = TOKENS.exec(rtf); token; token = TOKENS.exec(rtf)) {
    const [, word, amount, hex, symbol, brace, plain] = token;
    if (brace === '{') groups.push([skipping, fallback]);
    else if (brace === '}') {
      [skipping, fallback] = groups.pop() || [false, 1];
      toSkip = 0;
    } else if (plain !== undefined) addPlain(plain);
    else if (hex !== undefined) addPlain(windows1252.decode(Uint8Array.of(parseInt(hex, 16))));
    else if (symbol !== undefined) {
      if (symbol === '*') skipping = true; // "ignore this group if you don't know it"
      else if (symbol === '~') addPlain(' ');
      else if (symbol === '_') addPlain('-');
      else if ('\\{}'.includes(symbol)) addPlain(symbol);
      else if (/[\r\n]/.test(symbol) && !skipping) endLine();
    } else if (word === 'bin') TOKENS.lastIndex += Math.max(0, Number(amount) || 0);
    else if (SKIPPED.has(word)) skipping = true;
    else if (skipping) continue;
    else if (word === 'cell' || word === 'nestcell') {
      row.push(tidy(text));
      text = '';
    } else if (word === 'row' || word === 'nestrow') {
      rows.push(row);
      row = [];
      text = '';
    } else if (word === 'par' || word === 'sect' || word === 'page') endLine();
    else if (word === 'pard') inTable = false;
    else if (word === 'intbl') inTable = true;
    else if (word === 'tab') add('\t');
    else if (word === 'uc') fallback = Number(amount);
    else if (word === 'u') {
      add(String.fromCharCode((Number(amount) + 65536) % 65536));
      toSkip = fallback;
    } else if (SYMBOLS[word]) add(SYMBOLS[word]);
  }
  endLine();
  return rows;
}
