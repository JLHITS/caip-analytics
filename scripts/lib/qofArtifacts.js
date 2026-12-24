import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Papa from 'papaparse';

import {
  QOF_COHORTS,
  QOF_COHORT_KEYS,
  QOF_DIRECTORY_LAYOUT,
  QOF_DIRECTORY_SCHEMA_ID,
  QOF_REGISTERS,
  QOF_SCHEMA_VERSION,
  QOF_SHARD_SCHEMA_ID,
  hydratePracticeYear,
  packPracticeYear,
  registerBase,
  validateQofDirectory,
  validateQofShard,
} from '../../src/data/qofDataSchema.js';
import { isoMonthToLabel, monthLabelToIso } from '../../src/data/appointmentTrendSchema.js';
import {
  NATIONAL_DATA_API_CONTRACT_VERSION,
  NATIONAL_DATA_MANIFEST_VERSION,
} from './appointmentTrendArtifacts.js';
import {
  createArtifactStagingDirectory,
  describeSerializedJson,
  publishStagedArtifacts,
  removeArtifactStagingDirectory,
  sha256Hex,
  stageHashedJsonArtifact,
  writeJsonAtomic,
} from './artifactWriter.js';
import { populationMonthFromFilename } from './populationFiles.js';

export const QOF_INDEX_VERSION = 1;

const MiB = 1024 * 1024;
const BUDGET = Object.freeze({ directoryGzip: 256 * 1024, shardGzip: 256 * 1024, totalGzip: 8 * MiB });
const PERCENTILES = Object.freeze([10, 25, 50, 75, 90]);
// Very small lists swing wildly, so they are left out of the spread (never out of the totals).
const SPREAD_MINIMUM_LIST = 1000;
export const SIMILAR_PRACTICES = 100;

const readCsv = (filePath) => {
  const parsed = Papa.parse(readFileSync(filePath, 'utf8'), { header: true, skipEmptyLines: true });
  if (parsed.errors.length > 0) throw new Error(`${filePath}: ${parsed.errors[0].message}`);
  return parsed.data;
};

const numberOrNull = (value) => (value === '' || value === undefined ? null : Number(value));
const round = (value, places) => Number(value.toFixed(places));

/** Reads every committed release in src/assets/qof, oldest first. */
export function readQofReleases(sourceDirectory) {
  const metaFiles = readdirSync(sourceDirectory)
    .filter((name) => /^qof-results-\d{4}-\d{2}\.meta\.json$/.test(name))
    .sort();
  if (metaFiles.length < 2) throw new Error('QOF needs the two most recent annual releases');
  return metaFiles.map((name) => {
    const meta = JSON.parse(readFileSync(join(sourceDirectory, name), 'utf8'));
    const rows = readCsv(join(sourceDirectory, name.replace('.meta.json', '.csv')));
    if (rows.length !== meta.practices) throw new Error(`${name} practice count differs from its CSV`);
    const practices = new Map(rows.map((row) => [row.PRACTICE_CODE, {
      subIcbCode: row.SUB_ICB_CODE,
      listSize: Number(row.LIST),
      registers: Object.fromEntries(QOF_REGISTERS.map((key) => [key, numberOrNull(row[`R_${key}`])])),
      cohorts: Object.fromEntries(QOF_COHORT_KEYS.map((key) => [key, numberOrNull(row[`L_${key}`])])),
      indicators: Object.fromEntries(Object.keys(meta.indicatorPoints).map((code) => [code, {
        numerator: numberOrNull(row[`N_${code}`]),
        denominator: numberOrNull(row[`D_${code}`]),
        pcas: numberOrNull(row[`P_${code}`]),
        points: numberOrNull(row[`A_${code}`]),
      }])),
      pointsTotal: round(Object.keys(meta.indicatorPoints).reduce((total, code) => total + Number(row[`A_${code}`] || 0), 0), 2),
    }]));
    Object.entries(meta.cohorts).forEach(([group, listType]) => {
      if (QOF_COHORTS[group]?.minAge !== Number.parseInt(listType, 10)) {
        throw new Error(`${meta.year} ${group} is measured against ${listType}, which the tool does not expect`);
      }
    });
    return { meta, practices };
  });
}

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
export function deprivationDeciles(rows) {
  const ranked = rows
    .map((row) => ({ code: row.PRACTICE_CODE, score: Number(row.IMD_SCORE) }))
    .filter((row) => Number.isFinite(row.score))
    .sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  return new Map(ranked.map((row, index) => [
    row.code, Math.floor((index * 10) / ranked.length) + 1,
  ]));
}

/** The newest population extract CAIP holds: the current registered list per practice. */
export function readLatestPopulation(populationDirectory) {
  const files = readdirSync(populationDirectory)
    .filter((name) => name.toLowerCase().endsWith('.csv'))
    .map((name) => {
      const label = populationMonthFromFilename(name);
      return { name, label, month: monthLabelToIso(label) };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
  const latest = files.at(-1);
  if (!latest) throw new Error('No population extract was found');
  const practices = new Map();
  readCsv(join(populationDirectory, latest.name)).forEach((row) => {
    if (row.TYPE !== 'GP' || row.SEX !== 'ALL' || row.AGE !== 'ALL') return;
    practices.set(row.CODE.trim(), {
      listSize: Number(row.NUMBER_OF_PATIENTS),
      postcode: (row.POSTCODE || '').trim(),
    });
  });
  if (practices.size === 0) throw new Error(`${latest.name} has no practice totals`);
  return { month: latest.month, label: latest.label, practices };
}

const latestSnapshot = (outputDirectory, dataset) => {
  const index = JSON.parse(readFileSync(join(outputDirectory, 'v2', dataset, 'index.json'), 'utf8'));
  const entry = index.months.find((month) => month.id === index.latest);
  return JSON.parse(readFileSync(
    join(outputDirectory, ...entry.snapshot.url.replace(/^\/data\//, '').split('/')), 'utf8',
  ));
};

/** Names, PCNs and ICBs come from CAIP's own online-consultations release, which lists every practice. */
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

const descriptor = (kind, staged, records) => ({
  url: `/data/v2/qof/${kind}/${staged.fileName}`,
  sha256: staged.sha256,
  bytes: staged.bytes,
  gzipBytes: staged.gzipBytes,
  records,
  schemaVersion: QOF_SCHEMA_VERSION,
});

const assertBudget = (directory, shards) => {
  if (directory.gzipBytes > BUDGET.directoryGzip) throw new Error('QOF directory is over its size budget');
  Object.entries(shards).forEach(([code, entry]) => {
    if (entry.gzipBytes > BUDGET.shardGzip) throw new Error(`QOF shard ${code} is over its size budget`);
  });
  const total = Object.values(shards).reduce((sum, entry) => sum + entry.gzipBytes, directory.gzipBytes);
  if (total > BUDGET.totalGzip) throw new Error('QOF artifacts are over their total size budget');
};

export function publishQofArtifacts({ outputDirectory, assetsDirectory, generatedAt = new Date().toISOString() }) {
  const sourceDirectory = join(assetsDirectory, 'qof');
  const releases = readQofReleases(sourceDirectory);
  const deprivationFile = readdirSync(sourceDirectory).filter((name) => /^practice-deprivation-.*\.csv$/.test(name)).sort().at(-1);
  const deprivation = readCsv(join(sourceDirectory, deprivationFile));
  const deciles = deprivationDeciles(deprivation);
  const { shards, indicators } = buildQofShards(
    releases, new Map(deprivation.map((row) => [row.PRACTICE_CODE, Number(row.IMD_SCORE)])),
  );
  const shardByPractice = new Map([...shards.values()].flatMap((shard) => (
    Object.keys(shard.practices).map((odsCode) => [odsCode, shard.shard])
  )));
  const organisations = new Map(
    latestSnapshot(outputDirectory, 'online-consultations').practices.map((row) => [row.odsCode, row]),
  );
  const directory = buildQofDirectory({
    population: readLatestPopulation(join(assetsDirectory, 'population')),
    organisations,
    shardByPractice,
    deciles,
  });

  const problems = [
    ...validateQofDirectory(directory),
    ...[...shards.values()].flatMap((shard) => validateQofShard(shard).map((error) => `${shard.shard}: ${error}`)),
  ];
  if (problems.length > 0) throw new Error(`QOF artifacts are invalid: ${problems.slice(0, 5).join('; ')}`);

  const root = join(outputDirectory, 'v2');
  const stagingRoot = join(root, '.staging');
  const stagingDirectory = createArtifactStagingDirectory(stagingRoot, 'qof');
  try {
    const stagedDirectory = stageHashedJsonArtifact({
      value: directory,
      filenameStem: directory.month,
      stagingDirectory,
      finalDirectory: join(root, 'qof', 'directory'),
    });
    const stagedShards = [...shards.values()]
      .sort((a, b) => a.shard.localeCompare(b.shard))
      .map((shard) => [shard, stageHashedJsonArtifact({
        value: shard,
        filenameStem: shard.shard,
        stagingDirectory,
        finalDirectory: join(root, 'qof', 'shards'),
      })]);
    const directoryDescriptor = descriptor('directory', stagedDirectory, directory.practices.length);
    const shardDescriptors = Object.fromEntries(stagedShards.map(([shard, staged]) => [
      shard.shard, descriptor('shards', staged, Object.keys(shard.practices).length),
    ]));
    assertBudget(directoryDescriptor, shardDescriptors);
    publishStagedArtifacts([stagedDirectory, ...stagedShards.map(([, staged]) => staged)]);

    const [previous, current] = releases.slice(-2);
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
    const index = {
      schema: 'caip.app/national-data-index',
      version: QOF_INDEX_VERSION,
      apiContractVersion: NATIONAL_DATA_API_CONTRACT_VERSION,
      dataset: 'qof',
      storageSchemas: {
        directory: { id: QOF_DIRECTORY_SCHEMA_ID, version: QOF_SCHEMA_VERSION },
        shard: { id: QOF_SHARD_SCHEMA_ID, version: QOF_SCHEMA_VERSION },
      },
      generatedAt,
      latest: current.meta.year,
      listMonth: { id: directory.month, label: directory.label },
      percentiles: PERCENTILES,
      years: [yearEntry(previous), yearEntry(current)],
      similarPractices: SIMILAR_PRACTICES,
      directory: directoryDescriptor,
      shards: shardDescriptors,
    };
    const indexDescription = writeJsonAtomic(join(root, 'qof', 'index.json'), index);

    const manifestPath = join(root, 'manifest.json');
    const previousManifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;
    if (previousManifest && previousManifest.schema !== 'caip.app/national-data-manifest') {
      throw new Error('Refusing to merge into an unrecognised national-data manifest');
    }
    writeJsonAtomic(manifestPath, {
      schema: 'caip.app/national-data-manifest',
      version: NATIONAL_DATA_MANIFEST_VERSION,
      apiContractVersion: NATIONAL_DATA_API_CONTRACT_VERSION,
      generatedAt,
      datasets: {
        ...(previousManifest?.datasets || {}),
        qof: {
          index: '/data/v2/qof/index.json',
          indexSha256: indexDescription.sha256,
          indexVersion: QOF_INDEX_VERSION,
          storageSchema: QOF_SHARD_SCHEMA_ID,
          storageSchemaVersion: QOF_SCHEMA_VERSION,
          directorySchema: QOF_DIRECTORY_SCHEMA_ID,
          directorySchemaVersion: QOF_SCHEMA_VERSION,
          latest: index.latest,
        },
      },
    });
    return { index };
  } finally {
    removeArtifactStagingDirectory(stagingDirectory, stagingRoot);
  }
}

export function verifyQofArtifacts(outputDirectory) {
  const errors = [];
  const indexPath = join(outputDirectory, 'v2', 'qof', 'index.json');
  const manifestPath = join(outputDirectory, 'v2', 'manifest.json');
  if (!existsSync(indexPath)) return { errors: [`Missing qof v2 index: ${indexPath}`] };
  if (!existsSync(manifestPath)) return { errors: [`Missing national data v2 manifest: ${manifestPath}`] };
  const serializedIndex = readFileSync(indexPath, 'utf8');
  const index = JSON.parse(serializedIndex);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  if (index.schema !== 'caip.app/national-data-index' || index.dataset !== 'qof') errors.push('qof index schema is invalid');
  if (index.version !== QOF_INDEX_VERSION) errors.push('qof index version is invalid');
  if (index.apiContractVersion !== NATIONAL_DATA_API_CONTRACT_VERSION) errors.push('qof index API contract version is invalid');
  if (index.latest !== index.years?.at(-1)?.id) errors.push('qof index latest year is incorrect');
  if (isoMonthToLabel(index.listMonth?.id) !== index.listMonth?.label) errors.push('qof list month is invalid');

  const manifestEntry = manifest.datasets?.qof;
  if (manifestEntry?.indexSha256 !== sha256Hex(serializedIndex)) errors.push('qof manifest index hash is invalid');
  if (manifestEntry?.latest !== index.latest) errors.push('qof manifest latest year is invalid');

  const read = (entry, kind, stem) => {
    if (!new RegExp(`^/data/v2/qof/${kind}/${stem}\\.[a-f0-9]{12}\\.json$`).test(entry?.url || '')) {
      throw new Error(`${kind} ${stem} URL is invalid`);
    }
    const serialized = readFileSync(resolve(outputDirectory, entry.url.slice('/data/'.length)), 'utf8');
    const actual = describeSerializedJson(serialized);
    if (['sha256', 'bytes', 'gzipBytes'].some((field) => actual[field] !== entry[field])
      || !entry.url.endsWith(`.${actual.sha256.slice(0, 12)}.json`)) {
      errors.push(`${kind} ${stem} differs from its index entry`);
    }
    return JSON.parse(serialized);
  };

  const records = new Map();
  const shardPractices = new Map();
  let indicators = [];
  try {
    Object.entries(index.shards || {}).forEach(([code, entry]) => {
      const shard = read(entry, 'shards', code);
      validateQofShard(shard).forEach((error) => errors.push(`${code}: ${error}`));
      const practices = Object.entries(shard.practices);
      if (practices.length !== entry.records) errors.push(`${code} practice count differs from index`);
      indicators = shard.indicators;
      practices.forEach(([odsCode, packed]) => {
        if (shardPractices.has(odsCode)) errors.push(`${odsCode} is in two shards`);
        shardPractices.set(odsCode, code);
        records.set(odsCode, {
          year: hydratePracticeYear(packed[0], shard.indicators), similarRates: packed[2], imdScore: packed[3],
        });
      });
    });
    const directory = read(index.directory, 'directory', index.listMonth.id);
    validateQofDirectory(directory).forEach((error) => errors.push(error));
    if (directory.practices.length !== index.directory.records) errors.push('directory practice count differs from index');
    directory.practices.forEach((row) => {
      if (row[6] !== null && shardPractices.get(row[0]) !== directory.shards[row[6]]) {
        errors.push(`${row[0]} points at a shard without its results`);
      }
    });
    const similar = buildSimilarRates([...records.keys()].sort().map((odsCode) => ({
      odsCode, year: records.get(odsCode).year, imdScore: records.get(odsCode).imdScore ?? undefined,
    })));
    const stale = [...records].filter(([odsCode, record]) => (
      JSON.stringify(record.similarRates) !== JSON.stringify(similar.get(odsCode) ?? null)
    ));
    if (stale.length > 0) errors.push(`${stale.length} similar-practice rates differ from the practice results`);
    // The England figures must be reproducible from the practice files.
    const latest = index.years.at(-1);
    if (JSON.stringify(summariseQofYear([...records.values()].map((record) => record.year), indicators)) !== JSON.stringify(latest.national)) {
      errors.push('qof England totals differ from the practice results');
    }
    assertBudget(index.directory, index.shards);
  } catch (error) {
    errors.push(error.message);
  }
  const files = [index.directory, ...Object.values(index.shards || {})].filter(Boolean);
  return {
    errors,
    index,
    totals: {
      files: files.length,
      practices: shardPractices.size,
      bytes: files.reduce((sum, entry) => sum + entry.bytes, 0),
      gzipBytes: files.reduce((sum, entry) => sum + entry.gzipBytes, 0),
    },
  };
}
