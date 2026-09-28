import { isoMonthToLabel, monthLabelToIso } from './appointmentTrendSchema.js';
import { TIME_OF_DAY_FIELDS, normaliseTimeOfDay } from '../utils/telephonyTimeOfDay.js';

/**
 * Browser-safe storage contracts for the smaller national-data datasets.
 *
 * Build-time code and runtime loaders deliberately share these packers and
 * hydrators. Filesystem, hashing and compression concerns live under scripts/.
 */

export const TELEPHONY_SNAPSHOT_SCHEMA_ID = 'caip.app/telephony-snapshot';
export const TELEPHONY_TREND_SCHEMA_ID = 'caip.app/telephony-trend-counts';
export const ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID =
  'caip.app/online-consultations-snapshot';
export const ONLINE_CONSULTATIONS_TREND_SCHEMA_ID =
  'caip.app/online-consultations-trend-counts';
export const WORKFORCE_SNAPSHOT_SCHEMA_ID = 'caip.app/workforce-client-snapshot';
export const SUPPLEMENTAL_SCHEMA_VERSION = 1;

const TELEPHONY_BASE_TREND_LAYOUT = Object.freeze([
  'pcnCode',
  'listSize',
  'inboundCalls',
  'answered',
  'endedDuringIVR',
  'callbackRequested',
  'missed',
  'callbackMade',
]);

// Table 4b time-of-day fields (June 2026 onwards) are appended so the original
// positions are unchanged. Months without Table 4b pack them as nulls.
export const TELEPHONY_TREND_LAYOUT = Object.freeze([
  ...TELEPHONY_BASE_TREND_LAYOUT,
  ...TIME_OF_DAY_FIELDS,
]);

// Artifacts written before the time-of-day fields existed remain readable.
const TELEPHONY_TREND_LAYOUTS = Object.freeze([TELEPHONY_TREND_LAYOUT, TELEPHONY_BASE_TREND_LAYOUT]);

export const ONLINE_CONSULTATIONS_TREND_LAYOUT = Object.freeze([
  'pcnCode',
  'listSize',
  'submissions',
  'clinicalSubmissions',
  'adminSubmissions',
  'otherSubmissions',
  'participation',
]);

const TELEPHONY_COUNT_FIELDS = Object.freeze(TELEPHONY_BASE_TREND_LAYOUT.slice(2));
const ONLINE_CONSULTATIONS_COUNT_FIELDS = Object.freeze(
  ONLINE_CONSULTATIONS_TREND_LAYOUT.slice(1, 6),
);

const finiteOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const textOrEmpty = (value) => String(value ?? '').trim();

const ratio = (numerator, denominator) => {
  if (numerator === null || denominator === null) return null;
  return denominator > 0 ? numerator / denominator : 0;
};

const perThousand = (numerator, denominator) => {
  const fraction = ratio(numerator, denominator);
  return fraction === null ? null : fraction * 1000;
};

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);

const mapValue = (populationByOds, odsCode) => {
  if (!populationByOds) return undefined;
  if (typeof populationByOds.get === 'function') return populationByOds.get(odsCode);
  return populationByOds[odsCode];
};

const listSizeFromPopulationEntry = (entry) => {
  if (entry === null || entry === undefined || entry === '') return null;
  if (typeof entry === 'object') {
    return finiteOrNull(entry.listSize ?? entry.population ?? entry.totalPatients);
  }
  return finiteOrNull(entry);
};

/**
 * Resolve an optional list size without importing any population asset into the
 * browser-safe schema. A caller-provided resolver may be month-aware.
 */
export function resolveSupplementalListSize(
  practice,
  dataMonth,
  { populationByOds, getListSize } = {},
) {
  const fromHook = typeof getListSize === 'function'
    ? finiteOrNull(getListSize(practice, dataMonth))
    : null;
  if (fromHook !== null) return fromHook;

  const fromPractice = finiteOrNull(practice?.listSize);
  if (fromPractice !== null) return fromPractice;

  return listSizeFromPopulationEntry(mapValue(populationByOds, textOrEmpty(practice?.odsCode)));
}

const sortedUniquePractices = (practices, dataMonth) => {
  if (!Array.isArray(practices)) {
    throw new Error(`${dataMonth || 'Supplemental'} dataset has no practices array`);
  }
  const sorted = [...practices].sort((a, b) => (
    textOrEmpty(a?.odsCode).localeCompare(textOrEmpty(b?.odsCode))
  ));
  const seen = new Set();
  sorted.forEach((practice) => {
    const odsCode = textOrEmpty(practice?.odsCode);
    if (!odsCode) throw new Error(`${dataMonth} contains a practice without an ODS code`);
    if (seen.has(odsCode)) throw new Error(`${dataMonth} contains duplicate ODS code ${odsCode}`);
    seen.add(odsCode);
  });
  return sorted;
};

const snapshotHeader = (schema, monthData) => {
  const label = textOrEmpty(monthData?.dataMonth);
  if (!label) throw new Error('Supplemental dataset is missing dataMonth');
  return {
    schema,
    version: SUPPLEMENTAL_SCHEMA_VERSION,
    month: monthLabelToIso(label),
    label,
    dataMonth: label,
  };
};

const cloneTelephonyPractice = (practice, dataMonth, enrichment) => ({
  ...practice,
  odsCode: textOrEmpty(practice.odsCode),
  listSize: resolveSupplementalListSize(practice, dataMonth, enrichment),
  waitTimeData: practice.waitTimeData == null ? null : { ...practice.waitTimeData },
  missedWaitData: practice.missedWaitData == null ? null : { ...practice.missedWaitData },
  ...(hasOwn(practice, 'timeOfDayData')
    ? { timeOfDayData: normaliseTimeOfDay(practice.timeOfDayData) }
    : {}),
});

export function buildTelephonySnapshot(monthData, enrichment = {}) {
  const header = snapshotHeader(TELEPHONY_SNAPSHOT_SCHEMA_ID, monthData);
  const practices = sortedUniquePractices(monthData?.practices, header.label)
    .map((practice) => cloneTelephonyPractice(practice, header.label, enrichment));
  const snapshot = {
    ...header,
    practices,
    national: monthData?.national == null ? null : { ...monthData.national },
  };
  const errors = validateTelephonySnapshot(snapshot);
  if (errors.length > 0) throw new Error(`Invalid telephony snapshot: ${errors.join('; ')}`);
  return snapshot;
}

const cloneOnlineConsultationsPractice = (practice, dataMonth, enrichment) => ({
  ...practice,
  odsCode: textOrEmpty(practice.odsCode),
  listSize: resolveSupplementalListSize(practice, dataMonth, enrichment),
  suppliers: Array.isArray(practice.suppliers) ? [...practice.suppliers] : practice.suppliers,
});

export function buildOnlineConsultationsSnapshot(monthData, enrichment = {}) {
  const header = snapshotHeader(ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID, monthData);
  const practices = sortedUniquePractices(monthData?.practices, header.label)
    .map((practice) => cloneOnlineConsultationsPractice(practice, header.label, enrichment));
  const snapshot = {
    ...header,
    practices,
    national: monthData?.national == null ? null : { ...monthData.national },
  };
  const errors = validateOnlineConsultationsSnapshot(snapshot);
  if (errors.length > 0) {
    throw new Error(`Invalid online-consultations snapshot: ${errors.join('; ')}`);
  }
  return snapshot;
}

const normaliseWorkforceTotals = (totals) => Object.fromEntries(
  Object.keys(totals || {}).sort().map((key) => [key, finiteOrNull(totals[key])]),
);

const trimWorkforcePractice = (practice) => ({
  odsCode: textOrEmpty(practice.odsCode),
  gpName: textOrEmpty(practice.gpName),
  pcnCode: textOrEmpty(practice.pcnCode),
  pcnName: textOrEmpty(practice.pcnName),
  icbCode: textOrEmpty(practice.icbCode),
  icbName: textOrEmpty(practice.icbName),
  listSize: finiteOrNull(practice.listSize),
  workforce: {
    records: (practice?.workforce?.records || []).map((record) => ({
      roleGroup: textOrEmpty(record.roleGroup),
      wte: finiteOrNull(record.wte),
      headcount: finiteOrNull(record.headcount),
    })),
    totals: normaliseWorkforceTotals(practice?.workforce?.totals),
  },
});

export function buildWorkforceSnapshot(monthData) {
  const header = snapshotHeader(WORKFORCE_SNAPSHOT_SCHEMA_ID, monthData);
  const practices = sortedUniquePractices(monthData?.practices, header.label)
    .map(trimWorkforcePractice);
  const snapshot = { ...header, practices };
  const errors = validateWorkforceSnapshot(snapshot);
  if (errors.length > 0) throw new Error(`Invalid workforce snapshot: ${errors.join('; ')}`);
  return snapshot;
}

export function packTelephonyTrendRecord(practice) {
  const timeOfDay = normaliseTimeOfDay(practice?.timeOfDayData);
  return [
    textOrEmpty(practice?.pcnCode),
    finiteOrNull(practice?.listSize),
    ...TELEPHONY_COUNT_FIELDS.map((field) => finiteOrNull(practice?.[field])),
    ...TIME_OF_DAY_FIELDS.map((field) => timeOfDay?.[field] ?? null),
  ];
}

export function buildTelephonyTrendArtifact(snapshotOrMonthData, enrichment = {}) {
  const snapshot = snapshotOrMonthData?.schema === TELEPHONY_SNAPSHOT_SCHEMA_ID
    ? snapshotOrMonthData
    : buildTelephonySnapshot(snapshotOrMonthData, enrichment);
  const records = {};
  sortedUniquePractices(snapshot.practices, snapshot.dataMonth).forEach((practice) => {
    records[practice.odsCode] = packTelephonyTrendRecord(practice);
  });
  const artifact = {
    schema: TELEPHONY_TREND_SCHEMA_ID,
    version: SUPPLEMENTAL_SCHEMA_VERSION,
    month: snapshot.month,
    label: snapshot.label,
    dataMonth: snapshot.label,
    layout: TELEPHONY_TREND_LAYOUT,
    records,
  };
  const errors = validateTelephonyTrendArtifact(artifact);
  if (errors.length > 0) throw new Error(`Invalid telephony trend: ${errors.join('; ')}`);
  return artifact;
}

export function hydrateTelephonyTrendRecord(odsCode, packedRecord) {
  if (
    !Array.isArray(packedRecord)
    || !TELEPHONY_TREND_LAYOUTS.some((layout) => layout.length === packedRecord.length)
  ) {
    throw new Error(
      `Invalid telephony trend record for ${odsCode}: expected ${TELEPHONY_TREND_LAYOUT.length} values`,
    );
  }
  const [
    pcnCode,
    listSize,
    inboundCalls,
    answered,
    endedDuringIVR,
    callbackRequested,
    missed,
    callbackMade,
  ] = packedRecord;
  const timeOfDayValues = packedRecord.slice(TELEPHONY_BASE_TREND_LAYOUT.length);
  const timeOfDayData = normaliseTimeOfDay(Object.fromEntries(
    TIME_OF_DAY_FIELDS.map((field, index) => [field, timeOfDayValues[index]]),
  ));
  return {
    odsCode,
    pcnCode: textOrEmpty(pcnCode),
    listSize: finiteOrNull(listSize),
    inboundCalls: finiteOrNull(inboundCalls),
    answered: finiteOrNull(answered),
    answeredPct: ratio(finiteOrNull(answered), finiteOrNull(inboundCalls)),
    endedDuringIVR: finiteOrNull(endedDuringIVR),
    endedDuringIVRPct: ratio(finiteOrNull(endedDuringIVR), finiteOrNull(inboundCalls)),
    callbackRequested: finiteOrNull(callbackRequested),
    callbackRequestedPct: ratio(finiteOrNull(callbackRequested), finiteOrNull(inboundCalls)),
    missed: finiteOrNull(missed),
    missedPct: ratio(finiteOrNull(missed), finiteOrNull(inboundCalls)),
    callbackMade: finiteOrNull(callbackMade),
    callbackMadePct: ratio(finiteOrNull(callbackMade), finiteOrNull(callbackRequested)),
    inboundCallsPer1000: perThousand(finiteOrNull(inboundCalls), finiteOrNull(listSize)),
    timeOfDayData,
  };
}

export function packOnlineConsultationsTrendRecord(practice) {
  return [
    textOrEmpty(practice?.pcnCode),
    ...ONLINE_CONSULTATIONS_TREND_LAYOUT.slice(1)
      .map((field) => finiteOrNull(practice?.[field])),
  ];
}

export function buildOnlineConsultationsTrendArtifact(snapshotOrMonthData, enrichment = {}) {
  const snapshot = snapshotOrMonthData?.schema === ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID
    ? snapshotOrMonthData
    : buildOnlineConsultationsSnapshot(snapshotOrMonthData, enrichment);
  const records = {};
  sortedUniquePractices(snapshot.practices, snapshot.dataMonth).forEach((practice) => {
    records[practice.odsCode] = packOnlineConsultationsTrendRecord(practice);
  });
  const artifact = {
    schema: ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
    version: SUPPLEMENTAL_SCHEMA_VERSION,
    month: snapshot.month,
    label: snapshot.label,
    dataMonth: snapshot.label,
    layout: ONLINE_CONSULTATIONS_TREND_LAYOUT,
    records,
  };
  const errors = validateOnlineConsultationsTrendArtifact(artifact);
  if (errors.length > 0) {
    throw new Error(`Invalid online-consultations trend: ${errors.join('; ')}`);
  }
  return artifact;
}

export function hydrateOnlineConsultationsTrendRecord(odsCode, packedRecord) {
  if (
    !Array.isArray(packedRecord)
    || packedRecord.length !== ONLINE_CONSULTATIONS_TREND_LAYOUT.length
  ) {
    throw new Error(
      `Invalid online-consultations trend record for ${odsCode}: `
      + `expected ${ONLINE_CONSULTATIONS_TREND_LAYOUT.length} values`,
    );
  }
  const [
    pcnCode,
    listSize,
    submissions,
    clinicalSubmissions,
    adminSubmissions,
    otherSubmissions,
    participation,
  ] = packedRecord;
  const list = finiteOrNull(listSize);
  const total = finiteOrNull(submissions);
  const clinical = finiteOrNull(clinicalSubmissions);
  const admin = finiteOrNull(adminSubmissions);
  const other = finiteOrNull(otherSubmissions);
  return {
    odsCode,
    pcnCode: textOrEmpty(pcnCode),
    listSize: list,
    submissions: total,
    totalSubmissions: total,
    clinicalSubmissions: clinical,
    adminSubmissions: admin,
    otherSubmissions: other,
    participation: finiteOrNull(participation),
    ratePer1000: perThousand(total, list),
    clinicalPct: ratio(clinical, total),
    adminPct: ratio(admin, total),
    otherPct: ratio(other, total),
    clinicalPer1000: perThousand(clinical, list),
    adminPer1000: perThousand(admin, list),
    otherPer1000: perThousand(other, list),
  };
}

export function summariseTelephonyNational(national) {
  if (national == null) return null;
  const inboundCalls = finiteOrNull(national.inboundCalls);
  const answered = finiteOrNull(national.answered);
  const endedDuringIVR = finiteOrNull(national.endedDuringIVR);
  const callbackRequested = finiteOrNull(national.callbackRequested);
  const missed = finiteOrNull(national.missed);
  const callbackMade = finiteOrNull(national.callbackMade);
  const timeOfDay = normaliseTimeOfDay(national.timeOfDay);
  return {
    inboundCalls,
    answered,
    answeredPct: ratio(answered, inboundCalls),
    endedDuringIVR,
    endedDuringIVRPct: ratio(endedDuringIVR, inboundCalls),
    callbackRequested,
    callbackRequestedPct: ratio(callbackRequested, inboundCalls),
    missed,
    missedPct: ratio(missed, inboundCalls),
    callbackMade,
    callbackMadePct: ratio(callbackMade, callbackRequested),
    // Months before the June 2026 release have no Table 4b national row.
    ...(timeOfDay ? { timeOfDay } : {}),
  };
}

export function summariseOnlineConsultationsNational(national) {
  if (national == null) return null;
  const totalSubmissions = finiteOrNull(national.totalSubmissions ?? national.submissions);
  const clinicalSubmissions = finiteOrNull(national.clinicalSubmissions);
  const adminSubmissions = finiteOrNull(national.adminSubmissions);
  let otherSubmissions = finiteOrNull(national.otherSubmissions);
  if (
    otherSubmissions === null
    && totalSubmissions !== null
    && clinicalSubmissions !== null
    && adminSubmissions !== null
  ) {
    otherSubmissions = Math.max(0, totalSubmissions - clinicalSubmissions - adminSubmissions);
  }
  const totalPatients = finiteOrNull(national.totalPatients);
  const participatingPractices = finiteOrNull(national.participatingPractices);
  return {
    totalSubmissions,
    clinicalSubmissions,
    adminSubmissions,
    otherSubmissions,
    totalPatients,
    participatingPractices,
    avgSubmissionsPerPractice: ratio(totalSubmissions, participatingPractices),
    avgRatePer1000: perThousand(totalSubmissions, totalPatients),
    clinicalPct: ratio(clinicalSubmissions, totalSubmissions),
    adminPct: ratio(adminSubmissions, totalSubmissions),
    otherPct: ratio(otherSubmissions, totalSubmissions),
  };
}

const validateHeader = (value, schema, context, errors) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(`${context} must be an object`);
    return false;
  }
  if (value.schema !== schema) errors.push(`${context} schema id does not match`);
  if (value.version !== SUPPLEMENTAL_SCHEMA_VERSION) {
    errors.push(`${context} schema version does not match`);
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(value.month || ''))) {
    errors.push(`${context} month must use YYYY-MM`);
  } else {
    try {
      if (isoMonthToLabel(value.month) !== value.label || value.dataMonth !== value.label) {
        errors.push(`${context} month label does not match ISO month`);
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return true;
};

const validateSortedPractices = (practices, context, errors) => {
  if (!Array.isArray(practices)) {
    errors.push(`${context}.practices must be an array`);
    return;
  }
  const codes = practices.map((practice) => textOrEmpty(practice?.odsCode));
  if (codes.some((code) => !code)) errors.push(`${context}.practices contains a blank ODS code`);
  if (new Set(codes).size !== codes.length) errors.push(`${context}.practices contains duplicate ODS codes`);
  const sorted = [...codes].sort((a, b) => a.localeCompare(b));
  if (codes.some((code, index) => code !== sorted[index])) {
    errors.push(`${context}.practices must be sorted by ODS code`);
  }
};

const validateNonNegative = (value, context, errors) => {
  if (value !== null && (!Number.isFinite(value) || value < 0)) {
    errors.push(`${context} must be a non-negative number or null`);
  }
};

const validateTimeOfDay = (value, context, errors) => {
  if (value === undefined || value === null) return;
  if (typeof value !== 'object' || Array.isArray(value)) {
    errors.push(`${context} must be an object or null`);
    return;
  }
  TIME_OF_DAY_FIELDS.forEach((field) => {
    const fieldValue = value[field] ?? null;
    validateNonNegative(fieldValue, `${context}.${field}`, errors);
    if (field.endsWith('Pct') && fieldValue !== null && fieldValue > 1) {
      errors.push(`${context}.${field} must be a fraction between 0 and 1`);
    }
  });
};

export function validateTelephonySnapshot(snapshot) {
  const errors = [];
  if (!validateHeader(snapshot, TELEPHONY_SNAPSHOT_SCHEMA_ID, 'telephony snapshot', errors)) {
    return errors;
  }
  validateSortedPractices(snapshot.practices, 'telephony snapshot', errors);
  (snapshot.practices || []).forEach((practice) => {
    validateNonNegative(practice.listSize, `${practice.odsCode}.listSize`, errors);
    TELEPHONY_COUNT_FIELDS.forEach((field) => {
      validateNonNegative(practice[field] ?? null, `${practice.odsCode}.${field}`, errors);
    });
    validateTimeOfDay(practice.timeOfDayData, `${practice.odsCode}.timeOfDayData`, errors);
  });
  if (snapshot.national !== null && typeof snapshot.national !== 'object') {
    errors.push('telephony snapshot national must be an object or null');
  }
  return errors;
}

export function validateOnlineConsultationsSnapshot(snapshot) {
  const errors = [];
  if (!validateHeader(
    snapshot,
    ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
    'online-consultations snapshot',
    errors,
  )) return errors;
  validateSortedPractices(snapshot.practices, 'online-consultations snapshot', errors);
  (snapshot.practices || []).forEach((practice) => {
    ONLINE_CONSULTATIONS_COUNT_FIELDS.forEach((field) => {
      validateNonNegative(practice[field] ?? null, `${practice.odsCode}.${field}`, errors);
    });
    const participation = practice.participation ?? null;
    if (participation !== null && participation !== 0 && participation !== 1) {
      errors.push(`${practice.odsCode}.participation must be 0, 1 or null`);
    }
  });
  if (snapshot.national !== null && typeof snapshot.national !== 'object') {
    errors.push('online-consultations snapshot national must be an object or null');
  }
  return errors;
}

export function validateWorkforceSnapshot(snapshot) {
  const errors = [];
  if (!validateHeader(snapshot, WORKFORCE_SNAPSHOT_SCHEMA_ID, 'workforce snapshot', errors)) {
    return errors;
  }
  validateSortedPractices(snapshot.practices, 'workforce snapshot', errors);
  if (hasOwn(snapshot, 'national')) errors.push('workforce snapshot must not include national');
  (snapshot.practices || []).forEach((practice) => {
    ['dataQuality', 'regionCode', 'regionName', 'subICBCode', 'subICBName'].forEach((field) => {
      if (hasOwn(practice, field)) errors.push(`${practice.odsCode}.${field} must be trimmed`);
    });
    validateNonNegative(practice.listSize, `${practice.odsCode}.listSize`, errors);
    if (hasOwn(practice.workforce, 'month')) {
      errors.push(`${practice.odsCode}.workforce.month must be trimmed`);
    }
    if (!Array.isArray(practice.workforce?.records)) {
      errors.push(`${practice.odsCode}.workforce.records must be an array`);
      return;
    }
    practice.workforce.records.forEach((record, index) => {
      const context = `${practice.odsCode}.workforce.records[${index}]`;
      const keys = Object.keys(record);
      if (keys.some((key) => !['roleGroup', 'wte', 'headcount'].includes(key))) {
        errors.push(`${context} contains a field outside roleGroup, wte and headcount`);
      }
      if (!record.roleGroup) errors.push(`${context}.roleGroup must be present`);
      validateNonNegative(record.wte, `${context}.wte`, errors);
      validateNonNegative(record.headcount, `${context}.headcount`, errors);
    });
    Object.entries(practice.workforce?.totals || {}).forEach(([key, value]) => {
      validateNonNegative(value, `${practice.odsCode}.workforce.totals.${key}`, errors);
    });
  });
  return errors;
}

const sameLayout = (actual, expected) => (
  Array.isArray(actual)
  && actual.length === expected.length
  && actual.every((value, index) => value === expected[index])
);

const validateTrendRecords = (artifact, schema, layouts, dataset, errors) => {
  if (!validateHeader(artifact, schema, `${dataset} trend`, errors)) return;
  const layout = layouts.find((candidate) => sameLayout(artifact.layout, candidate)) || layouts[0];
  if (!sameLayout(artifact.layout, layout)) errors.push(`${dataset} trend layout does not match`);
  if (!artifact.records || typeof artifact.records !== 'object' || Array.isArray(artifact.records)) {
    errors.push(`${dataset} trend records must be an ODS-keyed object`);
    return;
  }
  const codes = Object.keys(artifact.records);
  const sorted = [...codes].sort((a, b) => a.localeCompare(b));
  if (codes.some((code, index) => code !== sorted[index])) {
    errors.push(`${dataset} trend records must be sorted by ODS code`);
  }
  codes.forEach((odsCode) => {
    const record = artifact.records[odsCode];
    if (!Array.isArray(record) || record.length !== layout.length) {
      errors.push(`${odsCode} must contain ${layout.length} ${dataset} trend values`);
      return;
    }
    if (typeof record[0] !== 'string') errors.push(`${odsCode}.pcnCode must be a string`);
    record.slice(1).forEach((value, offset) => {
      validateNonNegative(value, `${odsCode}.${layout[offset + 1]}`, errors);
    });
  });
};

export function validateTelephonyTrendArtifact(artifact) {
  const errors = [];
  validateTrendRecords(
    artifact,
    TELEPHONY_TREND_SCHEMA_ID,
    TELEPHONY_TREND_LAYOUTS,
    'telephony',
    errors,
  );
  return errors;
}

export function validateOnlineConsultationsTrendArtifact(artifact) {
  const errors = [];
  validateTrendRecords(
    artifact,
    ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
    [ONLINE_CONSULTATIONS_TREND_LAYOUT],
    'online-consultations',
    errors,
  );
  Object.entries(artifact?.records || {}).forEach(([odsCode, record]) => {
    const participation = record?.[ONLINE_CONSULTATIONS_TREND_LAYOUT.indexOf('participation')];
    if (participation !== null && participation !== 0 && participation !== 1) {
      errors.push(`${odsCode}.participation must be 0, 1 or null`);
    }
  });
  return errors;
}

export function compareTelephonySnapshotToTrendArtifact(snapshot, artifact) {
  const errors = [
    ...validateTelephonySnapshot(snapshot),
    ...validateTelephonyTrendArtifact(artifact),
  ];
  if (errors.length > 0) return errors;
  if (JSON.stringify(buildTelephonyTrendArtifact(snapshot)) !== JSON.stringify(artifact)) {
    errors.push(`telephony trend counts do not match the full ${snapshot.dataMonth} snapshot`);
  }
  return errors;
}

export function compareOnlineConsultationsSnapshotToTrendArtifact(snapshot, artifact) {
  const errors = [
    ...validateOnlineConsultationsSnapshot(snapshot),
    ...validateOnlineConsultationsTrendArtifact(artifact),
  ];
  if (errors.length > 0) return errors;
  if (
    JSON.stringify(buildOnlineConsultationsTrendArtifact(snapshot))
    !== JSON.stringify(artifact)
  ) {
    errors.push(
      `online-consultations trend counts do not match the full ${snapshot.dataMonth} snapshot`,
    );
  }
  return errors;
}

export default {
  TELEPHONY_SNAPSHOT_SCHEMA_ID,
  TELEPHONY_TREND_SCHEMA_ID,
  ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
  ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
  WORKFORCE_SNAPSHOT_SCHEMA_ID,
  SUPPLEMENTAL_SCHEMA_VERSION,
  TELEPHONY_TREND_LAYOUT,
  ONLINE_CONSULTATIONS_TREND_LAYOUT,
  resolveSupplementalListSize,
  buildTelephonySnapshot,
  buildTelephonyTrendArtifact,
  hydrateTelephonyTrendRecord,
  buildOnlineConsultationsSnapshot,
  buildOnlineConsultationsTrendArtifact,
  hydrateOnlineConsultationsTrendRecord,
  buildWorkforceSnapshot,
  summariseTelephonyNational,
  summariseOnlineConsultationsNational,
  validateTelephonySnapshot,
  validateTelephonyTrendArtifact,
  validateOnlineConsultationsSnapshot,
  validateOnlineConsultationsTrendArtifact,
  validateWorkforceSnapshot,
  compareTelephonySnapshotToTrendArtifact,
  compareOnlineConsultationsSnapshotToTrendArtifact,
};
