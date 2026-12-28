import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dashboardPoint, distribution, sortedValues, median, monthlyChange,
  lineSegments, chartValue, indexBase, measures,
  coverageLabel, historyCoverage, pooledContactRatio, sameReporters,
} from '../src/components/national/dashboardMetrics.js';
import { METRIC_SOURCES } from '../src/constants/caipMetricSources.js';

test('the dashboard covers each analysis metric and can navigate to its source', () => {
  assert.deepEqual(measures.map(([key]) => key).sort(), Object.keys(METRIC_SOURCES).sort());
});

// Three practices with 3,000 patients. Two of them, with 2,000, reported calls.
const partialPcn = (reporting = ['A', 'B']) => ({
  isPcnAggregate: true, memberCount: 3, listSize: 3000, hasStaffBreakdown: true, gpAppointments: 300,
  hasTelephonyData: false, inboundCalls: 500, answeredCalls: 400, missedCalls: 50, missedCallPct: null,
  telephony: { isPcnAggregate: true, practicesWithData: reporting.length, memberOdsCodes: reporting, listSize: 2000 },
  hasOCData: true, ocSubmissions: 60, ocClinicalSubmissions: 30,
  oc: { isPcnAggregate: true, practicesWithData: 3, memberOdsCodes: ['A', 'B', 'C'], listSize: 3000 },
});

test('a partly covered PCN shows its figures with their coverage, using only the reporting practices’ patients', () => {
  const point = dashboardPoint(partialPcn());
  assert.equal(point.inboundCalls, 500);
  assert.equal(point.missedCallPct, 10);
  assert.equal(point.inboundCallsPer1000, 250);
  assert.equal(chartValue(point, 'inboundCalls', 'Per 1,000'), 250);
  assert.equal(coverageLabel(point.calls), '2 of 3 practices');
  // Every practice reported online requests, so those need no label and use the whole list.
  assert.equal(coverageLabel(point.online), null);
  assert.equal(point.ocPer1000, 20);
  // This ratio mixes both sources, so the raw subtotals must not be combined.
  assert.equal(point.gpApptsPerCall, null);

  const unknownList = partialPcn();
  unknownList.telephony.listSize = null;
  assert.equal(dashboardPoint(unknownList).inboundCallsPer1000, null);
  assert.equal(chartValue(dashboardPoint(unknownList), 'inboundCalls', 'Per 1,000'), null);

  const none = dashboardPoint({ ...partialPcn(), telephony: null, inboundCalls: 0 });
  assert.equal(none.inboundCalls, null);
  assert.equal(none.missedCallPct, null);
  assert.equal(dashboardPoint({ gpAppointments: 0, hasStaffBreakdown: false }).gpAppointments, null);
});

test('months are compared only when the same practices reported', () => {
  const [ab, ba, ac] = [['A', 'B'], ['B', 'A'], ['A', 'C']].map(codes => dashboardPoint(partialPcn(codes)));
  assert.equal(sameReporters(ab, ba, 'inboundCalls'), true);
  assert.equal(sameReporters(ab, ac, 'inboundCalls'), false);
  assert.equal(sameReporters(ab, ac, 'ocSubmissions'), true);
  assert.equal(sameReporters(ab, ac, 'totalAppointments'), true);
  assert.equal(historyCoverage([ab, ba], ['totalAppointments', 'inboundCalls']), 'Calls cover 2 of 3 practices in every month.');
  assert.match(historyCoverage([ab, ac], ['inboundCalls']), /2 of 3 practices, and not always the same ones/);
  assert.equal(historyCoverage([ab, ac], ['totalAppointments', 'ocSubmissions']), null);
  const larger = dashboardPoint({ ...partialPcn(['A', 'B', 'D', 'E', 'F']), memberCount: 8 });
  assert.match(historyCoverage([larger, ab], ['inboundCalls']), /do not cover every practice in every month, and the PCN’s practices changed/);
});

test('appointments per contact are pooled from practices that reported both sources', () => {
  const member = { hasCalls: true, hasOnline: true, gpAppointments: 100, inboundCalls: 150, ocClinicalSubmissions: 50 };
  assert.equal(pooledContactRatio([member, member, { ...member, hasCalls: false, gpAppointments: 9999 }]), 0.5);
  assert.equal(pooledContactRatio([{ ...member, hasCalls: false }]), null);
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
