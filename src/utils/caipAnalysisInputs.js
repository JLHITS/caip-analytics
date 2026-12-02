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
import {
  aggregateAppointmentRecord,
  aggregateOCRecord,
  aggregateTelephonyRecord,
  aggregateWorkforceRecord,
} from './pcnAggregation.js';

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

/* ------------------------------------------------------------------------- *
 * Primary Care Networks
 *
 * A PCN is analysed as one pooled record built from its member practices
 * (src/utils/pcnAggregation.js) and benchmarked against every other PCN.
 * ------------------------------------------------------------------------- */

/**
 * One pooled record per PCN for a month, with the metrics the dashboard and
 * the CAIP prompt read. Each record keeps its telephony and online
 * consultation aggregates, and the ODS codes of its member practices.
 */
export function buildPcnAggregates({
  practices = [],
  telephonyByOds = new Map(),
  ocByOds = new Map(),
  month,
}) {
  const byPcn = new Map();
  practices.forEach(practice => {
    const code = (practice.pcnCode || '').trim();
    if (!code) return;
    if (!byPcn.has(code)) byPcn.set(code, []);
    byPcn.get(code).push(practice);
  });

  const records = [];
  byPcn.forEach((members, code) => {
    const supplementalMember = members
      .map(member => ocByOds.get(member.odsCode) || telephonyByOds.get(member.odsCode))
      .find(Boolean);
    const meta = {
      pcnCode: code,
      pcnName: members[0].pcnName,
      subICBCode: members[0].subICBCode,
      subICBName: members[0].subICBName,
      icbCode: supplementalMember?.icbCode || '',
      icbName: supplementalMember?.icbName || '',
    };
    const apptRec = aggregateAppointmentRecord(members, meta);
    const telRec = aggregateTelephonyRecord(members.map(member => telephonyByOds.get(member.odsCode)), meta);
    const ocRec = aggregateOCRecord(members.map(member => ocByOds.get(member.odsCode)), meta);
    const metrics = calculatePracticeMetrics(apptRec, telRec, ocRec, apptRec.listSize, month);
    metrics.ocClinicalSubmissions = ocRec ? (ocRec.clinicalSubmissions ?? 0) : null;
    records.push({
      ...apptRec,
      ...metrics,
      telephony: telRec,
      oc: ocRec,
    });
  });

  return records;
}

/** A PCN's pooled workforce record, or null when no member has workforce data. */
export function buildPcnWorkforceRecord({ memberOdsCodes = [], workforceByOds = new Map(), pcnCode, pcnName }) {
  const members = memberOdsCodes.map(odsCode => workforceByOds.get(odsCode)).filter(Boolean);
  if (members.length === 0) return null;
  return aggregateWorkforceRecord(members, { pcnCode, pcnName });
}

/**
 * The national distribution of every CAIP metric across PCNs, used to place a
 * PCN on a percentile. Workforce ratios use each PCN's pooled workforce.
 */
export function collectPcnNationalArrays({ practices = [], pcnAggregates = [], workforceByOds = new Map() }) {
  const baseArrays = collectNationalMetricArrays(pcnAggregates);
  const patientsPerGpWte = [];
  const patientsPerClinicalWte = [];

  if (workforceByOds.size > 0) {
    const workforceByPcn = new Map();
    practices.forEach(practice => {
      const code = (practice.pcnCode || '').trim();
      if (!code) return;
      const workforce = workforceByOds.get(practice.odsCode);
      if (!workforce) return;
      if (!workforceByPcn.has(code)) workforceByPcn.set(code, []);
      workforceByPcn.get(code).push(workforce);
    });
    workforceByPcn.forEach(members => {
      const aggregate = aggregateWorkforceRecord(members);
      const listSize = aggregate?.listSize || 0;
      const gpWte = aggregate?.workforce?.totals?.totalWteGP || 0;
      const clinicalWte = aggregate?.workforce?.totals?.totalWteClinical || 0;
      if (gpWte >= MIN_GP_WTE_FOR_WORKFORCE_BENCHMARK && listSize >= MIN_LIST_SIZE_FOR_WORKFORCE_BENCHMARK) {
        patientsPerGpWte.push(listSize / gpWte);
      }
      if (gpWte >= MIN_GP_WTE_FOR_WORKFORCE_BENCHMARK && clinicalWte > 0 && listSize >= MIN_LIST_SIZE_FOR_WORKFORCE_BENCHMARK) {
        patientsPerClinicalWte.push(listSize / clinicalWte);
      }
    });
  }

  return { ...baseArrays, patientsPerGpWte, patientsPerClinicalWte };
}

/**
 * The workforce figures the CAIP prompt uses for a PCN, from its pooled totals
 * (a pooled record carries totals, not the individual staff records).
 */
export function calculateCaipPcnWorkforceMetrics(pcnWorkforceRecord, dataMonth = null) {
  const totals = pcnWorkforceRecord?.workforce?.totals;
  if (!totals) return null;
  const derived = calculateDerivedWorkforceMetrics(totals, pcnWorkforceRecord.listSize || 0);
  return {
    dataMonth,
    gpWte: totals.totalWteGP || 0,
    clinicalWte: totals.totalWteClinical || 0,
    adminWte: totals.totalWteNonClinical || 0,
    totalWte: totals.totalWte || 0,
    patientsPerGpWte: derived.patientsPerGpWte,
    patientsPerClinicalWte: derived.patientsPerClinicalWte,
    hasWorkforceData: true,
  };
}

/**
 * Each member practice's own headline figures for the month, largest list
 * first, so a PCN analysis can see the variation its pooled figures hide.
 */
export function buildPcnMemberSummaries({
  memberOdsCodes = [],
  practiceByOds = new Map(),
  telephonyByOds = new Map(),
  ocByOds = new Map(),
  workforceByOds = new Map(),
  month,
}) {
  return memberOdsCodes.flatMap(odsCode => {
    const practice = practiceByOds.get(odsCode);
    if (!practice) return [];
    const listSize = practice.listSize || 0;
    const metrics = calculatePracticeMetrics(
      practice,
      telephonyByOds.get(odsCode) || null,
      ocByOds.get(odsCode) || null,
      listSize || null,
      month,
    );
    const gpWte = workforceByOds.get(odsCode)?.workforce?.totals?.totalWteGP || 0;
    return [{
      odsCode,
      name: practice.gpName || odsCode,
      listSize,
      gpApptsPer1000: metrics.gpApptsPer1000,
      gpApptPerDayPct: metrics.gpApptPerDayPct,
      dnaPct: metrics.dnaPct,
      sameDayPct: metrics.sameDayPct,
      missedCallPct: metrics.hasTelephonyData ? metrics.missedCallPct : null,
      ocPer1000: metrics.hasOCData && metrics.ocSubmissions && listSize
        ? (metrics.ocSubmissions / listSize) * 1000
        : null,
      patientsPerGpWte: gpWte >= MIN_GP_WTE_FOR_WORKFORCE_BENCHMARK && listSize > 0 ? listSize / gpWte : null,
    }];
  }).sort((a, b) => (b.listSize - a.listSize) || a.name.localeCompare(b.name));
}
