import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TELEPHONY_TREND_LAYOUT,
  buildTelephonySnapshot,
  buildTelephonyTrendArtifact,
  compareTelephonySnapshotToTrendArtifact,
  hydrateTelephonyTrendRecord,
  summariseTelephonyNational,
  validateTelephonySnapshot,
  validateTelephonyTrendArtifact,
} from '../src/data/supplementalDataSchema.js';

const timeOfDayData = {
  totalInbound: 9269,
  totalAnswered: 5308,
  totalWithin2MinPct: 0.532,
  coreInbound: 8652,
  coreAnswered: 5291,
  coreWithin2MinPct: 0.531,
  peakInbound: 2437,
  peakAnswered: 1567,
  peakWithin2MinPct: 0.539,
};

const practice = (overrides = {}) => ({
  odsCode: 'D81004',
  gpName: 'ALCONBURY SURGERY',
  pcnCode: 'U89554',
  listSize: 6000,
  inboundCalls: 9269,
  answered: 5308,
  endedDuringIVR: 1000,
  callbackRequested: 200,
  missed: 800,
  callbackMade: 190,
  waitTimeData: null,
  missedWaitData: null,
  ...overrides,
});

const monthData = (dataMonth, practices, national = { inboundCalls: 27160966, answered: 15675776 }) => ({
  dataMonth,
  practices,
  national,
});

test('time-of-day figures survive the snapshot and compact trend round trip', () => {
  const snapshot = buildTelephonySnapshot(monthData('August 2026', [practice({ timeOfDayData })]));
  assert.deepEqual(snapshot.practices[0].timeOfDayData, timeOfDayData);

  const trend = buildTelephonyTrendArtifact(snapshot);
  assert.deepEqual(trend.layout, TELEPHONY_TREND_LAYOUT);
  assert.deepEqual(compareTelephonySnapshotToTrendArtifact(snapshot, trend), []);

  const hydrated = hydrateTelephonyTrendRecord('D81004', trend.records.D81004);
  assert.deepEqual(hydrated.timeOfDayData, timeOfDayData);
  assert.equal(hydrated.inboundCalls, 9269);
});

test('months before Table 4b keep their snapshot shape and hydrate without time-of-day data', () => {
  const snapshot = buildTelephonySnapshot(monthData('May 2026', [practice()]));
  assert.equal(Object.hasOwn(snapshot.practices[0], 'timeOfDayData'), false);

  const trend = buildTelephonyTrendArtifact(snapshot);
  assert.deepEqual(trend.records.D81004.slice(8), Array(9).fill(null));
  assert.equal(hydrateTelephonyTrendRecord('D81004', trend.records.D81004).timeOfDayData, null);
});

test('trend artifacts written before the time-of-day fields still load', () => {
  const legacyRecord = ['U89554', 6000, 9269, 5308, 1000, 200, 800, 190];
  const hydrated = hydrateTelephonyTrendRecord('D81004', legacyRecord);
  assert.equal(hydrated.answered, 5308);
  assert.equal(hydrated.timeOfDayData, null);

  const legacyArtifact = {
    schema: 'caip.app/telephony-trend-counts',
    version: 1,
    month: '2026-05',
    label: 'May 2026',
    dataMonth: 'May 2026',
    layout: TELEPHONY_TREND_LAYOUT.slice(0, 8),
    records: { D81004: legacyRecord },
  };
  assert.deepEqual(validateTelephonyTrendArtifact(legacyArtifact), []);
  assert.throws(() => hydrateTelephonyTrendRecord('D81004', legacyRecord.slice(0, 5)), /expected 17 values/);
});

test('snapshot validation rejects impossible time-of-day values', () => {
  const snapshot = buildTelephonySnapshot(monthData('August 2026', [practice({ timeOfDayData })]));
  snapshot.practices[0].timeOfDayData = { ...timeOfDayData, peakWithin2MinPct: 1.4, coreInbound: -1 };
  const errors = validateTelephonySnapshot(snapshot);
  assert.ok(errors.some((error) => /peakWithin2MinPct must be a fraction/.test(error)));
  assert.ok(errors.some((error) => /coreInbound must be a non-negative number/.test(error)));
});

test('the national index summary carries the Table 4b national row when published', () => {
  const national = { inboundCalls: 100, answered: 60, timeOfDay: { ...timeOfDayData } };
  assert.deepEqual(summariseTelephonyNational(national).timeOfDay, timeOfDayData);
  assert.equal(Object.hasOwn(summariseTelephonyNational({ inboundCalls: 100, answered: 60 }), 'timeOfDay'), false);
});
