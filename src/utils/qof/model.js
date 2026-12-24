/**
 * Turns published results plus a practice's own figures into one consistent
 * picture. Every view and export reads this model, so they cannot disagree.
 */
import { QOF_COHORTS, registerBase } from '../../data/qofDataSchema.js';
import {
  AREAS, CERVICAL, COMBINED_REGISTERS, FLAT, INDICATORS, PROXY_REGISTERS, REGISTERS, REGISTER_KEYS,
} from './rules.js';
import {
  flatPointValue, patientsToReach, patientsToStart, pointsFor, registerPointValue,
} from './money.js';

/** Where a figure came from, strongest first. */
export const BASIS = Object.freeze({
  yours: { label: 'Your figure', short: 'Yours' },
  published: { label: 'Your published result', short: 'Published' },
  related: { label: 'Estimated from a related measure', short: 'Estimate' },
  england: { label: 'England average', short: 'England' },
  estimate: { label: 'Rough estimate', short: 'Estimate' },
});

const QUICK_WIN_PATIENTS = 20;

const sum = (values) => values.reduce((total, value) => total + (value || 0), 0);
const percent = (part, whole) => (whole > 0 ? (part / whole) * 100 : null);

/** Pools several of last year's indicators: total achieved ÷ total eligible. */
export function poolIndicators(source, codes) {
  const found = codes.map((code) => source?.[code]).filter((item) => item?.denominator > 0);
  if (codes.length === 0 || found.length === 0) return null;
  const pooled = {
    numerator: sum(found.map((item) => item.numerator)),
    denominator: sum(found.map((item) => item.denominator)),
    pcas: sum(found.map((item) => item.pcas)),
    complete: found.length === codes.length,
  };
  return { ...pooled, percentage: percent(pooled.numerator, pooled.denominator) };
}

const eligibleAndAdjusted = (codes, indicators) => {
  const pooled = poolIndicators(indicators, codes);
  return pooled?.complete ? pooled.denominator + pooled.pcas : null;
};

/** How much one person on each published register adds to a combined one. */
export function sharesOf(key, year) {
  const combined = COMBINED_REGISTERS[key];
  if (!combined) return REGISTERS[key] ? { [key]: 1 } : {};
  let { share } = combined;
  if (combined.measuredBy) {
    const measured = eligibleAndAdjusted([combined.measuredBy], year?.indicators);
    const separate = sum(combined.parts.map((part) => year?.registers?.[part]));
    if (measured && separate) share = Math.min(1, measured / separate);
  }
  return {
    ...(combined.builtOn ? sharesOf(combined.builtOn, year) : {}),
    ...Object.fromEntries(combined.parts.map((part) => [part, share])),
  };
}

/**
 * Patients on any register that sets a £ per point.
 * @param counts registers now (which the practice may have changed)
 * @param year   published year the overlap between conditions is read from
 * @returns null when nothing is published for it
 */
export function countFor(key, counts, year) {
  if (PROXY_REGISTERS[key]) return eligibleAndAdjusted(PROXY_REGISTERS[key].indicators, year?.indicators);
  const shares = Object.entries(sharesOf(key, year));
  if (shares.some(([part]) => counts?.[part] === null || counts?.[part] === undefined)) return null;
  return sum(shares.map(([part, share]) => counts[part] * share));
}

/** England's count for the same register. */
export function englandCount(key, national) {
  const registers = Object.fromEntries(
    Object.entries(national.registers).map(([name, item]) => [name, item.patients]),
  );
  return countFor(key, registers, { registers, indicators: national.indicators });
}

function buildRegisters({ listSize, published, national, similarRates, saved }) {
  const scale = published?.listSize ? listSize / published.listSize : 1;
  return Object.fromEntries(REGISTER_KEYS.map((key) => {
    const england = national.registers[key];
    const englandRate = percent(england.patients, england.base);
    const publishedCount = published?.registers?.[key] ?? null;
    const publishedBase = published ? registerBase(published, key) : 0;
    const own = saved.registers?.[key];
    // A register is only ever divided by the list it was counted against.
    const currentBase = QOF_COHORTS[key]
      ? Math.round(publishedBase > 0 ? publishedBase * scale : listSize * (england.base / national.listSize))
      : listSize;
    let count;
    let base;
    let basis;
    if (own) {
      count = own.count;
      base = currentBase;
      basis = 'yours';
    } else if (publishedCount !== null && publishedBase > 0) {
      count = publishedCount;
      base = publishedBase;
      basis = 'published';
    } else {
      base = currentBase;
      count = Math.round((base * englandRate) / 100);
      basis = 'england';
    }
    return [key, {
      key,
      ...REGISTERS[key],
      count,
      base,
      basis,
      rate: percent(count, base) ?? 0,
      baseLabel: QOF_COHORTS[key]?.label || 'whole list',
      englandRate,
      similarRate: similarRates?.[key] ?? null,
      spread: england.spread,
      publishedCount,
      publishedRate: percent(publishedCount, publishedBase),
    }];
  }));
}

/** £ per point for every register that sets one. */
function buildPointValues({ listSize, registers, published, national }) {
  const counts = Object.fromEntries(REGISTER_KEYS.map((key) => [key, registers[key].count]));
  const keys = new Set(INDICATORS.map((indicator) => indicator.pays));
  return Object.fromEntries([...keys].map((key) => {
    if (key === FLAT) return [key, { value: flatPointValue(listSize), count: null, basis: 'list' }];
    const england = englandCount(key, national);
    const count = countFor(key, counts, published);
    if (count === null) {
      // Nothing published for this register: assume the England average rate.
      const assumed = (listSize * england) / national.listSize;
      return [key, { value: flatPointValue(listSize), count: assumed, basis: 'england' }];
    }
    const bases = Object.keys(sharesOf(key, published)).map((part) => registers[part].basis);
    const basis = ['england', 'yours'].find((name) => bases.includes(name)) || 'published';
    return [key, { value: registerPointValue(count, england, national.listSize), count, basis }];
  }));
}

function improvementRoute(indicator, percentage, { current, previous, entered }) {
  if (!indicator.improvement) return null;
  const { from, to } = indicator.improvement;
  const baseline = Number.isFinite(entered)
    ? entered
    : (current !== null && previous !== null ? (current + previous) / 2 : null);
  if (baseline === null) return { available: false };
  const gain = percentage - baseline;
  return {
    available: true,
    baseline,
    entered: Number.isFinite(entered),
    gain,
    points: pointsFor(indicator.points, gain, from, to),
    startsAt: baseline + from,
    fullAt: baseline + to,
  };
}

function buildIndicator(indicator, context) {
  const { listSize, registers, published, previous, national, pointValues, saved } = context;
  const last = poolIndicators(published?.indicators, indicator.from);
  const before = poolIndicators(previous?.indicators, indicator.from);
  const englandPool = poolIndicators(national.indicators, indicator.from);
  const relatedCode = indicator.related;
  const relatedEngland = relatedCode ? poolIndicators(national.indicators, [relatedCode]) : null;
  const relatedOwn = relatedCode ? poolIndicators(published?.indicators, [relatedCode]) : null;
  const england = englandPool?.percentage ?? indicator.estimate;
  const own = saved.indicators?.[indicator.code];
  const pointValue = pointValues[indicator.pays].value;

  // Eligible patients: last year's, or England's share of the practice's own register or list.
  const eligibleFrom = () => {
    if (indicator.needsEligible) return null;
    if (last) return last.denominator;
    if (relatedOwn) return relatedOwn.denominator;
    const nationalPool = englandPool || relatedEngland;
    if (nationalPool) {
      const base = pointValues[indicator.pays].count ?? listSize;
      const nationalBase = indicator.pays === FLAT ? national.listSize : englandCount(indicator.pays, national);
      return Math.round((base * nationalPool.denominator) / nationalBase);
    }
    return registers[indicator.pays]?.count ?? null;
  };

  let percentage;
  let numerator = null;
  let denominator = null;
  let basis;
  if (own && Number.isFinite(own.percentage)) {
    basis = 'yours';
    percentage = own.percentage;
    denominator = own.denominator ?? eligibleFrom();
    numerator = own.numerator ?? null;
  } else if (last) {
    basis = 'published';
    ({ percentage, numerator, denominator } = last);
  } else if (relatedOwn && relatedEngland) {
    basis = 'related';
    percentage = Math.min(100, (indicator.estimate * relatedOwn.percentage) / relatedEngland.percentage);
    denominator = eligibleFrom();
  } else {
    basis = indicator.estimate ? 'estimate' : 'england';
    percentage = england;
    denominator = eligibleFrom();
  }
  if (numerator === null && denominator !== null) numerator = Math.round((percentage * denominator) / 100);

  const improvement = improvementRoute(indicator, percentage, {
    current: last?.percentage ?? null,
    previous: before?.percentage ?? null,
    entered: saved.baselines?.[indicator.code],
  });
  const standardPoints = pointsFor(indicator.points, percentage, indicator.lower, indicator.upper);
  const earned = Math.max(standardPoints, improvement?.points || 0);
  // Patients are counted against whichever route gets there first.
  const startsAt = Math.min(indicator.lower, improvement?.startsAt ?? Infinity);
  const fullAt = Math.min(indicator.upper, improvement?.fullAt ?? Infinity);

  const countable = denominator !== null && denominator > 0;
  const toFull = countable ? patientsToReach(fullAt, numerator, denominator) : null;
  const toStart = countable ? patientsToStart(startsAt, numerator, denominator) : null;
  const gapPoints = indicator.points - earned;
  const gapValue = gapPoints * pointValue;
  const spread = englandPool ? spreadFor(national, indicator.from) : null;

  let state = 'earning';
  if (gapPoints < 1e-6) state = 'full';
  else if (earned < 1e-6) state = 'none';

  return {
    ...indicator,
    publicHealth: Boolean(AREAS[indicator.area].publicHealth),
    percentage,
    numerator,
    denominator,
    basis,
    source: own?.source || null,
    // Renamed or rewritten indicators keep last year's cohort, so counts are close rather than exact.
    approximate: Boolean(indicator.approximate) && basis !== 'yours',
    lastPercentage: last?.percentage ?? null,
    beforePercentage: before?.percentage ?? null,
    lastNumerator: last?.numerator ?? null,
    lastDenominator: last?.denominator ?? null,
    pcas: last?.pcas ?? null,
    england,
    englandEstimated: !englandPool,
    spread,
    improvement,
    startsAt,
    fullAt,
    earned,
    standardPoints,
    gapPoints,
    pointValue,
    value: earned * pointValue,
    maximumValue: indicator.points * pointValue,
    gapValue,
    toFull,
    toStart: state === 'none' ? toStart : 0,
    perPatient: toFull ? gapValue / toFull : 0,
    state,
    quickWin: state !== 'full' && toFull !== null && toFull > 0 && toFull <= QUICK_WIN_PATIENTS
      && gapValue > 0 && !(indicator.improvement && basis !== 'yours'),
    // Children who have passed the age limit cannot be recalled.
    outOfReach: Boolean(indicator.improvement) && state === 'none' && toStart > QUICK_WIN_PATIENTS,
  };
}

const spreadFor = (national, codes) => (
  codes.length === 1 ? national.indicators[codes[0]]?.spread ?? null : null
);

const totalOf = (rows) => ({
  points: sum(rows.map((row) => row.earned)),
  maximumPoints: sum(rows.map((row) => row.points)),
  value: sum(rows.map((row) => row.value)),
  maximumValue: sum(rows.map((row) => row.maximumValue)),
  gapValue: sum(rows.map((row) => row.gapValue)),
});

export const EMPTY_SAVED = Object.freeze({ registers: {}, indicators: {}, baselines: {} });

/**
 * @param practice  directory entry (current list, PCN, deprivation tenth)
 * @param results   hydrated published results, or null for a new practice
 * @param index     the QOF index, which carries England's totals
 * @param saved     figures this practice entered or uploaded
 */
export function buildModel({ practice, results, index, saved = EMPTY_SAVED }) {
  const national = index.years.at(-1).national;
  const published = results?.current || null;
  const previous = results?.previous || null;
  const listSize = saved.listSize || practice.listSize || published?.listSize || 0;
  const registers = buildRegisters({
    listSize, published, national, similarRates: results?.similarRates, saved,
  });
  const pointValues = buildPointValues({ listSize, registers, published, national });
  const context = { listSize, registers, published, previous, national, pointValues, saved };
  const indicators = INDICATORS.map((indicator) => buildIndicator(indicator, context));
  const areas = Object.fromEntries(Object.keys(AREAS).map((key) => [
    key, { key, ...AREAS[key], ...totalOf(indicators.filter((row) => row.area === key)) },
  ]));
  return {
    practice,
    results,
    national,
    index,
    saved,
    listSize,
    hasPublished: Boolean(published),
    usesOwnFigures: indicators.some((row) => row.basis === 'yours') || Object.keys(saved.registers || {}).length > 0,
    registers,
    pointValues,
    indicators,
    byCode: new Map(indicators.map((row) => [row.code, row])),
    areas,
    totals: totalOf(indicators),
    clinical: totalOf(indicators.filter((row) => !row.publicHealth)),
    publicHealth: totalOf(indicators.filter((row) => row.publicHealth)),
    basisCounts: indicators.reduce((tally, row) => ({ ...tally, [row.basis]: (tally[row.basis] || 0) + 1 }), {}),
  };
}

/** A yearly value for one more patient on a register, at the points now earned or at full points. */
export function valuePerRegisterPatient(model, key, fullPoints = false) {
  const { national } = model;
  return sum(model.indicators.map((row) => {
    if (row.pays === FLAT || row.pays === CERVICAL) return 0;
    const share = sharesOf(row.pays, model.results?.current)[key];
    if (!share) return 0;
    const england = englandCount(row.pays, national);
    return registerPointValue(share, england, national.listSize) * (fullPoints ? row.points : row.earned);
  }));
}

/** Targets a register can be compared with. */
export const targetRate = (register, mode, custom) => {
  if (mode === 'custom' && Number.isFinite(custom?.[register.key])) return custom[register.key];
  if (mode === 'england') return register.englandRate;
  return register.similarRate ?? register.englandRate;
};

/** Patients who may be missing from each register, and what finding them would bring in. */
export function buildPrevalence(model, { mode = 'similar', custom = {}, fullPoints = false } = {}) {
  const rows = REGISTER_KEYS.map((key) => {
    const register = model.registers[key];
    const target = targetRate(register, mode, custom);
    const expected = Math.round((register.base * target) / 100);
    const missing = Math.max(0, expected - register.count);
    const perPatient = valuePerRegisterPatient(model, key, fullPoints);
    return { ...register, target, expected, missing, perPatient, value: missing * perPatient };
  });
  return {
    rows,
    // With only England averages to go on, nothing can be said about who is missing.
    known: rows.some((row) => row.basis !== 'england'),
    // Reduced ejection fraction is part of the heart failure register, so its patients are not counted twice.
    missing: sum(rows.filter((row) => !row.subsetOf && row.pays).map((row) => row.missing)),
    value: sum(rows.map((row) => row.value)),
  };
}

/** Quick wins: up to 20 patients from full points, best value per patient first. */
export const quickWins = (model) => model.indicators
  .filter((row) => row.quickWin)
  .sort((a, b) => b.perPatient - a.perPatient);

/** The largest gaps in money terms, whatever their size. */
export const biggestGaps = (model, limit = 5) => model.indicators
  .filter((row) => row.gapValue > 0 && !row.outOfReach)
  .sort((a, b) => b.gapValue - a.gapValue)
  .slice(0, limit);

/**
 * What to do first: quick wins, or the largest gaps when a practice has few of
 * them. Last year's childhood vaccination gaps are left out, because those
 * children have passed the age limit.
 */
export function nextSteps(model, limit = 5) {
  const wins = quickWins(model).filter((row) => row.gapValue > 0.5);
  if (wins.length >= 3) return { rows: wins.slice(0, limit), quick: true };
  const gaps = model.indicators.filter((row) => row.gapValue > 0.5 && row.toFull && !row.outOfReach
    && !(row.improvement && row.basis !== 'yours'));
  return { rows: gaps.sort((a, b) => b.gapValue - a.gapValue).slice(0, limit), quick: false };
}

/** Fewest and most people who need seeing, given which indicators cannot share a patient. */
export function patientRange(rows, apart) {
  const need = new Map(rows.map((row) => [row.code, row.toFull || 0]));
  const groups = apart || rows.map((row) => [row.code]);
  return {
    least: Math.max(0, ...groups.map((codes) => sum(codes.map((code) => need.get(code) || 0)))),
    most: sum([...need.values()]),
  };
}
