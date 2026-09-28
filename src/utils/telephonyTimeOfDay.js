/**
 * Telephony time-of-day measures (NHS England cloud-based telephony, Table 4b).
 *
 * From the June 2026 release NHS England publishes, for every practice, the
 * inbound calls, the calls answered and the percentage of answered calls picked
 * up within two minutes for three periods: the whole day, core hours
 * (8am-6:30pm) and 8am-10am. Earlier releases have no Table 4b, so their records
 * carry no time-of-day data.
 *
 * Percentages are fractions (0-1), matching the rest of the telephony dataset.
 * NHS England rounds the within-two-minutes percentage to 0.1%, so counts derived
 * from it are estimates. Pooled (PCN) rates weight each practice's published
 * percentage by its answered calls rather than averaging percentages.
 */

import { calculateTopPercentage, getCompetitionRank } from './rankingUtils.js';

export const CORE_HOURS_LABEL = '8am–6:30pm';
export const PEAK_HOURS_LABEL = '8am–10am';
export const REST_OF_CORE_LABEL = '10am–6:30pm';
export const CORE_HOURS_LENGTH = 10.5;
export const PEAK_HOURS_LENGTH = 2;

/** Published from the June 2026 release onwards. */
export const TIME_OF_DAY_FIRST_MONTH = 'June 2026';

const PERIODS = Object.freeze(['total', 'core', 'peak']);

/** Field order is part of the telephony trend layout, so append rather than reorder. */
export const TIME_OF_DAY_FIELDS = Object.freeze(
  PERIODS.flatMap((period) => [`${period}Inbound`, `${period}Answered`, `${period}Within2MinPct`]),
);

// Column-group headings in the Table 4b header row. Groups are located by their
// heading so a new column elsewhere cannot silently shift the values read.
const GROUP_HEADINGS = Object.freeze({
  total: /^total\b/i,
  core: /core hours/i,
  peak: /8\s*am\s*[-–]\s*10\s*am/i,
});

const isBlank = (value) => value === null || value === undefined || String(value).trim() === '';

const countOrNull = (value) => {
  if (isBlank(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};

const fractionOrNull = (value) => {
  if (isBlank(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 1 ? number : null;
};

const ratio = (numerator, denominator) => (
  numerator === null || denominator === null || !(denominator > 0) ? null : numerator / denominator
);

const clampFraction = (value) => (value === null ? null : Math.min(1, Math.max(0, value)));

/**
 * Return a clean time-of-day record (every field a finite value or null), or
 * null when the value carries no time-of-day data at all.
 */
export function normaliseTimeOfDay(value) {
  if (!value || typeof value !== 'object') return null;
  const record = {};
  TIME_OF_DAY_FIELDS.forEach((field) => {
    record[field] = field.endsWith('Pct') ? fractionOrNull(value[field]) : countOrNull(value[field]);
  });
  return TIME_OF_DAY_FIELDS.some((field) => record[field] !== null) ? record : null;
}

const readGroupColumns = (header, subHeader) => {
  const columns = {};
  PERIODS.forEach((period) => {
    const start = header.findIndex((cell) => GROUP_HEADINGS[period].test(String(cell ?? '').trim()));
    if (start === -1) throw new Error(`Table 4b has no "${period}" column group`);
    const labels = [0, 1, 2].map((offset) => String(subHeader[start + offset] ?? '').toLowerCase());
    if (
      !labels[0].includes('inbound')
      || !labels[1].includes('answered')
      || !labels[2].includes('2 min')
    ) {
      throw new Error(`Table 4b "${period}" columns are not Inbound Calls, Answered, % answered within 2 mins`);
    }
    columns[period] = start;
  });
  return columns;
};

const readRecord = (row, columns) => {
  const record = {};
  PERIODS.forEach((period) => {
    const start = columns[period];
    record[`${period}Inbound`] = row[start];
    record[`${period}Answered`] = row[start + 1];
    record[`${period}Within2MinPct`] = row[start + 2];
  });
  return normaliseTimeOfDay(record);
};

/**
 * Parse Table 4b rows (as produced by `sheet_to_json(sheet, { header: 1 })`).
 * @param {Array<Array>} rows
 * @param {{ isPracticeCode: (code: string) => boolean }} options
 * @returns {{ byOds: Object<string, Object>, national: Object|null }}
 */
export function parseTimeOfDayTable(rows, { isPracticeCode } = {}) {
  if (typeof isPracticeCode !== 'function') throw new Error('parseTimeOfDayTable needs isPracticeCode');
  const headerIndex = (rows || []).findIndex((row) => (
    Array.isArray(row)
    && /ODS_CODE/i.test(String(row[1] ?? ''))
    && row.some((cell) => GROUP_HEADINGS.core.test(String(cell ?? '')))
  ));
  if (headerIndex === -1) throw new Error('Table 4b header row was not found');
  const columns = readGroupColumns(rows[headerIndex], rows[headerIndex + 1] || []);

  const byOds = {};
  let national = null;
  for (let i = headerIndex + 2; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length === 0) continue;
    const label = String(row[0] ?? '').trim().toLowerCase();
    const code = String(row[1] ?? '').trim();
    if (label === 'total' && (!code || code.toLowerCase() === 'national')) {
      national = readRecord(row, columns);
      continue;
    }
    if (!isPracticeCode(code)) continue;
    if (Object.prototype.hasOwnProperty.call(byOds, code)) {
      throw new Error(`Table 4b contains duplicate practice ${code}`);
    }
    const record = readRecord(row, columns);
    if (record) byOds[code] = record;
  }

  if (!national) throw new Error('Table 4b has no national total row');
  if (Object.keys(byOds).length === 0) throw new Error('Table 4b contains no practice rows');
  return { byOds, national };
}

const period = (inbound, answered, within2MinPct, answeredWithin2Min) => ({
  inbound,
  answered,
  // Share of inbound calls answered (by anyone, at any speed).
  answerRate: ratio(answered, inbound),
  // Share of answered calls picked up within two minutes, as NHS England publishes it.
  within2MinPct,
  answeredWithin2Min,
  // Share of all callers in the period who were answered within two minutes.
  callersAnsweredWithin2MinPct: ratio(answeredWithin2Min, inbound),
});

const estimatedWithin2 = (answered, pct) => (answered === null || pct === null ? null : answered * pct);

const difference = (minuend, subtrahend) => (
  minuend === null || subtrahend === null ? null : Math.max(0, minuend - subtrahend)
);

// Each published within-two-minute percentage is rounded to 0.1%, so it can be
// off by up to 0.05% of that period's answered calls. A rate derived by
// subtraction inherits both errors, which swamp small remainders (for example a
// few dozen calls answered outside core hours), so it is reported only when the
// worst case moves it by no more than two percentage points.
const PUBLISHED_ROUNDING_HALF_STEP = 0.0005;
const MAX_DERIVED_RATE_ERROR = 0.02;

const remainderPeriod = (whole, part) => {
  const inbound = difference(whole.inbound, part.inbound);
  const answered = difference(whole.answered, part.answered);
  const within2 = difference(whole.answeredWithin2Min, part.answeredWithin2Min);
  const worstCaseError = ((whole.answered ?? 0) + (part.answered ?? 0)) * PUBLISHED_ROUNDING_HALF_STEP;
  const reliable = within2 !== null && answered > 0 && worstCaseError / answered <= MAX_DERIVED_RATE_ERROR;
  return period(
    inbound,
    answered,
    reliable ? clampFraction(ratio(within2, answered)) : null,
    reliable ? within2 : null,
  );
};

const pointsGap = (a, b) => (a === null || b === null ? null : (a - b) * 100);

/**
 * Derive the time-of-day measures shown in the app from a Table 4b record.
 * Returns null when the record has no core-hours or 8am-10am figures.
 *
 * - core / peak / total: the published periods.
 * - restOfCore (10am-6:30pm) and outsideCore: derived by subtraction. Their
 *   within-two-minute rates rest on rounded published percentages, so they are
 *   estimates, and are null where rounding could move them by more than two
 *   percentage points.
 * - peakShareOfCore: share of core-hours calls that arrive 8am-10am.
 * - peakIntensity: calls per hour at 8am-10am relative to the core-hours average
 *   (1.0 = an ordinary core hour).
 * - *GapPts: 8am-10am minus core hours, in percentage points (negative = worse
 *   in the morning).
 */
export function summariseTimeOfDay(value) {
  const tod = normaliseTimeOfDay(value);
  if (!tod || tod.coreInbound === null || tod.peakInbound === null) return null;

  const core = period(
    tod.coreInbound,
    tod.coreAnswered,
    tod.coreWithin2MinPct,
    estimatedWithin2(tod.coreAnswered, tod.coreWithin2MinPct),
  );
  const peak = period(
    tod.peakInbound,
    tod.peakAnswered,
    tod.peakWithin2MinPct,
    estimatedWithin2(tod.peakAnswered, tod.peakWithin2MinPct),
  );
  const total = period(
    tod.totalInbound,
    tod.totalAnswered,
    tod.totalWithin2MinPct,
    estimatedWithin2(tod.totalAnswered, tod.totalWithin2MinPct),
  );
  const peakShareOfCore = ratio(peak.inbound, core.inbound);

  return {
    core,
    peak,
    total,
    restOfCore: remainderPeriod(core, peak),
    outsideCore: remainderPeriod(total, core),
    peakShareOfCore,
    coreShareOfTotal: ratio(core.inbound, total.inbound),
    peakIntensity: peakShareOfCore === null
      ? null
      : peakShareOfCore / (PEAK_HOURS_LENGTH / CORE_HOURS_LENGTH),
    within2MinGapPts: pointsGap(peak.within2MinPct, core.within2MinPct),
    answerRateGapPts: pointsGap(peak.answerRate, core.answerRate),
  };
}

/**
 * Pool Table 4b records (for example a PCN's member practices). Counts are summed;
 * each within-two-minute rate is weighted by the calls answered in that period.
 * `records` may contain nulls, which are ignored.
 */
export function aggregateTimeOfDay(records) {
  const present = (records || []).map(normaliseTimeOfDay).filter(Boolean);
  if (present.length === 0) return null;
  const pooled = {};
  PERIODS.forEach((name) => {
    const inboundKey = `${name}Inbound`;
    const answeredKey = `${name}Answered`;
    const pctKey = `${name}Within2MinPct`;
    let inbound = null;
    let answered = null;
    let weighted = 0;
    let weight = 0;
    present.forEach((record) => {
      if (record[inboundKey] !== null) inbound = (inbound ?? 0) + record[inboundKey];
      if (record[answeredKey] !== null) {
        answered = (answered ?? 0) + record[answeredKey];
        if (record[pctKey] !== null) {
          weighted += record[answeredKey] * record[pctKey];
          weight += record[answeredKey];
        }
      }
    });
    pooled[inboundKey] = inbound;
    pooled[answeredKey] = answered;
    pooled[pctKey] = weight > 0 ? weighted / weight : null;
  });
  return { ...pooled, practicesWithData: present.length };
}

/**
 * Rankable time-of-day measures. Every measure is "higher is better"; each is only
 * defined when its period had calls to measure.
 */
export const TIME_OF_DAY_RANK_METRICS = Object.freeze({
  peakWithin2MinPct: {
    label: '8am–10am calls answered within 2 minutes',
    value: (summary) => (summary?.peak.answered > 0 ? summary.peak.within2MinPct : null),
  },
  coreWithin2MinPct: {
    label: 'Core-hours calls answered within 2 minutes',
    value: (summary) => (summary?.core.answered > 0 ? summary.core.within2MinPct : null),
  },
  peakAnswerRate: {
    label: '8am–10am answer rate',
    value: (summary) => (summary?.peak.inbound > 0 ? summary.peak.answerRate : null),
  },
  coreAnswerRate: {
    label: 'Core-hours answer rate',
    value: (summary) => (summary?.core.inbound > 0 ? summary.core.answerRate : null),
  },
});

/**
 * Rank a practice among `peers` on one time-of-day measure (1 = best). Peers may
 * carry a precomputed `timeOfDaySummary`; otherwise it is derived from
 * `timeOfDayData`. Returns null when the practice has no value for the measure.
 */
export function rankTimeOfDay(practice, peers, metricKey) {
  const metric = TIME_OF_DAY_RANK_METRICS[metricKey];
  if (!metric || !practice) return null;
  const eligible = (peers || [])
    .map((peer) => ({
      odsCode: peer.odsCode,
      value: metric.value(peer.timeOfDaySummary ?? summariseTimeOfDay(peer.timeOfDayData)),
    }))
    .filter((peer) => Number.isFinite(peer.value));
  const rank = getCompetitionRank(eligible, practice.odsCode, (peer) => peer.value, 'desc');
  if (rank === null) return null;
  return {
    rank,
    total: eligible.length,
    percentile: calculateTopPercentage(rank, eligible.length, 1),
  };
}

export default {
  CORE_HOURS_LABEL,
  PEAK_HOURS_LABEL,
  REST_OF_CORE_LABEL,
  CORE_HOURS_LENGTH,
  PEAK_HOURS_LENGTH,
  TIME_OF_DAY_FIRST_MONTH,
  TIME_OF_DAY_FIELDS,
  TIME_OF_DAY_RANK_METRICS,
  normaliseTimeOfDay,
  parseTimeOfDayTable,
  summariseTimeOfDay,
  aggregateTimeOfDay,
  rankTimeOfDay,
};
