/**
 * Reads the QOF and prevalence reports practices export from their clinical
 * system. Files are read in the browser and never leave it. Anything the
 * reader does not recognise is reported back, never guessed.
 */
import Papa from 'papaparse';
import { INDICATOR_BY_CODE, PREVIOUS_PAYS, REGISTERS, SUCCESSOR_BY_CODE } from './rules.js';
import { isRtf, rtfRows } from './rtf.js';

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const lower = (value) => clean(value).toLowerCase();

/** Report names, matched whole. Part-matches would file "asthma review" under the asthma register. */
const REGISTER_NAMES = Object.freeze({
  asthma: 'AST',
  'atrial fibrillation': 'AF',
  cancer: 'CAN',
  'chronic kidney disease': 'CKD',
  ckd: 'CKD',
  copd: 'COPD',
  'chronic obstructive pulmonary disease': 'COPD',
  'coronary heart disease': 'CHD',
  'secondary prevention of coronary heart disease': 'CHD',
  dementia: 'DEM',
  depression: 'DEP',
  diabetes: 'DM',
  'diabetes mellitus': 'DM',
  epilepsy: 'EP',
  'heart failure': 'HF',
  hypertension: 'HYP',
  'learning disabilities': 'LD',
  'learning disability': 'LD',
  'mental health': 'MH',
  'non-diabetic hyperglycaemia': 'NDH',
  obesity: 'OB',
  osteoporosis: 'OST',
  'palliative care': 'PC',
  'peripheral arterial disease': 'PAD',
  'rheumatoid arthritis': 'RA',
  'stroke and transient ischaemic attacks (tia)': 'STIA',
  'stroke and tia': 'STIA',
  'stroke/tia': 'STIA',
});

/** Register codes from the QOF v51 business rules, with underscores and spaces removed. */
const REGISTER_CODES = Object.freeze({
  AFIBREG: 'AF', AF001: 'AF', ASTREG: 'AST', CANREG: 'CAN', CKDREG: 'CKD', COPDREG: 'COPD', DEMREG: 'DEM',
  DEP1REG: 'DEP', DMREG: 'DM', EPILREG: 'EP', HF1REG: 'HF', HF3REG: 'HFLVSD', HYPREG: 'HYP', LD5REG: 'LD',
  MH1REG: 'MH', NDH: 'NDH', NDHREG: 'NDH', OBESREG: 'OB', OSTEOREG: 'OST', PADREG: 'PAD', PALCAREREG: 'PC',
  RAREG: 'RA', CHDREG: 'CHD', STIAREG: 'STIA',
});
/** Rows with a register that is already covered by its indicator, or that sets no payment. */
const REGISTER_NOTES = Object.freeze({
  CDREG: 'Worked out from your heart disease and stroke registers',
  CHOLREG: 'Worked out from your heart disease, stroke, PAD and CKD registers',
  CHOL2REG: 'Worked out from your heart disease, stroke and PAD registers',
  SMOK1REG: 'Read from SMOK002 instead',
  BP: 'Read from BP002 instead', OBESREG2: 'Read from OB005 instead', OBES2REG: 'Read from OB005 instead',
  SMOK2REG: 'Read from SMOK004 instead', CSREG: 'Read from CS005 and CS006 instead',
});

const PATIENT_HEADINGS = /\bnhs\s*(no|num|number|#)|date of birth|\bd\.?o\.?b\b|\bsurname\b|\bforename|\bfirst name\b|\bfamily name\b|\bpatient (name|id|number|no)\b|\bemis (number|no)\b/i;
const NHS_NUMBER = /^\d{3}[ -]?\d{3}[ -]?\d{4}$/;

export class QofFileError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'QofFileError';
    this.code = code;
  }
}

const toNumber = (value) => {
  const text = clean(value).replace(/[,%£\s]/g, '');
  if (text === '' || !/^-?\d*\.?\d+$/.test(text)) return null;
  return Number(text);
};

/** "67 / 347", "67/347" or "67 of 347". */
const toFraction = (value) => {
  const match = clean(value).replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*(?:\/|of)\s*(\d+(?:\.\d+)?)(?:\s|$|\()/i)
    || clean(value).replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*(?:\/|of)\s*(\d+(?:\.\d+)?)$/i);
  return match ? { numerator: Number(match[1]), denominator: Number(match[2]) } : null;
};

/** Stops a patient list being loaded by mistake. Nothing is kept from a rejected file. */
export function assertNoPatients(rows) {
  const headings = rows.slice(0, 15).flat().some((cell) => PATIENT_HEADINGS.test(clean(cell)));
  const numbers = rows.some((row) => row.some((cell) => NHS_NUMBER.test(clean(cell)) && clean(cell).replace(/\D/g, '').length === 10));
  if (headings || numbers) {
    throw new QofFileError('patient-data', 'This looks like a patient list, so it was not read. Use a report that shows totals only.');
  }
}

/**
 * SystmOne prints two sheets that look the same but mean different things:
 *   today    "How am I driving?" scores the practice as if the year ended today
 *   yearEnd  where it would stand on 31 March if nothing more was recorded
 * QOF is scored on 31 March, so the second is the one to plan from.
 */
const SHEETS = Object.freeze({ today: /how am i driving/i, yearEnd: /contract summary for end of/i });
const sheetIn = (rows) => {
  const top = rows.slice(0, 10).flat().map(clean).join(' ');
  return Object.keys(SHEETS).find((key) => SHEETS[key].test(top)) || null;
};

/** Finds the heading row: exports often start with a title and a run date. */
function splitHeadings(rows) {
  const isHeading = (row) => {
    const cells = row.map(lower).filter(Boolean);
    // SystmOne's summary sheets leave the first heading blank.
    if (cells.filter((cell) => /^(count|points|(minimum|target|actual) percentage)$/.test(cell)).length >= 3) return true;
    return cells.length >= 2 && cells.some((cell) => /^(item|indicator|indicator code|code|area|domain|disease|register|name|description)\b/.test(cell))
      && cells.some((cell) => /count|patients|points|percent|%|prevalence|achiev|numerator|denominator|register|rate|size/.test(cell));
  };
  const position = rows.slice(0, 25).findIndex(isHeading);
  if (position < 0) return { headings: [], body: rows };
  return { headings: rows[position].map(lower), body: rows.slice(position + 1) };
}

const knownCode = (code) => INDICATOR_BY_CODE.has(code) || Boolean(PREVIOUS_PAYS[code]);

/** The one indicator a row is about, or null when it names none or several. */
function indicatorIn(row) {
  for (const cell of row) {
    const codes = new Set([...clean(cell).toUpperCase().matchAll(/(?<![A-Z0-9])([A-Z]{2,4})[-_ ]?(\d{3})(?!\d)/g)]
      .map((match) => match[1] + match[2]).filter(knownCode));
    if (codes.size === 1) return [...codes][0];
    if (codes.size > 1) return null;
  }
  return null;
}

const columnsWhere = (headings, wanted, unwanted) => headings
  .map((heading, index) => ({ heading, index }))
  .filter(({ heading }) => wanted.test(heading) && !unwanted?.test(heading))
  .map(({ index }) => index);

function readAchievement(row, columns) {
  const first = (indexes, read) => {
    for (const index of indexes) {
      const value = read(row[index]);
      if (value !== null) return value;
    }
    return null;
  };
  const scored = new Set(columns.notCounts);
  let numerator = first(columns.numerator, toNumber);
  let denominator = first(columns.denominator, toNumber);
  if (numerator === null || denominator === null) {
    const fraction = first(columns.counts, toFraction)
      ?? first(row.map((_, index) => index).filter((index) => !scored.has(index)), toFraction);
    if (fraction) ({ numerator, denominator } = fraction);
  }
  let percentage = first(columns.percentage, toNumber);
  if (percentage === null) {
    const written = row.find((cell, index) => !scored.has(index) && /^\s*\d+(\.\d+)?\s*%\s*$/.test(clean(cell)));
    percentage = written === undefined ? null : toNumber(written);
  }
  return { numerator, denominator, percentage };
}

const registerCode = (row) => {
  const cell = row.map(clean).find(Boolean) || '';
  return cell.split(/\s*[-–:]\s*|\s+/)[0].toUpperCase().replace(/_/g, '');
};

/** The total the clinical system prints itself, e.g. "nGMS Reports … 287.6 / 582" or "Total Points … 410.7 / 582". */
function headlineIn(row, headings) {
  if (!row.some((cell) => ['ngms reports', 'total points'].includes(lower(cell)))) return null;
  const column = headings.findIndex((heading) => /^points$/.test(heading));
  return (column >= 0 ? toFraction(row[column]) : null) || row.map(toFraction).find(Boolean) || null;
}

/**
 * @param rows     sheet as an array of rows
 * @param listSize needed to turn a prevalence percentage back into patients
 */
export function interpretQofRows(rows, listSize) {
  assertNoPatients(rows);
  const { headings, body } = splitHeadings(rows.filter((row) => row.some((cell) => clean(cell))));
  const notCounts = /points|target|minimum|threshold|lower|upper|range|national|england|average|maximum|missing|value|£/;
  const columns = {
    numerator: columnsWhere(headings, /numerator|^achieved( patients| count)?$|patients achieved/, notCounts),
    denominator: columnsWhere(headings, /denominator|^eligible|^total( patients)?$/, notCounts),
    counts: columnsWhere(headings, /patient|count/, notCounts),
    percentage: columnsWhere(headings, /percent|%|achievement/, notCounts),
    register: columnsWhere(headings, /^(count|register|register size|patient count|patients|size)$/),
    prevalence: columnsWhere(headings, /unit prevalence|^prevalence( %| \(%\))?$|^rate$|practice prevalence/),
    notCounts: columnsWhere(headings, notCounts),
  };

  const registers = {};
  const found = new Map();
  const used = [];
  const ignored = [];
  let headline = null;
  let rounded = false;

  body.forEach((row) => {
    const label = row.map(clean).find(Boolean);
    // A row with one merged cell is a section heading, not a result.
    if (!label || row.length === 1) return;
    const total = headlineIn(row, headings);
    if (total) {
      headline = { points: total.numerator, maximumPoints: total.denominator };
      return;
    }
    if (/ total$/i.test(label)) return;

    const prefix = registerCode(row);
    const register = REGISTER_CODES[prefix];
    if (REGISTER_NOTES[prefix]) {
      ignored.push({ label, reason: REGISTER_NOTES[prefix] });
      return;
    }
    if (register) {
      const count = [...columns.register, ...columns.counts].map((index) => toNumber(row[index])).find((value) => value !== null);
      if (count === undefined || count < 0 || !Number.isInteger(count)) ignored.push({ label, reason: 'No patient count on this row' });
      else if (listSize > 0 && count > listSize) ignored.push({ label, reason: 'More patients than your list size' });
      else {
        registers[register] = { count };
        used.push({ kind: 'register', label, name: REGISTERS[register].name, value: count });
      }
      return;
    }

    const code = indicatorIn(row);
    if (code) {
      const { numerator, denominator, percentage } = readAchievement(row, columns);
      const counted = numerator !== null && denominator !== null;
      if (counted && denominator === 0) {
        ignored.push({ label, reason: 'No eligible patients yet' });
        return;
      }
      if (counted && (numerator > denominator || numerator < 0)) {
        ignored.push({ label, reason: 'More patients achieved than eligible' });
        return;
      }
      if (!counted && (percentage === null || percentage < 0 || percentage > 100)) {
        ignored.push({ label, reason: 'No usable percentage or patient numbers' });
        return;
      }
      found.set(code, {
        numerator: counted ? numerator : null,
        denominator: counted ? denominator : null,
        // Reports round to one decimal place, so patients come first.
        percentage: counted ? (numerator / denominator) * 100 : percentage,
      });
      return;
    }

    const name = REGISTER_NAMES[label.toLowerCase()] || (REGISTERS[label.toUpperCase()] ? label.toUpperCase() : null);
    if (name) {
      const count = columns.register.map((index) => toNumber(row[index])).find((value) => value !== null);
      const rate = columns.prevalence.map((index) => toNumber(row[index])).find((value) => value !== null);
      let patients = null;
      if (count !== undefined) patients = Number.isInteger(count) ? count : null;
      else if (rate > 100 && Number.isInteger(Math.round(rate * 100) / 10000) && rate / 100 <= listSize) {
        // Some SystmOne reports print the register itself as a percentage: 598 patients as "59800.0 %".
        patients = Math.round(rate / 100);
      } else if (rate >= 0 && rate <= 100 && listSize > 0) {
        patients = Math.round((rate / 100) * listSize);
        rounded = true;
      }
      if (patients === null || patients < 0 || (listSize > 0 && patients > listSize)) {
        ignored.push({ label, reason: 'No usable count or prevalence' });
        return;
      }
      registers[name] = { count: patients };
      used.push({ kind: 'register', label, name: REGISTERS[name].name, value: patients });
      return;
    }
    if (row.filter((cell) => clean(cell)).length > 1) ignored.push({ label, reason: 'Not recognised' });
  });

  return { registers, ...mergeIndicators(found, used, ignored), headline, sheet: sheetIn(rows), used, ignored, rounded };
}

/** This year's code wins. Older codes are pooled into the indicator that replaced them. */
function mergeIndicators(found, used, ignored) {
  const indicators = {};
  const older = new Map();
  found.forEach((item, code) => {
    if (INDICATOR_BY_CODE.has(code)) {
      indicators[code] = { ...item, from: [code] };
      return;
    }
    const target = SUCCESSOR_BY_CODE.get(code);
    if (!target) {
      ignored.push({ label: code, reason: 'Retired this year, with nothing that matches it' });
      return;
    }
    if (!older.has(target)) older.set(target, []);
    older.get(target).push({ code, ...item });
  });
  older.forEach((items, target) => {
    if (indicators[target]) {
      items.forEach(({ code }) => ignored.push({ label: code, reason: `${target} is also in the file` }));
      return;
    }
    const counted = items.every((item) => item.denominator !== null);
    const numerator = counted ? items.reduce((sum, item) => sum + item.numerator, 0) : null;
    const denominator = counted ? items.reduce((sum, item) => sum + item.denominator, 0) : null;
    indicators[target] = {
      numerator,
      denominator,
      percentage: counted
        ? (numerator / denominator) * 100
        : items.reduce((sum, item) => sum + item.percentage, 0) / items.length,
      from: items.map((item) => item.code),
    };
  });
  Object.entries(indicators).forEach(([code, item]) => used.push({
    kind: 'indicator', label: item.from.join(' + '), name: `${code} ${INDICATOR_BY_CODE.get(code).title}`, value: item.percentage,
  }));
  return { indicators };
}

const readText = (file) => file.arrayBuffer().then((buffer) => {
  // Clinical systems still export Windows-1252, where "£" and "≤" are not valid UTF-8.
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
});

export const MAXIMUM_FILE_BYTES = 5 * 1024 * 1024;

/** @returns rows from an RTF, CSV or Excel file */
export async function readQofFile(file) {
  if (file.size > MAXIMUM_FILE_BYTES) throw new QofFileError('too-large', 'This file is over 5 MB. A QOF report is much smaller, so check you picked the right one.');
  if (/\.(xlsx|xls|xlsm)$/i.test(file.name)) {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheets = workbook.SheetNames.map((name) => XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: false, defval: '' }));
    // A workbook can open on a cover sheet, so take the sheet with the most rows.
    return sheets.reduce((longest, rows) => (rows.length > longest.length ? rows : longest), []);
  }
  if (!/\.(rtf|doc|csv|txt|tsv)$/i.test(file.name)) {
    throw new QofFileError('wrong-type', /\.docx$/i.test(file.name)
      ? 'This was saved as a Word document. In Word, choose Save As, pick Rich Text Format (.rtf) and add that file instead.'
      : 'Use an RTF, CSV or Excel file.');
  }
  const text = (await readText(file)).replace(/^\uFEFF/, '');
  if (isRtf(text)) return rtfRows(text);
  if (/\.(rtf|doc)$/i.test(file.name)) {
    throw new QofFileError('wrong-type', 'This isn’t a Rich Text file. In Word, choose Save As, pick Rich Text Format (.rtf) and add that file instead.');
  }
  return Papa.parse(text, { skipEmptyLines: true }).data;
}

async function importOne(file, listSize) {
  const result = interpretQofRows(await readQofFile(file), listSize);
  if (Object.keys(result.registers).length === 0 && Object.keys(result.indicators).length === 0) {
    throw new QofFileError('not-recognised', `No QOF indicators or registers were found in ${file.name}. The file needs indicator codes such as DM020, or register names such as Diabetes, with counts or percentages.`);
  }
  return result;
}

/** Joins files that cover different things, such as achievement and prevalence. Never picks between two answers. */
function joinReports(reports) {
  const joined = { ...reports[0], registers: {}, indicators: {}, used: [], ignored: reports.flatMap((report) => report.ignored) };
  reports.forEach((report) => {
    const clash = Object.entries(report.indicators).find(([code, item]) => joined.indicators[code] && joined.indicators[code].percentage !== item.percentage)
      || Object.entries(report.registers).find(([key, item]) => joined.registers[key] && joined.registers[key].count !== item.count);
    if (clash) {
      throw new QofFileError('conflict', `These files give different figures for ${REGISTERS[clash[0]]?.name || clash[0]}. Add the newest one on its own.`);
    }
    Object.assign(joined.indicators, report.indicators);
    Object.assign(joined.registers, report.registers);
    const listed = new Set(joined.used.map((item) => item.kind + item.name));
    joined.used.push(...report.used.filter((item) => !listed.has(item.kind + item.name)));
  });
  return {
    ...joined,
    headline: reports.map((report) => report.headline).find(Boolean) || null,
    rounded: reports.some((report) => report.rounded),
  };
}

/**
 * Reads one or more files chosen together. With both SystmOne sheets, results
 * come from the 31 March one and `today` keeps the other's total for comparison.
 */
export async function importQofFiles(files, listSize) {
  const reports = await Promise.all([...files].map((file) => importOne(file, listSize)));
  const todays = reports.filter((report) => report.sheet === 'today');
  const yearEnds = reports.filter((report) => report.sheet === 'yearEnd');
  if (todays.length > 1 || yearEnds.length > 1) {
    throw new QofFileError('conflict', 'Two of these files are the same kind of SystmOne sheet. Add one GMSContractResults and one GMSContractResultsEofy, printed on the same day.');
  }
  const result = joinReports(yearEnds.length > 0 ? reports.filter((report) => report.sheet !== 'today') : reports);
  return { ...result, sheet: yearEnds[0]?.sheet || todays[0]?.sheet || null, today: todays[0]?.headline || null };
}
