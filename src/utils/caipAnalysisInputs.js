/**
 * CAIP Analysis inputs.
 *
 * The figures a CAIP Analysis prompt is built from, computed from the national
 * datasets. The dashboard (src/components/NationalDemandCapacity.jsx) and the
 * scheduled monthly runs (api/_lib/caipNationalData.js) both use these helpers,
 * so an analysis generated on the page and one generated overnight describe a
 * practice with exactly the same numbers.
 *
 * Everything here is pure and free of browser APIs so it also runs on the server.
 */

import { calculatePracticeMetrics, collectNationalMetricArrays } from './demandCapacityMetrics.js';
import {
  buildRoleTotals,
  calculateDerivedWorkforceMetrics,
  calculateWorkforceTotals,
} from './workforceMetrics.js';

// Practices below these sizes are left out of the workforce percentile
// distributions, matching the Workforce tab's national spectrum.
const MIN_LIST_SIZE_FOR_WORKFORCE_BENCHMARK = 1000;
const MIN_GP_WTE_FOR_WORKFORCE_BENCHMARK = 0.5;

/** Empty buckets for the three prior months a CAIP trend compares against. */
export const createHistoricalMetricBuckets = () => ({
  gpApptsPerCall: [],
  gpApptsPer1000: [],
  gpApptPerDayPct: [],
  gpApptOrOCPerDayPct: [],
  otherApptPerDayPct: [],
  dnaPct: [],
  sameDayPct: [],
  urgentSameDayPct: [],
  nonUrgentWithin7DaysPct: [],
  nonUrgentWithin14DaysPct: [],
  inboundCallsPer1000: [],
  missedCallPct: [],
  ocPer1000: [],
});

/** Add one prior month's metrics to the trend buckets. */
export const appendHistoricalMetrics = (target, metrics, population) => {
  if (metrics.gpApptsPerCall != null) target.gpApptsPerCall.push(metrics.gpApptsPerCall);
  if (metrics.gpApptsPer1000 != null) target.gpApptsPer1000.push(metrics.gpApptsPer1000);
  if (metrics.gpApptPerDayPct != null) target.gpApptPerDayPct.push(metrics.gpApptPerDayPct);
  if (metrics.gpApptOrOCPerDayPct != null) {
    target.gpApptOrOCPerDayPct.push(metrics.gpApptOrOCPerDayPct);
  }
  if (metrics.otherApptPerDayPct != null) target.otherApptPerDayPct.push(metrics.otherApptPerDayPct);
  if (metrics.dnaPct != null) target.dnaPct.push(metrics.dnaPct);
  if (metrics.sameDayPct != null) target.sameDayPct.push(metrics.sameDayPct);
  if (metrics.urgentSameDayPct != null) target.urgentSameDayPct.push(metrics.urgentSameDayPct);
  if (metrics.nonUrgentWithin7DaysPct != null) {
    target.nonUrgentWithin7DaysPct.push(metrics.nonUrgentWithin7DaysPct);
  }
  if (metrics.nonUrgentWithin14DaysPct != null) {
    target.nonUrgentWithin14DaysPct.push(metrics.nonUrgentWithin14DaysPct);
  }
  if (metrics.hasTelephonyData && metrics.inboundCalls && population) {
    target.inboundCallsPer1000.push((metrics.inboundCalls / population) * 1000);
  }
  if (metrics.missedCallPct != null) target.missedCallPct.push(metrics.missedCallPct);
  if (metrics.hasOCData && metrics.ocSubmissions && population) {
    target.ocPer1000.push((metrics.ocSubmissions / population) * 1000);
  }
};

/**
 * One practice's metrics for the selected month, with the extra raw counts the
 * CAIP prompt reads (medical OC submissions, inbound and answered calls).
 */
export function calculateCaipPracticeMetrics(practice, telephony, oc, month) {
  const population = practice?.listSize || null;
  const metrics = calculatePracticeMetrics(practice, telephony, oc, population, month);
  metrics.ocClinicalSubmissions = oc ? (oc.clinicalSubmissions ?? 0) : null;
  metrics.inboundCalls = telephony ? (telephony.inboundCalls ?? 0) : null;
  metrics.answeredCalls = telephony ? (telephony.answered ?? 0) : null;
  return metrics;
}

/**
 * The national distribution of every CAIP metric for one month, across all
 * practices, used to place a practice on a percentile. Workforce ratios are
 * included only for practices large enough to benchmark meaningfully.
 */
export function collectPracticeNationalArrays({
  practices = [],
  telephonyByOds = new Map(),
  ocByOds = new Map(),
  workforceByOds = new Map(),
  month,
}) {
  const allMetrics = practices.map(practice => {
    const population = practice.listSize || null;
    const practiceTelephony = telephonyByOds.get(practice.odsCode) || null;
    const practiceOC = ocByOds.get(practice.odsCode) || null;
    const metrics = calculatePracticeMetrics(practice, practiceTelephony, practiceOC, population, month);
    metrics.ocClinicalSubmissions = practiceOC ? (practiceOC.clinicalSubmissions ?? 0) : null;
    return metrics;
  });

  const baseArrays = collectNationalMetricArrays(allMetrics);
  const patientsPerGpWte = [];
  const patientsPerClinicalWte = [];

  if (workforceByOds.size > 0) {
    practices.forEach(practice => {
      const workforcePractice = workforceByOds.get(practice.odsCode);
      if (!workforcePractice?.workforce?.totals) return;
      const listSize = practice.listSize || workforcePractice.listSize || 0;
      const gpWte = workforcePractice.workforce.totals.totalWteGP || 0;
      const clinicalWte = workforcePractice.workforce.totals.totalWteClinical || 0;
      const benchmarked = gpWte >= MIN_GP_WTE_FOR_WORKFORCE_BENCHMARK
        && listSize >= MIN_LIST_SIZE_FOR_WORKFORCE_BENCHMARK;
      if (benchmarked) patientsPerGpWte.push(listSize / gpWte);
      if (benchmarked && clinicalWte > 0) patientsPerClinicalWte.push(listSize / clinicalWte);
    });
  }

  return { ...baseArrays, patientsPerGpWte, patientsPerClinicalWte };
}

/**
 * England-level urgency rates for a month (GPAD Tables 2d/2e). These are pooled
 * rates recomputed from summed day buckets across every practice, not an average
 * of practice rates, so they match NHS England's published England figures.
 * Null for months released before the urgency tables existed.
 */
export function calculateNationalUrgency(monthData) {
  const national = monthData?.national;
  if (!national?.urgentBookingWait && !national?.nonUrgentBookingWait) return null;

  const urgent = national.urgentBookingWait || null;
  const nonUrgent = national.nonUrgentBookingWait || null;
  const totalAppointments = (monthData.practices || [])
    .reduce((sum, practice) => sum + (practice.totalAppointments || 0), 0);

  return {
    urgent,
    nonUrgent,
    totalAppointments,
    // Share of the England appointment book that the two urgency cohorts cover.
    coveragePct: totalAppointments > 0
      ? (((urgent?.total || 0) + (nonUrgent?.total || 0)) / totalAppointments) * 100
      : null,
  };
}

/**
 * The workforce figures the CAIP prompt uses for one practice, derived from its
 * workforce snapshot record exactly as the Workforce tab derives them.
 */
export function calculateCaipWorkforceMetrics(workforcePractice, dataMonth = null) {
  if (!workforcePractice) return null;
  const roleTotals = buildRoleTotals(workforcePractice.workforce?.records || []);
  const totals = workforcePractice.workforce?.totals
    ? calculateWorkforceTotals(roleTotals, {
      arrsOtherWte: workforcePractice.workforce.totals.arrsOtherWte,
      arrsOtherHeadcount: workforcePractice.workforce.totals.arrsOtherHeadcount,
    })
    : calculateWorkforceTotals(roleTotals);
  const derived = calculateDerivedWorkforceMetrics(totals, workforcePractice.listSize || 0);
  return {
    dataMonth,
    gpWte: totals?.totalWteGP || 0,
    clinicalWte: totals?.totalWteClinical || 0,
    adminWte: totals?.totalWteNonClinical || 0,
    totalWte: totals?.totalWte || 0,
    patientsPerGpWte: derived.patientsPerGpWte,
    patientsPerClinicalWte: derived.patientsPerClinicalWte,
    hasWorkforceData: true,
  };
}
