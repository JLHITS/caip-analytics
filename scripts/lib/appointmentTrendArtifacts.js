import { existsSync, readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { join, relative, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  APPOINTMENT_TREND_SCHEMA_ID,
  APPOINTMENT_TREND_SCHEMA_VERSION,
  buildAppointmentTrendArtifact,
  compareAppointmentMonthToTrendArtifact,
  isoMonthToLabel,
  validateAppointmentTrendArtifact,
} from '../../src/data/appointmentTrendSchema.js';
import {
  assertNoUnexpectedMonthRemovals,
  createArtifactStagingDirectory,
  describeSerializedJson,
  publishStagedArtifacts,
  removeArtifactStagingDirectory,
  sha256Hex,
  stageHashedJsonArtifact,
  writeJsonAtomic,
} from './artifactWriter.js';

export const NATIONAL_DATA_MANIFEST_VERSION = 1;
export const NATIONAL_DATA_API_CONTRACT_VERSION = 1;
export const APPOINTMENT_TREND_INDEX_VERSION = 1;

export const REQUIRED_APPOINTMENT_TREND_BLOCKS = Object.freeze([
  'categoryBreakdown',
  'bookingWait',
  'appointmentModes',
  'staffBreakdown',
  'appointmentStatus',
]);

export const APPOINTMENT_TREND_SIZE_BUDGET = Object.freeze({
  perMonthBytes: 2 * 1024 * 1024,
  perMonthGzipBytes: 768 * 1024,
  // August 2026 baseline (39 months): 33.10 MiB raw / 12.80 MiB gzip.
  // Aggregate headroom covers roughly nine more monthly releases; the tighter
  // per-month limits still catch a schema or source-data size regression early.
  totalBytes: 48 * 1024 * 1024,
  totalGzipBytes: 20 * 1024 * 1024,
});

const DATASET_INDEX_URL = '/data/v2/appointments/index.json';

const assertWithin = (actual, maximum, description) => {
  if (actual > maximum) {
    throw new Error(`${description} is ${actual.toLocaleString()} bytes; budget is ${maximum.toLocaleString()} bytes`);
  }
};

export function assertAppointmentTrendSizeBudget(entries) {
  let totalBytes = 0;
  let totalGzipBytes = 0;
  entries.forEach((entry) => {
    assertWithin(
      entry.trend.bytes,
      APPOINTMENT_TREND_SIZE_BUDGET.perMonthBytes,
      `${entry.label} appointment trend artifact`,
    );
    assertWithin(
      entry.trend.gzipBytes,
      APPOINTMENT_TREND_SIZE_BUDGET.perMonthGzipBytes,
      `${entry.label} gzipped appointment trend artifact`,
    );
    totalBytes += entry.trend.bytes;
    totalGzipBytes += entry.trend.gzipBytes;
  });
  assertWithin(totalBytes, APPOINTMENT_TREND_SIZE_BUDGET.totalBytes, 'All appointment trend artifacts');
  assertWithin(
    totalGzipBytes,
    APPOINTMENT_TREND_SIZE_BUDGET.totalGzipBytes,
    'All gzipped appointment trend artifacts',
  );
  return { bytes: totalBytes, gzipBytes: totalGzipBytes };
}

export function createAppointmentTrendBuild(outputDirectory) {
  const v2Root = join(outputDirectory, 'v2');
  const stagingRoot = join(v2Root, '.staging');
  return {
    outputDirectory,
    v2Root,
    stagingRoot,
    stagingDirectory: createArtifactStagingDirectory(stagingRoot, 'appointments'),
    finalSnapshotDirectory: join(v2Root, 'appointments', 'snapshots'),
    finalTrendDirectory: join(v2Root, 'appointments', 'trends'),
    stagedArtifacts: [],
    entries: [],
  };
}

export function stageAppointmentTrendMonth(build, {
  monthData,
  snapshotSerialized,
}) {
  const artifact = buildAppointmentTrendArtifact(monthData);
  const integrityErrors = compareAppointmentMonthToTrendArtifact(monthData, artifact);
  if (integrityErrors.length > 0) {
    throw new Error(`${monthData.dataMonth} appointment trend integrity failed: ${integrityErrors.join('; ')}`);
  }
  const missingCoreBlocks = REQUIRED_APPOINTMENT_TREND_BLOCKS.filter(
    (blockName) => artifact.availability?.[blockName] !== true,
  );
  if (missingCoreBlocks.length > 0) {
    throw new Error(
      `${monthData.dataMonth} is missing core appointment data: ${missingCoreBlocks.join(', ')}`,
    );
  }

  const snapshotStaged = stageHashedJsonArtifact({
    value: monthData,
    filenameStem: artifact.month,
    stagingDirectory: build.stagingDirectory,
    finalDirectory: build.finalSnapshotDirectory,
  });
  const snapshotDescription = describeSerializedJson(snapshotSerialized);
  if (
    snapshotStaged.sha256 !== snapshotDescription.sha256
    || snapshotStaged.bytes !== snapshotDescription.bytes
  ) {
    throw new Error(`${monthData.dataMonth} snapshot serialization is non-deterministic`);
  }

  const trendStaged = stageHashedJsonArtifact({
    value: artifact,
    filenameStem: artifact.month,
    stagingDirectory: build.stagingDirectory,
    finalDirectory: build.finalTrendDirectory,
  });
  const recordCount = Object.keys(artifact.records).length;
  const entry = {
    id: artifact.month,
    label: artifact.label,
    availability: artifact.availability,
    snapshot: {
      url: `/data/v2/appointments/snapshots/${snapshotStaged.fileName}`,
      sha256: snapshotDescription.sha256,
      bytes: snapshotDescription.bytes,
      gzipBytes: snapshotDescription.gzipBytes,
      records: monthData.practices.length,
      schemaVersion: 1,
    },
    trend: {
      url: `/data/v2/appointments/trends/${trendStaged.fileName}`,
      sha256: trendStaged.sha256,
      bytes: trendStaged.bytes,
      gzipBytes: trendStaged.gzipBytes,
      records: recordCount,
      schemaVersion: APPOINTMENT_TREND_SCHEMA_VERSION,
    },
  };

  assertAppointmentTrendSizeBudget([entry]);
  build.stagedArtifacts.push(snapshotStaged, trendStaged);
  build.entries.push(entry);
  return entry;
}

const readJsonIfPresent = (filePath) => {
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, 'utf8'));
};

export function abortAppointmentTrendBuild(build) {
  if (build?.stagingDirectory && build?.stagingRoot) {
    removeArtifactStagingDirectory(build.stagingDirectory, build.stagingRoot);
  }
}

export function finalizeAppointmentTrendBuild(
  build,
  {
    generatedAt = new Date().toISOString(),
    allowedRemovedMonths = [],
  } = {},
) {
  if (!build?.entries?.length) throw new Error('Cannot publish an empty appointment trend build');

  const entries = [...build.entries].sort((a, b) => a.id.localeCompare(b.id));
  const ids = entries.map((entry) => entry.id);
  if (new Set(ids).size !== ids.length) throw new Error('Appointment trend build contains duplicate months');
  const totals = assertAppointmentTrendSizeBudget(entries);

  const indexPath = join(build.v2Root, 'appointments', 'index.json');
  const previousIndex = readJsonIfPresent(indexPath);
  assertNoUnexpectedMonthRemovals({
    previousIndex,
    nextEntries: entries,
    dataset: 'appointments',
    allowedRemovedMonths,
  });

  // Immutable content-hashed files are promoted first. The mutable dataset index
  // and root manifest are written only after every referenced file is in place.
  publishStagedArtifacts(build.stagedArtifacts);

  const index = {
    schema: 'caip.app/national-data-index',
    version: APPOINTMENT_TREND_INDEX_VERSION,
    apiContractVersion: NATIONAL_DATA_API_CONTRACT_VERSION,
    dataset: 'appointments',
    storageSchema: APPOINTMENT_TREND_SCHEMA_ID,
    storageSchemaVersion: APPOINTMENT_TREND_SCHEMA_VERSION,
    generatedAt,
    latest: entries.at(-1).id,
    totals: {
      months: entries.length,
      records: entries.reduce((sum, entry) => sum + entry.trend.records, 0),
      bytes: totals.bytes,
      gzipBytes: totals.gzipBytes,
    },
    months: entries,
  };

  const indexDescription = writeJsonAtomic(indexPath, index);

  const manifestPath = join(build.v2Root, 'manifest.json');
  const previousManifest = readJsonIfPresent(manifestPath);
  const manifest = {
    schema: 'caip.app/national-data-manifest',
    version: NATIONAL_DATA_MANIFEST_VERSION,
    apiContractVersion: NATIONAL_DATA_API_CONTRACT_VERSION,
    generatedAt,
    datasets: {
      ...(previousManifest?.datasets || {}),
      appointments: {
        index: DATASET_INDEX_URL,
        indexSha256: indexDescription.sha256,
        indexVersion: APPOINTMENT_TREND_INDEX_VERSION,
        storageSchema: APPOINTMENT_TREND_SCHEMA_ID,
        storageSchemaVersion: APPOINTMENT_TREND_SCHEMA_VERSION,
        latest: index.latest,
      },
    },
  };
  writeJsonAtomic(manifestPath, manifest);
  abortAppointmentTrendBuild(build);
  return { index, manifest };
}

const publicDataPathFromUrl = (outputDirectory, url) => {
  const prefix = '/data/';
  if (!String(url).startsWith(prefix)) throw new Error(`Artifact URL is outside /data: ${url}`);
  const urlSegments = String(url).slice(prefix.length).split('/').filter(Boolean);
  const filePath = resolve(outputDirectory, ...urlSegments);
  const outputRoot = resolve(outputDirectory);
  const pathFromRoot = relative(outputRoot, filePath);
  if (pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`)) {
    throw new Error(`Artifact URL escapes the data directory: ${url}`);
  }
  return filePath;
};

const verifyDescriptor = (serialized, descriptor, context, errors, { checkGzip = false } = {}) => {
  const bytes = Buffer.byteLength(serialized, 'utf8');
  const sha256 = sha256Hex(serialized);
  if (bytes !== descriptor.bytes) errors.push(`${context} byte count differs from index`);
  if (sha256 !== descriptor.sha256) errors.push(`${context} SHA-256 differs from index`);
  if (checkGzip) {
    const gzipBytes = gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 }).length;
    if (gzipBytes !== descriptor.gzipBytes) errors.push(`${context} gzip byte count differs from index`);
  }
};

export function verifyAppointmentTrendArtifacts(outputDirectory) {
  const errors = [];
  const indexPath = join(outputDirectory, 'v2', 'appointments', 'index.json');
  const manifestPath = join(outputDirectory, 'v2', 'manifest.json');
  if (!existsSync(indexPath)) return { errors: [`Missing appointment v2 index: ${indexPath}`] };
  if (!existsSync(manifestPath)) return { errors: [`Missing national data v2 manifest: ${manifestPath}`] };

  const indexSerialized = readFileSync(indexPath, 'utf8');
  const index = JSON.parse(indexSerialized);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (index.schema !== 'caip.app/national-data-index') errors.push('Appointment index type is invalid');
  if (index.version !== APPOINTMENT_TREND_INDEX_VERSION) errors.push('Appointment index version is invalid');
  if (index.apiContractVersion !== NATIONAL_DATA_API_CONTRACT_VERSION) {
    errors.push('Appointment index API contract version is invalid');
  }
  if (index.dataset !== 'appointments') errors.push('Appointment index dataset is invalid');
  if (index.storageSchema !== APPOINTMENT_TREND_SCHEMA_ID) errors.push('Appointment index schema is invalid');
  if (index.storageSchemaVersion !== APPOINTMENT_TREND_SCHEMA_VERSION) {
    errors.push('Appointment index schema version is invalid');
  }
  if (!Array.isArray(index.months) || index.months.length === 0) errors.push('Appointment index has no months');

  const ids = (index.months || []).map((entry) => entry.id);
  if (ids.some((id, position) => position > 0 && id <= ids[position - 1])) {
    errors.push('Appointment index months are not unique and chronological');
  }
  if (ids.length > 0 && index.latest !== ids.at(-1)) errors.push('Appointment index latest month is incorrect');

  for (const entry of index.months || []) {
    try {
      if (isoMonthToLabel(entry.id) !== entry.label) {
        errors.push(`${entry.label} index label does not match ISO month ${entry.id}`);
      }
      if (entry.snapshot?.schemaVersion !== 1) {
        errors.push(`${entry.label} snapshot schema version is invalid`);
      }
      if (entry.trend?.schemaVersion !== APPOINTMENT_TREND_SCHEMA_VERSION) {
        errors.push(`${entry.label} trend schema version is invalid`);
      }
      REQUIRED_APPOINTMENT_TREND_BLOCKS.forEach((blockName) => {
        if (entry.availability?.[blockName] !== true) {
          errors.push(`${entry.label} is missing core appointment data: ${blockName}`);
        }
      });

      const trendPath = publicDataPathFromUrl(outputDirectory, entry.trend.url);
      const trendSerialized = readFileSync(trendPath, 'utf8');
      verifyDescriptor(trendSerialized, entry.trend, `${entry.label} trend`, errors, { checkGzip: true });
      const expectedHashFragment = entry.trend.sha256.slice(0, 12);
      const expectedTrendUrl = `/data/v2/appointments/trends/${entry.id}.${expectedHashFragment}.json`;
      if (entry.trend.url !== expectedTrendUrl) {
        errors.push(`${entry.label} trend URL does not match its month and content hash`);
      }
      const trendArtifact = JSON.parse(trendSerialized);
      validateAppointmentTrendArtifact(trendArtifact).forEach((error) => {
        errors.push(`${entry.label} trend: ${error}`);
      });
      if (trendArtifact.month !== entry.id) errors.push(`${entry.label} trend month differs from index`);
      if (trendArtifact.label !== entry.label) errors.push(`${entry.label} trend label differs from index`);
      if (JSON.stringify(trendArtifact.availability) !== JSON.stringify(entry.availability)) {
        errors.push(`${entry.label} trend availability differs from index`);
      }
      if (Object.keys(trendArtifact.records || {}).length !== entry.trend.records) {
        errors.push(`${entry.label} trend record count differs from index`);
      }

      const snapshotPath = publicDataPathFromUrl(outputDirectory, entry.snapshot.url);
      const snapshotSerialized = readFileSync(snapshotPath, 'utf8');
      verifyDescriptor(
        snapshotSerialized,
        entry.snapshot,
        `${entry.label} snapshot`,
        errors,
        { checkGzip: true },
      );
      const expectedSnapshotUrl = (
        `/data/v2/appointments/snapshots/${entry.id}.${entry.snapshot.sha256.slice(0, 12)}.json`
      );
      if (entry.snapshot.url !== expectedSnapshotUrl) {
        errors.push(`${entry.label} snapshot URL does not match its month and content hash`);
      }
      const snapshot = JSON.parse(snapshotSerialized);
      if (snapshot.dataMonth !== entry.label) errors.push(`${entry.label} snapshot month differs from index`);
      if ((snapshot.practices || []).length !== entry.snapshot.records) {
        errors.push(`${entry.label} snapshot record count differs from index`);
      }
      compareAppointmentMonthToTrendArtifact(snapshot, trendArtifact).forEach((error) => {
        errors.push(`${entry.label}: ${error}`);
      });
    } catch (error) {
      errors.push(`${entry.label}: ${error.message}`);
    }
  }

  try {
    const totals = assertAppointmentTrendSizeBudget(index.months || []);
    if (index.totals?.bytes !== totals.bytes) errors.push('Appointment index total bytes are incorrect');
    if (index.totals?.gzipBytes !== totals.gzipBytes) errors.push('Appointment index total gzip bytes are incorrect');
    if (index.totals?.months !== (index.months || []).length) errors.push('Appointment index month total is incorrect');
    const records = (index.months || []).reduce((sum, entry) => sum + (entry.trend?.records || 0), 0);
    if (index.totals?.records !== records) errors.push('Appointment index record total is incorrect');
  } catch (error) {
    errors.push(error.message);
  }

  if (manifest.schema !== 'caip.app/national-data-manifest') errors.push('Root manifest type is invalid');
  if (manifest.version !== NATIONAL_DATA_MANIFEST_VERSION) errors.push('Root manifest version is invalid');
  if (manifest.apiContractVersion !== NATIONAL_DATA_API_CONTRACT_VERSION) {
    errors.push('Root manifest API contract version is invalid');
  }
  const manifestDataset = manifest.datasets?.appointments;
  if (manifestDataset?.index !== DATASET_INDEX_URL) errors.push('Root manifest appointment index URL is invalid');
  if (manifestDataset?.indexSha256 !== sha256Hex(indexSerialized)) {
    errors.push('Root manifest appointment index hash is invalid');
  }
  if (manifestDataset?.indexVersion !== APPOINTMENT_TREND_INDEX_VERSION) {
    errors.push('Root manifest appointment index version is invalid');
  }
  if (manifestDataset?.storageSchema !== APPOINTMENT_TREND_SCHEMA_ID) {
    errors.push('Root manifest appointment storage schema is invalid');
  }
  if (manifestDataset?.storageSchemaVersion !== APPOINTMENT_TREND_SCHEMA_VERSION) {
    errors.push('Root manifest appointment storage schema version is invalid');
  }
  if (manifestDataset?.latest !== index.latest) errors.push('Root manifest latest appointment month is invalid');

  return { errors, index, manifest };
}

export default {
  APPOINTMENT_TREND_SIZE_BUDGET,
  REQUIRED_APPOINTMENT_TREND_BLOCKS,
  assertAppointmentTrendSizeBudget,
  createAppointmentTrendBuild,
  stageAppointmentTrendMonth,
  abortAppointmentTrendBuild,
  finalizeAppointmentTrendBuild,
  verifyAppointmentTrendArtifacts,
};
