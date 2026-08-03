import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculatePracticeMetrics,
  resolveGpAppointmentOrOcValue,
} from '../src/utils/demandCapacityMetrics.js';

const appointment = {
  totalAppointments: 150,
  listSize: 1000,
  staffBreakdown: { gpAppointments: 100, otherStaffAppointments: 50 },
};

test('missing supplemental records remain null rather than becoming published zeroes', () => {
  const metrics = calculatePracticeMetrics(
    appointment,
    null,
    null,
    appointment.listSize,
    'June 2026',
  );

  assert.equal(metrics.callsPer1000, null);
  assert.equal(metrics.missedCallsPer1000, null);
  assert.equal(metrics.gpApptOrOCPerDayPct, null);
  assert.equal(metrics.gpApptOrOCPer1000, null);
  assert.equal(metrics.gpApptsPerCall, null);
  assert.equal(metrics.inboundCalls, null);
  assert.equal(metrics.ocSubmissions, null);
});

test('published zero supplemental records remain valid zeroes', () => {
  const metrics = calculatePracticeMetrics(
    appointment,
    { inboundCalls: 0, answered: 0, missed: 0, missedPct: null },
    { submissions: 0, clinicalSubmissions: 0 },
    appointment.listSize,
    'June 2026',
  );

  assert.equal(metrics.callsPer1000, 0);
  assert.equal(metrics.missedCallsPer1000, 0);
  assert.equal(metrics.gpApptOrOCPer1000, 100);
  assert.equal(metrics.ocSubmissions, 0);
  assert.equal(metrics.hasTelephonyData, true);
  assert.equal(metrics.hasOCData, true);
});

test('combined GP and OC history falls back only before OC publication', () => {
  assert.equal(resolveGpAppointmentOrOcValue({
    gpApptOrOCPerDayPct: null,
    gpApptPerDayPct: 1.25,
    ocDataStatus: 'not-published',
  }), 1.25);
  assert.equal(resolveGpAppointmentOrOcValue({
    gpApptOrOCPerDayPct: null,
    gpApptPerDayPct: 1.25,
    ocDataStatus: 'gap',
  }), null);
  assert.equal(resolveGpAppointmentOrOcValue({
    gpApptOrOCPerDayPct: 0,
    gpApptPerDayPct: 1.25,
    ocDataStatus: 'available',
  }), 0);
});
