import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

import { MAXIMUM_FILE_BYTES, QofFileError, importQofFiles, interpretQofRows } from '../src/utils/qof/upload.js';
import { rtfRows } from '../src/utils/qof/rtf.js';
import {
  addSnapshot, applyUpload, clearRecord, emptyRecord, loadRecord, reviveRecord, saveRecord,
} from '../src/utils/qof/storage.js';
import { toCsv, fileName } from '../src/utils/qof/exports.js';

const csv = (text, name = 'report.csv') => new File([text], name);
const importQofFile = (file, listSize) => importQofFiles([file], listSize);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

const SYSTMONE = [
  'QOF Indicators,,,',
  'Item,Patient Count,Points,Target',
  'nGMS Reports,,287.6 / 582,',
  'ASTREG - Asthma register,350,,',
  'AST015 - Asthma review,"67 / 347","0 / 20",45-70%',
  'DM020 - HbA1c,150 / 250,8.5 / 17,35-75%',
  'HF3REG - Heart failure with reduced ejection fraction,31,,',
  'CDREG - Cardiovascular register,300,,',
  'VI002 - MMR,0 / 0,0 / 18,86-96%',
  'Something else entirely,12,,',
].join('\n');

test('a SystmOne QOF export is read by code, using patients rather than points', async () => {
  const result = await importQofFile(csv(SYSTMONE), 10000);
  near(result.indicators.AST015.percentage, (67 / 347) * 100);
  assert.deepEqual([result.indicators.AST015.numerator, result.indicators.AST015.denominator], [67, 347]);
  assert.equal(result.indicators.DM020.percentage, 60);
  assert.deepEqual(result.registers, { AST: { count: 350 }, HFLVSD: { count: 31 } });
  assert.deepEqual(result.headline, { points: 287.6, maximumPoints: 582 });
  const reasons = Object.fromEntries(result.ignored.map((item) => [item.label.split(' ')[0], item.reason]));
  assert.equal(reasons.VI002, 'No eligible patients yet');
  assert.match(reasons.CDREG, /heart disease and stroke registers/);
  assert.equal(reasons.Something, 'Not recognised');
});

test('last year’s codes are moved to the indicator that replaced them, pooling patients', async () => {
  const result = await importQofFile(csv([
    'Indicator,Numerator,Denominator,Achievement %',
    'CHD015,90,100,90', 'STIA014,10,50,20', 'HYP008,300,400,75', 'DM012,80,100,80', 'HYP010,350,400,87.5',
  ].join('\n')), 9000);
  assert.deepEqual(result.indicators.CD001.from, ['CHD015', 'STIA014']);
  // 100 of 150, not the average of 90% and 20%.
  near(result.indicators.CD001.percentage, (100 / 150) * 100);
  assert.equal(result.indicators.HYP010.percentage, 87.5);
  const ignored = Object.fromEntries(result.ignored.map((item) => [item.label, item.reason]));
  assert.match(ignored.HYP008, /HYP010 is also in the file/);
  assert.match(ignored.DM012, /Retired/);
});

test('percentages alone are accepted, and targets are not mistaken for results', async () => {
  const result = await importQofFile(csv([
    'Code,Description,Achieved %,Lower target %,Upper target %',
    'DM020,HbA1c,62.5%,35%,75%', 'AF006,Stroke risk,,40%,95%', 'COPD010,Review,140,50%,90%',
  ].join('\n')), 9000);
  assert.deepEqual(result.indicators.DM020, { numerator: null, denominator: null, percentage: 62.5, from: ['DM020'] });
  assert.equal(result.indicators.AF006, undefined);
  assert.equal(result.indicators.COPD010, undefined);
});

test('prevalence reports become patient counts, including ones that print the count as a percentage', async () => {
  const result = await importQofFile(csv([
    'Disease,Unit Prevalence',
    'Diabetes,59800.0 %', 'Asthma,6.2%', 'Asthma review due,3%', 'Hypertension,', 'Stroke and TIA,2.0 %',
  ].join('\n')), 10000);
  assert.deepEqual(result.registers, { DM: { count: 598 }, AST: { count: 620 }, STIA: { count: 200 } });
  assert.equal(result.rounded, true);
  assert.deepEqual(result.ignored.map((item) => item.label), ['Asthma review due', 'Hypertension']);
});

test('impossible figures are reported, not loaded', () => {
  const { registers, indicators, ignored } = interpretQofRows([
    ['Item', 'Patient Count'],
    ['HYPREG - Hypertension', '12000'], ['MH003 - Blood pressure', '40 / 30'], ['DMREG - Diabetes', '12.5'],
  ], 10000);
  assert.deepEqual([registers, indicators], [{}, {}]);
  assert.deepEqual(ignored.map((item) => item.reason), [
    'More patients than your list size', 'More patients achieved than eligible', 'No patient count on this row',
  ]);
});

test('patient lists are refused before anything is read from them', async () => {
  for (const text of [
    'NHS Number,Surname,DM020\n943 476 5919,Example,Yes', 'Ref,Code\n9434765919,DM020', 'Patient ID,Indicator,Count\n1,DM020,5',
  ]) {
    await assert.rejects(importQofFile(csv(text), 9000), (error) => error instanceof QofFileError && error.code === 'patient-data');
  }
});

test('files with nothing to read, the wrong type or too large give a clear reason', async () => {
  await assert.rejects(importQofFile(csv('Name,Score\nSomething,4'), 9000), { code: 'not-recognised' });
  await assert.rejects(importQofFile(csv('x', 'report.pdf'), 9000), { code: 'wrong-type' });
  await assert.rejects(importQofFile({ name: 'a.csv', size: MAXIMUM_FILE_BYTES + 1 }, 9000), { code: 'too-large' });
});

test('Excel files and Windows text are read', async () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Cover']]), 'Cover');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Indicator', 'Numerator', 'Denominator'], ['DM020', 30, 60]]), 'Data');
  const excel = new File([XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })], 'report.xlsx');
  assert.equal((await importQofFile(excel, 9000)).indicators.DM020.percentage, 50);
  const windows = new File([Uint8Array.from([...'Indicator,Value \xa3,Numerator,Denominator\nDM020,1,3,4'].map((letter) => letter.charCodeAt(0)))], 'w.csv');
  assert.equal((await importQofFile(windows, 9000)).indicators.DM020.percentage, 75);
});

// Made-up figures in the layout of SystmOne's own sheets, with the clutter Word adds when it saves them.
const rtfRow = (cells) => `\\trowd\\irow1${cells.map((_, index) => `\\clvertalt\\cellx${(index + 1) * 900}`).join('')}\r\n\\pard\\plain \\ltrpar\\intbl ${cells.map((cell) => `{\\rtlch\\fcs1 \\af1 \\insrsid123 ${cell}}{\\insrsid9 \\cell }`).join('')}\\pard\\plain \\ltrpar\\intbl {\\insrsid9 \\trowd\\irow1\\row }`;
const sheet = (title, rows, name) => new File([[
  '{\\rtf1\\ansi\\ansicpg1252\\uc1{\\fonttbl{\\f0\\froman{\\*\\panose 0202}Times New Roman;}}{\\stylesheet{\\s0 Normal;}}',
  '{\\info{\\author Someone Private}{\\title DM020 99 / 99}}{\\*\\themedata 504b0304}{\\header Example Surgery\\par}',
  ...[[title], ['', 'Count', 'Minimum Percentage', 'Target Percentage', 'Actual Percentage', 'Points'], ['Clinical indicators'], ...rows].map(rtfRow),
  '\\pard\\plain\\par}',
].join('\r\n')], name);
const todaySheet = (asthma = '180 / 200') => sheet('QOF Contract Summary How am I Driving?', [
  ['Asthma'], ['AST015 - Review, plan & number', asthma, '45 %', '70 %', '90.0 %', '20 / 20'], ['ASTREG - Asthma register', '1,250', '', '', '13.7 %', '0 / 0'],
  ['Asthma Total', '', '', '', '', '20 / 20'], ['Total Points', '', '', '', '', '480.2 / 582'],
], 'GMSContractResults.rtf');
const yearEndSheet = () => sheet('QOF Contract Summary for End Of Financial Year', [
  ['Asthma'], ['AST0}{\\b 15 - Review, plan & number', '1,010 / 2,020', '45 %', '70 %', '50.0 %', '4 / 20'], ['ASTREG - Asthma register', '1,250', '', '', '13.7 %', '0 / 0'],
  ['BP - BP Register', '9,001', '', '', '98.9 %', '0 / 0'], ['Asthma Total', '', '', '', '', '4 / 20'], ['Total Points', '', '', '', '', '410.7 / 582'],
], 'GMSContractResultsEofy.rtf');

test('rich text becomes rows, without fonts, headers or document details', () => {
  assert.deepEqual(rtfRows('{\\rtf1{\\info{\\author Name}}\\pard Title\\tab \\\'a35\\par \\trowd\\pard\\intbl A\\u8211?B\\cell one\\par two\\cell\\row\\pard {\\*\\unknown gone}\\{end\\}\\par}'), [
    ['Title', '£5'], ['A–B', 'one two'], ['{end}'],
  ]);
});

test('SystmOne’s summary sheets are read, and headings and totals aren’t reported as problems', async () => {
  const result = await importQofFile(yearEndSheet(), 9100);
  assert.equal(result.sheet, 'yearEnd');
  assert.deepEqual(result.indicators.AST015, { numerator: 1010, denominator: 2020, percentage: 50, from: ['AST015'] });
  assert.deepEqual(result.registers, { AST: { count: 1250 } });
  assert.deepEqual(result.headline, { points: 410.7, maximumPoints: 582 });
  assert.equal(result.today, null);
  assert.deepEqual(result.ignored.map((item) => item.label), ['BP - BP Register']);
  assert.equal((await importQofFile(todaySheet(), 9100)).sheet, 'today');
});

test('with both sheets, 31 March is what counts, whichever is chosen first', async () => {
  for (const files of [[todaySheet(), yearEndSheet()], [yearEndSheet(), todaySheet()]]) {
    const result = await importQofFiles(files, 9100);
    assert.equal(result.sheet, 'yearEnd');
    assert.equal(result.indicators.AST015.percentage, 50);
    assert.equal(result.headline.points, 410.7);
    assert.equal(result.today.points, 480.2);
  }
  await assert.rejects(importQofFiles([todaySheet(), todaySheet('100 / 200')], 9100), { code: 'conflict' });
});

test('files that cover different things are joined, but never guessed between', async () => {
  const achievement = csv('Indicator,Numerator,Denominator\nDM020,30,60');
  const prevalence = csv('Disease,Count\nAsthma,400', 'prevalence.csv');
  const result = await importQofFiles([achievement, prevalence], 9000);
  assert.equal(result.indicators.DM020.percentage, 50);
  assert.deepEqual(result.registers, { AST: { count: 400 } });
  assert.equal(result.used.length, 2);
  await assert.rejects(importQofFiles([achievement, csv('Indicator,Numerator,Denominator\nDM020,31,60')], 9000), (error) => error.code === 'conflict' && /DM020/.test(error.message));
});

test('a Word document gets told how to save itself', async () => {
  await assert.rejects(importQofFile(csv('PK', 'GMSContractResults.docx'), 9000), (error) => error.code === 'wrong-type' && /Rich Text Format/.test(error.message));
  await assert.rejects(importQofFile(csv('not rich text', 'GMSContractResults.rtf'), 9000), (error) => error.code === 'wrong-type' && /Rich Text Format/.test(error.message));
});

let store;
beforeEach(() => {
  store = new Map();
  globalThis.window = { localStorage: {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => store.delete(key),
  } };
});

test('saving one part of a practice’s record keeps the rest', async () => {
  const result = await importQofFile(csv(SYSTMONE), 10000);
  saveRecord('A81001', applyUpload(emptyRecord(), result, '2026-10-01T09:00:00.000Z'));
  const loaded = loadRecord('A81001');
  loaded.plan.rates.GP = 95;
  loaded.listSize = 8123;
  saveRecord('A81001', loaded);
  const again = loadRecord('A81001');
  assert.equal(again.plan.rates.GP, 95);
  assert.equal(again.listSize, 8123);
  assert.equal(again.indicators.DM020.percentage, 60);
  assert.equal(again.registers.AST.count, 350);
  assert.equal(again.upload.headline.points, 287.6);
  assert.deepEqual(loadRecord('B00001'), emptyRecord());
  clearRecord('A81001');
  assert.deepEqual(loadRecord('A81001'), emptyRecord());
});

test('a second upload updates what it mentions and keeps what it does not', () => {
  const first = applyUpload(emptyRecord(), { registers: { DM: { count: 5 } }, indicators: { DM020: { percentage: 10 } }, headline: null }, '2026-10-01T09:00:00.000Z');
  const second = applyUpload(first, { registers: {}, indicators: { AF006: { percentage: 50 } }, headline: null }, '2026-11-01T09:00:00.000Z');
  assert.deepEqual(Object.keys(second.indicators), ['DM020', 'AF006']);
  assert.equal(second.registers.DM.count, 5);
  assert.equal(second.upload.at, '2026-11-01T09:00:00.000Z');
});

test('SystmOne’s sheets can be added one at a time, in either order', async () => {
  const [today, yearEnd] = [await importQofFile(todaySheet(), 9100), await importQofFile(yearEndSheet(), 9100)];
  for (const [first, second] of [[today, yearEnd], [yearEnd, today]]) {
    const record = applyUpload(applyUpload(emptyRecord(), first, '2026-12-01T09:00:00.000Z'), second, '2026-12-01T09:05:00.000Z');
    assert.equal(record.indicators.AST015.percentage, 50);
    assert.equal(record.upload.sheet, 'yearEnd');
    assert.equal(record.upload.today.points, 480.2);
  }
  // A sheet from another day is a new position, not the other half of a pair.
  const later = applyUpload(applyUpload(emptyRecord(), yearEnd, '2026-12-01T09:00:00.000Z'), today, '2027-01-04T09:00:00.000Z');
  assert.equal(later.upload.sheet, 'today');
  assert.equal(later.indicators.AST015.percentage, 90);
});

test('a new QOF year starts without last year’s figures but keeps the team', () => {
  const old = { ...emptyRecord(), year: '2025-26', listSize: 9000, indicators: { DM020: { percentage: 60 } }, aspirationMonthly: 4000 };
  old.plan = { ...old.plan, rates: { GP: 95 }, patients: { DM: 10 }, months: 4 };
  const fresh = reviveRecord(old);
  assert.deepEqual([fresh.indicators, fresh.listSize, fresh.aspirationMonthly, fresh.plan.patients], [{}, null, null, {}]);
  assert.equal(fresh.plan.rates.GP, 95);
  assert.equal(reviveRecord({ ...old, year: emptyRecord().year }).indicators.DM020.percentage, 60);
});

test('damaged storage and a full browser are handled without losing the page', () => {
  store.set('caip-qof-compass:A81001', '{broken');
  assert.deepEqual(loadRecord('A81001'), emptyRecord());
  const revived = reviveRecord({
    version: 1, year: emptyRecord().year, listSize: 'lots', registers: { DM: { count: -4 }, AF: { count: 9 } }, indicators: { XX999: { percentage: 5 }, DM020: { percentage: 400 }, AF006: { percentage: 40 } },
    plan: { saving: 900, roster: [{ id: 'x' }] }, prevalence: { mode: 'nonsense' },
  });
  assert.equal(revived.listSize, null);
  assert.deepEqual(revived.registers, { AF: { count: 9 } });
  assert.deepEqual(Object.keys(revived.indicators), ['AF006']);
  assert.equal(revived.plan.saving, 90);
  assert.deepEqual(revived.plan.roster, []);
  assert.equal(revived.prevalence.mode, 'similar');
  globalThis.window.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.equal(saveRecord('A81001', emptyRecord()), false);
});

test('progress keeps one entry a day in date order', () => {
  const add = (list, at, points) => addSnapshot(list, { at, points });
  const list = add(add(add([], '2026-11-02T10:00:00Z', 5), '2026-10-02T10:00:00Z', 3), '2026-11-02T16:00:00Z', 6);
  assert.deepEqual(list.map((item) => item.points), [3, 6]);
});

test('exports keep zeros, quote text and never run a formula', () => {
  assert.equal(toCsv([['Name', 'Hours'], ['=1+1', 0], ['Smith, "Jo"', null]]), '\uFEFFName,Hours\r\n\'=1+1,0\r\n"Smith, ""Jo""",\r\n');
  assert.equal(fileName('A81001', 'Achievement'), 'qof-a81001-achievement-2026-27');
});
