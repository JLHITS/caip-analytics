// Builds the JSON files the dashboards download.
//
// Each month of a dataset becomes a snapshot, which holds every figure for every
// practice, and where the dashboard draws trends, a much smaller trend file with
// the counts alone. A dataset's index lists its months and where their files are.
//
// A file's name carries the start of its SHA-256, so a file never changes and can
// be cached for good. Only the indexes change when a new month is published.

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzipSync } from 'node:zlib';
import {
  APPOINTMENT_TREND_SCHEMA_ID,
  APPOINTMENT_TREND_SCHEMA_VERSION,
  buildAppointmentTrendArtifact,
  compareAppointmentMonthToTrendArtifact,
  isoMonthToLabel,
  monthLabelToIso,
} from '../../../src/data/appointmentTrendSchema.js';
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
} from '../../../src/data/supplementalDataSchema.js';

export const INDEX_SCHEMA = 'caip.app/national-data-index';
export const MANIFEST_SCHEMA = 'caip.app/national-data-manifest';
export const API_CONTRACT_VERSION = 1;
const INDEX_VERSION = 1;
const MANIFEST_VERSION = 1;
const HASH_LENGTH = 12;

// A month far outside these sizes means something has gone wrong with the source.
const MiB = 1024 * 1024;
const LARGEST_SNAPSHOT = 24 * MiB;
const LARGEST_TREND = 2 * MiB;

const REQUIRED_APPOINTMENT_BLOCKS = Object.freeze([
  'categoryBreakdown', 'bookingWait', 'appointmentModes', 'staffBreakdown', 'appointmentStatus',
]);

const DATASETS = Object.freeze({
  appointments: {
    buildSnapshot: (monthData) => monthData,
    buildTrend: buildAppointmentTrendArtifact,
    compare: compareAppointmentMonthToTrendArtifact,
    snapshotSchemaVersion: 1,
    trendSchemaVersion: APPOINTMENT_TREND_SCHEMA_VERSION,
  },
  telephony: {
    buildSnapshot: buildTelephonySnapshot,
    buildTrend: buildTelephonyTrendArtifact,
    compare: compareTelephonySnapshotToTrendArtifact,
    summariseNational: summariseTelephonyNational,
    snapshotSchema: TELEPHONY_SNAPSHOT_SCHEMA_ID,
    trendSchema: TELEPHONY_TREND_SCHEMA_ID,
    snapshotSchemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
    trendSchemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
  },
  'online-consultations': {
    buildSnapshot: buildOnlineConsultationsSnapshot,
    buildTrend: buildOnlineConsultationsTrendArtifact,
    compare: compareOnlineConsultationsSnapshotToTrendArtifact,
    summariseNational: summariseOnlineConsultationsNational,
    snapshotSchema: ONLINE_CONSULTATIONS_SNAPSHOT_SCHEMA_ID,
    trendSchema: ONLINE_CONSULTATIONS_TREND_SCHEMA_ID,
    snapshotSchemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
    trendSchemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
  },
  workforce: {
    buildSnapshot: buildWorkforceSnapshot,
    snapshotSchema: WORKFORCE_SNAPSHOT_SCHEMA_ID,
    snapshotSchemaVersion: SUPPLEMENTAL_SCHEMA_VERSION,
  },
});

const settingsFor = (dataset) => {
  const settings = DATASETS[dataset];
  if (!settings) throw new Error(`Unknown national dataset: ${dataset}`);
  return settings;
};

export const sha256 = (content) => createHash('sha256').update(content).digest('hex');

/**
 * One file, named after its contents.
 * @param folder such as 'telephony/trends'
 * @param stem   such as '2026-10'
 */
export function buildFile({ folder, stem, kind, value, records, schemaVersion }) {
  const text = JSON.stringify(value);
  const hash = sha256(text);
  const path = `v2/${folder}/${stem}.${hash.slice(0, HASH_LENGTH)}.json`;
  return {
    file: { path, kind, text, sha256: hash },
    descriptor: {
      url: `/data/${path}`,
      sha256: hash,
      bytes: Buffer.byteLength(text),
      gzipBytes: gzipSync(text, { level: 6 }).length,
      records,
      schemaVersion,
    },
  };
}

const compress = promisify(brotliCompress);

// One short of the hardest: half the time for files 4% larger, which matters when a
// month is imported while somebody waits.
const QUALITY = 10;

/** Files are written once and downloaded thousands of times, so squeeze them hard. */
export const compressText = (text) => compress(Buffer.from(text), {
  params: {
    [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
    [constants.BROTLI_PARAM_QUALITY]: QUALITY,
    [constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(text),
  },
});

const assertSize = (descriptor, largest, description) => {
  if (descriptor.bytes > largest) {
    throw new Error(
      `${description} is ${(descriptor.bytes / MiB).toFixed(1)} MB, far bigger than expected. Check the source file.`,
    );
  }
};

/** What the parsers return, in the exact shape the dashboards download. */
export const buildSnapshot = (dataset, monthData, enrichment = {}) => (
  settingsFor(dataset).buildSnapshot(monthData, enrichment)
);

export const monthOf = (snapshot) => snapshot.month || monthLabelToIso(snapshot.dataMonth);

/**
 * The files for one month, and the entry that lists them in the dataset's index.
 */
export function buildMonthFiles(dataset, snapshot) {
  const settings = settingsFor(dataset);
  const month = monthOf(snapshot);
  const label = isoMonthToLabel(month);

  const snapshotFile = buildFile({
    folder: `${dataset}/snapshots`,
    stem: month,
    kind: 'snapshot',
    value: snapshot,
    records: snapshot.practices.length,
    schemaVersion: settings.snapshotSchemaVersion,
  });
  assertSize(snapshotFile.descriptor, LARGEST_SNAPSHOT, `The ${label} ${dataset} snapshot`);
  if (!settings.buildTrend) {
    return { entry: { id: month, label, snapshot: snapshotFile.descriptor }, files: [snapshotFile.file] };
  }

  const trend = settings.buildTrend(snapshot);
  const differences = settings.compare(snapshot, trend);
  if (differences.length > 0) {
    throw new Error(`${label} ${dataset} trend differs from its snapshot: ${differences.slice(0, 5).join('; ')}`);
  }
  const trendFile = buildFile({
    folder: `${dataset}/trends`,
    stem: month,
    kind: 'trend',
    value: trend,
    records: Object.keys(trend.records).length,
    schemaVersion: settings.trendSchemaVersion,
  });
  assertSize(trendFile.descriptor, LARGEST_TREND, `The ${label} ${dataset} trend`);

  const files = [snapshotFile.file, trendFile.file];
  if (dataset !== 'appointments') {
    return {
      entry: {
        id: month,
        label,
        snapshot: snapshotFile.descriptor,
        trend: trendFile.descriptor,
        national: settings.summariseNational(snapshot.national),
      },
      files,
    };
  }

  const missing = REQUIRED_APPOINTMENT_BLOCKS.filter((block) => trend.availability?.[block] !== true);
  if (missing.length > 0) throw new Error(`${label} appointments are missing: ${missing.join(', ')}`);
  return {
    entry: {
      id: month,
      label,
      availability: trend.availability,
      snapshot: snapshotFile.descriptor,
      trend: trendFile.descriptor,
    },
    files,
  };
}

const totalOf = (entries, kind) => entries.reduce((total, entry) => ({
  records: total.records + entry[kind].records,
  bytes: total.bytes + entry[kind].bytes,
  gzipBytes: total.gzipBytes + entry[kind].gzipBytes,
}), { records: 0, bytes: 0, gzipBytes: 0 });

const schemasOf = (settings) => ({
  snapshot: { id: settings.snapshotSchema, version: settings.snapshotSchemaVersion },
  ...(settings.trendSchema ? { trend: { id: settings.trendSchema, version: settings.trendSchemaVersion } } : {}),
});

/** The index of one monthly dataset, from the entries `buildMonthFiles` made. */
export function buildMonthlyIndex(dataset, monthEntries, generatedAt) {
  const settings = settingsFor(dataset);
  if (monthEntries.length === 0) throw new Error(`There are no ${dataset} months to publish.`);
  const entries = [...monthEntries].sort((a, b) => a.id.localeCompare(b.id));
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length) {
    throw new Error(`The ${dataset} months contain a duplicate.`);
  }
  const common = {
    schema: INDEX_SCHEMA,
    version: INDEX_VERSION,
    apiContractVersion: API_CONTRACT_VERSION,
    dataset,
  };
  const latest = entries.at(-1).id;

  if (dataset === 'appointments') {
    const { records, bytes, gzipBytes } = totalOf(entries, 'trend');
    return {
      ...common,
      storageSchema: APPOINTMENT_TREND_SCHEMA_ID,
      storageSchemaVersion: APPOINTMENT_TREND_SCHEMA_VERSION,
      generatedAt,
      latest,
      totals: { months: entries.length, records, bytes, gzipBytes },
      months: entries,
    };
  }
  return {
    ...common,
    storageSchemas: schemasOf(settings),
    generatedAt,
    latest,
    totals: {
      months: entries.length,
      snapshot: totalOf(entries, 'snapshot'),
      ...(settings.trendSchema ? { trend: totalOf(entries, 'trend') } : {}),
    },
    months: entries,
  };
}

/** How the manifest describes one monthly dataset. */
export function monthlyManifestEntry(dataset, index, indexSha256) {
  const settings = settingsFor(dataset);
  const common = {
    index: `/data/v2/${dataset}/index.json`,
    indexSha256,
    indexVersion: index.version,
  };
  if (dataset === 'appointments') {
    return {
      ...common,
      storageSchema: index.storageSchema,
      storageSchemaVersion: index.storageSchemaVersion,
      latest: index.latest,
    };
  }
  return {
    ...common,
    storageSchema: settings.trendSchema || settings.snapshotSchema,
    storageSchemaVersion: settings.trendSchemaVersion || settings.snapshotSchemaVersion,
    snapshotSchema: settings.snapshotSchema,
    snapshotSchemaVersion: settings.snapshotSchemaVersion,
    ...(settings.trendSchema
      ? { trendSchema: settings.trendSchema, trendSchemaVersion: settings.trendSchemaVersion }
      : {}),
    latest: index.latest,
  };
}

/** The list of every dataset, for anyone reading the data from outside CAIP. */
export const buildManifest = (datasets, generatedAt) => ({
  schema: MANIFEST_SCHEMA,
  version: MANIFEST_VERSION,
  apiContractVersion: API_CONTRACT_VERSION,
  generatedAt,
  datasets,
});
