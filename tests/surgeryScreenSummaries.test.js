import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildNationalRankings,
  buildPracticeSummary,
  parseEnabledCodes,
  resolveEnabledPractices,
  titleCaseName,
} from '../scripts/lib/surgeryScreenSummaries.js';

test('parses practice and PCN codes from a loose list', () => {
  const codes = parseEnabledCodes(' c82040, U12563;C84086  c82040 bad-code ');
  assert.deepEqual(codes.practices, ['C82040', 'C84086']);
  assert.deepEqual(codes.pcns, ['U12563']);
  assert.deepEqual(codes.invalid, ['BAD-CODE']);
  assert.deepEqual(parseEnabledCodes(undefined), { practices: [], pcns: [], invalid: [] });
});

test('expands PCN codes and reports codes not in the data', () => {
  const pcnByPractice = new Map([
    ['C82040', 'U12563'],
    ['C84005', 'U12563'],
    ['A81001', 'U89141'],
  ]);
  const resolved = resolveEnabledPractices(
    { practices: ['A81001', 'C99999'], pcns: ['U12563', 'U00000'] },
    pcnByPractice,
  );
  assert.deepEqual(resolved.odsCodes, ['A81001', 'C82040', 'C84005']);
  assert.deepEqual(resolved.missing, ['C99999']);
  assert.deepEqual(resolved.emptyPcns, ['U00000']);
});

test('title-cases practice names but keeps acronyms', () => {
  assert.equal(titleCaseName('ORCHARD SURGERY'), 'Orchard Surgery');
  assert.equal(titleCaseName('RUSHCLIFFE PCN'), 'Rushcliffe PCN');
  assert.equal(titleCaseName('THE DENSHAM SURGERY'), 'The Densham Surgery');
  assert.equal(titleCaseName("ST. JOHN'S HOUSE OF HEALTH"), "St. John's House of Health");
  assert.equal(titleCaseName("O'BRIEN MEDICAL PRACTICE"), "O'Brien Medical Practice");
  assert.equal(titleCaseName('BINGHAM-ON-THE-HILL'), 'Bingham-On-The-Hill');
});

test('builds a patient summary from packed records', () => {
  const summary = buildPracticeSummary('C82040', {
    appointments: {
      month: '2026-07',
      record: [
        'U12563', 9169, 4852,
        [1277, 1574, 0, 260, 79],
        [1693, 314, 1034, 738, 439, 277, 357, 0],
        [3429, 35, 706, 592, 90],
        [2617, 2156, 79],
        [4428, 204, 220],
        [896, 114, 199, 38, 12, 10, 8, 0, 70.1644479248238, null, null],
        null,
      ],
    },
    telephony: { month: '2026-07', record: ['U12563', 9169, 6159, 3984, 1692, 342, 141, 342] },
    onlineConsultations: { month: '2026-06', record: ['U12563', 9169, 334, 168, 166, 0, 1] },
    workforce: {
      month: '2026-07',
      practice: {
        odsCode: 'C82040',
        gpName: 'ORCHARD SURGERY',
        pcnCode: 'U12563',
        pcnName: 'RUSHCLIFFE PCN',
        listSize: 9111,
        workforce: {
          records: [
            { roleGroup: 'GP_PARTNER', headcount: 3 },
            { roleGroup: 'GP_SALARIED', headcount: 3 },
            { roleGroup: 'GP_REGISTRAR', headcount: 3 },
            { roleGroup: 'NURSE', headcount: 3 },
            { roleGroup: 'RECEPTION', headcount: 9 },
          ],
          totals: { totalHeadcount: 31 },
        },
      },
    },
  }, '2026-09-11T00:00:00.000Z');

  assert.equal(summary.practiceName, 'Orchard Surgery');
  assert.equal(summary.latestMonth, '2026-07');
  assert.equal(summary.latestMonthLabel, 'July 2026');
  assert.equal(summary.appointments.total, 4852);
  assert.equal(summary.appointments.gp, 2617);
  assert.equal(summary.appointments.faceToFacePct, 70.7);
  assert.equal(summary.appointments.urgentSameDayPct, 70.2);
  assert.equal(summary.appointments.withinTwoWeeksPct, 77.9);
  assert.equal(summary.appointments.missed, 204);
  assert.equal(summary.telephony.callbacksMadePct, 100);
  assert.equal(summary.telephony.missedPct, 2.3);
  assert.equal(summary.onlineConsultations.month, '2026-06');
  assert.equal(summary.workforce.gps, 6);
  assert.equal(summary.workforce.gpRegistrars, 3);
  assert.equal(summary.workforce.totalHeadcount, 31);
});

test('omits datasets a practice has no data for', () => {
  const summary = buildPracticeSummary('X12345', {
    appointments: { month: '2026-07', record: undefined },
    telephony: { month: '2026-07', record: ['U1', 100, 0, 0, 0, 0, 0, 0] },
    onlineConsultations: { month: '2026-07', record: undefined },
    workforce: { month: '2026-07', practice: undefined },
  }, '2026-09-11T00:00:00.000Z');
  assert.equal(summary.appointments, null);
  assert.equal(summary.telephony, null);
  assert.equal(summary.workforce, null);
  assert.equal(summary.latestMonth, null);
  assert.equal(summary.practiceName, null);
});

// A national cohort: practice i has i% missed calls and i% urgent same-day.
function cohort(size, overrides = {}) {
  return Array.from({ length: size }, (_, i) => ({
    odsCode: `A${String(i).padStart(5, '0')}`,
    listSize: 5000,
    appointments: { total: 1000, urgentSameDayPct: (i / size) * 100 },
    telephony: { inboundCalls: 1000, missedPct: (i / size) * 100 },
    onlineConsultations: null,
    ...(overrides[i] || {}),
  }));
}

test('ranks practices nationally in the right direction', () => {
  const rankings = buildNationalRankings(cohort(1000));
  // Lowest missed calls is best; highest urgent same-day is best.
  assert.equal(rankings.get('A00000').missedCallsPct.rank, 1);
  assert.equal(rankings.get('A00000').missedCallsPct.topPct, 1);
  assert.equal(rankings.get('A00999').urgentSameDayPct.rank, 1);
  assert.equal(rankings.get('A00049').missedCallsPct.topPct, 5);
  assert.equal(rankings.get('A00049').missedCallsPct.of, 1000);
  assert.equal(rankings.get('A00500').missedCallsPct.nationalMedian, 50);
});

test('ties count against "top X%", and small or missing data is not ranked', () => {
  // 300 practices share the best missed-call rate: none may claim top 1%.
  const tied = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [
    i, { telephony: { inboundCalls: 1000, missedPct: 0 } },
  ]));
  tied[999] = { telephony: { inboundCalls: 20, missedPct: 0 } }; // too few calls
  const rankings = buildNationalRankings(cohort(1000, tied));
  assert.equal(rankings.get('A00000').missedCallsPct.rank, 1);
  assert.equal(rankings.get('A00000').missedCallsPct.topPct, 31);
  assert.equal(rankings.get('A00999').missedCallsPct, undefined);
  // Online consultations: no data anywhere, so no ranking at all.
  assert.equal(rankings.get('A00000').onlinePer1000, undefined);
  // Too few practices overall: nothing is published.
  assert.deepEqual(buildNationalRankings(cohort(100)).get('A00000'), {});
});
