import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { readFileSync } from 'node:fs';
import { verifyAppointmentTrendArtifacts } from './lib/appointmentTrendArtifacts.js';
import { verifySupplementalDatasetArtifacts } from './lib/supplementalArtifacts.js';
import { verifyQofArtifacts } from './lib/qofArtifacts.js';
import {
  PREPROCESS_DATASETS,
  parsePreprocessOptions,
  preprocessUsage,
} from './lib/preprocessOptions.js';
import { inspectBuildInputFingerprint } from './lib/buildInputFingerprint.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');
const outputDirectory = join(__dirname, '..', 'public', 'data');

let options;
try {
  options = parsePreprocessOptions(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  console.error(preprocessUsage());
  process.exit(1);
}

if (options.help) {
  console.log(preprocessUsage());
  process.exit(0);
}

let failed = false;
if (options.includes('appointments')) {
  const result = verifyAppointmentTrendArtifacts(outputDirectory);
  if (result.errors.length > 0) {
    failed = true;
    console.error(`Appointments v2 verification failed (${result.errors.length} error(s)):`);
    result.errors.forEach((error) => console.error(`  - ${error}`));
  } else {
    const totals = result.index.totals;
    console.log(
      `Appointments v2 verified: ${totals.months} months, ${totals.records.toLocaleString()} records, `
      + `${(totals.bytes / 1024 / 1024).toFixed(2)} MiB raw, `
      + `${(totals.gzipBytes / 1024 / 1024).toFixed(2)} MiB gzip.`,
    );
  }
}

const supplementalDatasets = ['telephony', 'online-consultations', 'workforce'];
for (const dataset of supplementalDatasets) {
  if (!options.includes(dataset)) continue;

  const result = verifySupplementalDatasetArtifacts(outputDirectory, dataset);
  if (result.errors.length > 0) {
    failed = true;
    console.error(`${dataset} v2 verification failed (${result.errors.length} error(s)):`);
    result.errors.forEach((error) => console.error(`  - ${error}`));
    continue;
  }

  const totals = result.index.totals;
  const snapshot = totals.snapshot;
  const trendSummary = totals.trend
    ? `; trends ${(totals.trend.bytes / 1024 / 1024).toFixed(2)} MiB raw, `
      + `${(totals.trend.gzipBytes / 1024 / 1024).toFixed(2)} MiB gzip`
    : '';
  console.log(
    `${dataset} v2 verified: ${totals.months} months; `
    + `snapshots ${(snapshot.bytes / 1024 / 1024).toFixed(2)} MiB raw, `
    + `${(snapshot.gzipBytes / 1024 / 1024).toFixed(2)} MiB gzip${trendSummary}.`,
  );
}

if (options.includes('qof')) {
  const result = verifyQofArtifacts(outputDirectory);
  if (result.errors.length > 0) {
    failed = true;
    console.error(`qof v2 verification failed (${result.errors.length} error(s)):`);
    result.errors.slice(0, 20).forEach((error) => console.error(`  - ${error}`));
  } else {
    console.log(
      `qof v2 verified: ${result.index.years.length} years, `
      + `${result.totals.practices.toLocaleString()} practices in ${result.totals.files} files, `
      + `${(result.totals.bytes / 1024 / 1024).toFixed(2)} MiB raw, `
      + `${(result.totals.gzipBytes / 1024 / 1024).toFixed(2)} MiB gzip.`,
    );
  }
}

const verifiesEveryDataset = (
  options.datasets.length === PREPROCESS_DATASETS.length
  && PREPROCESS_DATASETS.every((dataset) => options.includes(dataset))
);
if (verifiesEveryDataset) {
  try {
    const manifest = JSON.parse(readFileSync(join(outputDirectory, 'v2', 'manifest.json'), 'utf8'));
    const actualDatasets = Object.keys(manifest.datasets || {}).sort();
    const expectedDatasets = [...PREPROCESS_DATASETS].sort();
    if (JSON.stringify(actualDatasets) !== JSON.stringify(expectedDatasets)) {
      failed = true;
      console.error(
        `Root manifest datasets are incomplete or unexpected: ${actualDatasets.join(', ') || '(none)'}`,
      );
    }
  } catch (error) {
    failed = true;
    console.error(`Root manifest completeness check failed: ${error.message}`);
  }

  try {
    const fingerprint = inspectBuildInputFingerprint(projectRoot);
    if (!fingerprint.matches) {
      failed = true;
      console.error(`National-data input fingerprint is stale: ${fingerprint.reason}.`);
    } else {
      console.log(`National-data input fingerprint verified: ${fingerprint.current.sha256.slice(0, 12)}.`);
    }
  } catch (error) {
    failed = true;
    console.error(`National-data input fingerprint check failed: ${error.message}`);
  }
}

if (failed) process.exit(1);
