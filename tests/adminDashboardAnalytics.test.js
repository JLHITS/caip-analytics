import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyticsDay,
  resolveAnalyticsRange,
  inAnalyticsRange,
  buildNationalActivity,
  filterNationalActivity,
  firstActivityDay,
  activityTotals,
  activityBreakdown,
  lifetimeBreakdown,
  buildActivitySeries,
} from '../src/utils/adminDashboardAnalytics.js';

const now = new Date('2026-09-28T14:00:00Z');
const practices = [
  {
    odsCode: 'A1',
    gpName: 'Oak Surgery',
    icbName: 'North ICB',
    pcnName: 'North PCN',
    count: 900,
    lastUsed: new Date('2026-09-28T10:00:00Z'),
  },
];
const usage = [
  { id: 'old', odsCode: 'A1', createdAt: '2025-11-12T12:00:00Z' },
  { id: 'spring', odsCode: 'A1', createdAt: '2026-04-01T00:10:00Z' },
  { id: 'sept-start', odsCode: 'A1', createdAt: '2026-08-31T23:30:00Z' },
  { id: 'sept-end', odsCode: 'A1', createdAt: '2026-09-28T10:00:00Z' },
  { id: 'local', eventType: 'local_tool', tool: 'gsf', createdAt: '2026-09-20T12:00:00Z' },
];
const analyses = [{ id: 'ai', odsCode: 'A1', createdAt: '2026-09-10T12:00:00Z' }];
const records = buildNationalActivity(usage, analyses, practices);
const coverage = {
  check: firstActivityDay(records, 'check'),
  analysis: firstActivityDay(records, 'analysis'),
};
const rangeFor = (timeframe) =>
  resolveAnalyticsRange({ timeframe, now, earliestDay: firstActivityDay(records) });
const seriesFor = (timeframe) =>
  buildActivitySeries(filterNationalActivity(records, rangeFor(timeframe)), rangeFor(timeframe), {
    coverage,
  });

test('September counts agree across All time, 6 months and 12 months and never use cumulative counts', () => {
  for (const timeframe of ['all', '6m', '12m']) {
    const series = seriesFor(timeframe);
    const index = series.buckets.findIndex((bucket) => bucket.key === '2026-09-01');
    assert.equal(series.checks[index], 2, timeframe);
    assert.equal(series.analyses[index], 1, timeframe);
  }
  assert.equal(activityTotals(filterNationalActivity(records, rangeFor('all'))).checks, 4);
  assert.equal(lifetimeBreakdown(practices, 'icb')[0].checks, 900);
});

test('6 and 12 months show exactly that many calendar months, including months without dated history', () => {
  const six = seriesFor('6m');
  assert.equal(six.buckets.length, 6);
  assert.equal(six.buckets[0].key, '2026-04-01');
  const twelve = seriesFor('12m');
  assert.equal(twelve.buckets.length, 12);
  assert.equal(twelve.buckets[0].key, '2025-10-01');
  assert.equal(twelve.buckets.at(-1).label, 'Sep 2026');
  assert.equal(twelve.checks[0], null);
  assert.equal(twelve.checks[2], 0);
  assert.equal(twelve.analyses[10], null);
  assert.equal(twelve.buckets.at(-1).partial, true);
});

test('month arithmetic handles leap years and month ends without skipping or overflowing months', () => {
  for (const date of ['2024-02-29T12:00:00Z', '2026-03-31T12:00:00Z', '2026-01-31T12:00:00Z']) {
    const range = resolveAnalyticsRange({ timeframe: '12m', now: new Date(date) });
    const series = buildActivitySeries([], range);
    assert.equal(series.buckets.length, 12);
    assert.equal(new Set(series.buckets.map((bucket) => bucket.key)).size, 12);
    assert.equal(series.buckets.at(-1).key.slice(0, 7), date.slice(0, 7));
  }
});

test('daily presets include the entire first UK calendar day, with no extra day', () => {
  const range = rangeFor('7d');
  assert.equal(range.start, '2026-09-22');
  assert.equal(inAnalyticsRange('2026-09-21T23:00:00Z', range), true);
  assert.equal(inAnalyticsRange('2026-09-21T22:59:59.999Z', range), false);
  assert.equal(buildActivitySeries([], range).buckets.length, 7);
});

test('custom ranges include both complete UK dates and mark partial monthly buckets', () => {
  const range = resolveAnalyticsRange({
    timeframe: 'custom',
    customStart: '2026-09-10',
    customEnd: '2026-09-20',
    now,
  });
  assert.equal(inAnalyticsRange('2026-09-09T23:00:00Z', range), true);
  assert.equal(inAnalyticsRange('2026-09-20T22:59:59.999Z', range), true);
  assert.equal(inAnalyticsRange('2026-09-20T23:00:00Z', range), false);
  const series = buildActivitySeries(records, range, { groupBy: 'month', coverage });
  assert.deepEqual(series.buckets[0], {
    key: '2026-09-01',
    label: 'Sep 2026',
    start: '2026-09-10',
    end: '2026-09-20',
    partial: true,
  });
  assert.deepEqual(series.checks, [0]);
  assert.deepEqual(series.analyses, [1]);
});

test('missing, impossible and reversed custom dates are invalid, not empty valid reports', () => {
  for (const [customStart, customEnd] of [
    ['', ''],
    ['2026-02-31', '2026-03-10'],
    ['2026-09-20', '2026-09-10'],
  ]) {
    const range = resolveAnalyticsRange({ timeframe: 'custom', customStart, customEnd, now });
    assert.equal(range.valid, false);
    assert.ok(range.error);
    assert.deepEqual(filterNationalActivity(records, range), []);
    assert.deepEqual(buildActivitySeries(records, range).buckets, []);
  }
});

test('UK boundaries stay consistent over British Summer Time changes', () => {
  assert.equal(analyticsDay('2026-08-31T23:30:00Z'), '2026-09-01');
  assert.equal(analyticsDay('2026-10-25T23:30:00Z'), '2026-10-25');
  const range = resolveAnalyticsRange({ timeframe: '7d', now: new Date('2026-10-27T12:00:00Z') });
  assert.equal(range.start, '2026-10-21');
  assert.equal(buildActivitySeries([], range).buckets.length, 7);
});

test('KPIs, chart sums and organisation breakdowns reconcile under combined filters', () => {
  const selected = filterNationalActivity(records, rangeFor('6m'), {
    icb: 'North ICB',
    pcn: 'North PCN',
    practice: '  a1  ',
  });
  const totals = activityTotals(selected);
  const series = buildActivitySeries(selected, rangeFor('6m'), { coverage });
  assert.equal(totals.checks, 3);
  assert.equal(totals.analyses, 1);
  assert.equal(
    series.checks.reduce((sum, value) => sum + value, 0),
    totals.checks,
  );
  assert.equal(
    series.analyses.reduce((sum, value) => sum + value, 0),
    totals.analyses,
  );
  for (const dimension of ['practice', 'pcn', 'icb']) {
    const rows = activityBreakdown(selected, dimension);
    assert.equal(rows[0].total, totals.checks + totals.analyses);
  }
  assert.equal(filterNationalActivity(records, rangeFor('all'), { icb: 'Elsewhere' }).length, 0);
});

test('practice grouping uses ODS identity and historical organisation metadata takes precedence', () => {
  const data = buildNationalActivity(
    [
      { odsCode: 'A1', gpName: 'Shared name', icbName: 'Historic ICB', createdAt: now },
      { odsCode: 'A2', gpName: 'Shared name', createdAt: now },
      { odsCode: 'A1', gpName: 'Renamed practice', createdAt: now },
    ],
    [],
    practices,
  );
  assert.equal(data[0].icbName, 'Historic ICB');
  const rows = activityBreakdown(data, 'practice');
  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.key === 'A1').checks, 2);
});

test('invalid and future event dates are excluded consistently and Firestore Dates are supported', () => {
  const data = buildNationalActivity([
    { createdAt: null },
    { createdAt: 'invalid' },
    { createdAt: '2026-10-01T12:00:00Z' },
    { createdAt: { toDate: () => now } },
  ]);
  assert.equal(filterNationalActivity(data, rangeFor('all')).length, 1);
});

test('weekly buckets include partial boundary weeks and never count events outside the selected dates', () => {
  const range = resolveAnalyticsRange({
    timeframe: 'custom',
    customStart: '2026-09-10',
    customEnd: '2026-09-20',
    now,
  });
  const series = buildActivitySeries(records, range, { groupBy: 'week', coverage });
  assert.equal(series.buckets[0].key, '2026-09-07');
  assert.equal(series.buckets[0].partial, true);
  assert.equal(series.buckets.at(-1).end, '2026-09-20');
  assert.equal(
    series.analyses.reduce((sum, value) => sum + value, 0),
    1,
  );
});
