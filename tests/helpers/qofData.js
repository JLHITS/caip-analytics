/**
 * The real QOF files, built from the NHS sources in src/assets as a release
 * builds them, and read the way the browser would.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseOnlineConsultationsWorkbook, parsePopulationCsv } from '../../api/_lib/national/parsers.js';
import { buildQofFiles, parseDeprivation, parseQofYear } from '../../api/_lib/national/qof.js';
import { hydrateDirectory, hydratePracticeResults } from '../../src/data/qofDataSchema.js';

// Both test runners start in the project folder.
const source = (name) => readFileSync(resolve('src/assets', name));

/** The annual releases, oldest first. */
export const releases = ['2024-25', '2025-26'].map((year) => parseQofYear(
  source(`qof/qof-results-${year}.csv`).toString(),
  JSON.parse(source(`qof/qof-results-${year}.meta.json`)),
));

const lists = parsePopulationCsv(source('population/PracPopOct26.csv').toString());
const organisations = parseOnlineConsultationsWorkbook(
  source('oc/Submissions via OC Systems in General Practice - October 2026.xlsx'),
);
const built = buildQofFiles({
  releases,
  deprivation: parseDeprivation(source('qof/practice-deprivation-imd2025.csv').toString()),
  population: {
    month: '2026-10',
    practices: new Map(lists.practices.map(({ odsCode, patients, postcode }) => [odsCode, { listSize: patients, postcode }])),
  },
  organisations: new Map(organisations.practices.map((practice) => [practice.odsCode, practice])),
});
const files = new Map([
  ...built.files.map((file) => [`/data/${file.path}`, file.text]),
  ['/data/v2/qof/index.json', JSON.stringify(built.buildIndex('2026-12-27T09:00:00.000Z'))],
]);

/** What the site answers for an address, as text. */
export const published = (url) => files.get(url);

const read = (url) => JSON.parse(published(url));

export const index = read('/data/v2/qof/index.json');
export const directory = hydrateDirectory(read(index.directory.url));

export function loadPractice(odsCode) {
  const practice = directory.practices.find((item) => item.odsCode === odsCode);
  const results = practice.shard
    ? hydratePracticeResults(read(index.shards[practice.shard].url), odsCode)
    : null;
  return { practice, results, index };
}

/** A small, made-up practice at exactly the England average, so results can be checked by hand. */
export function averagePractice({ listSize = 10295, saved, achieved = 100 } = {}) {
  const { national } = index.years.at(-1);
  const share = listSize / national.listSize;
  const scale = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value * share]));
  const year = {
    listSize,
    registers: scale(Object.fromEntries(Object.entries(national.registers).map(([key, item]) => [key, item.patients]))),
    cohorts: scale(Object.fromEntries(Object.entries(national.registers)
      .filter(([, item]) => item.base !== national.listSize).map(([key, item]) => [key, item.base]))),
    indicators: Object.fromEntries(Object.entries(national.indicators).map(([code, item]) => [code, {
      numerator: (item.denominator * share * achieved) / 100,
      denominator: item.denominator * share,
      pcas: item.pcas * share,
      points: 0,
    }])),
  };
  return {
    practice: { odsCode: 'A00001', name: 'Average Surgery', listSize, imdDecile: 5 },
    results: { odsCode: 'A00001', current: year, previous: year, similarRates: null },
    index,
    saved,
  };
}
