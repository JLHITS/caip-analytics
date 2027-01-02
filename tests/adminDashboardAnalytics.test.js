import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { lifetimeLookUps, usageActivity, usageOverview } from '../api/_lib/usageReports.js';
import {
  activityGrouping, analyticsDay, buildActivitySeries, inAnalyticsRange, resolveAnalyticsRange,
} from '../src/utils/adminDashboardAnalytics.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const now = new Date('2026-09-28T14:00:00Z');

let db;

const addEvents = (events) => Promise.all(events.map(([createdAt, { kind = 'look_up', odsCode = 'A1', practice, pcn, icb } = {}]) => db.query(
  'INSERT INTO app.usage_events (created_at, kind, ods_code, practice_name, pcn_name, icb_name) VALUES ($1, $2, $3, $4, $5, $6)',
  [createdAt, kind, odsCode, practice ?? null, pcn ?? null, icb ?? null],
)));

/** One practice looked up 900 times over the years, with five dated events. */
async function addOakSurgery() {
  await db.query(`
    INSERT INTO app.practice_usage (ods_code, practice_name, pcn_name, icb_name, look_ups, last_used_at)
    VALUES ('A1', 'Oak Surgery', 'North PCN', 'North ICB', 900, '2026-09-28T10:00:00Z')
  `);
  await addEvents([
    ['2025-11-12T12:00:00Z'],
    ['2026-04-01T00:10:00Z'],
    ['2026-08-31T23:30:00Z'],
    ['2026-09-28T10:00:00Z'],
    ['2026-09-10T12:00:00Z', { kind: 'analysis' }],
  ]);
}

/** What the dashboard shows for a period: its range, its figures and its chart. */
async function report(period, { groupBy, dimension = 'icb', ...filters } = {}) {
  const { firstDays } = await usageOverview(db);
  const range = resolveAnalyticsRange({ now, earliestDay: [firstDays.check, firstDays.analysis].filter(Boolean).sort()[0], ...period });
  const grouping = activityGrouping(range, groupBy);
  const activity = await usageActivity(db, { from: range.allTime ? null : range.start, to: range.end, grouping, dimension, ...filters });
  return { range, ...activity, series: buildActivitySeries(activity.periods, range, { grouping, firstDays }) };
}

const sum = (values) => values.reduce((total, value) => total + value, 0);

before(async () => { db = await createTestDatabase(); });
beforeEach(() => db.exec('TRUNCATE app.usage_events, app.practice_usage'));

test('September counts agree across All time, 6 months and 12 months and never use cumulative counts', async () => {
  await addOakSurgery();
  for (const timeframe of ['all', '6m', '12m']) {
    const { series } = await report({ timeframe });
    const index = series.buckets.findIndex((bucket) => bucket.key === '2026-09-01');
    assert.equal(series.checks[index], 2, timeframe);
    assert.equal(series.analyses[index], 1, timeframe);
  }
  assert.equal((await report({ timeframe: 'all' })).totals.checks, 4);
  assert.deepEqual(await lifetimeLookUps(db, { dimension: 'icb' }), [{ name: 'North ICB', checks: 900, lastDay: '2026-09-28' }]);
});

test('6 and 12 months show exactly that many calendar months, including months without dated history', async () => {
  await addOakSurgery();
  const { series: six } = await report({ timeframe: '6m' });
  assert.equal(six.buckets.length, 6);
  assert.equal(six.buckets[0].key, '2026-04-01');
  const { series: twelve } = await report({ timeframe: '12m' });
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
    const { buckets } = buildActivitySeries([], range, { grouping: activityGrouping(range), firstDays: {} });
    assert.equal(buckets.length, 12);
    assert.equal(new Set(buckets.map((bucket) => bucket.key)).size, 12);
    assert.equal(buckets.at(-1).key.slice(0, 7), date.slice(0, 7));
  }
});

test('daily presets include the entire first UK calendar day, with no extra day', async () => {
  await addEvents([['2026-09-21T23:00:00Z'], ['2026-09-21T22:59:59.999Z']]);
  const { range, totals, series } = await report({ timeframe: '7d' });
  assert.equal(range.start, '2026-09-22');
  assert.equal(inAnalyticsRange('2026-09-21T23:00:00Z', range), true);
  assert.equal(inAnalyticsRange('2026-09-21T22:59:59.999Z', range), false);
  assert.equal(totals.checks, 1);
  assert.equal(series.buckets.length, 7);
  assert.equal(series.checks[0], 1);
});

test('custom ranges include both complete UK dates and mark partial monthly buckets', async () => {
  await addOakSurgery();
  const period = { timeframe: 'custom', customStart: '2026-09-10', customEnd: '2026-09-20' };
  const { range, series } = await report(period, { groupBy: 'month' });
  assert.equal(inAnalyticsRange('2026-09-09T23:00:00Z', range), true);
  assert.equal(inAnalyticsRange('2026-09-20T22:59:59.999Z', range), true);
  assert.equal(inAnalyticsRange('2026-09-20T23:00:00Z', range), false);
  assert.deepEqual(series.buckets, [{
    key: '2026-09-01', label: 'Sep 2026', start: '2026-09-10', end: '2026-09-20', partial: true,
  }]);
  assert.deepEqual(series.checks, [0]);
  assert.deepEqual(series.analyses, [1]);

  await addEvents([['2026-09-09T23:00:00Z'], ['2026-09-20T22:59:59.999Z'], ['2026-09-20T23:00:00Z']]);
  assert.equal((await report(period)).totals.checks, 2);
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
    assert.equal(inAnalyticsRange(now, range), false);
  }
});

test('UK boundaries stay consistent over British Summer Time changes', async () => {
  assert.equal(analyticsDay('2026-08-31T23:30:00Z'), '2026-09-01');
  assert.equal(analyticsDay('2026-10-25T23:30:00Z'), '2026-10-25');
  await addEvents([['2026-10-20T22:59:00Z'], ['2026-10-20T23:00:00Z'], ['2026-10-24T22:59:00Z'], ['2026-10-24T23:00:00Z'], ['2026-10-25T23:59:00Z'], ['2026-10-26T00:00:00Z']]);
  const { range, series } = await report({ timeframe: '7d', now: new Date('2026-10-27T12:00:00Z') });
  assert.equal(range.start, '2026-10-21');
  assert.equal(series.buckets.length, 7);
  assert.deepEqual(series.checks, [1, 0, 0, 1, 2, 1, 0]);
});

test('KPIs, chart sums and organisation breakdowns reconcile under combined filters', async () => {
  await addOakSurgery();
  const filters = { icb: 'North ICB', pcn: 'North PCN', practice: '  a1  ' };
  for (const dimension of ['practice', 'pcn', 'icb']) {
    const { totals, series, organisations } = await report({ timeframe: '6m' }, { dimension, ...filters });
    assert.deepEqual(totals, { checks: 3, analyses: 1, practices: 1, pcns: 1, icbs: 1 });
    assert.equal(sum(series.checks), totals.checks);
    assert.equal(sum(series.analyses), totals.analyses);
    assert.equal(organisations[0].checks + organisations[0].analyses, totals.checks + totals.analyses);
  }
  for (const nothing of [{ icb: 'Elsewhere' }, { pcn: 'Elsewhere' }, { practice: '%' }]) {
    const { totals, periods, organisations } = await report({ timeframe: 'all' }, nothing);
    assert.deepEqual([totals.checks, totals.analyses, periods, organisations], [0, 0, [], []]);
  }
});

test('practice grouping uses ODS identity and historical organisation metadata takes precedence', async () => {
  await addOakSurgery();
  await db.exec('TRUNCATE app.usage_events');
  await addEvents([
    ['2026-09-01T12:00:00Z', { practice: 'Shared name', icb: 'Historic ICB' }],
    ['2026-09-01T12:00:00Z', { odsCode: 'A2', practice: 'Shared name' }],
    ['2026-09-02T12:00:00Z', { practice: 'Renamed practice' }],
    ['2026-09-03T12:00:00Z', { practice: 'Name on an analysis', kind: 'analysis' }],
    ['2026-09-04T12:00:00Z', { odsCode: null }],
  ]);
  const { organisations: practices } = await report({ timeframe: 'all' }, { dimension: 'practice' });
  assert.deepEqual(practices, [
    { key: 'A1', odsCode: 'A1', name: 'Renamed practice', checks: 2, analyses: 1, lastDay: '2026-09-03' },
    { key: 'A2', odsCode: 'A2', name: 'Shared name', checks: 1, analyses: 0, lastDay: '2026-09-01' },
    { key: 'Unknown', odsCode: null, name: 'Unknown', checks: 1, analyses: 0, lastDay: '2026-09-04' },
  ]);

  const { organisations: icbs } = await report({ timeframe: 'all' });
  assert.deepEqual(icbs.map(({ name, checks }) => [name, checks]), [['North ICB', 1], ['Unknown', 2], ['Historic ICB', 1]]);
});

test('future events are left out of every period', async () => {
  await addEvents([['2026-09-28T14:00:00Z'], ['2026-09-29T00:00:00+01:00'], ['2026-10-01T12:00:00Z']]);
  for (const timeframe of ['7d', '12m', 'all']) assert.equal((await report({ timeframe })).totals.checks, 1, timeframe);
});

test('weekly buckets include partial boundary weeks and never count events outside the selected dates', async () => {
  await addOakSurgery();
  await addEvents([['2026-09-08T12:00:00Z', { kind: 'analysis' }], ['2026-09-21T12:00:00Z', { kind: 'analysis' }]]);
  const { series } = await report({ timeframe: 'custom', customStart: '2026-09-10', customEnd: '2026-09-20' }, { groupBy: 'week' });
  assert.equal(series.buckets[0].key, '2026-09-07');
  assert.equal(series.buckets[0].partial, true);
  assert.equal(series.buckets.at(-1).end, '2026-09-20');
  assert.equal(sum(series.analyses), 1);
});

test('the chart is grouped to suit the length of the period', () => {
  const custom = (customStart, customEnd) => resolveAnalyticsRange({ timeframe: 'custom', customStart, customEnd, now });
  assert.equal(activityGrouping(custom('2026-08-01', '2026-08-31')), 'day');
  assert.equal(activityGrouping(custom('2026-08-01', '2026-09-01')), 'week');
  assert.equal(activityGrouping(custom('2026-06-01', '2026-08-31')), 'week');
  assert.equal(activityGrouping(custom('2026-06-01', '2026-09-01')), 'month');
  assert.equal(activityGrouping(resolveAnalyticsRange({ timeframe: '7d', now })), 'day');
  assert.equal(activityGrouping(resolveAnalyticsRange({ timeframe: 'all', earliestDay: '2026-09-27', now })), 'month');
  assert.equal(activityGrouping(custom('2026-06-01', '2026-09-01'), 'day'), 'day');
});

test('the dashboard starts with the lifetime counters, the first days and the PCNs of each ICB', async () => {
  await addOakSurgery();
  await addEvents([['2026-09-01T12:00:00Z', { odsCode: 'B2', pcn: 'South PCN', icb: 'South ICB' }], ['2026-09-01T12:00:00Z', { odsCode: 'C3' }]]);
  const { lifetime, firstDays, networks } = await usageOverview(db);
  assert.equal(lifetime.practices, 1);
  assert.deepEqual(firstDays, { check: '2025-11-12', analysis: '2026-09-10', tool: null });
  assert.deepEqual(networks.sort((a, b) => String(a.icb).localeCompare(String(b.icb))), [
    { icb: 'North ICB', pcns: ['North PCN'] },
    { icb: null, pcns: [] },
    { icb: 'South ICB', pcns: ['South PCN'] },
  ]);
});
