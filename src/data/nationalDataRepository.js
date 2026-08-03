/**
 * Runtime repository for the v2 national appointment artifacts.
 *
 * React-ready series results preserve the caller's month order:
 * {
 *   entity: { type: 'practice' | 'pcn', id: string },
 *   requestedMonths: [{ id: '2026-06', label: 'June 2026' }],
 *   series: [
 *     { status: 'ok', id: '2026-06', month: '2026-06', label: 'June 2026', record: {...} },
 *     { status: 'gap', id: '2026-05', month: '2026-05', label: 'May 2026', error: { code, message } },
 *   ],
 *   points: [...successful series entries],
 *   gaps: [...gap series entries],
 * }
 *
 * Packed national trend artifacts are shared only while a request is in flight.
 * They are validated, reduced to the requested practice/PCN, and then released.
 * Full snapshots are the only national appointment objects retained, with an LRU
 * limit of two. Successful small entity-series results use a separate bounded LRU.
 */

import { AsyncRequestCache, LruCache, createAbortError } from './cachePrimitives.js';
import {
  APPOINTMENT_TREND_BLOCKS,
  APPOINTMENT_TREND_SCHEMA_ID,
  APPOINTMENT_TREND_SCHEMA_VERSION,
  hydrateAppointmentTrendRecord,
  isoMonthToLabel,
  monthLabelToIso,
  validateAppointmentTrendArtifact,
} from './appointmentTrendSchema.js';
import { aggregateAppointmentRecord } from '../utils/pcnAggregation.js';

export const APPOINTMENT_V2_INDEX_URL = '/data/v2/appointments/index.json';
export const MAX_TREND_CONCURRENCY = 4;

const INDEX_SCHEMA = 'caip.app/national-data-index';
const INDEX_VERSION = 1;
const API_CONTRACT_VERSION = 1;
const SNAPSHOT_SCHEMA_VERSION = 1;
const ENTITY_SERIES_CACHE_SIZE = 24;
const ENTITY_MONTH_CACHE_SIZE = 512;

export class NationalDataRepositoryError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'NationalDataRepositoryError';
    this.code = code;
    Object.assign(this, details);
  }
}

const indexRequests = new AsyncRequestCache();
// Snapshots are retained only by snapshotCache, never by this request cache.
const snapshotRequests = new AsyncRequestCache({ shouldCache: () => false });
// Trend artifacts must disappear after extraction; this cache is in-flight only.
const trendRequests = new AsyncRequestCache({ shouldCache: () => false });
const snapshotCache = new LruCache(2);
const entitySeriesCache = new LruCache(ENTITY_SERIES_CACHE_SIZE);
// Exact series results are useful for repeat renders, but range changes and
// partial retries need a smaller reusable unit. Keep successful/deterministic
// entity-month projections separately so extending 3 -> 6 -> 12 months fetches
// only the newly requested immutable artifacts.
const entityMonthCache = new LruCache(ENTITY_MONTH_CACHE_SIZE);
let repositoryGeneration = 0;

const throwIfAborted = (signal) => {
  if (signal?.aborted) throw createAbortError(signal.reason);
};

const throwIfRepositoryChanged = (generation) => {
  if (generation !== repositoryGeneration) {
    throw createAbortError('The national data repository was reset.');
  }
};

const isAbortError = (error) => error?.name === 'AbortError';

const fetchJson = async (url, { signal } = {}) => {
  throwIfAborted(signal);

  let response;
  try {
    response = await fetch(url, signal ? { signal } : undefined);
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw createAbortError(signal?.reason || error);
    throw new NationalDataRepositoryError(
      'network-error',
      `Unable to fetch national data from ${url}: ${error?.message || error}`,
      { url },
    );
  }

  if (!response.ok) {
    throw new NationalDataRepositoryError(
      'http-error',
      `National data request failed with HTTP ${response.status}: ${url}`,
      { url, status: response.status },
    );
  }

  let text;
  try {
    text = await response.text();
    throwIfAborted(signal);
    return JSON.parse(text);
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw createAbortError(signal?.reason || error);
    throw new NationalDataRepositoryError(
      'invalid-json',
      `National data response is not valid JSON: ${url}`,
      { url },
    );
  }
};

const validArtifactUrl = (url) => (
  typeof url === 'string'
  && url.startsWith('/data/')
  && !url.split('/').includes('..')
);

const validSha256 = (value) => /^[a-f0-9]{64}$/i.test(String(value || ''));

const validateDescriptor = (
  descriptor,
  context,
  expectedSchemaVersion,
  { hashed = false, expectedUrl } = {},
) => {
  const errors = [];
  if (!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)) {
    return [`${context} descriptor must be an object`];
  }
  if (!validArtifactUrl(descriptor.url)) errors.push(`${context}.url must stay under /data`);
  if (expectedUrl && descriptor.url !== expectedUrl) {
    errors.push(`${context}.url must be ${expectedUrl}`);
  }
  if (!validSha256(descriptor.sha256)) errors.push(`${context}.sha256 must be a SHA-256 hex digest`);
  if (!Number.isInteger(descriptor.bytes) || descriptor.bytes < 0) {
    errors.push(`${context}.bytes must be a non-negative integer`);
  }
  if (!Number.isInteger(descriptor.gzipBytes) || descriptor.gzipBytes < 0) {
    errors.push(`${context}.gzipBytes must be a non-negative integer`);
  }
  if (!Number.isInteger(descriptor.records) || descriptor.records < 0) {
    errors.push(`${context}.records must be a non-negative integer`);
  }
  if (descriptor.schemaVersion !== expectedSchemaVersion) {
    errors.push(`${context}.schemaVersion is unsupported`);
  }
  if (hashed && validSha256(descriptor.sha256)) {
    const expectedSuffix = `.${descriptor.sha256.slice(0, 12)}.json`;
    if (!descriptor.url?.endsWith(expectedSuffix)) {
      errors.push(`${context}.url does not contain its content hash`);
    }
  }
  return errors;
};

const validateAppointmentIndex = (index) => {
  const errors = [];
  if (!index || typeof index !== 'object' || Array.isArray(index)) {
    throw new NationalDataRepositoryError('invalid-index', 'Appointment v2 index must be an object');
  }

  if (index.schema !== INDEX_SCHEMA) errors.push('schema is unsupported');
  if (index.version !== INDEX_VERSION) errors.push('index version is unsupported');
  if (index.apiContractVersion !== API_CONTRACT_VERSION) errors.push('API contract version is unsupported');
  if (index.dataset !== 'appointments') errors.push('dataset must be appointments');
  if (index.storageSchema !== APPOINTMENT_TREND_SCHEMA_ID) errors.push('storage schema is unsupported');
  if (index.storageSchemaVersion !== APPOINTMENT_TREND_SCHEMA_VERSION) {
    errors.push('storage schema version is unsupported');
  }
  if (!Array.isArray(index.months) || index.months.length === 0) {
    errors.push('months must be a non-empty array');
  }

  const ids = [];
  const snapshotUrls = new Set();
  const trendUrls = new Set();
  for (const [position, entry] of (index.months || []).entries()) {
    const context = `months[${position}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${context} must be an object`);
      continue;
    }

    try {
      if (isoMonthToLabel(entry.id) !== entry.label) {
        errors.push(`${context} label does not match its ISO id`);
      }
    } catch {
      errors.push(`${context}.id must use YYYY-MM`);
    }
    ids.push(entry.id);

    APPOINTMENT_TREND_BLOCKS.forEach((blockName) => {
      if (typeof entry.availability?.[blockName] !== 'boolean') {
        errors.push(`${context}.availability.${blockName} must be boolean`);
      }
    });
    const snapshotUrl = validSha256(entry.snapshot?.sha256)
      ? `/data/v2/appointments/snapshots/${entry.id}.${entry.snapshot.sha256.slice(0, 12)}.json`
      : null;
    const trendUrl = validSha256(entry.trend?.sha256)
      ? `/data/v2/appointments/trends/${entry.id}.${entry.trend.sha256.slice(0, 12)}.json`
      : null;
    errors.push(...validateDescriptor(
      entry.snapshot,
      `${context}.snapshot`,
      SNAPSHOT_SCHEMA_VERSION,
      {
        hashed: true,
        expectedUrl: snapshotUrl,
      },
    ));
    errors.push(...validateDescriptor(
      entry.trend,
      `${context}.trend`,
      APPOINTMENT_TREND_SCHEMA_VERSION,
      {
        hashed: true,
        expectedUrl: trendUrl,
      },
    ));

    if (typeof entry.snapshot?.url === 'string') {
      if (snapshotUrls.has(entry.snapshot.url)) errors.push(`${context}.snapshot.url must be unique`);
      snapshotUrls.add(entry.snapshot.url);
    }
    if (typeof entry.trend?.url === 'string') {
      if (trendUrls.has(entry.trend.url)) errors.push(`${context}.trend.url must be unique`);
      trendUrls.add(entry.trend.url);
    }
  }

  if (new Set(ids).size !== ids.length) errors.push('month ids must be unique');
  if (ids.some((id, position) => position > 0 && id <= ids[position - 1])) {
    errors.push('months must be chronological');
  }
  if (ids.length > 0 && index.latest !== ids[ids.length - 1]) errors.push('latest month is incorrect');
  if (index.totals?.months !== ids.length) errors.push('totals.months does not match the index');

  if (errors.length > 0) {
    throw new NationalDataRepositoryError(
      'invalid-index',
      `Appointment v2 index is invalid: ${errors.join('; ')}`,
      { errors },
    );
  }
  return index;
};

/** Load and validate the mutable v2 appointment index. Cached until clear/reset. */
export const loadAppointmentIndex = async ({ signal } = {}) => {
  const generation = repositoryGeneration;
  const index = await indexRequests.get(
    APPOINTMENT_V2_INDEX_URL,
    async ({ signal: requestSignal }) => validateAppointmentIndex(
      await fetchJson(APPOINTMENT_V2_INDEX_URL, { signal: requestSignal }),
    ),
    { signal },
  );
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  return index;
};

const normalizeMonth = (month) => {
  const value = String(month || '').trim();
  if (!value) throw new TypeError('An appointment month is required');

  try {
    const label = isoMonthToLabel(value);
    return { id: value, label };
  } catch {
    const id = monthLabelToIso(value);
    return { id, label: isoMonthToLabel(id) };
  }
};

const resolveRequestedMonths = (index, months) => {
  const byId = new Map(index.months.map((entry) => [entry.id, entry]));
  const requested = months === undefined
    ? index.months.map((entry) => ({ id: entry.id, label: entry.label }))
    : months.map(normalizeMonth);

  return requested.map((month) => ({ ...month, entry: byId.get(month.id) || null }));
};

const resolveIndexedMonth = (index, month) => {
  const normalized = normalizeMonth(month);
  const entry = index.months.find((candidate) => candidate.id === normalized.id);
  if (!entry) {
    throw new NationalDataRepositoryError(
      'month-not-indexed',
      `Appointment data is not indexed for ${normalized.label}`,
      normalized,
    );
  }
  return entry;
};

const validateSnapshot = (snapshot, entry) => {
  const errors = [];
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    errors.push('snapshot must be an object');
  } else {
    if (snapshot.dataMonth !== entry.label) errors.push('snapshot month does not match the index');
    if (!Array.isArray(snapshot.practices)) errors.push('snapshot practices must be an array');
    if (Array.isArray(snapshot.practices) && snapshot.practices.length !== entry.snapshot.records) {
      errors.push('snapshot record count does not match the index');
    }
  }
  if (errors.length > 0) {
    throw new NationalDataRepositoryError(
      'invalid-snapshot',
      `Invalid ${entry.label} appointment snapshot: ${errors.join('; ')}`,
      { errors, month: entry.id, url: entry.snapshot.url },
    );
  }
  return snapshot;
};

/**
 * Return one full month snapshot by label ("June 2026") or ISO id ("2026-06").
 * At most two completed snapshots are retained.
 */
export async function getAppointmentSnapshot(month, { signal } = {}) {
  const generation = repositoryGeneration;
  throwIfAborted(signal);
  const index = await loadAppointmentIndex({ signal });
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  const entry = resolveIndexedMonth(index, month);
  const cached = snapshotCache.get(entry.id);
  if (cached !== undefined) return cached;

  const snapshot = await snapshotRequests.get(
    entry.snapshot.url,
    async ({ signal: requestSignal }) => validateSnapshot(
      await fetchJson(entry.snapshot.url, { signal: requestSignal }),
      entry,
    ),
    { signal },
  );
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  snapshotCache.set(entry.id, snapshot);
  return snapshot;
}

const validateTrendForEntry = (artifact, entry) => {
  const errors = validateAppointmentTrendArtifact(artifact);
  if (artifact?.month !== entry.id) errors.push('artifact month does not match the index');
  if (artifact?.label !== entry.label) errors.push('artifact label does not match the index');
  if (artifact?.schema !== APPOINTMENT_TREND_SCHEMA_ID) errors.push('artifact schema is unsupported');
  if (artifact?.version !== entry.trend.schemaVersion) errors.push('artifact version does not match the index');
  if (artifact?.records && Object.keys(artifact.records).length !== entry.trend.records) {
    errors.push('artifact record count does not match the index');
  }
  if (errors.length > 0) {
    throw new NationalDataRepositoryError(
      'invalid-trend-artifact',
      `Invalid ${entry.label} appointment trend artifact: ${errors.join('; ')}`,
      { errors, month: entry.id, url: entry.trend.url },
    );
  }
  return artifact;
};

const loadTrendArtifact = (entry, { signal } = {}) => (
  trendRequests.get(
    entry.trend.url,
    async ({ signal: requestSignal }) => validateTrendForEntry(
      await fetchJson(entry.trend.url, { signal: requestSignal }),
      entry,
    ),
    { signal },
  )
);

const gapFor = (month, code, message, details = {}) => ({
  status: 'gap',
  id: month.id,
  month: month.id,
  label: month.label,
  error: { code, message, ...details },
});

const gapFromError = (month, error) => gapFor(
  month,
  error?.code || 'trend-artifact-error',
  error?.message || String(error),
  {
    ...(error?.status === undefined ? {} : { status: error.status }),
    ...(error?.url ? { url: error.url } : {}),
  },
);

const successfulPoint = (month, record) => ({
  status: 'ok',
  id: month.id,
  month: month.id,
  label: month.label,
  record,
});

const normalizeConcurrency = (value) => {
  if (value === undefined) return MAX_TREND_CONCURRENCY;
  if (!Number.isFinite(value) || value < 1) {
    throw new TypeError('concurrency must be a positive number');
  }
  return Math.min(MAX_TREND_CONCURRENCY, Math.floor(value));
};

const reportProgress = (onProgress, completed, total, item) => {
  if (!onProgress) return;
  try {
    onProgress(completed, total, item);
  } catch {
    // Progress is observational and must not turn a successful data load into a failure.
  }
};

const mapWithConcurrency = async (
  items,
  concurrency,
  mapper,
  { signal, onProgress, generation } = {},
) => {
  if (items.length === 0) return [];
  const results = new Array(items.length);
  let nextIndex = 0;
  let completed = 0;

  const worker = async () => {
    while (true) {
      throwIfAborted(signal);
      throwIfRepositoryChanged(generation);
      const itemIndex = nextIndex;
      nextIndex += 1;
      if (itemIndex >= items.length) return;

      const result = await mapper(items[itemIndex]);
      throwIfAborted(signal);
      throwIfRepositoryChanged(generation);
      results[itemIndex] = result;
      completed += 1;
      reportProgress(onProgress, completed, items.length, result);
    }
  };

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
};

const makeSeriesResult = (entity, requestedMonths, series) => ({
  entity,
  requestedMonths: requestedMonths.map(({ id, label }) => ({ id, label })),
  series,
  points: series.filter((item) => item.status === 'ok'),
  gaps: series.filter((item) => item.status === 'gap'),
});

const entityCacheKey = (index, entity, months) => (
  `${index.generatedAt || index.latest}|${entity.type}|${entity.id}|${months.map((month) => month.id).join(',')}`
);

const entityMonthCacheKey = (index, entity, month) => (
  `${index.generatedAt || index.latest}|${entity.type}|${entity.id}|${month.id}`
);

const shouldCacheEntityMonth = (item) => (
  item?.status === 'ok'
  || ['month-not-indexed', 'practice-not-found', 'pcn-not-found'].includes(item?.error?.code)
);

const getSeries = async ({
  entity,
  months,
  signal,
  concurrency,
  onProgress,
  extract,
}) => {
  const generation = repositoryGeneration;
  throwIfAborted(signal);
  if (months !== undefined && !Array.isArray(months)) {
    throw new TypeError('months must be an array of month labels or ISO ids');
  }

  const limit = normalizeConcurrency(concurrency);
  const index = await loadAppointmentIndex({ signal });
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  const requested = resolveRequestedMonths(index, months);
  const cacheKey = entityCacheKey(index, entity, requested);
  const cached = entitySeriesCache.get(cacheKey);
  if (cached !== undefined) {
    reportProgress(onProgress, requested.length, requested.length, { cached: true });
    throwIfAborted(signal);
    throwIfRepositoryChanged(generation);
    return cached;
  }

  // Do not process duplicate month requests twice. Only the small extracted
  // result is retained for reassembly; packed national artifacts stay ephemeral.
  const uniqueRequested = [];
  const seenMonths = new Set();
  requested.forEach((month) => {
    if (!seenMonths.has(month.id)) {
      seenMonths.add(month.id);
      uniqueRequested.push(month);
    }
  });

  const uniqueSeries = await mapWithConcurrency(
    uniqueRequested,
    limit,
    async (month) => {
      const monthCacheKey = entityMonthCacheKey(index, entity, month);
      const cachedMonth = entityMonthCache.get(monthCacheKey);
      if (cachedMonth !== undefined) return cachedMonth;

      let item;
      if (!month.entry) {
        item = gapFor(
          month,
          'month-not-indexed',
          `Appointment trend data is not indexed for ${month.label}`,
        );
      } else {
        try {
          const artifact = await loadTrendArtifact(month.entry, { signal });
          throwIfAborted(signal);
          throwIfRepositoryChanged(generation);
          item = extract(artifact, month);
        } catch (error) {
          if (isAbortError(error) || signal?.aborted) throw createAbortError(signal?.reason || error);
          item = gapFromError(month, error);
        }
      }

      throwIfRepositoryChanged(generation);
      if (shouldCacheEntityMonth(item)) entityMonthCache.set(monthCacheKey, item);
      return item;
    },
    { signal, onProgress, generation },
  );

  throwIfRepositoryChanged(generation);
  const resultByMonth = new Map(uniqueSeries.map((item) => [item.id, item]));
  const orderedSeries = requested.map((month) => resultByMonth.get(month.id));
  const result = makeSeriesResult(entity, requested, orderedSeries);
  // Transient artifact failures must retry on the next call. Cache only complete,
  // successful entity projections, and keep that cache bounded.
  if (result.gaps.length === 0) entitySeriesCache.set(cacheKey, result);
  return result;
};

export function getPracticeAppointmentSeries({
  odsCode,
  months,
  signal,
  concurrency,
  onProgress,
} = {}) {
  const normalizedOdsCode = String(odsCode || '').trim().toUpperCase();
  if (!normalizedOdsCode) throw new TypeError('odsCode is required');

  return getSeries({
    entity: { type: 'practice', id: normalizedOdsCode },
    months,
    signal,
    concurrency,
    onProgress,
    extract: (artifact, month) => {
      const packedRecord = artifact.records[normalizedOdsCode];
      if (!packedRecord) {
        return gapFor(
          month,
          'practice-not-found',
          `${normalizedOdsCode} is not present in the ${month.label} appointment trend data`,
        );
      }
      return successfulPoint(
        month,
        hydrateAppointmentTrendRecord(normalizedOdsCode, packedRecord),
      );
    },
  });
}

export function getPcnAppointmentSeries({
  pcnCode,
  months,
  signal,
  concurrency,
  onProgress,
} = {}) {
  const normalizedPcnCode = String(pcnCode || '').trim().toUpperCase();
  if (!normalizedPcnCode) throw new TypeError('pcnCode is required');

  return getSeries({
    entity: { type: 'pcn', id: normalizedPcnCode },
    months,
    signal,
    concurrency,
    onProgress,
    extract: (artifact, month) => {
      const members = [];
      for (const [odsCode, packedRecord] of Object.entries(artifact.records)) {
        // pcnCode is the first packed field; avoid hydrating unrelated practices.
        if (String(packedRecord[0] || '').toUpperCase() === normalizedPcnCode) {
          members.push(hydrateAppointmentTrendRecord(odsCode, packedRecord));
        }
      }
      if (members.length === 0) {
        return gapFor(
          month,
          'pcn-not-found',
          `${normalizedPcnCode} has no members in the ${month.label} appointment trend data`,
        );
      }

      const aggregate = aggregateAppointmentRecord(members, {
        pcnCode: normalizedPcnCode,
        pcnName: normalizedPcnCode,
      });
      return successfulPoint(month, aggregate);
    },
  });
}

/** Generic convenience wrapper for repositories/components that select entity type dynamically. */
export function getAppointmentSeries(options = {}) {
  if (options.entityType === 'practice') {
    return getPracticeAppointmentSeries({ ...options, odsCode: options.odsCode || options.entityId });
  }
  if (options.entityType === 'pcn') {
    return getPcnAppointmentSeries({ ...options, pcnCode: options.pcnCode || options.entityId });
  }
  throw new TypeError('entityType must be "practice" or "pcn"');
}

/** Clear completed values and abort all repository-owned in-flight work. */
export function clearNationalDataRepository() {
  repositoryGeneration += 1;
  indexRequests.clear({ abortInFlight: true });
  snapshotRequests.clear({ abortInFlight: true });
  trendRequests.clear({ abortInFlight: true });
  snapshotCache.clear();
  entitySeriesCache.clear();
  entityMonthCache.clear();
}

export const resetNationalDataRepository = clearNationalDataRepository;

export default {
  loadAppointmentIndex,
  getAppointmentSnapshot,
  getPracticeAppointmentSeries,
  getPcnAppointmentSeries,
  getAppointmentSeries,
  clearNationalDataRepository,
  resetNationalDataRepository,
};
