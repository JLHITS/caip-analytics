import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  buildQofDirectory, buildSimilarRates, deprivationDeciles, readQofReleases, summariseQofYear, verifyQofArtifacts,
} from '../scripts/lib/qofArtifacts.js';
import {
  QOF_COHORT_KEYS, QOF_REGISTERS, hydratePracticeResults, hydratePracticeYear, packPracticeYear, validateQofDirectory, validateQofShard,
} from '../src/data/qofDataSchema.js';
import { directory, index, loadPractice } from './helpers/qofData.js';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const releases = readQofReleases(at('../src/assets/qof'));
const [previous, current] = releases;
const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);
const makeYear = (listSize, registers = {}, extra = {}) => ({
  listSize,
  registers: Object.fromEntries(QOF_REGISTERS.map((key) => [key, registers[key] ?? 0])),
  cohorts: Object.fromEntries(QOF_COHORT_KEYS.map((key) => [key, listSize])),
  indicators: {},
  pointsTotal: 0,
  ...extra,
});

test('the published files are complete, unaltered and within their size limits', () => {
  const result = verifyQofArtifacts(at('../public/data'));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(index.years.map((year) => year.id), ['2024-25', '2025-26']);
});

test('what the browser reads is exactly what NHS England published', () => {
  ['A81001', 'M85063', 'C84023', 'Y00001'].filter((code) => current.practices.has(code)).forEach((code) => {
    const { results } = loadPractice(code);
    [[results.current, current], [results.previous, previous]].forEach(([shown, release]) => {
      const source = release.practices.get(code);
      if (!source) return;
      assert.equal(shown.listSize, source.listSize);
      assert.equal(shown.pointsTotal, source.pointsTotal);
      assert.deepEqual(shown.registers.DM, source.registers.DM);
      Object.entries(shown.indicators).forEach(([indicator, item]) => {
        assert.equal(item.numerator, source.indicators[indicator].numerator, `${code} ${indicator}`);
        assert.equal(item.denominator, source.indicators[indicator].denominator, `${code} ${indicator}`);
      });
    });
  });
});

test('a year’s points include indicators that have since been retired', () => {
  assert.equal(index.years[1].scoredPoints, 564);
  assert.equal(index.years[1].maximumPoints, 564);
  // In 2024/25 part of the framework was paid without being scored.
  assert.equal(index.years[0].maximumPoints, 635);
  assert.equal(index.years[0].scoredPoints, 480);
  index.years.forEach((year, position) => {
    const totals = [...releases[position].practices.values()].map((record) => record.pointsTotal);
    near(year.national.points.average, totals.reduce((sum, value) => sum + value, 0) / totals.length, 0.01);
    assert.ok(totals.every((value) => value >= 0 && value <= year.scoredPoints + 1e-6));
  });
  const retired = Object.keys(previous.meta.indicatorPoints).filter((code) => !(code in current.meta.indicatorPoints));
  assert.ok(retired.length > 0);
});

test('packing a year loses nothing and a damaged file is refused', () => {
  const source = current.practices.get('A81001');
  const codes = Object.keys(source.indicators);
  const restored = hydratePracticeYear(JSON.parse(JSON.stringify(packPracticeYear(source, codes))), codes);
  assert.deepEqual(restored.registers, source.registers);
  assert.equal(restored.pointsTotal, source.pointsTotal);
  const { url } = index.shards[directory.byCode?.get('A81001')?.shard ?? directory.practices.find((item) => item.odsCode === 'A81001').shard];
  const shard = JSON.parse(readFileSync(at(`../public${url}`), 'utf8'));
  assert.deepEqual(validateQofShard(shard), []);
  assert.equal(hydratePracticeResults(shard, 'Z99999'), null);
  const damaged = structuredClone(shard);
  damaged.practices.A81001[0] = damaged.practices.A81001[0].slice(0, 4);
  assert.ok(validateQofShard(damaged).length > 0);
});

test('England averages add up patients, and tiny lists stay out of the spread', () => {
  const summary = summariseQofYear([
    makeYear(2000, { DM: 100 }, { pointsTotal: 500, indicators: { X: { numerator: 50, denominator: 100, pcas: 1, points: 4 } } }),
    makeYear(8000, { DM: 900 }, { pointsTotal: 300, indicators: { X: { numerator: 270, denominator: 300, pcas: 2, points: 8 } } }),
    makeYear(10, { DM: 10 }, { pointsTotal: 0 }),
  ], ['X']);
  assert.equal(summary.practices, 3);
  assert.deepEqual([summary.registers.DM.patients, summary.registers.DM.base], [1010, 10010]);
  assert.deepEqual([summary.registers.DM.spread[0], summary.registers.DM.spread.at(-1)], [5.63, 10.63]);
  assert.deepEqual([summary.indicators.X.numerator, summary.indicators.X.denominator], [320, 400]);
  near(summary.points.average, 266.67, 0.01);
});

test('similar practices are the closest ones, never the practice itself', () => {
  const practice = (odsCode, imdScore, patients) => ({ odsCode, imdScore, year: makeYear(5000, { DM: patients }) });
  const rates = buildSimilarRates([practice('A', 10, 5000), practice('B', 11, 100), practice('C', 12, 200), practice('D', 60, 4000)], 2);
  assert.equal(rates.get('A')[QOF_REGISTERS.indexOf('DM')], 3);
  assert.equal(buildSimilarRates([practice('A', 1, 1), practice('B', 2, 1)], 2).size, 0);
});

test('decile 1 is the most deprived tenth', () => {
  const deciles = deprivationDeciles(Array.from({ length: 20 }, (_, position) => ({ PRACTICE_CODE: `P${position}`, IMD_SCORE: String(position) })));
  assert.equal(deciles.get('P19'), 1);
  assert.equal(deciles.get('P0'), 10);
});

test('the directory lists open GP practices with their network, and says when there are no results', () => {
  assert.ok(directory.practices.length > 6000);
  const built = buildQofDirectory({
    population: { month: '2026-10', label: 'October 2026', practices: new Map([
      ['A00001', { listSize: 5000, postcode: 'AA1 1AA' }], ['A00002', { listSize: 10, postcode: '' }], ['X1', { listSize: 1, postcode: '' }],
    ]) },
    organisations: new Map([
      ['A00001', { gpName: 'ONE  SURGERY ', pcnCode: 'U1', pcnName: 'ONE PCN', subICBCode: '00A', subICBName: 'Sub', icbCode: 'QAA', icbName: 'ICB' }],
      ['A00002', { gpName: 'TWO', pcnCode: 'UNALLOCATED', pcnName: '', subICBCode: '00A', subICBName: 'Sub', icbCode: 'QAA', icbName: 'ICB' }],
      ['X1', { gpName: 'Not a practice' }],
    ]),
    shardByPractice: new Map([['A00001', '00A']]),
    deciles: new Map([['A00001', 3]]),
  });
  assert.deepEqual(built.practices, [
    ['A00001', 'ONE SURGERY', 'AA1 1AA', 5000, 0, 0, 0, 3],
    ['A00002', 'TWO', '', 10, null, 0, null, null],
  ]);
  assert.ok(Array.isArray(validateQofDirectory(built)));
});
