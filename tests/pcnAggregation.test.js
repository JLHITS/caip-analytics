import test from 'node:test';
import assert from 'node:assert/strict';

import {
  aggregateAppointmentRecord,
  aggregateTelephonyRecord,
  aggregateOCRecord,
  buildPcnDirectory,
  getPcnMembers,
  searchPcns,
  makePcnOdsCode,
  isPcnOdsCode,
} from '../src/utils/pcnAggregation.js';

function apptPractice(overrides = {}) {
  return {
    odsCode: 'A11111',
    gpName: 'Test Practice',
    pcnCode: 'U00001',
    pcnName: 'Test PCN',
    subICBCode: '01A',
    subICBName: 'Test Sub ICB',
    totalAppointments: 1000,
    listSize: 5000,
    appointmentsPer1000: 200,
    categoryBreakdown: { 'General Consultation Acute': 300, 'General Consultation Routine': 600 },
    bookingWait: {
      sameDay: 400, oneDay: 100, twoToSevenDays: 200, eightToFourteenDays: 100,
      fifteenToTwentyOneDays: 100, twentyTwoToTwentyEightDays: 50, moreThan28Days: 50, unknown: 0,
    },
    appointmentModes: { faceToFace: 600, homeVisit: 0, telephone: 300, video: 100, unknown: 0 },
    staffBreakdown: { gpAppointments: 600, otherStaffAppointments: 400, unknownStaff: 0 },
    appointmentStatus: { attended: 900, dna: 100, unknownStatus: 0 },
    ...overrides,
  };
}

test('appointment aggregation sums counts and recomputes rates', () => {
  const members = [
    apptPractice({ odsCode: 'A1', totalAppointments: 1000, listSize: 5000 }),
    apptPractice({
      odsCode: 'A2', totalAppointments: 3000, listSize: 5000,
      categoryBreakdown: { 'General Consultation Acute': 100, 'General Consultation Routine': 200 },
      bookingWait: {
        sameDay: 600, oneDay: 0, twoToSevenDays: 0, eightToFourteenDays: 0,
        fifteenToTwentyOneDays: 0, twentyTwoToTwentyEightDays: 0, moreThan28Days: 0, unknown: 0,
      },
      appointmentModes: { faceToFace: 1000, homeVisit: 0, telephone: 0, video: 0, unknown: 0 },
      staffBreakdown: { gpAppointments: 1000, otherStaffAppointments: 0, unknownStaff: 0 },
      appointmentStatus: { attended: 1000, dna: 0, unknownStatus: 0 },
    }),
  ];

  const agg = aggregateAppointmentRecord(members, { pcnCode: 'U00001', pcnName: 'Test PCN' });

  assert.equal(agg.isPcnAggregate, true);
  assert.equal(agg.odsCode, 'PCN-U00001');
  assert.equal(agg.memberCount, 2);
  assert.equal(agg.totalAppointments, 4000);
  assert.equal(agg.listSize, 10000);
  assert.equal(agg.appointmentsPer1000, 400); // 4000 / 10000 * 1000

  // Categories summed
  assert.equal(agg.categoryBreakdown['General Consultation Acute'], 400);
  assert.equal(agg.categoryBreakdown['General Consultation Routine'], 800);

  // Booking wait recomputed from summed counts: sameDay 400+600=1000 of total 1000+600=1600
  assert.equal(agg.bookingWait.sameDay, 1000);
  assert.equal(agg.bookingWait.total, 1600);
  assert.equal(agg.bookingWait.sameDayPct, 62.5);

  // Staff: gp 600+1000=1600 of 2000 => 80%
  assert.equal(agg.staffBreakdown.gpAppointments, 1600);
  assert.equal(agg.staffBreakdown.gpPct, 80);
  assert.equal(agg.staffBreakdown.gpToOtherRatio, 1600 / 400);

  // Status: dna 100 of 2000 => 5%
  assert.equal(agg.appointmentStatus.dna, 100);
  assert.equal(agg.appointmentStatus.dnaPct, 5);

  // Modes: f2f 600+1000=1600 of 2000 => 80%
  assert.equal(agg.appointmentModes.faceToFacePct, 80);
});

test('appointment aggregation includes published unknown staff and status counts', () => {
  const agg = aggregateAppointmentRecord([
    apptPractice({
      staffBreakdown: { gpAppointments: 60, otherStaffAppointments: 30, unknownStaff: 10 },
      appointmentStatus: { attended: 80, dna: 10, unknownStatus: 10 },
    }),
    apptPractice({
      staffBreakdown: { gpAppointments: 20, otherStaffAppointments: 60, unknownStaff: 20 },
      appointmentStatus: { attended: 70, dna: 20, unknownStatus: 10 },
    }),
  ]);

  assert.equal(agg.staffBreakdown.unknownStaff, 30);
  assert.equal(agg.staffBreakdown.total, 200);
  assert.equal(agg.staffBreakdown.gpPct, 40);
  assert.equal(agg.appointmentStatus.unknownStatus, 20);
  assert.equal(agg.appointmentStatus.total, 200);
  assert.equal(agg.appointmentStatus.dnaPct, 15);
});

test('aggregation does not weight equally - larger practice dominates totals', () => {
  // A small practice with 100% same-day and a huge practice with 0% same-day:
  // weighted result must lean toward the large practice, not 50/50.
  const small = apptPractice({
    odsCode: 'S', listSize: 1000, totalAppointments: 100,
    bookingWait: { sameDay: 100, oneDay: 0, twoToSevenDays: 0, eightToFourteenDays: 0, fifteenToTwentyOneDays: 0, twentyTwoToTwentyEightDays: 0, moreThan28Days: 0, unknown: 0 },
  });
  const large = apptPractice({
    odsCode: 'L', listSize: 20000, totalAppointments: 9900,
    bookingWait: { sameDay: 0, oneDay: 0, twoToSevenDays: 0, eightToFourteenDays: 0, fifteenToTwentyOneDays: 0, twentyTwoToTwentyEightDays: 0, moreThan28Days: 9900, unknown: 0 },
  });
  const agg = aggregateAppointmentRecord([small, large]);
  assert.ok(agg.bookingWait.sameDayPct < 2, `expected weighted same-day < 2%, got ${agg.bookingWait.sameDayPct}`);
});

test('telephony aggregation sums and recomputes fractional rates, skips nulls', () => {
  const members = [
    { odsCode: 'A1', pcnCode: 'U00001', pcnName: 'Test PCN', inboundCalls: 1000, answered: 900, missed: 100 },
    null,
    { odsCode: 'A2', pcnCode: 'U00001', pcnName: 'Test PCN', inboundCalls: 1000, answered: 700, missed: 300 },
  ];
  const agg = aggregateTelephonyRecord(members, { pcnCode: 'U00001', pcnName: 'Test PCN' });
  assert.equal(agg.practicesWithData, 2);
  assert.equal(agg.inboundCalls, 2000);
  assert.equal(agg.answered, 1600);
  assert.equal(agg.missed, 400);
  assert.equal(agg.missedPct, 0.2); // fraction
  assert.equal(agg.answeredPct, 0.8);
});

test('telephony aggregation returns null when no member has data', () => {
  assert.equal(aggregateTelephonyRecord([null, null]), null);
  assert.equal(aggregateTelephonyRecord([]), null);
});

test('telephony aggregation pools time-of-day figures, weighting rates by answered calls', () => {
  const tod = (peakAnswered, peakWithin2MinPct) => ({
    totalInbound: 1000,
    totalAnswered: 800,
    totalWithin2MinPct: 0.6,
    coreInbound: 900,
    coreAnswered: 750,
    coreWithin2MinPct: 0.6,
    peakInbound: 300,
    peakAnswered,
    peakWithin2MinPct,
  });
  const members = [
    { odsCode: 'A1', inboundCalls: 1000, answered: 800, missed: 100, timeOfDayData: tod(100, 0.9) },
    { odsCode: 'A2', inboundCalls: 1000, answered: 800, missed: 100, timeOfDayData: tod(300, 0.5) },
    // A May 2026 record has no Table 4b figures and contributes none.
    { odsCode: 'A3', inboundCalls: 500, answered: 400, missed: 50 },
  ];
  const agg = aggregateTelephonyRecord(members, { pcnCode: 'U00001', pcnName: 'Test PCN' });
  assert.equal(agg.timeOfDayData.practicesWithData, 2);
  assert.equal(agg.timeOfDayData.peakInbound, 600);
  assert.equal(agg.timeOfDayData.peakAnswered, 400);
  assert.equal(agg.timeOfDayData.peakWithin2MinPct, (100 * 0.9 + 300 * 0.5) / 400);
  assert.equal(aggregateTelephonyRecord([members[2]]).timeOfDayData, null);
});

test('telephony aggregation keeps who reported, their patients and the published call outcomes', () => {
  const a = { odsCode: 'A', inboundCalls: 100, answered: 70, missed: 10, endedDuringIVR: 15, callbackRequested: 5, listSize: 1000 };
  const b = { odsCode: 'B', inboundCalls: 200, answered: 150, missed: 20, endedDuringIVR: 25, callbackRequested: 5, listSize: 3000 };
  const agg = aggregateTelephonyRecord([a, null, b]);
  assert.deepEqual(agg.memberOdsCodes, ['A', 'B']);
  assert.equal(agg.listSize, 4000);
  assert.equal(agg.endedDuringIVR, 40);
  assert.equal(agg.callbackRequested, 10);

  // Compact history has neither outcome, and one unknown list makes the total unknown.
  const history = aggregateTelephonyRecord([a, { odsCode: 'C', inboundCalls: 50, answered: 40, missed: 5 }]);
  assert.equal(history.listSize, null);
  assert.equal('endedDuringIVR' in history, false);
});

test('OC aggregation lists each supplier once', () => {
  const record = (odsCode, suppliers) => ({ odsCode, submissions: 10, listSize: 1000, suppliers });
  assert.deepEqual(aggregateOCRecord([record('A', ['TPP']), record('B', ['TPP', 'ACCURX LIMITED']), record('C')]).suppliers, ['TPP', 'ACCURX LIMITED']);
});

test('OC aggregation sums submissions and recomputes per-1000 + clinical split', () => {
  const members = [
    { odsCode: 'A1', pcnCode: 'U00001', pcnName: 'P', submissions: 500, clinicalSubmissions: 300, adminSubmissions: 150, listSize: 5000 },
    { odsCode: 'A2', pcnCode: 'U00001', pcnName: 'P', submissions: 500, clinicalSubmissions: 200, adminSubmissions: 100, listSize: 5000 },
  ];
  const agg = aggregateOCRecord(members, { pcnCode: 'U00001', pcnName: 'P' });
  assert.equal(agg.submissions, 1000);
  assert.equal(agg.clinicalSubmissions, 500);
  assert.equal(agg.listSize, 10000);
  assert.equal(agg.ratePer1000, 100); // 1000 / 10000 * 1000
  assert.equal(agg.clinicalPct, 0.5);
  assert.equal(agg.otherSubmissions, 1000 - 500 - 250);
});

test('buildPcnDirectory groups practices and counts members', () => {
  const monthData = {
    practices: [
      { odsCode: 'A1', pcnCode: 'U1', pcnName: 'PCN One', subICBCode: '01A', listSize: 5000 },
      { odsCode: 'A2', pcnCode: 'U1', pcnName: 'PCN One', subICBCode: '01A', listSize: 3000 },
      { odsCode: 'B1', pcnCode: 'U2', pcnName: 'PCN Two', subICBCode: '01A', listSize: 4000 },
      { odsCode: 'X', pcnCode: '', pcnName: '', listSize: 100 },
    ],
  };
  const dir = buildPcnDirectory(monthData);
  assert.equal(dir.length, 2);
  const one = dir.find((d) => d.pcnCode === 'U1');
  assert.equal(one.practiceCount, 2);
  assert.equal(one.listSize, 8000);
});

test('getPcnMembers and searchPcns', () => {
  const monthData = {
    practices: [
      { odsCode: 'A1', pcnCode: 'U1', pcnName: 'Rushcliffe PCN', listSize: 5000 },
      { odsCode: 'A2', pcnCode: 'U1', pcnName: 'Rushcliffe PCN', listSize: 3000 },
      { odsCode: 'B1', pcnCode: 'U2', pcnName: 'Nottingham West PCN', listSize: 4000 },
    ],
  };
  assert.equal(getPcnMembers(monthData, 'U1').length, 2);
  const dir = buildPcnDirectory(monthData);
  assert.equal(searchPcns(dir, 'rush').length, 1);
  assert.equal(searchPcns(dir, 'pcn').length, 2);
  assert.equal(searchPcns(dir, 'u2').length, 1);
});

test('pcn ods code helpers', () => {
  assert.equal(makePcnOdsCode('U1'), 'PCN-U1');
  assert.equal(isPcnOdsCode('PCN-U1'), true);
  assert.equal(isPcnOdsCode('A11111'), false);
});
