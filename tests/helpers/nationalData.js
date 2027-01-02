// Puts the made-up months in nationalMonths.js into a test database.

import { parseDeprivation, parseQofYear } from '../../api/_lib/national/qof.js';
import { currentRelease, publishedJson, refreshCurrentRelease } from '../../api/_lib/national/published.js';
import {
  importDeprivation, importMonth, importPopulation, importQofYear, publishRelease,
} from '../../api/_lib/national/store.js';
import { isoMonthToLabel } from '../../src/data/appointmentTrendSchema.js';
import { QOF_COHORT_KEYS, QOF_COHORTS, QOF_REGISTERS } from '../../src/data/qofDataSchema.js';
import {
  SAMPLE_CODES, appointmentsMonth, onlineConsultationsMonth, populationPractices, sampleSource, telephonyMonth, workforceMonth,
} from './nationalMonths.js';

export const importedBy = 'tests';

export const MAKERS = Object.freeze({
  telephony: telephonyMonth,
  'online-consultations': onlineConsultationsMonth,
  workforce: workforceMonth,
  appointments: appointmentsMonth,
});

/** Import one dataset for a month such as '2026-05'. */
export const importOne = (db, dataset, month, options) => importMonth(db, {
  dataset,
  monthData: MAKERS[dataset](isoMonthToLabel(month), options),
  source: sampleSource(`${dataset} ${month}.xlsx`),
  importedBy,
});

/** Import every monthly dataset for a month, list sizes first. */
export async function importAll(db, month, options) {
  await importPopulation(db, { month, practices: populationPractices(options), source: sampleSource('pop.csv'), importedBy });
  for (const dataset of Object.keys(MAKERS)) await importOne(db, dataset, month, options);
}

/** A year of results as scripts/import-qof-results.py writes them. */
export function qofFiles(year) {
  const details = {
    year, publisher: 'Test', sourceUrl: null, sourceSha256: year.replace(/\D/g, '').padEnd(64, 'a'), practices: SAMPLE_CODES.length,
    cohorts: Object.fromEntries(QOF_COHORT_KEYS.map((key) => [key, `${QOF_COHORTS[key].minAge}_999_X`])),
    maximumPoints: 20, indicatorPoints: { AF006: 12, AF008: 8 },
  };
  const header = [
    'PRACTICE_CODE', 'SUB_ICB_CODE', 'LIST', ...QOF_REGISTERS.map((key) => `R_${key}`), ...QOF_COHORT_KEYS.map((key) => `L_${key}`),
    ...['AF006', 'AF008'].flatMap((code) => [`N_${code}`, `D_${code}`, `P_${code}`, `A_${code}`]),
  ];
  const rows = SAMPLE_CODES.map((code, index) => [
    code, '00A', 7001 + index, ...QOF_REGISTERS.map((_, position) => (position === 11 ? '' : 10 + position + index)),
    ...QOF_COHORT_KEYS.map(() => 6000), 80, 100, 2, 11.25, 60 + index, 90, '', 7.5,
  ]);
  return { csv: [header, ...rows].map((row) => row.join(',')).join('\n'), details };
}
export const DEPRIVATION = 'PRACTICE_CODE,IMD_SCORE\nA00001,33.52\nB00002,12.1\n';

/** QOF results and deprivation scores, which every release needs. */
export async function importYearlyData(db) {
  for (const { csv, details } of ['2024-25', '2025-26'].map(qofFiles)) {
    await importQofYear(db, parseQofYear(csv, details), { importedBy });
  }
  await importDeprivation(db, parseDeprivation(DEPRIVATION), { edition: 'imd2025' });
}

/**
 * Import and publish `months`, such as ['2026-05', '2026-06'].
 * `optionsFor(position)` may change what each month holds.
 */
export async function publishSampleData(db, months, optionsFor = () => undefined) {
  await importYearlyData(db);
  for (const [position, month] of months.entries()) await importAll(db, month, optionsFor(position));
  const release = await publishRelease(db, { throughMonth: months.at(-1), publishedBy: importedBy });
  await refreshCurrentRelease();
  return release;
}

/** Stands in for `fetch`: answers /data/ addresses from the published release. */
export async function fetchPublished(url) {
  const { pathname } = new URL(url);
  const release = await currentRelease();
  const dataset = /^\/data\/v2\/([a-z-]+)\/index\.json$/.exec(pathname)?.[1];
  const value = dataset ? JSON.parse(release.indexes[dataset]) : await publishedJson(pathname).catch(() => null);
  return Response.json(value, { status: value ? 200 : 404 });
}
