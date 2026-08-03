/**
 * Runtime repository for v2 telephony, online-consultation and workforce data.
 *
 * Telephony and online-consultation loaders return a React-ready wrapper:
 * {
 *   dataByMonth: {
 *     'June 2026': { dataMonth, practices, national, populationMap },
 *   },
 *   months: ['May 2026', 'June 2026'], // chronological
 *   latest: 'June 2026',
 *   selectedMonth: 'June 2026',
 *   gaps: [{ dataset, id, month, label, kind, error: { code, message } }],
 *   partial: false,
 * }
 *
 * Historical months are hydrated from compact trend artifacts. The selected
 * month (or latest month by default) is replaced by a full snapshot. Packed
 * artifacts are retained only while in flight; completed cache entries contain
 * hydrated compact month maps. Workforce loads exactly one full snapshot.
 */

import { AsyncRequestCache, LruCache, createAbortError } from './cachePrimitives.js';
import { isoMonthToLabel, monthLabelToIso } from './appointmentTrendSchema.js';
import {
  ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
  ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
  SUPPLEMENTAL_SCHEMA_VERSION,
  TELEPHONY_SNAPSHOT_SCHEMA_ID,
  TELEPHONY_TREND_SCHEMA_ID,
  WORKFORCE_SNAPSHOT_SCHEMA_ID,
  hydrateOnlineConsultationsTrendRecord,
  hydrateTelephonyTrendRecord,
  validateOnlineConsultationsSnapshot,
  validateOnlineConsultationsTrendArtifact,
  validateTelephonySnapshot,
  validateTelephonyTrendArtifact,
  validateWorkforceSnapshot,
} from './supplementalDataSchema.js';

export const TELEPHONY_V2_INDEX_URL = '/data/v2/telephony/index.json';
export const ONLINE_CONSULTATIONS_V2_INDEX_URL =
  '/data/v2/online-consultations/index.json';
export const WORKFORCE_V2_INDEX_URL = '/data/v2/workforce/index.json';
export const MAX_SUPPLEMENTAL_CONCURRENCY = 4;

const INDEX_SCHEMA = 'caip.app/national-data-index';
const INDEX_VERSION = 1;
const API_CONTRACT_VERSION = 1;
const COMPACT_MONTH_CACHE_SIZE = 64;

const CONFIGS = Object.freeze({
  telephony: Object.freeze({
    dataset: 'telephony',
    indexUrl: TELEPHONY_V2_INDEX_URL,
    snapshotSchema: TELEPHONY_SNAPSHOT_SCHEMA_ID,
    trendSchema: TELEPHONY_TREND_SCHEMA_ID,
    validateSnapshot: validateTelephonySnapshot,
    validateTrend: validateTelephonyTrendArtifact,
    hydrateTrendRecord: hydrateTelephonyTrendRecord,
  }),
  'online-consultations': Object.freeze({
    dataset: 'online-consultations',
    indexUrl: ONLINE_CONSULTATIONS_V2_INDEX_URL,
    snapshotSchema: ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
    trendSchema: ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
    validateSnapshot: validateOnlineConsultationsSnapshot,
    validateTrend: validateOnlineConsultationsTrendArtifact,
    hydrateTrendRecord: hydrateOnlineConsultationsTrendRecord,
  }),
  workforce: Object.freeze({
    dataset: 'workforce',
    indexUrl: WORKFORCE_V2_INDEX_URL,
    snapshotSchema: WORKFORCE_SNAPSHOT_SCHEMA_ID,
    trendSchema: null,
    validateSnapshot: validateWorkforceSnapshot,
    validateTrend: null,
    hydrateTrendRecord: null,
  }),
});

export class SupplementalDataRepositoryError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SupplementalDataRepositoryError';
    this.code = code;
    Object.assign(this, details);
  }
}

const indexRequests = new AsyncRequestCache();
// Completed full snapshots live only in the per-dataset one-entry LRUs below.
const snapshotRequests = new AsyncRequestCache({ shouldCache: () => false });
// The shared loader resolves to a hydrated compact month, never a packed artifact.
const trendRequests = new AsyncRequestCache({ shouldCache: () => false });
const compactMonthCache = new LruCache(COMPACT_MONTH_CACHE_SIZE);
const snapshotCaches = Object.freeze({
  telephony: new LruCache(1),
  'online-consultations': new LruCache(1),
  workforce: new LruCache(1),
});
let repositoryGeneration = 0;

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);

const configFor = (dataset) => {
  const config = CONFIGS[dataset];
  if (!config) {
    throw new SupplementalDataRepositoryError(
      'unsupported-dataset',
      `Unsupported supplemental dataset: ${dataset}`,
      { dataset },
    );
  }
  return config;
};

const isAbortError = (error) => error?.name === 'AbortError';

const throwIfAborted = (signal) => {
  if (signal?.aborted) throw createAbortError(signal.reason);
};

const throwIfRepositoryChanged = (generation) => {
  if (generation !== repositoryGeneration) {
    throw createAbortError('The supplemental data repository was reset.');
  }
};

const fetchJson = async (url, { signal } = {}) => {
  throwIfAborted(signal);
  let response;
  try {
    response = await fetch(url, signal ? { signal } : undefined);
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw createAbortError(signal?.reason || error);
    throw new SupplementalDataRepositoryError(
      'network-error',
      `Unable to fetch supplemental data from ${url}: ${error?.message || error}`,
      { url },
    );
  }

  if (!response.ok) {
    throw new SupplementalDataRepositoryError(
      'http-error',
      `Supplemental data request failed with HTTP ${response.status}: ${url}`,
      { url, status: response.status },
    );
  }

  try {
    const text = await response.text();
    throwIfAborted(signal);
    return JSON.parse(text);
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw createAbortError(signal?.reason || error);
    throw new SupplementalDataRepositoryError(
      'invalid-json',
      `Supplemental data response is not valid JSON: ${url}`,
      { url },
    );
  }
};

const validSha256 = (value) => /^[a-f0-9]{64}$/i.test(String(value || ''));

const validateDescriptor = (descriptor, entry, config, kind) => {
  const context = `${entry.label || entry.id || 'month'} ${kind}`;
  const errors = [];
  if (!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)) {
    return [`${context} descriptor must be an object`];
  }

  const expectedPrefix = `/data/v2/${config.dataset}/${kind}s/`;
  if (
    typeof descriptor.url !== 'string'
    || !descriptor.url.startsWith(expectedPrefix)
    || descriptor.url.split('/').includes('..')
  ) {
    errors.push(`${context}.url is outside its v2 dataset directory`);
  }
  if (!validSha256(descriptor.sha256)) {
    errors.push(`${context}.sha256 must be a SHA-256 hex digest`);
  } else if (typeof descriptor.url === 'string') {
    const expectedFile = `${entry.id}.${descriptor.sha256.slice(0, 12)}.json`;
    if (descriptor.url?.slice(descriptor.url.lastIndexOf('/') + 1) !== expectedFile) {
      errors.push(`${context}.url does not contain its month and content hash`);
    }
  }
  ['bytes', 'gzipBytes', 'records'].forEach((field) => {
    if (!Number.isInteger(descriptor[field]) || descriptor[field] < 0) {
      errors.push(`${context}.${field} must be a non-negative integer`);
    }
  });
  if (descriptor.schemaVersion !== SUPPLEMENTAL_SCHEMA_VERSION) {
    errors.push(`${context}.schemaVersion is unsupported`);
  }
  return errors;
};

const validateStorageSchemas = (index, config, errors) => {
  const snapshot = index.storageSchemas?.snapshot;
  if (
    snapshot?.id !== config.snapshotSchema
    || snapshot?.version !== SUPPLEMENTAL_SCHEMA_VERSION
  ) {
    errors.push('snapshot storage schema is unsupported');
  }

  const trend = index.storageSchemas?.trend;
  if (config.trendSchema) {
    if (trend?.id !== config.trendSchema || trend?.version !== SUPPLEMENTAL_SCHEMA_VERSION) {
      errors.push('trend storage schema is unsupported');
    }
  } else if (trend !== undefined) {
    errors.push('workforce index must not define a trend storage schema');
  }
};

const validateTotals = (index, config, entries, errors) => {
  if (index.totals?.months !== entries.length) {
    errors.push('totals.months does not match the index');
  }

  const kinds = ['snapshot', ...(config.trendSchema ? ['trend'] : [])];
  kinds.forEach((kind) => {
    ['records', 'bytes', 'gzipBytes'].forEach((field) => {
      const expected = entries.reduce((sum, entry) => sum + (entry?.[kind]?.[field] || 0), 0);
      if (index.totals?.[kind]?.[field] !== expected) {
        errors.push(`totals.${kind}.${field} does not match the index`);
      }
    });
  });
  if (!config.trendSchema && index.totals?.trend !== undefined) {
    errors.push('workforce totals must not include trend totals');
  }
};

const validateSupplementalIndex = (index, config) => {
  const errors = [];
  if (!index || typeof index !== 'object' || Array.isArray(index)) {
    throw new SupplementalDataRepositoryError(
      'invalid-index',
      `${config.dataset} v2 index must be an object`,
      { dataset: config.dataset },
    );
  }

  if (index.schema !== INDEX_SCHEMA) errors.push('schema is unsupported');
  if (index.version !== INDEX_VERSION) errors.push('index version is unsupported');
  if (index.apiContractVersion !== API_CONTRACT_VERSION) {
    errors.push('API contract version is unsupported');
  }
  if (index.dataset !== config.dataset) errors.push(`dataset must be ${config.dataset}`);
  if (typeof index.generatedAt !== 'string' || !index.generatedAt) {
    errors.push('generatedAt must be present');
  }
  validateStorageSchemas(index, config, errors);

  if (!Array.isArray(index.months) || index.months.length === 0) {
    errors.push('months must be a non-empty array');
  }
  const entries = Array.isArray(index.months) ? index.months : [];
  const ids = [];

  entries.forEach((entry, position) => {
    const context = `months[${position}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${context} must be an object`);
      return;
    }
    try {
      if (isoMonthToLabel(entry.id) !== entry.label) {
        errors.push(`${context}.label does not match its ISO id`);
      }
    } catch {
      errors.push(`${context}.id must use YYYY-MM`);
    }
    ids.push(entry.id);
    errors.push(...validateDescriptor(entry.snapshot, entry, config, 'snapshot'));

    if (config.trendSchema) {
      errors.push(...validateDescriptor(entry.trend, entry, config, 'trend'));
      if (!hasOwn(entry, 'national')) {
        errors.push(`${context}.national must be present`);
      } else if (entry.national !== null && (
        typeof entry.national !== 'object' || Array.isArray(entry.national)
      )) {
        errors.push(`${context}.national must be an object or null`);
      }
    } else {
      if (entry.trend !== undefined) errors.push(`${context}.trend is not valid for workforce`);
      if (hasOwn(entry, 'national')) errors.push(`${context}.national is not valid for workforce`);
    }
  });

  if (new Set(ids).size !== ids.length) errors.push('month ids must be unique');
  if (ids.some((id, position) => position > 0 && id <= ids[position - 1])) {
    errors.push('months must be chronological');
  }
  if (ids.length > 0 && index.latest !== ids[ids.length - 1]) {
    errors.push('latest month is incorrect');
  }
  validateTotals(index, config, entries, errors);

  if (errors.length > 0) {
    throw new SupplementalDataRepositoryError(
      'invalid-index',
      `${config.dataset} v2 index is invalid: ${errors.join('; ')}`,
      { dataset: config.dataset, errors },
    );
  }
  return index;
};

export async function loadSupplementalIndex(dataset, { signal } = {}) {
  const generation = repositoryGeneration;
  const config = configFor(dataset);
  const index = await indexRequests.get(
    config.indexUrl,
    async ({ signal: requestSignal }) => validateSupplementalIndex(
      await fetchJson(config.indexUrl, { signal: requestSignal }),
      config,
    ),
    { signal },
  );
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  return index;
}

export const loadTelephonyIndex = (options) => loadSupplementalIndex('telephony', options);
export const loadOnlineConsultationsIndex = (options) => (
  loadSupplementalIndex('online-consultations', options)
);
export const loadWorkforceIndex = (options) => loadSupplementalIndex('workforce', options);

const normalizeMonth = (month) => {
  const value = String(month || '').trim();
  if (!value) throw new TypeError('A supplemental data month is required');
  try {
    return { id: value, label: isoMonthToLabel(value) };
  } catch {
    const id = monthLabelToIso(value);
    return { id, label: isoMonthToLabel(id) };
  }
};

const indexedEntry = (index, month, { fallbackToLatest = false } = {}) => {
  const normalized = normalizeMonth(month);
  const entry = index.months.find((candidate) => candidate.id === normalized.id);
  if (entry) return { entry, normalized, fallback: false };
  if (fallbackToLatest) {
    return {
      entry: index.months[index.months.length - 1],
      normalized,
      fallback: true,
    };
  }
  throw new SupplementalDataRepositoryError(
    'month-not-indexed',
    `${index.dataset} data is not indexed for ${normalized.label}`,
    { dataset: index.dataset, ...normalized },
  );
};

const validationErrors = (validator, value) => {
  try {
    const errors = validator(value);
    return Array.isArray(errors) ? errors : ['schema validator did not return an error list'];
  } catch (error) {
    return [`schema validation failed: ${error?.message || error}`];
  }
};

const validateSnapshotForEntry = (snapshot, entry, config) => {
  const errors = validationErrors(config.validateSnapshot, snapshot);
  if (snapshot?.month !== entry.id) errors.push('snapshot month does not match the index');
  if (snapshot?.label !== entry.label || snapshot?.dataMonth !== entry.label) {
    errors.push('snapshot label does not match the index');
  }
  if (Array.isArray(snapshot?.practices) && snapshot.practices.length !== entry.snapshot.records) {
    errors.push('snapshot record count does not match the index');
  }
  if (errors.length > 0) {
    throw new SupplementalDataRepositoryError(
      'invalid-snapshot',
      `Invalid ${entry.label} ${config.dataset} snapshot: ${errors.join('; ')}`,
      { dataset: config.dataset, month: entry.id, url: entry.snapshot.url, errors },
    );
  }
  return snapshot;
};

const validateTrendForEntry = (artifact, entry, config) => {
  const errors = validationErrors(config.validateTrend, artifact);
  if (artifact?.month !== entry.id) errors.push('trend month does not match the index');
  if (artifact?.label !== entry.label || artifact?.dataMonth !== entry.label) {
    errors.push('trend label does not match the index');
  }
  if (artifact?.schema !== config.trendSchema) errors.push('trend schema is unsupported');
  if (artifact?.version !== entry.trend.schemaVersion) {
    errors.push('trend version does not match the index');
  }
  if (artifact?.records && Object.keys(artifact.records).length !== entry.trend.records) {
    errors.push('trend record count does not match the index');
  }
  if (errors.length > 0) {
    throw new SupplementalDataRepositoryError(
      'invalid-trend-artifact',
      `Invalid ${entry.label} ${config.dataset} trend artifact: ${errors.join('; ')}`,
      { dataset: config.dataset, month: entry.id, url: entry.trend.url, errors },
    );
  }
  return artifact;
};

const loadSnapshotEntry = async (config, entry, { signal } = {}) => {
  const generation = repositoryGeneration;
  throwIfAborted(signal);
  const cache = snapshotCaches[config.dataset];
  const cached = cache.get(entry.id);
  if (cached !== undefined) return cached;

  const snapshot = await snapshotRequests.get(
    entry.snapshot.url,
    async ({ signal: requestSignal }) => validateSnapshotForEntry(
      await fetchJson(entry.snapshot.url, { signal: requestSignal }),
      entry,
      config,
    ),
    { signal },
  );
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  cache.set(entry.id, snapshot);
  return snapshot;
};

const getSnapshot = async (dataset, month, { signal } = {}) => {
  const generation = repositoryGeneration;
  const config = configFor(dataset);
  const index = await loadSupplementalIndex(dataset, { signal });
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  const { entry } = indexedEntry(index, month);
  const snapshot = await loadSnapshotEntry(config, entry, { signal });
  throwIfRepositoryChanged(generation);
  return snapshot;
};

export const getTelephonySnapshot = (month, options) => getSnapshot('telephony', month, options);
export const getOnlineConsultationsSnapshot = (month, options) => (
  getSnapshot('online-consultations', month, options)
);
export const getWorkforceSnapshot = (month, options) => getSnapshot('workforce', month, options);

const compactCacheKey = (config, entry) => `${config.dataset}|${entry.trend.url}`;

const hydrateCompactArtifact = (artifact, entry, config) => {
  try {
    return {
      id: entry.id,
      label: entry.label,
      dataMonth: entry.label,
      practices: Object.entries(artifact.records).map(([odsCode, packedRecord]) => (
        config.hydrateTrendRecord(odsCode, packedRecord)
      )),
    };
  } catch (error) {
    throw new SupplementalDataRepositoryError(
      'invalid-trend-artifact',
      `Unable to hydrate ${entry.label} ${config.dataset} trend data: ${error?.message || error}`,
      { dataset: config.dataset, month: entry.id, url: entry.trend.url },
    );
  }
};

const loadCompactMonth = async (config, entry, { signal } = {}) => {
  const generation = repositoryGeneration;
  const key = compactCacheKey(config, entry);
  const cached = compactMonthCache.get(key);
  if (cached !== undefined) return cached;

  const compactMonth = await trendRequests.get(
    entry.trend.url,
    async ({ signal: requestSignal }) => {
      const artifact = validateTrendForEntry(
        await fetchJson(entry.trend.url, { signal: requestSignal }),
        entry,
        config,
      );
      return hydrateCompactArtifact(artifact, entry, config);
    },
    { signal },
  );
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  compactMonthCache.set(key, compactMonth);
  return compactMonth;
};

const normalizeConcurrency = (value) => {
  if (value === undefined) return MAX_SUPPLEMENTAL_CONCURRENCY;
  if (!Number.isFinite(value) || value < 1) {
    throw new TypeError('concurrency must be a positive number');
  }
  return Math.min(MAX_SUPPLEMENTAL_CONCURRENCY, Math.floor(value));
};

const reportProgress = (onProgress, completed, total, item) => {
  if (!onProgress) return;
  try {
    onProgress(completed, total, item);
  } catch {
    // Progress is observational and cannot invalidate otherwise good data.
  }
};

const mapWithConcurrency = async (
  items,
  concurrency,
  mapper,
  { signal, onProgress, generation = repositoryGeneration } = {},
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
      throwIfRepositoryChanged(generation);
    }
  };

  await Promise.all(Array.from(
    { length: Math.min(concurrency, items.length) },
    () => worker(),
  ));
  return results;
};

const gapFromError = (config, entry, kind, error) => ({
  dataset: config.dataset,
  id: entry.id,
  month: entry.id,
  label: entry.label,
  kind,
  error: {
    code: error?.code || `${kind}-error`,
    message: error?.message || String(error),
    ...(error?.status === undefined ? {} : { status: error.status }),
    ...(error?.url ? { url: error.url } : {}),
  },
});

const IDENTITY_FIELDS = Object.freeze([
  'gpName',
  'practiceName',
  'pcnCode',
  'pcnName',
  'subICBCode',
  'subICBName',
  'icbCode',
  'icbName',
  'regionCode',
  'regionName',
]);

const validateIdentitySnapshot = (identitySnapshot, config) => {
  if (identitySnapshot === undefined || identitySnapshot === null) return null;
  if (
    typeof identitySnapshot !== 'object'
    || Array.isArray(identitySnapshot)
    || !Array.isArray(identitySnapshot.practices)
  ) {
    throw new SupplementalDataRepositoryError(
      'invalid-identity-snapshot',
      'identitySnapshot must contain a practices array',
      { dataset: config.dataset },
    );
  }
  if (identitySnapshot.schema === config.snapshotSchema) {
    const errors = validationErrors(config.validateSnapshot, identitySnapshot);
    if (errors.length > 0) {
      throw new SupplementalDataRepositoryError(
        'invalid-identity-snapshot',
        `Invalid supplied ${config.dataset} identity snapshot: ${errors.join('; ')}`,
        { dataset: config.dataset, errors },
      );
    }
  }
  return identitySnapshot;
};

const identityMapFrom = (snapshot) => {
  const identities = new Map();
  (snapshot?.practices || []).forEach((practice) => {
    const odsCode = String(practice?.odsCode || '').trim();
    if (!odsCode) return;
    const identity = {};
    IDENTITY_FIELDS.forEach((field) => {
      if (practice[field] !== undefined && practice[field] !== null) {
        identity[field] = practice[field];
      }
    });
    identities.set(odsCode, identity);
    identities.set(odsCode.toUpperCase(), identity);
  });
  return identities;
};

const enrichIdentity = (practice, identities) => {
  const odsCode = String(practice?.odsCode || '').trim();
  const identity = identities.get(odsCode) || identities.get(odsCode.toUpperCase()) || {};
  const pcnCode = practice?.pcnCode || identity.pcnCode || '';
  return {
    ...practice,
    odsCode,
    pcnCode,
    gpName: identity.gpName || identity.practiceName || practice?.gpName || odsCode,
    pcnName: identity.pcnName || practice?.pcnName || pcnCode,
    subICBCode: identity.subICBCode || practice?.subICBCode || '',
    subICBName: identity.subICBName || practice?.subICBName || '',
    icbCode: identity.icbCode || practice?.icbCode || '',
    icbName: identity.icbName || practice?.icbName || '',
    regionCode: identity.regionCode || practice?.regionCode || '',
    regionName: identity.regionName || practice?.regionName || '',
  };
};

const populationMapFrom = (practices) => Object.fromEntries(
  practices.map((practice) => {
    const value = Number(practice.listSize);
    return [practice.odsCode, Number.isFinite(value) && value >= 0 ? value : 0];
  }),
);

const monthForHistory = (value, entry, national, identities, dataKind) => {
  const practices = value.practices.map((practice) => enrichIdentity(practice, identities));
  return {
    dataMonth: entry.label,
    dataKind,
    practices,
    national: value.national ?? national ?? null,
    populationMap: populationMapFrom(practices),
  };
};

const loadTrendDataSet = async (dataset, {
  selectedMonth,
  identitySnapshot,
  signal,
  concurrency,
  onProgress,
} = {}) => {
  const generation = repositoryGeneration;
  const config = configFor(dataset);
  const limit = normalizeConcurrency(concurrency);
  const index = await loadSupplementalIndex(dataset, { signal });
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  const latestEntry = index.months[index.months.length - 1];
  const hasSelectedMonth = selectedMonth !== undefined
    && selectedMonth !== null
    && String(selectedMonth).trim() !== '';
  const normalizedSelection = hasSelectedMonth
    ? normalizeMonth(selectedMonth)
    : { id: latestEntry.id, label: latestEntry.label };
  const selectedEntry = index.months.find(entry => entry.id === normalizedSelection.id) || null;
  // Before a source's first publication there is no selected-month snapshot.
  // Keep its published compact history usable and use the latest full snapshot
  // only as the identity source; absence before publication is not a load gap.
  const snapshotEntry = selectedEntry || latestEntry;
  const selectedMonthPublished = Boolean(selectedEntry);
  const suppliedIdentity = validateIdentitySnapshot(identitySnapshot, config);

  let suppliedSelectedSnapshot = null;
  if (
    suppliedIdentity?.schema === config.snapshotSchema
    && suppliedIdentity.month === snapshotEntry.id
  ) {
    suppliedSelectedSnapshot = validateSnapshotForEntry(
      suppliedIdentity,
      snapshotEntry,
      config,
    );
    snapshotCaches[dataset].set(snapshotEntry.id, suppliedSelectedSnapshot);
  }

  reportProgress(onProgress, 0, index.months.length, null);
  const results = await mapWithConcurrency(
    index.months,
    limit,
    async (entry) => {
      const kind = entry.id === snapshotEntry.id ? 'snapshot' : 'trend';
      try {
        const value = kind === 'snapshot'
          ? suppliedSelectedSnapshot || await loadSnapshotEntry(config, entry, { signal })
          : await loadCompactMonth(config, entry, { signal });
        return { status: 'ok', entry, kind, value };
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) {
          throw createAbortError(signal?.reason || error);
        }
        return { status: 'gap', entry, kind, gap: gapFromError(config, entry, kind, error) };
      }
    },
    { signal, onProgress, generation },
  );
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);

  const selectedResult = results.find((result) => result.entry.id === snapshotEntry.id);
  const identitySource = suppliedIdentity || (
    selectedResult?.status === 'ok' ? selectedResult.value : null
  );
  const identities = identityMapFrom(identitySource);
  const dataByMonth = {};
  const gaps = [];

  results.forEach((result) => {
    if (result.status === 'gap') {
      gaps.push(result.gap);
      return;
    }
    dataByMonth[result.entry.label] = monthForHistory(
      result.value,
      result.entry,
      result.entry.national,
      identities,
      result.kind,
    );
  });

  return {
    dataByMonth,
    months: index.months.map((entry) => entry.label),
    latest: latestEntry.label,
    selectedMonth: normalizedSelection.label,
    selectedMonthPublished,
    snapshotMonth: snapshotEntry.label,
    gaps,
    partial: gaps.length > 0,
  };
};

export const loadTelephonyDataSet = (options) => loadTrendDataSet('telephony', options);
export const loadOnlineConsultationsDataSet = (options) => (
  loadTrendDataSet('online-consultations', options)
);

export async function loadWorkforceDataSet({ month, signal, onProgress } = {}) {
  const generation = repositoryGeneration;
  const config = configFor('workforce');
  const index = await loadWorkforceIndex({ signal });
  throwIfAborted(signal);
  throwIfRepositoryChanged(generation);
  const latestEntry = index.months[index.months.length - 1];
  const hasRequestedMonth = month !== undefined && month !== null && String(month).trim() !== '';
  let requestedMonth = null;
  let effectiveEntry = latestEntry;
  let fallback = false;

  if (hasRequestedMonth) {
    const resolved = indexedEntry(index, month, { fallbackToLatest: true });
    requestedMonth = resolved.normalized.label;
    effectiveEntry = resolved.entry;
    fallback = resolved.fallback;
  }

  reportProgress(onProgress, 0, 1, null);
  const dataByMonth = {};
  const gaps = [];
  try {
    const snapshot = await loadSnapshotEntry(config, effectiveEntry, { signal });
    throwIfAborted(signal);
    throwIfRepositoryChanged(generation);
    dataByMonth[effectiveEntry.label] = snapshot;
    reportProgress(onProgress, 1, 1, { status: 'ok', entry: effectiveEntry });
    throwIfRepositoryChanged(generation);
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw createAbortError(signal?.reason || error);
    const gap = gapFromError(config, effectiveEntry, 'snapshot', error);
    gaps.push(gap);
    reportProgress(onProgress, 1, 1, { status: 'gap', entry: effectiveEntry, gap });
  }
  throwIfRepositoryChanged(generation);

  return {
    dataByMonth,
    months: index.months.map((entry) => entry.label),
    latest: latestEntry.label,
    requestedMonth,
    effectiveMonth: effectiveEntry.label,
    fallback,
    gaps,
  };
}

/** Clear completed values and abort all repository-owned in-flight work. */
export function clearSupplementalDataRepository() {
  repositoryGeneration += 1;
  indexRequests.clear({ abortInFlight: true });
  snapshotRequests.clear({ abortInFlight: true });
  trendRequests.clear({ abortInFlight: true });
  compactMonthCache.clear();
  Object.values(snapshotCaches).forEach((cache) => cache.clear());
}

export const resetSupplementalDataRepository = clearSupplementalDataRepository;

export default {
  loadSupplementalIndex,
  loadTelephonyIndex,
  loadOnlineConsultationsIndex,
  loadWorkforceIndex,
  getTelephonySnapshot,
  getOnlineConsultationsSnapshot,
  getWorkforceSnapshot,
  loadTelephonyDataSet,
  loadOnlineConsultationsDataSet,
  loadWorkforceDataSet,
  clearSupplementalDataRepository,
  resetSupplementalDataRepository,
};
