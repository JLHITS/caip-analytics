/**
 * Browser-safe storage contract for the published QOF results.
 *
 * The build and the browser share these packers, hydrators and validators.
 * Two artifact kinds are published under /data/v2/qof/:
 *
 *   directory  one searchable row per open practice (name, PCN, current list)
 *   shards     each practice's published QOF results, one file per sub-ICB.
 *              A record is [latest year, year before, similar-practice register
 *              rates (%), deprivation score]
 *
 * Results only change once a year. The directory changes with the monthly
 * population refresh, which is why the two are kept apart.
 */

export const QOF_DIRECTORY_SCHEMA_ID = 'caip.app/qof-directory';
export const QOF_SHARD_SCHEMA_ID = 'caip.app/qof-results-shard';
export const QOF_SCHEMA_VERSION = 1;

/** Registers in the published prevalence file. HFLVSD is reduced ejection fraction only. */
export const QOF_REGISTERS = Object.freeze([
  'AF', 'AST', 'CAN', 'CHD', 'CKD', 'COPD', 'DEM', 'DEP', 'DM', 'EP', 'HF', 'HFLVSD',
  'HYP', 'LD', 'MH', 'NDH', 'OB', 'OST', 'PAD', 'PC', 'RA', 'STIA',
]);

/** Registers measured against an age group instead of the whole registered list. */
export const QOF_COHORTS = Object.freeze({
  AST: { minAge: 6, label: 'aged 6 and over' },
  CKD: { minAge: 18, label: 'aged 18 and over' },
  DEP: { minAge: 18, label: 'aged 18 and over' },
  DM: { minAge: 17, label: 'aged 17 and over' },
  EP: { minAge: 18, label: 'aged 18 and over' },
  NDH: { minAge: 18, label: 'aged 18 and over' },
  OB: { minAge: 18, label: 'aged 18 and over' },
  OST: { minAge: 50, label: 'aged 50 and over' },
  RA: { minAge: 16, label: 'aged 16 and over' },
});
export const QOF_COHORT_KEYS = Object.freeze(Object.keys(QOF_COHORTS));

export const QOF_DIRECTORY_LAYOUT = Object.freeze([
  'odsCode', 'name', 'postcode', 'listSize', 'pcn', 'subIcb', 'shard', 'imdDecile',
]);

/** Number of patients a register is measured against: an age group, or the whole list. */
export const registerBase = (year, key) => (
  (QOF_COHORTS[key] ? year?.cohorts?.[key] : year?.listSize) || 0
);

const MEASURES = Object.freeze(['numerator', 'denominator', 'pcas', 'points']);

const numberOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** @param record { listSize, registers, cohorts, indicators, pointsTotal } for one year. */
export function packPracticeYear(record, indicatorCodes) {
  if (!record) return null;
  return [
    numberOrNull(record.listSize),
    QOF_REGISTERS.map((key) => numberOrNull(record.registers?.[key])),
    QOF_COHORT_KEYS.map((key) => numberOrNull(record.cohorts?.[key])),
    indicatorCodes.flatMap((code) => (
      MEASURES.map((measure) => numberOrNull(record.indicators?.[code]?.[measure]))
    )),
    numberOrNull(record.pointsTotal),
  ];
}

export function hydratePracticeYear(packed, indicatorCodes) {
  if (!packed) return null;
  const [listSize, registers, cohorts, measures, pointsTotal] = packed;
  const indicators = {};
  indicatorCodes.forEach((code, position) => {
    const offset = position * MEASURES.length;
    const denominator = measures[offset + 1];
    if (denominator === null) return;
    indicators[code] = {
      numerator: measures[offset],
      denominator,
      pcas: measures[offset + 2],
      points: measures[offset + 3],
    };
  });
  const pick = (keys, values) => Object.fromEntries(
    keys.map((key, position) => [key, values[position]]).filter(([, value]) => value !== null),
  );
  return {
    listSize,
    registers: pick(QOF_REGISTERS, registers),
    cohorts: pick(QOF_COHORT_KEYS, cohorts),
    indicators,
    // Every indicator scored that year, including ones since retired.
    pointsTotal,
  };
}

export function hydratePracticeResults(shard, odsCode) {
  const packed = shard?.practices?.[odsCode];
  if (!packed) return null;
  return {
    odsCode,
    current: hydratePracticeYear(packed[0], shard.indicators),
    previous: hydratePracticeYear(packed[1], shard.indicators),
    similarRates: packed[2]
      ? Object.fromEntries(QOF_REGISTERS.map((key, position) => [key, packed[2][position]]))
      : null,
  };
}

export function hydrateDirectory(directory) {
  const practices = directory.practices.map((row) => {
    const record = Object.fromEntries(QOF_DIRECTORY_LAYOUT.map((key, index) => [key, row[index]]));
    const [pcnCode, pcnName] = directory.pcns[record.pcn] || ['', ''];
    const [subIcbCode, subIcbName, icbCode, icbName] = directory.subIcbs[record.subIcb] || ['', '', '', ''];
    return {
      odsCode: record.odsCode,
      name: record.name,
      postcode: record.postcode,
      listSize: record.listSize,
      imdDecile: record.imdDecile,
      shard: record.shard === null ? null : directory.shards[record.shard],
      pcnCode,
      pcnName,
      subIcbCode,
      subIcbName,
      icbCode,
      icbName,
    };
  });
  return { month: directory.month, label: directory.label, practices };
}

const isCount = (value) => Number.isInteger(value) && value >= 0;

export function validateQofDirectory(directory) {
  const errors = [];
  if (directory?.schema !== QOF_DIRECTORY_SCHEMA_ID) errors.push('directory schema is invalid');
  if (directory?.version !== QOF_SCHEMA_VERSION) errors.push('directory version is unsupported');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(directory?.month || '')) errors.push('directory month is invalid');
  if (JSON.stringify(directory?.layout) !== JSON.stringify(QOF_DIRECTORY_LAYOUT)) {
    errors.push('directory layout is unsupported');
  }
  if (!Array.isArray(directory?.practices) || directory.practices.length === 0) {
    return [...errors, 'directory has no practices'];
  }
  const seen = new Set();
  directory.practices.forEach((row) => {
    const [odsCode, name, , listSize, pcn, subIcb, shard, decile] = row;
    if (row.length !== QOF_DIRECTORY_LAYOUT.length) errors.push(`${odsCode} row length is invalid`);
    if (!/^[A-Z]\d{5}$/.test(odsCode)) errors.push(`${odsCode} is not a practice code`);
    if (seen.has(odsCode)) errors.push(`${odsCode} is listed twice`);
    seen.add(odsCode);
    if (!name) errors.push(`${odsCode} has no name`);
    if (!isCount(listSize)) errors.push(`${odsCode} list size is invalid`);
    if (pcn !== null && !directory.pcns[pcn]) errors.push(`${odsCode} PCN reference is invalid`);
    if (!directory.subIcbs[subIcb]) errors.push(`${odsCode} sub-ICB reference is invalid`);
    if (shard !== null && !directory.shards[shard]) errors.push(`${odsCode} shard reference is invalid`);
    if (decile !== null && !(Number.isInteger(decile) && decile >= 1 && decile <= 10)) {
      errors.push(`${odsCode} deprivation decile is invalid`);
    }
  });
  return errors;
}

export function validateQofShard(shard) {
  const errors = [];
  if (shard?.schema !== QOF_SHARD_SCHEMA_ID) errors.push('shard schema is invalid');
  if (shard?.version !== QOF_SCHEMA_VERSION) errors.push('shard version is unsupported');
  if (!shard?.shard) errors.push('shard code is missing');
  if (JSON.stringify(shard?.registers) !== JSON.stringify(QOF_REGISTERS)) errors.push('register order is unsupported');
  if (JSON.stringify(shard?.cohorts) !== JSON.stringify(QOF_COHORT_KEYS)) errors.push('cohort order is unsupported');
  if (!Array.isArray(shard?.indicators) || shard.indicators.length === 0) return [...errors, 'shard has no indicators'];
  const entries = Object.entries(shard.practices || {});
  if (entries.length === 0) errors.push('shard has no practices');
  const measureCount = shard.indicators.length * MEASURES.length;
  entries.forEach(([odsCode, record]) => {
    if (!Array.isArray(record) || record.length !== 4 || !record[0]) {
      errors.push(`${odsCode} record is invalid`);
      return;
    }
    const [current, previous, similar] = record;
    if (similar && similar.length !== QOF_REGISTERS.length) errors.push(`${odsCode} similar-practice rates are incomplete`);
    [current, previous].filter(Boolean).forEach(([listSize, registers, cohorts, measures, pointsTotal]) => {
      if (!isCount(listSize) || listSize === 0) errors.push(`${odsCode} list size is invalid`);
      if (registers?.length !== QOF_REGISTERS.length) errors.push(`${odsCode} registers are incomplete`);
      if (cohorts?.length !== QOF_COHORT_KEYS.length) errors.push(`${odsCode} cohorts are incomplete`);
      if (measures?.length !== measureCount) errors.push(`${odsCode} indicators are incomplete`);
      if (!(pointsTotal >= 0)) errors.push(`${odsCode} points total is missing`);
      for (let offset = 0; offset < measureCount; offset += MEASURES.length) {
        const [numerator, denominator] = measures.slice(offset, offset + 2);
        if (denominator !== null && numerator > denominator) {
          errors.push(`${odsCode} ${shard.indicators[offset / MEASURES.length]} has more achieved than eligible`);
        }
      }
    });
  });
  return errors;
}
