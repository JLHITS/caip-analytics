import { existsSync, readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { gzipSync } from 'node:zlib';
import { join, relative, resolve, sep } from 'node:path';

import {
  ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
  ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
  SUPPLEMENTAL_SCHEMA_VERSION,
  TELEPHONY_SNAPSHOT_SCHEMA_ID,
  TELEPHONY_TREND_SCHEMA_ID,
  WORKFORCE_SNAPSHOT_SCHEMA_ID,
  buildOnlineConsultationsSnapshot,
  buildOnlineConsultationsTrendArtifact,
  buildTelephonySnapshot,
  buildTelephonyTrendArtifact,
  buildWorkforceSnapshot,
  compareOnlineConsultationsSnapshotToTrendArtifact,
  compareTelephonySnapshotToTrendArtifact,
  summariseOnlineConsultationsNational,
  summariseTelephonyNational,
  validateOnlineConsultationsSnapshot,
  validateOnlineConsultationsTrendArtifact,
  validateTelephonySnapshot,
  validateTelephonyTrendArtifact,
  validateWorkforceSnapshot,
} from '../../src/data/supplementalDataSchema.js';
import { isoMonthToLabel } from '../../src/data/appointmentTrendSchema.js';
import {
  NATIONAL_DATA_API_CONTRACT_VERSION,
  NATIONAL_DATA_MANIFEST_VERSION,
} from './appointmentTrendArtifacts.js';
import {
  assertNoUnexpectedMonthRemovals,
  createArtifactStagingDirectory,
  publishStagedArtifacts,
  removeArtifactStagingDirectory,
  sha256Hex,
  stageHashedJsonArtifact,
  writeJsonAtomic,
} from './artifactWriter.js';

export const SUPPLEMENTAL_INDEX_VERSION = 1;

const MiB = 1024 * 1024;

export const SUPPLEMENTAL_ARTIFACT_SIZE_BUDGET = Object.freeze({
  telephony: Object.freeze({
    snapshot: Object.freeze({
      perMonthBytes: 8 * MiB,
      perMonthGzipBytes: 2 * MiB,
      totalBytes: 128 * MiB,
      totalGzipBytes: 32 * MiB,
    }),
    trend: Object.freeze({
      perMonthBytes: 2 * MiB,
      perMonthGzipBytes: 768 * 1024,
      totalBytes: 32 * MiB,
      totalGzipBytes: 12 * MiB,
    }),
  }),
  'online-consultations': Object.freeze({
    snapshot: Object.freeze({
      perMonthBytes: 8 * MiB,
      perMonthGzipBytes: 2 * MiB,
      totalBytes: 256 * MiB,
      totalGzipBytes: 64 * MiB,
    }),
    trend: Object.freeze({
      perMonthBytes: 2 * MiB,
      perMonthGzipBytes: 768 * 1024,
      totalBytes: 64 * MiB,
      totalGzipBytes: 24 * MiB,
    }),
  }),
  workforce: Object.freeze({
    snapshot: Object.freeze({
      perMonthBytes: 12 * MiB,
      perMonthGzipBytes: 2 * MiB,
      totalBytes: 128 * MiB,
      totalGzipBytes: 24 * MiB,
    }),
  }),
});

const CONFIGS = Object.freeze({
  telephony: Object.freeze({
    dataset: 'telephony',
    snapshotSchema: TELEPHONY_SNAPSHOT_SCHEMA_ID,
    trendSchema: TELEPHONY_TREND_SCHEMA_ID,
    buildSnapshot: buildTelephonySnapshot,
    buildTrend: buildTelephonyTrendArtifact,
    validateSnapshot: validateTelephonySnapshot,
    validateTrend: validateTelephonyTrendArtifact,
    compare: compareTelephonySnapshotToTrendArtifact,
    summariseNational: summariseTelephonyNational,
  }),
  'online-consultations': Object.freeze({
    dataset: 'online-consultations',
    snapshotSchema: ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
    trendSchema: ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
    buildSnapshot: buildOnlineConsultationsSnapshot,
    buildTrend: buildOnlineConsultationsTrendArtifact,
    validateSnapshot: validateOnlineConsultationsSnapshot,
    validateTrend: validateOnlineConsultationsTrendArtifact,
    compare: compareOnlineConsultationsSnapshotToTrendArtifact,
    summariseNational: summariseOnlineConsultationsNational,
  }),
  workforce: Object.freeze({
    dataset: 'workforce',
    snapshotSchema: WORKFORCE_SNAPSHOT_SCHEMA_ID,
    buildSnapshot: buildWorkforceSnapshot,
    validateSnapshot: validateWorkforceSnapshot,
  }),
});

const configFor = (dataset) => {
  const config = CONFIGS[dataset];
  if (!config) throw new Error(`Unsupported supplemental dataset: ${dataset}`);
  return config;
};

const assertWithin = (actual, maximum, description) => {
  if (actual > maximum) {
    throw new Error(
      `${description} is ${actual.toLocaleString()} bytes; budget is ${maximum.toLocaleString()} bytes`,
    );
  }
};

export function assertSupplementalSizeBudget(dataset, entries) {
  const budget = SUPPLEMENTAL_ARTIFACT_SIZE_BUDGET[dataset];
  if (!budget) throw new Error(`No size budget is defined for ${dataset}`);
  const totals = {
    snapshot: { records: 0, bytes: 0, gzipBytes: 0 },
    ...(budget.trend ? { trend: { records: 0, bytes: 0, gzipBytes: 0 } } : {}),
  };

  entries.forEach((entry) => {
    ['snapshot', ...(budget.trend ? ['trend'] : [])].forEach((kind) => {
      const descriptor = entry[kind];
      if (!descriptor) throw new Error(`${entry.label} ${dataset} entry is missing ${kind}`);
      assertWithin(
        descriptor.bytes,
        budget[kind].perMonthBytes,
        `${entry.label} ${dataset} ${kind}`,
      );
      assertWithin(
        descriptor.gzipBytes,
        budget[kind].perMonthGzipBytes,
        `${entry.label} gzipped ${dataset} ${kind}`,
      );
      totals[kind].records += descriptor.records;
      totals[kind].bytes += descriptor.bytes;
      totals[kind].gzipBytes += descriptor.gzipBytes;
    });
  });

  Object.entries(totals).forEach(([kind, total]) => {
    assertWithin(total.bytes, budget[kind].totalBytes, `All ${dataset} ${kind} artifacts`);
    assertWithin(
      total.gzipBytes,
      budget[kind].totalGzipBytes,
      `All gzipped ${dataset} ${kind} artifacts`,
    );
  });
  return totals;
}

export function createSupplementalArtifactBuild(outputDirectory, dataset) {
  const config = configFor(dataset);
  const v2Root = join(outputDirectory, 'v2');
  const stagingRoot = join(v2Root, '.staging');
  return {
    config,
    outputDirectory,
    v2Root,
    stagingRoot,
    stagingDirectory: createArtifactStagingDirectory(stagingRoot, dataset),
    finalSnapshotDirectory: join(v2Root, dataset, 'snapshots'),
    finalTrendDirectory: config.trendSchema ? join(v2Root, dataset, 'trends') : null,
    stagedArtifacts: [],
    entries: [],
  };
}

export const createTelephonyArtifactBuild = (outputDirectory) => (
  createSupplementalArtifactBuild(outputDirectory, 'telephony')
);

export const createOnlineConsultationsArtifactBuild = (outputDirectory) => (
  createSupplementalArtifactBuild(outputDirectory, 'online-consultations')
);

export const createWorkforceArtifactBuild = (outputDirectory) => (
  createSupplementalArtifactBuild(outputDirectory, 'workforce')
);

const descriptorFor = (dataset, kind, staged, records) => ({
  url: `/data/v2/${dataset}/${kind}s/${staged.fileName}`,
  sha256: staged.sha256,
  bytes: staged.bytes,
  gzipBytes: staged.gzipBytes,
  records,
  schemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
});

export function stageSupplementalMonth(build, { monthData, populationByOds, getListSize }) {
  if (!build?.config) throw new Error('A supplemental artifact build is required');
  const enrichment = { populationByOds, getListSize };
  const snapshot = build.config.buildSnapshot(monthData, enrichment);
  const snapshotErrors = build.config.validateSnapshot(snapshot);
  if (snapshotErrors.length > 0) {
    throw new Error(`${snapshot.dataMonth} snapshot integrity failed: ${snapshotErrors.join('; ')}`);
  }
  const snapshotStaged = stageHashedJsonArtifact({
    value: snapshot,
    filenameStem: snapshot.month,
    stagingDirectory: build.stagingDirectory,
    finalDirectory: build.finalSnapshotDirectory,
  });
  const entry = {
    id: snapshot.month,
    label: snapshot.label,
    snapshot: descriptorFor(
      build.config.dataset,
      'snapshot',
      snapshotStaged,
      snapshot.practices.length,
    ),
  };
  const staged = [snapshotStaged];

  if (build.config.buildTrend) {
    const trend = build.config.buildTrend(snapshot);
    const integrityErrors = build.config.compare(snapshot, trend);
    if (integrityErrors.length > 0) {
      throw new Error(`${snapshot.dataMonth} trend integrity failed: ${integrityErrors.join('; ')}`);
    }
    const trendStaged = stageHashedJsonArtifact({
      value: trend,
      filenameStem: trend.month,
      stagingDirectory: build.stagingDirectory,
      finalDirectory: build.finalTrendDirectory,
    });
    entry.trend = descriptorFor(
      build.config.dataset,
      'trend',
      trendStaged,
      Object.keys(trend.records).length,
    );
    entry.national = build.config.summariseNational(snapshot.national);
    staged.push(trendStaged);
  }

  assertSupplementalSizeBudget(build.config.dataset, [entry]);
  build.entries.push(entry);
  build.stagedArtifacts.push(...staged);
  return entry;
}

export const stageTelephonyMonth = (build, options) => {
  if (build?.config?.dataset !== 'telephony') throw new Error('Expected a telephony build');
  return stageSupplementalMonth(build, options);
};

export const stageOnlineConsultationsMonth = (build, options) => {
  if (build?.config?.dataset !== 'online-consultations') {
    throw new Error('Expected an online-consultations build');
  }
  return stageSupplementalMonth(build, options);
};

export const stageWorkforceMonth = (build, options) => {
  if (build?.config?.dataset !== 'workforce') throw new Error('Expected a workforce build');
  return stageSupplementalMonth(build, options);
};

const readJsonIfPresent = (filePath) => {
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, 'utf8'));
};

export function abortSupplementalArtifactBuild(build) {
  if (build?.stagingDirectory && build?.stagingRoot) {
    removeArtifactStagingDirectory(build.stagingDirectory, build.stagingRoot);
  }
}

const storageSchemasFor = (config) => ({
  snapshot: { id: config.snapshotSchema, version: SUPPLEMENTAL_SCHEMA_VERSION },
  ...(config.trendSchema
    ? { trend: { id: config.trendSchema, version: SUPPLEMENTAL_SCHEMA_VERSION } }
    : {}),
});

export function finalizeSupplementalArtifactBuild(
  build,
  {
    generatedAt = new Date().toISOString(),
    allowedRemovedMonths = [],
  } = {},
) {
  if (!build?.config) throw new Error('A supplemental artifact build is required');
  if (!build.entries.length) {
    throw new Error(`Cannot publish an empty ${build.config.dataset} artifact build`);
  }
  const entries = [...build.entries].sort((a, b) => a.id.localeCompare(b.id));
  const ids = entries.map((entry) => entry.id);
  if (new Set(ids).size !== ids.length) {
    throw new Error(`${build.config.dataset} artifact build contains duplicate months`);
  }
  const artifactTotals = assertSupplementalSizeBudget(build.config.dataset, entries);

  const indexPath = join(build.v2Root, build.config.dataset, 'index.json');
  const previousIndex = readJsonIfPresent(indexPath);
  assertNoUnexpectedMonthRemovals({
    previousIndex,
    nextEntries: entries,
    dataset: build.config.dataset,
    allowedRemovedMonths,
  });

  // Promote immutable, content-addressed files before publishing mutable pointers.
  publishStagedArtifacts(build.stagedArtifacts);

  const index = {
    schema: 'caip.app/national-data-index',
    version: SUPPLEMENTAL_INDEX_VERSION,
    apiContractVersion: NATIONAL_DATA_API_CONTRACT_VERSION,
    dataset: build.config.dataset,
    storageSchemas: storageSchemasFor(build.config),
    generatedAt,
    latest: entries.at(-1).id,
    totals: { months: entries.length, ...artifactTotals },
    months: entries,
  };
  const indexDescription = writeJsonAtomic(indexPath, index);

  const manifestPath = join(build.v2Root, 'manifest.json');
  const previousManifest = readJsonIfPresent(manifestPath);
  if (
    previousManifest
    && previousManifest.schema !== 'caip.app/national-data-manifest'
  ) {
    throw new Error('Refusing to merge into an unrecognised national-data manifest');
  }
  const indexUrl = `/data/v2/${build.config.dataset}/index.json`;
  const manifestEntry = {
    index: indexUrl,
    indexSha256: indexDescription.sha256,
    indexVersion: SUPPLEMENTAL_INDEX_VERSION,
    storageSchema: build.config.trendSchema || build.config.snapshotSchema,
    storageSchemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
    snapshotSchema: build.config.snapshotSchema,
    snapshotSchemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
    ...(build.config.trendSchema
      ? {
          trendSchema: build.config.trendSchema,
          trendSchemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
        }
      : {}),
    latest: index.latest,
  };
  const manifest = {
    schema: 'caip.app/national-data-manifest',
    version: NATIONAL_DATA_MANIFEST_VERSION,
    apiContractVersion: NATIONAL_DATA_API_CONTRACT_VERSION,
    generatedAt,
    datasets: {
      ...(previousManifest?.datasets || {}),
      [build.config.dataset]: manifestEntry,
    },
  };
  writeJsonAtomic(manifestPath, manifest);
  abortSupplementalArtifactBuild(build);
  return { index, manifest };
}

export const finalizeTelephonyArtifactBuild = (build, options) => {
  if (build?.config?.dataset !== 'telephony') throw new Error('Expected a telephony build');
  return finalizeSupplementalArtifactBuild(build, options);
};

export const finalizeOnlineConsultationsArtifactBuild = (build, options) => {
  if (build?.config?.dataset !== 'online-consultations') {
    throw new Error('Expected an online-consultations build');
  }
  return finalizeSupplementalArtifactBuild(build, options);
};

export const finalizeWorkforceArtifactBuild = (build, options) => {
  if (build?.config?.dataset !== 'workforce') throw new Error('Expected a workforce build');
  return finalizeSupplementalArtifactBuild(build, options);
};

const publicDataPathFromUrl = (outputDirectory, url) => {
  const prefix = '/data/';
  if (!String(url).startsWith(prefix)) throw new Error(`Artifact URL is outside /data: ${url}`);
  const filePath = resolve(
    outputDirectory,
    ...String(url).slice(prefix.length).split('/').filter(Boolean),
  );
  const outputRoot = resolve(outputDirectory);
  const pathFromRoot = relative(outputRoot, filePath);
  if (pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`)) {
    throw new Error(`Artifact URL escapes the data directory: ${url}`);
  }
  return filePath;
};

const validSha256 = (value) => /^[a-f0-9]{64}$/i.test(String(value || ''));

const verifyDescriptor = (serialized, descriptor, context, errors) => {
  const bytes = Buffer.byteLength(serialized, 'utf8');
  const gzipBytes = gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 }).length;
  const sha256 = sha256Hex(serialized);
  if (!validSha256(descriptor.sha256)) errors.push(`${context} SHA-256 is invalid`);
  for (const field of ['bytes', 'gzipBytes', 'records']) {
    if (!Number.isInteger(descriptor[field]) || descriptor[field] < 0) {
      errors.push(`${context} ${field} is invalid`);
    }
  }
  if (descriptor.schemaVersion !== SUPPLEMENTAL_SCHEMA_VERSION) {
    errors.push(`${context} schema version is invalid`);
  }
  if (bytes !== descriptor.bytes) errors.push(`${context} byte count differs from index`);
  if (gzipBytes !== descriptor.gzipBytes) errors.push(`${context} gzip byte count differs from index`);
  if (sha256 !== descriptor.sha256) errors.push(`${context} SHA-256 differs from index`);
  if (!descriptor.url.endsWith(`.${sha256.slice(0, 12)}.json`)) {
    errors.push(`${context} filename does not contain its content hash`);
  }
};

const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right);

export function verifySupplementalDatasetArtifacts(outputDirectory, dataset) {
  const config = configFor(dataset);
  const errors = [];
  const indexPath = join(outputDirectory, 'v2', dataset, 'index.json');
  const manifestPath = join(outputDirectory, 'v2', 'manifest.json');
  if (!existsSync(indexPath)) return { errors: [`Missing ${dataset} v2 index: ${indexPath}`] };
  if (!existsSync(manifestPath)) {
    return { errors: [`Missing national data v2 manifest: ${manifestPath}`] };
  }

  const indexSerialized = readFileSync(indexPath, 'utf8');
  const index = JSON.parse(indexSerialized);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (index.schema !== 'caip.app/national-data-index') errors.push(`${dataset} index schema is invalid`);
  if (index.version !== SUPPLEMENTAL_INDEX_VERSION) errors.push(`${dataset} index version is invalid`);
  if (index.apiContractVersion !== NATIONAL_DATA_API_CONTRACT_VERSION) {
    errors.push(`${dataset} index API contract version is invalid`);
  }
  if (index.dataset !== dataset) errors.push(`${dataset} index dataset is invalid`);
  if (typeof index.generatedAt !== 'string' || !index.generatedAt) {
    errors.push(`${dataset} index generatedAt is invalid`);
  }
  const expectedStorageSchemas = storageSchemasFor(config);
  if (!sameJson(index.storageSchemas?.snapshot, expectedStorageSchemas.snapshot)) {
    errors.push(`${dataset} snapshot storage schema is invalid`);
  }
  if (config.trendSchema) {
    if (!sameJson(index.storageSchemas?.trend, expectedStorageSchemas.trend)) {
      errors.push(`${dataset} trend storage schema is invalid`);
    }
  } else if (index.storageSchemas?.trend !== undefined) {
    errors.push(`${dataset} workforce index must not define a trend storage schema`);
  }
  if (!Array.isArray(index.months) || index.months.length === 0) {
    errors.push(`${dataset} index has no months`);
  }
  const ids = (index.months || []).map((entry) => entry.id);
  if (ids.some((id, indexPosition) => indexPosition > 0 && id <= ids[indexPosition - 1])) {
    errors.push(`${dataset} index months are not unique and chronological`);
  }
  if (ids.length > 0 && index.latest !== ids.at(-1)) {
    errors.push(`${dataset} index latest month is incorrect`);
  }

  for (const entry of index.months || []) {
    try {
      if (isoMonthToLabel(entry.id) !== entry.label) {
        errors.push(`${entry.label} label does not match ISO month ${entry.id}`);
      }
      if (!entry.snapshot.url.startsWith(`/data/v2/${dataset}/snapshots/`)) {
        errors.push(`${entry.label} snapshot URL is outside its dataset`);
      }
      const snapshotPath = publicDataPathFromUrl(outputDirectory, entry.snapshot.url);
      const snapshotSerialized = readFileSync(snapshotPath, 'utf8');
      verifyDescriptor(snapshotSerialized, entry.snapshot, `${entry.label} ${dataset} snapshot`, errors);
      const snapshot = JSON.parse(snapshotSerialized);
      config.validateSnapshot(snapshot).forEach((error) => errors.push(`${entry.label}: ${error}`));
      if ((snapshot.practices || []).length !== entry.snapshot.records) {
        errors.push(`${entry.label} snapshot record count differs from index`);
      }

      if (config.trendSchema) {
        if (!entry.trend.url.startsWith(`/data/v2/${dataset}/trends/`)) {
          errors.push(`${entry.label} trend URL is outside its dataset`);
        }
        const trendPath = publicDataPathFromUrl(outputDirectory, entry.trend.url);
        const trendSerialized = readFileSync(trendPath, 'utf8');
        verifyDescriptor(trendSerialized, entry.trend, `${entry.label} ${dataset} trend`, errors);
        const trend = JSON.parse(trendSerialized);
        config.validateTrend(trend).forEach((error) => errors.push(`${entry.label}: ${error}`));
        config.compare(snapshot, trend).forEach((error) => errors.push(`${entry.label}: ${error}`));
        if (Object.keys(trend.records || {}).length !== entry.trend.records) {
          errors.push(`${entry.label} trend record count differs from index`);
        }
        const expectedNational = config.summariseNational(snapshot.national);
        if (!sameJson(entry.national, expectedNational)) {
          errors.push(`${entry.label} national summary differs from snapshot`);
        }
      } else {
        if (entry.trend) errors.push(`${entry.label} workforce entry must not include a trend`);
        if (hasOwn(entry, 'national')) {
          errors.push(`${entry.label} workforce entry must not include a national summary`);
        }
      }
    } catch (error) {
      errors.push(`${entry.label}: ${error.message}`);
    }
  }

  try {
    const expectedTotals = assertSupplementalSizeBudget(dataset, index.months || []);
    if (index.totals?.months !== (index.months || []).length) {
      errors.push(`${dataset} index month total is incorrect`);
    }
    Object.entries(expectedTotals).forEach(([kind, totals]) => {
      if (!sameJson(index.totals?.[kind], totals)) {
        errors.push(`${dataset} index ${kind} totals are incorrect`);
      }
    });
  } catch (error) {
    errors.push(error.message);
  }

  const manifestEntry = manifest.datasets?.[dataset];
  if (manifest.schema !== 'caip.app/national-data-manifest') {
    errors.push('Root manifest schema is invalid');
  }
  if (manifest.version !== NATIONAL_DATA_MANIFEST_VERSION) {
    errors.push('Root manifest version is invalid');
  }
  if (manifest.apiContractVersion !== NATIONAL_DATA_API_CONTRACT_VERSION) {
    errors.push('Root manifest API contract version is invalid');
  }
  if (typeof manifest.generatedAt !== 'string' || !manifest.generatedAt) {
    errors.push('Root manifest generatedAt is invalid');
  }
  if (manifestEntry?.index !== `/data/v2/${dataset}/index.json`) {
    errors.push(`${dataset} manifest index URL is invalid`);
  }
  if (manifestEntry?.indexSha256 !== sha256Hex(indexSerialized)) {
    errors.push(`${dataset} manifest index hash is invalid`);
  }
  if (manifestEntry?.latest !== index.latest) {
    errors.push(`${dataset} manifest latest month is invalid`);
  }
  if (manifestEntry?.indexVersion !== SUPPLEMENTAL_INDEX_VERSION) {
    errors.push(`${dataset} manifest index version is invalid`);
  }
  const expectedStorageSchema = config.trendSchema || config.snapshotSchema;
  if (manifestEntry?.storageSchema !== expectedStorageSchema) {
    errors.push(`${dataset} manifest storage schema is invalid`);
  }
  if (manifestEntry?.storageSchemaVersion !== SUPPLEMENTAL_SCHEMA_VERSION) {
    errors.push(`${dataset} manifest storage schema version is invalid`);
  }
  if (manifestEntry?.snapshotSchema !== config.snapshotSchema) {
    errors.push(`${dataset} manifest snapshot schema is invalid`);
  }
  if (manifestEntry?.snapshotSchemaVersion !== SUPPLEMENTAL_SCHEMA_VERSION) {
    errors.push(`${dataset} manifest snapshot schema version is invalid`);
  }
  if (config.trendSchema) {
    if (manifestEntry?.trendSchema !== config.trendSchema) {
      errors.push(`${dataset} manifest trend schema is invalid`);
    }
    if (manifestEntry?.trendSchemaVersion !== SUPPLEMENTAL_SCHEMA_VERSION) {
      errors.push(`${dataset} manifest trend schema version is invalid`);
    }
  } else {
    if (hasOwn(manifestEntry, 'trendSchema')) {
      errors.push(`${dataset} workforce manifest must not define a trend schema`);
    }
    if (hasOwn(manifestEntry, 'trendSchemaVersion')) {
      errors.push(`${dataset} workforce manifest must not define a trend schema version`);
    }
  }
  return { errors, index, manifest };
}

export function verifySupplementalArtifacts(
  outputDirectory,
  { datasets = Object.keys(CONFIGS) } = {},
) {
  const results = {};
  const errors = [];
  datasets.forEach((dataset) => {
    const result = verifySupplementalDatasetArtifacts(outputDirectory, dataset);
    results[dataset] = result;
    result.errors.forEach((error) => errors.push(`${dataset}: ${error}`));
  });
  return { errors, results };
}

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);

export default {
  SUPPLEMENTAL_INDEX_VERSION,
  SUPPLEMENTAL_ARTIFACT_SIZE_BUDGET,
  assertSupplementalSizeBudget,
  createSupplementalArtifactBuild,
  createTelephonyArtifactBuild,
  createOnlineConsultationsArtifactBuild,
  createWorkforceArtifactBuild,
  stageSupplementalMonth,
  stageTelephonyMonth,
  stageOnlineConsultationsMonth,
  stageWorkforceMonth,
  abortSupplementalArtifactBuild,
  finalizeSupplementalArtifactBuild,
  finalizeTelephonyArtifactBuild,
  finalizeOnlineConsultationsArtifactBuild,
  finalizeWorkforceArtifactBuild,
  verifySupplementalDatasetArtifacts,
  verifySupplementalArtifacts,
};
