import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseUrgencyWaitTable,
  summariseUrgencyWait,
} from '../src/utils/gpadUrgencyTables.js';
import { aggregateAppointmentRecord } from '../src/utils/pcnAggregation.js';

const BASE_COLS = [
  'Appointment Month Start Date', 'GP_CODE', 'GP_NAME', 'SUPPLIER',
  'PCN_CODE', 'PCN_NAME', 'SUB_ICB_LOCATION_CODE', 'SUB_ICB_LOCATION_NAME',
];

const practiceCols = (ods, name) => [46174, ods, name, 'TPP', 'U1', 'PCN', '16C', 'Sub ICB'];

/** Table 2d as laid out in the June 2026 release (leading % column, then day buckets). */
function urgentSheet(rows) {
  return [
    ['Table 2d: Practice level summary of clinically urgent appointments'],
    [],
    [...BASE_COLS.map(() => ''), ''],
    [
      ...BASE_COLS,
      '% urgent appointments same day',
      'Same Day', '1 Day', '2 to 7 Days', '8  to 14 Days',
      '15  to 21 Days', '22  to 28 Days', 'More than 28 Days', 'Unknown / Data Issue',
    ],
    ...rows,
  ];
}

/** Table 2e as laid out in the June 2026 release (two leading % columns). */
function nonUrgentSheet(rows) {
  return [
    ['Table 2e: Practice level summary of Non-Clinically Urgent appointments'],
    [],
    [
      ...BASE_COLS,
      '% non-urgent appointments 7 day', '% non-urgent appointments 14 day',
      'Same Day', '1 Day', '2 to 7 Days', '8  to 14 Days',
      '15  to 21 Days', '22  to 28 Days', 'More than 28 Days', 'Unknown / Data Issue',
    ],
    ...rows,
  ];
}

/** Pre-June-2026 Table 2d: a different measure, with no published % column. */
function legacySheet(rows) {
  return [
    ['Table 2d: appointments not usually booked in advance'],
    [],
    [
      ...BASE_COLS,
      'Same Day', '1 Day', '2 to 7 Days', '8  to 14 Days',
      '15  to 21 Days', '22  to 28 Days', 'More than 28 Days', 'Unknown / Data Quality',
    ],
    ...rows,
  ];
}

test('parses Table 2d and keeps the published same-day percentage', () => {
  const sheet = urgentSheet([
    [...practiceCols('A81001', 'DENSHAM'), 0.782608695652174, 18, 5, 0, 0, 0, 0, 0, 0],
  ]);

  const { data, national } = parseUrgencyWaitTable(sheet, 'urgent');

  assert.equal(Object.keys(data).length, 1);
  const p = data.A81001;
  assert.equal(p.total, 23);
  assert.equal(p.sameDay, 18);
  // Headline uses NHS England's published figure, which matches 18/23 exactly.
  assert.ok(Math.abs(p.sameDayPct - (18 / 23) * 100) < 1e-9);
  assert.ok(Math.abs(p.publishedSameDayPct - (18 / 23) * 100) < 1e-9);
  assert.equal(national.total, 23);
  assert.equal(national.practiceCount, 1);
});

test('parses Table 2e and keeps both published percentages', () => {
  const sheet = nonUrgentSheet([
    [...practiceCols('A81001', 'DENSHAM'), 0.337301587301587, 0.746031746031746, 76, 14, 80, 206, 105, 20, 3, 0],
  ]);

  const { data } = parseUrgencyWaitTable(sheet, 'nonUrgent');
  const p = data.A81001;

  assert.equal(p.total, 504);
  assert.ok(Math.abs(p.within7DaysPct - (170 / 504) * 100) < 1e-9);
  assert.ok(Math.abs(p.within14DaysPct - (376 / 504) * 100) < 1e-9);
  assert.ok(Math.abs(p.beyond14DaysPct - (128 / 504) * 100) < 1e-9);
});

test('ignores the pre-June-2026 Table 2d, which measured something else entirely', () => {
  // Up to May 2026 the same sheet name held "appointments not usually booked in
  // advance". Parsing it as clinically urgent would silently publish wrong numbers.
  const sheet = legacySheet([
    [...practiceCols('A81001', 'DENSHAM'), 177, 47, 174, 196, 90, 15, 3, 1],
  ]);

  const { data, national } = parseUrgencyWaitTable(sheet, 'urgent');
  assert.deepEqual(data, {});
  assert.equal(national, null);
});

test('returns empty results when the sheet is missing altogether', () => {
  assert.deepEqual(parseUrgencyWaitTable([], 'urgent'), { data: {}, national: null });
  assert.deepEqual(parseUrgencyWaitTable(undefined, 'nonUrgent'), { data: {}, national: null });
});

test('skips unmapped rows and excludes them from the national total', () => {
  const sheet = urgentSheet([
    [...practiceCols('A81001', 'DENSHAM'), 0.5, 10, 10, 0, 0, 0, 0, 0, 0],
    [...practiceCols('Unmapped', 'Unmapped'), 0.9, 90, 10, 0, 0, 0, 0, 0, 0],
  ]);

  const { data, national } = parseUrgencyWaitTable(sheet, 'urgent');
  assert.deepEqual(Object.keys(data), ['A81001']);
  assert.equal(national.total, 20);
  assert.equal(national.sameDayPct, 50);
});

test('summariseUrgencyWait derives rates when no published column exists', () => {
  const summary = summariseUrgencyWait({
    sameDay: 50, oneDay: 10, twoToSevenDays: 20, eightToFourteenDays: 10,
    fifteenToTwentyOneDays: 5, twentyTwoToTwentyEightDays: 3, moreThan28Days: 2, unknown: 0,
  });

  assert.equal(summary.total, 100);
  assert.equal(summary.sameDayPct, 50);
  assert.equal(summary.within7DaysPct, 80);
  assert.equal(summary.within14DaysPct, 90);
  assert.equal(summary.beyond14DaysPct, 10);
  assert.equal(summary.publishedSameDayPct, null);
});

test('an all-zero cohort yields null rates rather than a misleading 0%', () => {
  const summary = summariseUrgencyWait({
    sameDay: 0, oneDay: 0, twoToSevenDays: 0, eightToFourteenDays: 0,
    fifteenToTwentyOneDays: 0, twentyTwoToTwentyEightDays: 0, moreThan28Days: 0, unknown: 0,
  });

  assert.equal(summary.total, 0);
  assert.equal(summary.sameDayPct, null);
  assert.equal(summary.within7DaysPct, null);
});

test('PCN aggregation pools urgency counts rather than averaging practice rates', () => {
  const member = (ods, urgent, nonUrgent) => ({
    odsCode: ods,
    pcnCode: 'U1',
    pcnName: 'Test PCN',
    listSize: 5000,
    totalAppointments: 1000,
    urgentBookingWait: urgent,
    nonUrgentBookingWait: nonUrgent,
  });

  const wait = (sameDay, later) => summariseUrgencyWait({
    sameDay, oneDay: 0, twoToSevenDays: 0, eightToFourteenDays: 0,
    fifteenToTwentyOneDays: 0, twentyTwoToTwentyEightDays: 0, moreThan28Days: later, unknown: 0,
  });

  // 90/100 and 10/900: the pooled rate is 100/1000 = 10%, far from the 50% mean of rates.
  const agg = aggregateAppointmentRecord(
    [member('A1', wait(90, 10), null), member('A2', wait(10, 890), null)],
    { pcnCode: 'U1', pcnName: 'Test PCN' },
  );

  assert.equal(agg.urgentBookingWait.total, 1000);
  assert.equal(agg.urgentBookingWait.sameDay, 100);
  assert.equal(agg.urgentBookingWait.sameDayPct, 10);
  assert.equal(agg.urgentBookingWait.practicesWithData, 2);
  // No member reported the non-urgent cohort, so it stays null rather than becoming zero.
  assert.equal(agg.nonUrgentBookingWait, null);
});
