/**
 * Date-range presets for the national Demand & Capacity dashboard.
 *
 * The range does two jobs: it sets the window for trend charts and forecasts,
 * and its newest month becomes the snapshot month that every single-month tile
 * describes. Every preset except `custom` ends on the newest published month, so
 * switching between them deliberately leaves the snapshot tiles unchanged — the
 * dashboard says so on screen rather than leaving it to be guessed.
 */

export const TIME_RANGE_PRESETS = Object.freeze({
  last3: 3,
  last6: 6,
  last12: 12,
});

export const DEFAULT_TIME_RANGE_PRESET = 'last6';

const latestMonths = (months, count) => months.slice(Math.max(0, months.length - count));

/**
 * Resolve a preset to the chronological list of months it covers.
 *
 * @param {object} options
 * @param {string} options.preset - `last3`, `last6`, `last12`, `all` or `custom`.
 * @param {string} [options.startMonth] - custom range start, e.g. `October 2025`.
 * @param {string} [options.endMonth] - custom range end. Order does not matter.
 * @param {string[]} options.months - every published month, oldest first.
 * @returns {string[]} months oldest first; the last entry is the snapshot month.
 */
export function resolveTimeRangeMonths({ preset, startMonth, endMonth, months }) {
  const ordered = Array.isArray(months) ? months : [];
  if (ordered.length === 0) return [];

  const fallback = () => latestMonths(ordered, TIME_RANGE_PRESETS[DEFAULT_TIME_RANGE_PRESET]);

  if (preset === 'all') return [...ordered];

  if (preset === 'custom') {
    const startIndex = ordered.indexOf(startMonth);
    const endIndex = ordered.indexOf(endMonth);
    // An unknown month means the custom controls are out of step with the
    // published calendar; fall back rather than showing an empty dashboard.
    if (startIndex === -1 || endIndex === -1) return fallback();
    const [from, to] = startIndex <= endIndex ? [startIndex, endIndex] : [endIndex, startIndex];
    return ordered.slice(from, to + 1);
  }

  const count = TIME_RANGE_PRESETS[preset];
  return count ? latestMonths(ordered, count) : fallback();
}

/** The month whose figures the snapshot tiles show for a given range. */
export function snapshotMonthFor(timeRangeMonths) {
  if (!Array.isArray(timeRangeMonths) || timeRangeMonths.length === 0) return null;
  return timeRangeMonths[timeRangeMonths.length - 1];
}

export default { TIME_RANGE_PRESETS, DEFAULT_TIME_RANGE_PRESET, resolveTimeRangeMonths, snapshotMonthFor };
