// Builds the published files for the Quality and Outcomes Framework (QOF).
//
//   directory  one searchable row for each open practice, with its current list
//   shards     each practice's results, one file for each sub-ICB location
//
// Results change once a year. The directory changes every month, because names
// and PCNs come from the online consultations release and list sizes from the
// patient list-size release, so publishing a month rebuilds these files too.

import Papa from 'papaparse';
import {
  QOF_COHORTS,
  QOF_COHORT_KEYS,
  QOF_DIRECTORY_LAYOUT,
  QOF_DIRECTORY_SCHEMA_ID,
  QOF_REGISTERS,
  QOF_SCHEMA_VERSION,
  QOF_SHARD_SCHEMA_ID,
  packPracticeYear,
  registerBase,
  validateQofDirectory,
  validateQofShard,
} from '../../../src/data/qofDataSchema.js';
import { isoMonthToLabel } from '../../../src/data/appointmentTrendSchema.js';
import { API_CONTRACT_VERSION, INDEX_SCHEMA, buildFile } from './files.js';

const INDEX_VERSION = 1;
const PERCENTILES = Object.freeze([10, 25, 50, 75, 90]);
// Very small lists swing wildly, so they are left out of the spread (never out of the totals).
const SPREAD_MINIMUM_LIST = 1000;
const LARGEST_FILE_GZIP = 256 * 1024;
export const SIMILAR_PRACTICES = 100;

const numberOrNull = (value) => (value === '' || value === undefined ? null : Number(value));
const round = (value, places) => Number(value.toFixed(places));

const readCsv = (text, description) => {
  const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
  if (parsed.errors.length > 0) throw new Error(`${description} could not be read: ${parsed.errors[0].message}`);
  return parsed.data;
};

/** One annual release, from the files scripts/import-qof-results.py writes. */
export function parseQofYear(csvText, details) {
  const rows = readCsv(csvText, `QOF ${details.year}`);
  if (rows.length !== details.practices) {
    throw new Error(`QOF ${details.year} has ${rows.length} practices, but its details say ${details.practices}.`);
  }
  Object.entries(details.cohorts).forEach(([group, listType]) => {
    if (QOF_COHORTS[group]?.minAge !== Number.parseInt(listType, 10)) {
      throw new Error(`QOF ${details.year} measures ${group} against ${listType}, which the tool does not expect.`);
    }
  });
  const codes = Object.keys(details.indicatorPoints);
  const practices = new Map(rows.map((row) => [row.PRACTICE_CODE, withPointsTotal({
    subIcbCode: row.SUB_ICB_CODE,
    listSize: Number(row.LIST),
    registers: Object.fromEntries(QOF_REGISTERS.map((key) => [key, numberOrNull(row[`R_${key}`])])),
    cohorts: Object.fromEntries(QOF_COHORT_KEYS.map((key) => [key, numberOrNull(row[`L_${key}`])])),
    indicators: Object.fromEntries(codes.map((code) => [code, {
      numerator: numberOrNull(row[`N_${code}`]),
      denominator: numberOrNull(row[`D_${code}`]),
      pcas: numberOrNull(row[`P_${code}`]),
      points: numberOrNull(row[`A_${code}`]),
    }])),
  }, details)]));
  return { meta: details, practices };
}

/** Points across every indicator scored that year, including ones since retired. */
export const withPointsTotal = (record, details) => ({
  ...record,
  pointsTotal: round(Object.keys(details.indicatorPoints).reduce(
    (total, code) => total + (record.indicators[code]?.points || 0), 0,
  ), 2),
});

/** Practice code to Index of Multiple Deprivation score. */
export const parseDeprivation = (csvText) => new Map(
  readCsv(csvText, 'The deprivation file').map((row) => [row.PRACTICE_CODE, Number(row.IMD_SCORE)]),
);

const percentilesOf = (values) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  return PERCENTILES.map((percentile) => {
    const position = (percentile / 100) * (sorted.length - 1);
    const below = Math.floor(position);
    const above = Math.ceil(position);
    return round(sorted[below] + (sorted[above] - sorted[below]) * (position - below), 2);
  });
};

/** England totals and the spread between practices for one year. */
export function summariseQofYear(records, indicatorCodes) {
  const all = [...records];
  const settled = all.filter((record) => record.listSize >= SPREAD_MINIMUM_LIST);
  const sum = (pick) => all.reduce((total, record) => total + (pick(record) || 0), 0);
  const registers = {};
  QOF_REGISTERS.forEach((key) => {
    const patients = sum((record) => record.registers[key]);
    if (patients === 0) return;
    const base = QOF_COHORTS[key]
      ? (record) => record.cohorts[key]
      : (record) => record.listSize;
    registers[key] = {
      patients,
      base: sum(base),
      spread: percentilesOf(settled.map((record) => (
        base(record) > 0 ? (record.registers[key] / base(record)) * 100 : Number.NaN
      ))),
    };
  });
  const indicators = {};
  indicatorCodes.forEach((code) => {
    const measured = all.filter((record) => record.indicators[code]?.denominator > 0);
    if (measured.length === 0) return;
    const total = (measure) => measured.reduce(
      (value, record) => value + (record.indicators[code][measure] || 0), 0,
    );
    indicators[code] = {
      numerator: total('numerator'),
      denominator: total('denominator'),
      pcas: total('pcas'),
      averagePoints: round(total('points') / all.length, 3),
      spread: percentilesOf(settled
        .filter((record) => record.indicators[code]?.denominator > 0)
        .map((record) => (
          (record.indicators[code].numerator / record.indicators[code].denominator) * 100
        ))),
    };
  });
  return {
    practices: all.length,
    listSize: sum((record) => record.listSize),
    registers,
    indicators,
    points: {
      average: round(sum((record) => record.pointsTotal) / all.length, 2),
      spread: percentilesOf(settled.map((record) => record.pointsTotal)),
    },
  };
}

/**
 * Register rates (%) pooled across the 100 practices most like each practice.
 *
 * A plain England average makes a student practice look as if it is missing
 * thousands of patients. Likeness is the distance between practices on three
 * things: share of the list under 18, share aged 50 and over, and deprivation
 * score, each measured in standard deviations. A practice never counts itself.
 */
export function buildSimilarRates(practices, size = SIMILAR_PRACTICES) {
  const usable = practices.filter(({ year, imdScore }) => (
    year.listSize >= SPREAD_MINIMUM_LIST && Number.isFinite(imdScore)
    && year.cohorts.CKD > 0 && year.cohorts.OST > 0
  ));
  if (usable.length <= size) return new Map();
  const features = usable.map(({ year, imdScore }) => [
    1 - year.cohorts.CKD / year.listSize, year.cohorts.OST / year.listSize, imdScore,
  ]);
  const scaled = [0, 1, 2].map((column) => {
    const values = features.map((row) => row[column]);
    const mean = values.reduce((total, value) => total + value, 0) / values.length;
    const deviation = Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length);
    return values.map((value) => (value - mean) / (deviation || 1));
  });
  const bases = usable.map(({ year }) => QOF_REGISTERS.map((key) => registerBase(year, key)));
  const patients = usable.map(({ year }) => QOF_REGISTERS.map((key) => year.registers[key] || 0));

  return new Map(usable.map(({ odsCode }, self) => {
    // Keep the closest `size` in order; almost every candidate fails the first test.
    const closest = [];
    let limit = Infinity;
    for (let other = 0; other < usable.length; other += 1) {
      if (other === self) continue;
      const a = scaled[0][other] - scaled[0][self];
      const b = scaled[1][other] - scaled[1][self];
      const c = scaled[2][other] - scaled[2][self];
      const distance = a * a + b * b + c * c;
      if (distance >= limit) continue;
      let position = closest.length;
      while (position > 0 && closest[position - 1][0] > distance) position -= 1;
      closest.splice(position, 0, [distance, other]);
      if (closest.length > size) closest.pop();
      if (closest.length === size) limit = closest[size - 1][0];
    }
    return [odsCode, QOF_REGISTERS.map((_, column) => {
      let count = 0;
      let base = 0;
      closest.forEach(([, other]) => {
        count += patients[other][column];
        base += bases[other][column];
      });
      return base > 0 ? round((count / base) * 100, 3) : null;
    })];
  }));
}

/** Deprivation tenth among practices with a score: 1 is the most deprived. */
export function deprivationDeciles(scores) {
  const ranked = [...scores]
    .map(([code, score]) => ({ code, score }))
    .filter((row) => Number.isFinite(row.score))
    .sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  return new Map(ranked.map((row, index) => [
    row.code, Math.floor((index * 10) / ranked.length) + 1,
  ]));
}

/** Names, PCNs and ICBs come from the online consultations release, which lists every practice. */
export function buildQofDirectory({ population, organisations, shardByPractice, deciles }) {
  const createLookup = () => {
    const values = [];
    const positions = new Map();
    return {
      values,
      position: (key, row) => {
        if (!key) return null;
        if (!positions.has(key)) {
          positions.set(key, values.length);
          values.push(row);
        }
        return positions.get(key);
      },
    };
  };
  const pcns = createLookup();
  const subIcbs = createLookup();
  const shards = createLookup();
  const practices = [];
  [...population.practices.keys()].sort().forEach((odsCode) => {
    const organisation = organisations.get(odsCode);
    if (!organisation || !/^[A-Z]\d{5}$/.test(odsCode)) return;
    const { listSize, postcode } = population.practices.get(odsCode);
    const shard = shardByPractice.get(odsCode) || null;
    const validPcn = /^U\d+$/.test(organisation.pcnCode || '') ? organisation.pcnCode : null;
    practices.push([
      odsCode,
      organisation.gpName.replace(/\s+/g, ' ').trim(),
      postcode,
      listSize,
      pcns.position(validPcn, [validPcn, organisation.pcnName]),
      subIcbs.position(organisation.subICBCode, [
        organisation.subICBCode, organisation.subICBName, organisation.icbCode, organisation.icbName,
      ]),
      shards.position(shard, shard),
      deciles.get(odsCode) ?? null,
    ]);
  });
  return {
    schema: QOF_DIRECTORY_SCHEMA_ID,
    version: QOF_SCHEMA_VERSION,
    month: population.month,
    label: population.label,
    layout: QOF_DIRECTORY_LAYOUT,
    pcns: pcns.values,
    subIcbs: subIcbs.values,
    shards: shards.values,
    practices,
  };
}

export function buildQofShards(releases, imdScores = new Map()) {
  const [previous, current] = releases.slice(-2);
  const indicators = Object.keys(current.meta.indicatorPoints)
    .filter((code) => current.meta.indicatorPoints[code] > 0)
    .sort();
  const odsCodes = [...current.practices.keys()].sort();
  const similar = buildSimilarRates(odsCodes.map((odsCode) => ({
    odsCode, year: current.practices.get(odsCode), imdScore: imdScores.get(odsCode),
  })));
  const shards = new Map();
  odsCodes.forEach((odsCode) => {
    const record = current.practices.get(odsCode);
    if (!shards.has(record.subIcbCode)) {
      shards.set(record.subIcbCode, {
        schema: QOF_SHARD_SCHEMA_ID,
        version: QOF_SCHEMA_VERSION,
        shard: record.subIcbCode,
        years: [current.meta.year, previous.meta.year],
        registers: QOF_REGISTERS,
        cohorts: QOF_COHORT_KEYS,
        indicators,
        practices: {},
      });
    }
    shards.get(record.subIcbCode).practices[odsCode] = [
      packPracticeYear(record, indicators),
      packPracticeYear(previous.practices.get(odsCode), indicators),
      similar.get(odsCode) ?? null,
      imdScores.get(odsCode) ?? null,
    ];
  });
  return { shards, indicators };
}

/**
 * Every QOF file, and the index without its publication time.
 *
 * @param releases      the annual releases, oldest first; the last two are used
 * @param deprivation   practice code to deprivation score
 * @param population    `{ month, practices }`: the newest list sizes and postcodes
 * @param organisations practice code to its row in the newest online consultations release
 */
export function buildQofFiles({ releases, deprivation, population, organisations }) {
  if (releases.length < 2) throw new Error('QOF needs the two most recent annual releases.');
  const { shards, indicators } = buildQofShards(releases, deprivation);
  const shardByPractice = new Map([...shards.values()].flatMap((shard) => (
    Object.keys(shard.practices).map((odsCode) => [odsCode, shard.shard])
  )));
  const directory = buildQofDirectory({
    population: { ...population, label: isoMonthToLabel(population.month) },
    organisations,
    shardByPractice,
    deciles: deprivationDeciles(deprivation),
  });

  const problems = [
    ...validateQofDirectory(directory),
    ...[...shards.values()].flatMap((shard) => validateQofShard(shard).map((error) => `${shard.shard}: ${error}`)),
  ];
  if (problems.length > 0) throw new Error(`The QOF files are invalid: ${problems.slice(0, 5).join('; ')}`);

  const directoryFile = buildFile({
    folder: 'qof/directory',
    stem: directory.month,
    kind: 'directory',
    value: directory,
    records: directory.practices.length,
    schemaVersion: QOF_SCHEMA_VERSION,
  });
  const shardFiles = [...shards.values()]
    .sort((a, b) => a.shard.localeCompare(b.shard))
    .map((shard) => [shard.shard, buildFile({
      folder: 'qof/shards',
      stem: shard.shard,
      kind: 'shard',
      value: shard,
      records: Object.keys(shard.practices).length,
      schemaVersion: QOF_SCHEMA_VERSION,
    })]);
  const built = [['directory', directoryFile], ...shardFiles];
  built.forEach(([name, { descriptor }]) => {
    if (descriptor.gzipBytes > LARGEST_FILE_GZIP) throw new Error(`The QOF ${name} file is far bigger than expected.`);
  });

  const yearEntry = ({ meta, practices }) => ({
    id: meta.year,
    label: meta.year.replace('-', '/'),
    publisher: meta.publisher,
    sourceUrl: meta.sourceUrl,
    sourceSha256: meta.sourceSha256,
    maximumPoints: meta.maximumPoints,
    // Less than the maximum in years when some indicators were paid without being scored.
    scoredPoints: Object.values(meta.indicatorPoints).reduce((total, points) => total + points, 0),
    national: summariseQofYear(practices.values(), indicators.filter((code) => meta.indicatorPoints[code] > 0)),
  });
  return {
    files: built.map(([, { file }]) => file),
    buildIndex: (generatedAt) => ({
      schema: INDEX_SCHEMA,
      version: INDEX_VERSION,
      apiContractVersion: API_CONTRACT_VERSION,
      dataset: 'qof',
      storageSchemas: {
        directory: { id: QOF_DIRECTORY_SCHEMA_ID, version: QOF_SCHEMA_VERSION },
        shard: { id: QOF_SHARD_SCHEMA_ID, version: QOF_SCHEMA_VERSION },
      },
      generatedAt,
      latest: releases.at(-1).meta.year,
      listMonth: { id: directory.month, label: directory.label },
      percentiles: PERCENTILES,
      years: releases.slice(-2).map(yearEntry),
      similarPractices: SIMILAR_PRACTICES,
      directory: directoryFile.descriptor,
      shards: Object.fromEntries(shardFiles.map(([code, { descriptor }]) => [code, descriptor])),
    }),
  };
}

export const qofManifestEntry = (index, indexSha256) => ({
  index: '/data/v2/qof/index.json',
  indexSha256,
  indexVersion: index.version,
  storageSchema: QOF_SHARD_SCHEMA_ID,
  storageSchemaVersion: QOF_SCHEMA_VERSION,
  directorySchema: QOF_DIRECTORY_SCHEMA_ID,
  directorySchemaVersion: QOF_SCHEMA_VERSION,
  latest: index.latest,
});
