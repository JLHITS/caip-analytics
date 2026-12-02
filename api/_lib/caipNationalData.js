// Builds CAIP Analysis prompts on the server for the scheduled monthly runs.
//
// The browser builds the same prompt on the national dashboard from the same
// published v2 artifacts. Both go through src/utils/caipAnalysisInputs.js and
// src/utils/caipAnalysisPrompt.js, so a scheduled analysis sees exactly the
// figures a user would see for that practice and month.
//
// Artifacts are read over HTTPS from the deployed site (they are static files
// on the CDN and far too large to bundle into a function).

import process from 'node:process';
import { buildCAIPPrompts, getPreviousMonths } from '../../src/utils/caipAnalysisPrompt.js';
import {
  appendHistoricalMetrics,
  calculateCaipPracticeMetrics,
  calculateCaipWorkforceMetrics,
  calculateNationalUrgency,
  collectPracticeNationalArrays,
  createHistoricalMetricBuckets,
} from '../../src/utils/caipAnalysisInputs.js';
import { calculatePracticeMetrics } from '../../src/utils/demandCapacityMetrics.js';
import {
  hydrateAppointmentTrendRecord,
  isoMonthToLabel,
  monthLabelToIso,
} from '../../src/data/appointmentTrendSchema.js';
import {
  hydrateOnlineConsultationsTrendRecord,
  hydrateTelephonyTrendRecord,
} from '../../src/data/supplementalDataSchema.js';
import { buildAnalysisEvidence } from '../../src/utils/nationalAnalysisPresentation.js';
import { getAppUrl } from './sendEmail.js';

const INDEX_PATHS = Object.freeze({
  appointments: '/data/v2/appointments/index.json',
  telephony: '/data/v2/telephony/index.json',
  oc: '/data/v2/online-consultations/index.json',
  workforce: '/data/v2/workforce/index.json',
});

const USER_AGENT = 'caip-analytics-scheduler (+https://caip.app)';

export class NationalDataError extends Error {
  constructor(message, code = 'national-data-error') {
    super(message);
    this.name = 'NationalDataError';
    this.code = code;
  }
}

/** Where the published data is read from: the deployed site unless overridden. */
export function getDataOrigin(env = process.env) {
  return String(env.CAIP_DATA_ORIGIN || getAppUrl()).replace(/\/$/, '');
}

function createFetchJson(origin, fetchImpl) {
  return async (path) => {
    if (typeof path !== 'string' || !path.startsWith('/data/') || path.split('/').includes('..')) {
      throw new NationalDataError(`Refusing to load an unexpected data path: ${path}`, 'invalid-path');
    }
    let response;
    try {
      response = await fetchImpl(`${origin}${path}`, { headers: { 'User-Agent': USER_AGENT } });
    } catch (error) {
      throw new NationalDataError(`Could not reach ${origin}${path}: ${error.message}`, 'network-error');
    }
    if (!response.ok) {
      throw new NationalDataError(`${origin}${path} returned HTTP ${response.status}`, 'http-error');
    }
    try {
      return await response.json();
    } catch {
      throw new NationalDataError(`${origin}${path} is not valid JSON`, 'invalid-json');
    }
  };
}

const entryFor = (index, monthId) => (index?.months || []).find(entry => entry.id === monthId) || null;

/** The newest appointment month the deployed site publishes, e.g. { id: '2026-10', label: 'October 2026' }. */
export async function loadLatestDataMonth({ origin = getDataOrigin(), fetchImpl = fetch } = {}) {
  const index = await createFetchJson(origin, fetchImpl)(INDEX_PATHS.appointments);
  const entry = entryFor(index, index?.latest) || index?.months?.at(-1);
  if (!entry) throw new NationalDataError('The appointment index lists no months.', 'empty-index');
  return { id: entry.id, label: entry.label };
}

function checkSnapshot(snapshot, label, dataset) {
  if (!snapshot || snapshot.dataMonth !== label || !Array.isArray(snapshot.practices)) {
    throw new NationalDataError(`The ${dataset} snapshot for ${label} is missing or does not match its index.`, 'invalid-snapshot');
  }
  return snapshot;
}

const byOds = practices => new Map((practices || []).map(practice => [practice.odsCode, practice]));

/**
 * Load everything needed to build CAIP prompts for one data month: the full
 * snapshots for that month and the compact trend artifacts for the three
 * months before it. Telephony, online consultation and workforce data are used
 * only when published for that exact month, as on the dashboard.
 */
export async function loadCaipNationalContext({ month, origin = getDataOrigin(), fetchImpl = fetch } = {}) {
  const fetchJson = createFetchJson(origin, fetchImpl);
  const [appointmentsIndex, telephonyIndex, ocIndex, workforceIndex] = await Promise.all([
    fetchJson(INDEX_PATHS.appointments),
    fetchJson(INDEX_PATHS.telephony),
    fetchJson(INDEX_PATHS.oc),
    fetchJson(INDEX_PATHS.workforce),
  ]);

  const monthId = month ? monthLabelToIso(month) : appointmentsIndex.latest;
  const label = isoMonthToLabel(monthId);
  const appointmentEntry = entryFor(appointmentsIndex, monthId);
  if (!appointmentEntry) {
    throw new NationalDataError(`Appointment data is not published for ${label}.`, 'month-not-indexed');
  }
  const telephonyEntry = entryFor(telephonyIndex, monthId);
  const ocEntry = entryFor(ocIndex, monthId);
  const workforceEntry = entryFor(workforceIndex, monthId);

  const [appointments, telephony, oc, workforce] = await Promise.all([
    fetchJson(appointmentEntry.snapshot.url).then(data => checkSnapshot(data, label, 'appointment')),
    telephonyEntry ? fetchJson(telephonyEntry.snapshot.url).then(data => checkSnapshot(data, label, 'telephony')) : null,
    ocEntry ? fetchJson(ocEntry.snapshot.url).then(data => checkSnapshot(data, label, 'online consultation')) : null,
    workforceEntry ? fetchJson(workforceEntry.snapshot.url).then(data => checkSnapshot(data, label, 'workforce')) : null,
  ]);

  // Prior months come from the compact trend artifacts, exactly as the
  // dashboard's practice history does.
  const history = await Promise.all(getPreviousMonths(label, 3).map(async (historyLabel) => {
    const historyId = monthLabelToIso(historyLabel);
    const appointmentTrend = entryFor(appointmentsIndex, historyId)?.trend;
    const telephonyTrend = entryFor(telephonyIndex, historyId)?.trend;
    const ocTrend = entryFor(ocIndex, historyId)?.trend;
    const [appointmentArtifact, telephonyArtifact, ocArtifact] = await Promise.all([
      appointmentTrend ? fetchJson(appointmentTrend.url) : null,
      telephonyTrend ? fetchJson(telephonyTrend.url) : null,
      ocTrend ? fetchJson(ocTrend.url) : null,
    ]);
    return {
      label: historyLabel,
      appointments: appointmentArtifact?.records || null,
      telephony: telephonyArtifact?.records || null,
      oc: ocArtifact?.records || null,
    };
  }));

  const telephonyByOds = byOds(telephony?.practices);
  const ocByOds = byOds(oc?.practices);
  const workforceByOds = byOds(workforce?.practices);

  return {
    month: label,
    monthId,
    practiceByOds: byOds(appointments.practices),
    telephonyByOds,
    ocByOds,
    workforceByOds,
    nationalArrays: collectPracticeNationalArrays({
      practices: appointments.practices,
      telephonyByOds,
      ocByOds,
      workforceByOds,
      month: label,
    }),
    nationalUrgency: calculateNationalUrgency(appointments),
    history,
  };
}

function historicalMetricsFor(context, odsCode) {
  const buckets = createHistoricalMetricBuckets();
  context.history.forEach(({ label, appointments, telephony, oc }) => {
    const packed = appointments?.[odsCode];
    if (!packed) return;
    const record = hydrateAppointmentTrendRecord(odsCode, packed);
    const telephonyRecord = telephony?.[odsCode] ? hydrateTelephonyTrendRecord(odsCode, telephony[odsCode]) : null;
    const ocRecord = oc?.[odsCode] ? hydrateOnlineConsultationsTrendRecord(odsCode, oc[odsCode]) : null;
    const metrics = calculatePracticeMetrics(record, telephonyRecord, ocRecord, record.listSize || null, label);
    appendHistoricalMetrics(buckets, metrics, record.listSize || null);
  });
  return buckets;
}

/**
 * The prompts for one practice, plus the figures that sit beside the findings
 * in the emailed report. Null when the practice is not in this month's data
 * (for example it has closed or merged).
 */
export function buildPracticeAnalysisRequest(context, odsCode) {
  const ods = String(odsCode || '').trim().toUpperCase();
  const practice = context.practiceByOds.get(ods);
  if (!practice) return null;

  const telephony = context.telephonyByOds.get(ods) || null;
  const oc = context.ocByOds.get(ods) || null;
  const metrics = { ...practice, ...calculateCaipPracticeMetrics(practice, telephony, oc, context.month) };
  const workforceMetrics = calculateCaipWorkforceMetrics(context.workforceByOds.get(ods), context.month);

  const { systemPrompt, userPrompt } = buildCAIPPrompts({
    practiceName: practice.gpName,
    listSize: metrics.listSize || practice.listSize,
    metrics,
    nationalArrays: context.nationalArrays,
    historicalMetrics: historicalMetricsFor(context, ods),
    workforceMetrics,
    nationalUrgency: context.nationalUrgency,
    hasTelephonyData: metrics.hasTelephonyData,
    hasOCData: metrics.hasOCData,
    hasWorkforceData: Boolean(workforceMetrics),
  });

  const evidence = buildAnalysisEvidence(metrics, context.nationalArrays, workforceMetrics)
    .map(({ key, value, percentile }) => ({ key, value, percentile }));

  return {
    odsCode: ods,
    practiceName: practice.gpName || ods,
    pcnName: practice.pcnName || '',
    icbName: oc?.icbName || telephony?.icbName || practice.icbName || practice.subICBName || '',
    month: context.month,
    systemPrompt,
    userPrompt,
    evidence,
  };
}
