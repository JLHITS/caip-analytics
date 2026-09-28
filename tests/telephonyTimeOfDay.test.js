import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TIME_OF_DAY_FIELDS,
  aggregateTimeOfDay,
  normaliseTimeOfDay,
  parseTimeOfDayTable,
  rankTimeOfDay,
  summariseTimeOfDay,
} from '../src/utils/telephonyTimeOfDay.js';
import { isValidPracticeOdsCode } from '../src/utils/odsCodes.js';

const IDENTITY = ['Month [1]', 'GP Practice \r\n(ODS_CODE)', 'GP Name', 'PCN Code', 'PCN Name [2,3]',
  'Sub ICB Code [2]', 'Sub ICB Name', 'ICB Code  [2]', 'ICB Name', 'Region Code  [2]', 'Region Name'];
const blankIdentity = () => Array(IDENTITY.length).fill('');
const practiceRow = (code, name, values) => [46235, code, name, 'U1', 'PCN', '06H', 'SUB', 'QT1', 'ICB', 'Y61', 'REGION', ...values];

// Mirrors the published August 2026 Table 4b layout, including its title rows.
const table4bRows = () => [
  ['Return to Contents'],
  [],
  ['Table 4b: Percentage of cloud-based telephony calls answered within two minutes, by time of day, England, August 2026'],
  [],
  [...blankIdentity(), 'Number of Inbound Calls, answered calls [4] and the percentage answered in 2 minutes'],
  [...IDENTITY, 'Total (received at any time)', '', '', 'During core hours 8am - 6:30pm', '', '', 'During 8am - 10am', '', ''],
  [...blankIdentity(), 'Inbound Calls', 'Answered', '% answered within 2 mins', 'Inbound Calls', 'Answered',
    '% answered within 2 mins', 'Inbound Calls', 'Answered', '% answered within 2 mins'],
  [],
  ['Total', 'National', '', '', '', '', '', '', '', '', '', 27160966, 15675776, 0.616, 25039293, 15388103, 0.616, 6801853, 3848503, 0.575],
  [],
  practiceRow('D81004', 'ALCONBURY SURGERY', [9269, 5308, 0.532, 8652, 5291, 0.531, 2437, 1567, 0.539]),
  practiceRow('D81045', 'BUCKDEN SURGERY', [4352, 3209, 0.862, 4187, 3202, 0.862, 943, 732, 0.858]),
  // No calls answered at 8am-10am: NHS England leaves the percentage blank.
  practiceRow('Y07057', 'BRETTON MEDICAL PRACTICE', [120, 40, 0.5, 100, 40, 0.5, 20, 0, '']),
  practiceRow('Unmapped', 'Unmapped', [5, 5, 1, 5, 5, 1, 1, 1, 1]),
];

test('Table 4b parses every period for practices and the national row', () => {
  const { byOds, national } = parseTimeOfDayTable(table4bRows(), { isPracticeCode: isValidPracticeOdsCode });

  assert.deepEqual(Object.keys(byOds).sort(), ['D81004', 'D81045', 'Y07057']);
  assert.deepEqual(byOds.D81004, {
    totalInbound: 9269,
    totalAnswered: 5308,
    totalWithin2MinPct: 0.532,
    coreInbound: 8652,
    coreAnswered: 5291,
    coreWithin2MinPct: 0.531,
    peakInbound: 2437,
    peakAnswered: 1567,
    peakWithin2MinPct: 0.539,
  });
  assert.equal(national.peakInbound, 6801853);
  assert.equal(national.coreWithin2MinPct, 0.616);
});

test('a blank published percentage is kept as missing rather than zero', () => {
  const { byOds } = parseTimeOfDayTable(table4bRows(), { isPracticeCode: isValidPracticeOdsCode });
  assert.equal(byOds.Y07057.peakAnswered, 0);
  assert.equal(byOds.Y07057.peakWithin2MinPct, null);
});

test('Table 4b columns are located by heading, not position', () => {
  const rows = table4bRows().map((row) => (row.length > 11 ? [...row.slice(0, 11), 'extra', ...row.slice(11)] : row));
  const { byOds, national } = parseTimeOfDayTable(rows, { isPracticeCode: isValidPracticeOdsCode });
  assert.equal(byOds.D81045.peakWithin2MinPct, 0.858);
  assert.equal(national.totalInbound, 27160966);
});

test('an unexpected Table 4b layout fails loudly', () => {
  const rows = table4bRows();
  rows[6] = rows[6].map((cell) => (cell === 'Answered' ? 'Missed' : cell));
  assert.throws(
    () => parseTimeOfDayTable(rows, { isPracticeCode: isValidPracticeOdsCode }),
    /columns are not Inbound Calls, Answered/,
  );
  assert.throws(
    () => parseTimeOfDayTable(table4bRows().slice(0, 5), { isPracticeCode: isValidPracticeOdsCode }),
    /header row was not found/,
  );
  const duplicate = [...table4bRows(), practiceRow('D81004', 'ALCONBURY SURGERY', [1, 1, 1, 1, 1, 1, 1, 1, 1])];
  assert.throws(
    () => parseTimeOfDayTable(duplicate, { isPracticeCode: isValidPracticeOdsCode }),
    /duplicate practice D81004/,
  );
});

test('summary derives core, 8am-10am and remainder measures from the published figures', () => {
  // England, August 2026 (Table 4b national row).
  const summary = summariseTimeOfDay({
    totalInbound: 27160966,
    totalAnswered: 15675776,
    totalWithin2MinPct: 0.616,
    coreInbound: 25039293,
    coreAnswered: 15388103,
    coreWithin2MinPct: 0.616,
    peakInbound: 6801853,
    peakAnswered: 3848503,
    peakWithin2MinPct: 0.575,
  });

  assert.equal(summary.core.within2MinPct, 0.616);
  assert.equal(summary.peak.within2MinPct, 0.575);
  assert.ok(Math.abs(summary.peak.answerRate - 3848503 / 6801853) < 1e-12);
  assert.ok(Math.abs(summary.peakShareOfCore - 6801853 / 25039293) < 1e-12);
  // 27.2% of core-hours calls in 2 of 10.5 hours: 1.43 times an average core hour.
  assert.equal(summary.peakIntensity.toFixed(2), '1.43');
  assert.equal(summary.within2MinGapPts.toFixed(1), '-4.1');
  assert.equal(summary.answerRateGapPts.toFixed(1), '-4.9');
  assert.equal(summary.restOfCore.inbound, 25039293 - 6801853);
  assert.equal(summary.restOfCore.answered, 15388103 - 3848503);
  assert.ok(summary.restOfCore.within2MinPct > summary.peak.within2MinPct);
  assert.equal(summary.outsideCore.inbound, 27160966 - 25039293);
  assert.equal(summary.outsideCore.answered, 15675776 - 15388103);
  assert.ok(Math.abs(summary.peak.callersAnsweredWithin2MinPct - (3848503 * 0.575) / 6801853) < 1e-12);
});

test('derived within-2-minute rates are withheld when published rounding could swamp them', () => {
  // D81004, August 2026: only 17 calls were answered outside core hours, so the
  // 0.1% rounding of the all-day and core-hours rates (±5 calls) dominates.
  const summary = summariseTimeOfDay({
    totalInbound: 9269,
    totalAnswered: 5308,
    totalWithin2MinPct: 0.532,
    coreInbound: 8652,
    coreAnswered: 5291,
    coreWithin2MinPct: 0.531,
    peakInbound: 2437,
    peakAnswered: 1567,
    peakWithin2MinPct: 0.539,
  });

  assert.equal(summary.outsideCore.answered, 17);
  assert.equal(summary.outsideCore.answerRate, 17 / 617);
  assert.equal(summary.outsideCore.within2MinPct, null);
  assert.equal(summary.outsideCore.callersAnsweredWithin2MinPct, null);
  // 3,724 calls answered 10am-6:30pm: worst-case rounding is under 0.1 points.
  assert.equal(summary.restOfCore.within2MinPct.toFixed(3), '0.528');
});

test('records without core-hours or 8am-10am figures have no summary', () => {
  assert.equal(summariseTimeOfDay(null), null);
  assert.equal(summariseTimeOfDay({ totalInbound: 10 }), null);
  assert.equal(normaliseTimeOfDay({}), null);
  assert.equal(normaliseTimeOfDay({ coreWithin2MinPct: 1.5 }), null);
  assert.deepEqual(Object.keys(normaliseTimeOfDay({ coreInbound: 1 })), TIME_OF_DAY_FIELDS);
});

test('PCN pooling sums counts and weights percentages by answered calls', () => {
  const pooled = aggregateTimeOfDay([
    { totalInbound: 100, totalAnswered: 80, totalWithin2MinPct: 0.5, coreInbound: 90, coreAnswered: 75, coreWithin2MinPct: 0.4, peakInbound: 30, peakAnswered: 20, peakWithin2MinPct: 0.25 },
    null,
    { totalInbound: 300, totalAnswered: 120, totalWithin2MinPct: 0.75, coreInbound: 250, coreAnswered: 100, coreWithin2MinPct: 0.8, peakInbound: 70, peakAnswered: 0, peakWithin2MinPct: null },
  ]);

  assert.equal(pooled.practicesWithData, 2);
  assert.equal(pooled.totalInbound, 400);
  assert.equal(pooled.coreAnswered, 175);
  assert.equal(pooled.totalWithin2MinPct, (80 * 0.5 + 120 * 0.75) / 200);
  assert.equal(pooled.coreWithin2MinPct, (75 * 0.4 + 100 * 0.8) / 175);
  // The practice with no answered 8am-10am calls adds calls but no rate.
  assert.equal(pooled.peakInbound, 100);
  assert.equal(pooled.peakWithin2MinPct, 0.25);
  assert.equal(aggregateTimeOfDay([null, undefined]), null);
});

test('rankings are competition ranks among practices with a value', () => {
  const peer = (odsCode, peakWithin2MinPct, peakAnswered = 50) => ({
    odsCode,
    timeOfDayData: { coreInbound: 200, coreAnswered: 150, coreWithin2MinPct: 0.6, peakInbound: 60, peakAnswered, peakWithin2MinPct },
  });
  const peers = [peer('A', 0.9), peer('B', 0.7), peer('C', 0.7), peer('D', 0.5), peer('E', null, 0)];

  assert.deepEqual(rankTimeOfDay({ odsCode: 'C' }, peers, 'peakWithin2MinPct'), { rank: 2, total: 4, percentile: '50.0' });
  assert.deepEqual(rankTimeOfDay({ odsCode: 'D' }, peers, 'peakWithin2MinPct'), { rank: 4, total: 4, percentile: '100.0' });
  assert.equal(rankTimeOfDay({ odsCode: 'E' }, peers, 'peakWithin2MinPct'), null);
  assert.equal(rankTimeOfDay({ odsCode: 'A' }, peers, 'unknownMetric'), null);
});
