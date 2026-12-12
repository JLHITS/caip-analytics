import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dashboardPoint, distribution, sortedValues, median, monthlyChange,
  lineSegments, chartValue, indexBase, measures,
} from '../src/components/national/dashboardMetrics.js';
import { METRIC_SOURCES } from '../src/constants/caipMetricSources.js';

test('the dashboard covers each analysis metric and can navigate to its source', () => {
  assert.deepEqual(measures.map(([key]) => key).sort(), Object.keys(METRIC_SOURCES).sort());
});

test('partial PCN coverage does not pass raw subtotals off as complete data', () => {
  const partial = dashboardPoint({
    isPcnAggregate: true, listSize: 2000,
    hasStaffBreakdown: true, gpAppointments: 300,
    hasTelephonyData: false, inboundCalls: 500, missedCallPct: 10,
    hasOCData: false, ocSubmissions: 20, ocClinicalSubmissions: 10,
  });
  assert.equal(partial.gpAppointments, 300);
  for (const key of ['ocSubmissions', 'ocMedicalPct', 'inboundCalls', 'missedCallPct', 'ocPer1000', 'gpApptsPerCall']) {
    assert.equal(partial[key], null);
  }
  assert.equal(dashboardPoint({ gpAppointments: 0, hasStaffBreakdown: false }).gpAppointments, null);
});

test('missing months break the line, preserve calendar positions and never create false deltas', () => {
  const id = n => n;
  const segments = lineSegments([10, 0, null, 20, undefined, NaN, 40], id, id);
  assert.deepEqual(segments.map(s => s.map(p => p.x)), [[0, 1], [3], [6]]);
  assert.equal(monthlyChange(15, null, true), null);
  assert.equal(monthlyChange(10, 0, false), null);
  assert.equal(monthlyChange(0, 10, false), -100);
  assert.equal(monthlyChange(0, 10, true), -10);
  assert.equal(monthlyChange(15, 10, false), 50);
});

test('chart conversion uses each month’s registered list and working days, retaining actual zeros', () => {
  const point = dashboardPoint({
    month: 'October 2026', hasTelephonyData: true, inboundCalls: 220,
    hasOCData: true, ocSubmissions: 110, ocClinicalSubmissions: 0, listSize: 2000,
  });
  assert.equal(chartValue(point, 'inboundCalls', 'Per working day'), 10);
  assert.equal(chartValue(point, 'inboundCalls', 'Per 1,000'), 110);
  assert.equal(chartValue({ ...point, listSize: 0 }, 'inboundCalls', 'Per 1,000'), null);
  assert.equal(point.ocPer1000, 55);
  assert.equal(point.ocMedicalPct, 0);
  assert.equal(chartValue(point, 'ocClinicalSubmissions', 'Monthly'), 0);
});

test('the index uses a shared baseline and leaves unpublished series blank', () => {
  const data = [{ phone: null, visits: 80 }, { phone: 0, visits: 90 }, { phone: 30, visits: 100 }];
  const base = indexBase(data, ['phone', 'visits', 'online']);
  assert.equal(base, data[2]);
  assert.equal(chartValue(data[0], 'visits', 'Indexed', base), 80);
  assert.equal(chartValue(data[0], 'phone', 'Indexed', base), null);
  assert.equal(chartValue(data[1], 'phone', 'Indexed', base), 0);
  assert.equal(chartValue(data[2], 'online', 'Indexed', base), null);
});

test('the national distribution keeps ties, zeros and outliers without changing its input', () => {
  const values = [1, 0, null, 1, 2, Number.NaN, Infinity];
  const sorted = sortedValues(values);
  assert.deepEqual(sorted, [0, 1, 1, 2]);
  assert.equal(values[0], 1);
  assert.equal(median(sorted), 1);
  assert.equal(median([1, 3]), 2);
  assert.equal(median([]), null);
  const { bins } = distribution([...Array(100).fill(0.5), 200], 2);
  assert.equal(bins.reduce((a, b) => a + b), 101);
  assert.equal(bins.at(-1), 1);
  assert.equal(distribution([0, 0, 0], 0).bins[0], 3);
});
