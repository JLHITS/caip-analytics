/**
 * PCN Aggregation Utilities
 *
 * Builds synthetic "practice-like" records that aggregate every member practice
 * in a Primary Care Network (PCN), so the existing national-data views can render
 * PCN-level figures with minimal changes.
 *
 * Aggregation principle (chosen for statistical correctness):
 *   - Sum the absolute counts (appointments, calls, submissions, list size, WTE).
 *   - Recompute every derived rate/percentage from those summed totals, using the
 *     exact same formulas as the per-practice parsers.
 *   - For rate-only inputs with no underlying count, fall back to a list-size
 *     weighted average.
 *
 * The synthetic records carry `isPcnAggregate: true` and a synthetic ODS code
 * (`PCN-<pcnCode>`) so they slot into odsCode-keyed lookups without colliding
 * with real practices.
 */

import { aggregateWorkforcePractices } from './workforceParser.js';
import { summariseUrgencyWait } from './gpadUrgencyTables.js';
import { aggregateTimeOfDay } from './telephonyTimeOfDay.js';

export const PCN_ODS_PREFIX = 'PCN-';

export function makePcnOdsCode(pcnCode) {
  return `${PCN_ODS_PREFIX}${pcnCode}`;
}

export function isPcnOdsCode(code) {
  return typeof code === 'string' && code.startsWith(PCN_ODS_PREFIX);
}

/** Sum a set of numeric keys across records that expose them (ignoring null/NaN). */
function sumKeys(records, keys) {
  const out = {};
  keys.forEach((key) => {
    let sum = 0;
    let any = false;
    records.forEach((rec) => {
      const v = rec?.[key];
      if (v !== null && v !== undefined && !Number.isNaN(v)) {
        sum += v;
        any = true;
      }
    });
    out[key] = any ? sum : 0;
  });
  return out;
}

const pct = (numerator, denominator) =>
  denominator > 0 ? (numerator / denominator) * 100 : 0;

// ---------------------------------------------------------------------------
// Appointments
// ---------------------------------------------------------------------------

function aggregateCategoryBreakdown(members) {
  const present = members.filter((m) => m.categoryBreakdown);
  if (present.length === 0) return null;
  const out = {};
  present.forEach((m) => {
    Object.entries(m.categoryBreakdown).forEach(([label, value]) => {
      out[label] = (out[label] || 0) + (Number(value) || 0);
    });
  });
  return out;
}

function aggregateBookingWait(members) {
  const present = members.filter((m) => m.bookingWait);
  if (present.length === 0) return null;
  const w = sumKeys(
    present.map((m) => m.bookingWait),
    [
      'sameDay', 'oneDay', 'twoToSevenDays', 'eightToFourteenDays',
      'fifteenToTwentyOneDays', 'twentyTwoToTwentyEightDays', 'moreThan28Days', 'unknown',
    ],
  );
  const total = w.sameDay + w.oneDay + w.twoToSevenDays + w.eightToFourteenDays +
    w.fifteenToTwentyOneDays + w.twentyTwoToTwentyEightDays + w.moreThan28Days + w.unknown;
  w.total = total;
  w.sameDayPct = pct(w.sameDay, total);
  w.withinWeekPct = pct(w.sameDay + w.oneDay + w.twoToSevenDays, total);
  w.oneToSevenDaysPct = pct(w.oneDay + w.twoToSevenDays, total);
  w.eightToFourteenDaysPct = pct(w.eightToFourteenDays, total);
  w.fifteenToTwentyOneDaysPct = pct(w.fifteenToTwentyOneDays, total);
  w.twentyTwoToTwentyEightDaysPct = pct(w.twentyTwoToTwentyEightDays, total);
  w.twentyEightPlusDaysPct = pct(w.moreThan28Days, total);
  return w;
}

/**
 * Aggregate a GPAD urgency table (2d clinically urgent / 2e non-clinically urgent).
 * Percentages are recomputed from the summed day buckets rather than averaged, so a
 * PCN rate is the true pooled rate across its member practices. Returns null for
 * months published before these tables existed.
 */
function aggregateUrgencyWait(members, key) {
  const present = members.filter((m) => m[key]);
  if (present.length === 0) return null;
  const buckets = sumKeys(
    present.map((m) => m[key]),
    [
      'sameDay', 'oneDay', 'twoToSevenDays', 'eightToFourteenDays',
      'fifteenToTwentyOneDays', 'twentyTwoToTwentyEightDays', 'moreThan28Days', 'unknown',
    ],
  );
  return { ...summariseUrgencyWait(buckets), practicesWithData: present.length };
}

function aggregateModes(members) {
  const present = members.filter((m) => m.appointmentModes);
  if (present.length === 0) return null;
  const d = sumKeys(
    present.map((m) => m.appointmentModes),
    ['faceToFace', 'homeVisit', 'telephone', 'video', 'unknown'],
  );
  const total = d.faceToFace + d.homeVisit + d.telephone + d.video + d.unknown;
  d.total = total;
  d.faceToFacePct = pct(d.faceToFace, total);
  d.homeVisitPct = pct(d.homeVisit, total);
  d.telephonePct = pct(d.telephone, total);
  d.videoPct = pct(d.video, total);
  return d;
}

function aggregateStaff(members) {
  const present = members.filter((m) => m.staffBreakdown);
  if (present.length === 0) return null;
  const s = sumKeys(
    present.map((m) => m.staffBreakdown),
    ['gpAppointments', 'otherStaffAppointments', 'unknownStaff'],
  );
  const total = s.gpAppointments + s.otherStaffAppointments + s.unknownStaff;
  s.total = total;
  s.gpPct = pct(s.gpAppointments, total);
  s.otherStaffPct = pct(s.otherStaffAppointments, total);
  s.gpToOtherRatio = s.otherStaffAppointments > 0
    ? s.gpAppointments / s.otherStaffAppointments
    : null;
  return s;
}

function aggregateStatus(members) {
  const present = members.filter((m) => m.appointmentStatus);
  if (present.length === 0) return null;
  const s = sumKeys(
    present.map((m) => m.appointmentStatus),
    ['attended', 'dna', 'unknownStatus'],
  );
  const total = s.attended + s.dna + s.unknownStatus;
  s.total = total;
  s.attendedPct = pct(s.attended, total);
  s.dnaPct = pct(s.dna, total);
  return s;
}

/**
 * Build a synthetic appointment record for a PCN from its member practices.
 * @param {Array} members - member practice appointment records
 * @param {Object} meta - { pcnCode, pcnName, subICBCode, subICBName }
 */
export function aggregateAppointmentRecord(members, meta = {}) {
  if (!members || members.length === 0) return null;
  const listSize = members.reduce((sum, m) => sum + (m.listSize || 0), 0);
  const totalAppointments = members.reduce((sum, m) => sum + (m.totalAppointments || 0), 0);
  const sample = members[0];

  return {
    odsCode: makePcnOdsCode(meta.pcnCode || sample.pcnCode || ''),
    gpName: meta.pcnName || sample.pcnName || 'Unknown PCN',
    pcnCode: meta.pcnCode || sample.pcnCode || '',
    pcnName: meta.pcnName || sample.pcnName || '',
    subICBCode: meta.subICBCode || sample.subICBCode || '',
    subICBName: meta.subICBName || sample.subICBName || '',
    icbCode: meta.icbCode || sample.icbCode || '',
    icbName: meta.icbName || sample.icbName || '',
    isPcnAggregate: true,
    memberCount: members.length,
    memberOdsCodes: members.map((m) => m.odsCode),
    totalAppointments,
    listSize,
    appointmentsPer1000: listSize > 0 ? (totalAppointments / listSize) * 1000 : 0,
    categoryBreakdown: aggregateCategoryBreakdown(members),
    bookingWait: aggregateBookingWait(members),
    urgentBookingWait: aggregateUrgencyWait(members, 'urgentBookingWait'),
    nonUrgentBookingWait: aggregateUrgencyWait(members, 'nonUrgentBookingWait'),
    appointmentModes: aggregateModes(members),
    staffBreakdown: aggregateStaff(members),
    appointmentStatus: aggregateStatus(members),
  };
}

// ---------------------------------------------------------------------------
// Telephony
// ---------------------------------------------------------------------------

const TELEPHONY_BIN_KEYS = [
  'lessThan1Min', 'oneToTwoMin', 'twoToThreeMin', 'threeToFourMin',
  'durationLessThan1Min', 'durationOneToTwoMin', 'durationTwoToFiveMin', 'durationFivePlusMin',
];

function aggregateTelephonyBins(members, accessor) {
  const present = members.map(accessor).filter(Boolean);
  if (present.length === 0) return null;
  const sums = sumKeys(present, TELEPHONY_BIN_KEYS);
  // Recompute the percentage for each wait-time bin from its summed count.
  const waitTotal = sums.lessThan1Min + sums.oneToTwoMin + sums.twoToThreeMin + sums.threeToFourMin;
  const durTotal = sums.durationLessThan1Min + sums.durationOneToTwoMin +
    sums.durationTwoToFiveMin + sums.durationFivePlusMin;
  return {
    ...sums,
    lessThan1MinPct: pct(sums.lessThan1Min, waitTotal),
    oneToTwoMinPct: pct(sums.oneToTwoMin, waitTotal),
    twoToThreeMinPct: pct(sums.twoToThreeMin, waitTotal),
    threeToFourMinPct: pct(sums.threeToFourMin, waitTotal),
    durationLessThan1MinPct: pct(sums.durationLessThan1Min, durTotal),
    durationOneToTwoMinPct: pct(sums.durationOneToTwoMin, durTotal),
    durationTwoToFiveMinPct: pct(sums.durationTwoToFiveMin, durTotal),
    durationFivePlusMinPct: pct(sums.durationFivePlusMin, durTotal),
  };
}

/**
 * Build a synthetic telephony record for a PCN from its member telephony records.
 * `members` may contain nulls (practices with no telephony data); they are ignored.
 */
export function aggregateTelephonyRecord(members, meta = {}) {
  const present = (members || []).filter(Boolean);
  if (present.length === 0) return null;
  const c = sumKeys(present, ['inboundCalls', 'answered', 'missed']);
  // Only the full monthly files carry these two outcomes.
  const outcomes = ['endedDuringIVR', 'callbackRequested']
    .filter((key) => present.every((m) => Number.isFinite(m[key])));
  return {
    odsCode: makePcnOdsCode(meta.pcnCode || present[0].pcnCode || ''),
    gpName: meta.pcnName || present[0].pcnName || '',
    pcnName: meta.pcnName || present[0].pcnName || '',
    isPcnAggregate: true,
    practicesWithData: present.length,
    memberOdsCodes: present.map((m) => m.odsCode),
    // Patients of the practices that reported. Rates for a PCN with gaps need
    // this, not the whole PCN's list. Null if any reporting list is unknown.
    listSize: present.every((m) => m.listSize > 0)
      ? present.reduce((sum, m) => sum + m.listSize, 0)
      : null,
    ...sumKeys(present, outcomes),
    inboundCalls: c.inboundCalls,
    answered: c.answered,
    missed: c.missed,
    // answeredPct/missedPct are stored as fractions (0-1) by the parser.
    answeredPct: c.inboundCalls > 0 ? c.answered / c.inboundCalls : 0,
    missedPct: c.inboundCalls > 0 ? c.missed / c.inboundCalls : 0,
    waitTimeData: aggregateTelephonyBins(present, (m) => m.waitTimeData),
    missedWaitData: aggregateTelephonyBins(present, (m) => m.missedWaitData),
    // Table 4b (June 2026 onwards): pooled calls by time of day.
    timeOfDayData: aggregateTimeOfDay(present.map((m) => m.timeOfDayData)),
  };
}

// ---------------------------------------------------------------------------
// Online Consultations
// ---------------------------------------------------------------------------

export function aggregateOCRecord(members, meta = {}) {
  const present = (members || []).filter(Boolean);
  if (present.length === 0) return null;
  const c = sumKeys(present, ['submissions', 'totalSubmissions', 'clinicalSubmissions', 'adminSubmissions']);
  const submissions = c.submissions || c.totalSubmissions || 0;
  const otherSubmissions = Math.max(0, submissions - c.clinicalSubmissions - c.adminSubmissions);
  const listSize = present.reduce((sum, m) => sum + (m.listSize || 0), 0);
  return {
    odsCode: makePcnOdsCode(meta.pcnCode || present[0].pcnCode || ''),
    gpName: meta.pcnName || present[0].pcnName || '',
    pcnName: meta.pcnName || present[0].pcnName || '',
    isPcnAggregate: true,
    practicesWithData: present.length,
    memberOdsCodes: present.map((m) => m.odsCode),
    suppliers: [...new Set(present.flatMap((m) => m.suppliers || []))],
    submissions,
    totalSubmissions: submissions,
    clinicalSubmissions: c.clinicalSubmissions,
    adminSubmissions: c.adminSubmissions,
    otherSubmissions,
    listSize,
    ratePer1000: listSize > 0 ? (submissions / listSize) * 1000 : 0,
    clinicalPct: submissions > 0 ? c.clinicalSubmissions / submissions : 0,
    adminPct: submissions > 0 ? c.adminSubmissions / submissions : 0,
    otherPct: submissions > 0 ? otherSubmissions / submissions : 0,
    clinicalPer1000: listSize > 0 ? (c.clinicalSubmissions / listSize) * 1000 : 0,
    adminPer1000: listSize > 0 ? (c.adminSubmissions / listSize) * 1000 : 0,
    otherPer1000: listSize > 0 ? (otherSubmissions / listSize) * 1000 : 0,
  };
}

// ---------------------------------------------------------------------------
// Workforce
// ---------------------------------------------------------------------------

/**
 * Build a synthetic workforce record for a PCN, shaped like a single-practice
 * workforce record (`{ workforce: { totals }, listSize }`).
 */
export function aggregateWorkforceRecord(members, meta = {}) {
  const present = (members || []).filter(Boolean);
  if (present.length === 0) return null;
  const agg = aggregateWorkforcePractices(present);
  return {
    odsCode: makePcnOdsCode(meta.pcnCode || present[0].pcnCode || ''),
    gpName: meta.pcnName || present[0].pcnName || '',
    pcnName: meta.pcnName || present[0].pcnName || '',
    isPcnAggregate: true,
    practicesWithData: present.length,
    listSize: agg.listSize,
    workforce: {
      records: [],
      roleTotals: agg.roleTotals,
      totals: agg.totals,
    },
  };
}

// ---------------------------------------------------------------------------
// PCN directory / search
// ---------------------------------------------------------------------------

/**
 * Build the list of PCNs present in a month's appointment data, for search.
 * @returns {Array<{pcnCode,pcnName,subICBCode,subICBName,practiceCount,listSize}>}
 */
export function buildPcnDirectory(monthData) {
  const practices = monthData?.practices || [];
  const map = new Map();
  practices.forEach((p) => {
    const pcnCode = (p.pcnCode || '').trim();
    const pcnName = (p.pcnName || '').trim();
    if (!pcnCode && !pcnName) return;
    const key = pcnCode || pcnName;
    if (!map.has(key)) {
      map.set(key, {
        pcnCode,
        pcnName,
        subICBCode: p.subICBCode || '',
        subICBName: p.subICBName || '',
        icbCode: p.icbCode || '',
        icbName: p.icbName || '',
        practiceCount: 0,
        listSize: 0,
      });
    }
    const entry = map.get(key);
    entry.practiceCount += 1;
    entry.listSize += p.listSize || 0;
  });
  return Array.from(map.values()).sort((a, b) =>
    (a.pcnName || '').localeCompare(b.pcnName || ''));
}

/** Return the member practices belonging to a PCN within a month's data. */
export function getPcnMembers(monthData, pcnCode) {
  const practices = monthData?.practices || [];
  return practices.filter((p) => (p.pcnCode || '') === pcnCode);
}

/** Case-insensitive PCN search by name or code. */
export function searchPcns(directory, query, limit = 10) {
  if (!query || query.length < 2) return [];
  const q = query.toLowerCase();
  return directory
    .filter((pcn) =>
      (pcn.pcnName || '').toLowerCase().includes(q) ||
      (pcn.pcnCode || '').toLowerCase().includes(q))
    .slice(0, limit);
}

export default {
  PCN_ODS_PREFIX,
  makePcnOdsCode,
  isPcnOdsCode,
  aggregateAppointmentRecord,
  aggregateTelephonyRecord,
  aggregateOCRecord,
  aggregateWorkforceRecord,
  buildPcnDirectory,
  getPcnMembers,
  searchPcns,
};
