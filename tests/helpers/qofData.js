/** Published QOF artifacts, read the way the browser would. */
import { readFileSync } from 'node:fs';
import { hydrateDirectory, hydratePracticeResults } from '../../src/data/qofDataSchema.js';

const read = (url) => JSON.parse(readFileSync(new URL(`../../public${url}`, import.meta.url), 'utf8'));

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
