// Reporting periods for the admin dashboard, and the time axis of its chart. A
// day is a calendar day in the UK, written YYYY-MM-DD. The figures are added up
// by the server: see api/_lib/usageReports.js.

const ANALYTICS_TIMEZONE = 'Europe/London';
export const ANALYTICS_PRESETS = [
  { key: '7d', label: '7 days', days: 7 },
  { key: '30d', label: '30 days', days: 30 },
  { key: '90d', label: '90 days', days: 90 },
  { key: '6m', label: '6 months', months: 6 },
  { key: '12m', label: '12 months', months: 12 },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom' },
];

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: ANALYTICS_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const labelFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const monthFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  month: 'short',
  year: 'numeric',
});
const calendarDate = (day) => new Date(`${day}T00:00:00.000Z`);
const calendarKey = (date) => date.toISOString().slice(0, 10);

export function analyticsDate(value) {
  if (value == null || value === '') return null;
  const date = value?.toDate?.() || new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function analyticsDay(value) {
  const date = analyticsDate(value);
  if (!date) return null;
  const parts = Object.fromEntries(
    dayFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function formatAnalyticsDay(day) {
  return day ? labelFormatter.format(calendarDate(day)) : '—';
}

export function isCalendarDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return false;
  const date = calendarDate(day);
  return Number.isFinite(date.getTime()) && calendarKey(date) === day;
}

function shiftDay(day, count) {
  const date = calendarDate(day);
  date.setUTCDate(date.getUTCDate() + count);
  return calendarKey(date);
}

export function resolveAnalyticsRange({
  timeframe = 'all',
  customStart = '',
  customEnd = '',
  earliestDay,
  now = new Date(),
} = {}) {
  const today = analyticsDay(now);
  let start;
  let end = today;
  let error = '';
  const preset = ANALYTICS_PRESETS.find((item) => item.key === timeframe);
  if (timeframe === 'custom') {
    start = customStart;
    end = customEnd || today;
    if (!isCalendarDay(start)) error = 'Choose a valid start date.';
    else if (!isCalendarDay(end)) error = 'Choose a valid end date.';
    else if (start > end) error = 'The end date must be on or after the start date.';
  } else if (preset?.days) {
    // Inclusive calendar days, not rolling 24-hour intervals or a partial first day.
    start = shiftDay(today, 1 - preset.days);
  } else {
    const date = calendarDate(`${today.slice(0, 7)}-01`);
    date.setUTCMonth(date.getUTCMonth() - ((preset?.months || 12) - 1));
    start =
      timeframe === 'all' && earliestDay && earliestDay <= today ? earliestDay : calendarKey(date);
  }
  return { start, end, valid: !error, error, timeframe, allTime: timeframe === 'all' };
}

export const describeRange = (range) =>
  range.allTime
    ? `All recorded history · through ${formatAnalyticsDay(range.end)}`
    : `${formatAnalyticsDay(range.start)} – ${formatAnalyticsDay(range.end)}`;

export function inAnalyticsRange(value, range) {
  const day = analyticsDay(value);
  return Boolean(range.valid && day && day <= range.end && (range.allTime || day >= range.start));
}

function bucketStart(day, granularity) {
  if (granularity === 'month') return `${day.slice(0, 7)}-01`;
  if (granularity === 'week') return shiftDay(day, -((calendarDate(day).getUTCDay() + 6) % 7));
  return day;
}

function nextBucket(day, granularity) {
  if (granularity !== 'month') return shiftDay(day, granularity === 'week' ? 7 : 1);
  const date = calendarDate(day);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return calendarKey(date);
}

/** Group the chart by day, week or month. `auto` picks what suits the length of the period. */
export function activityGrouping(range, groupBy = 'auto') {
  if (groupBy !== 'auto') return groupBy;
  if (['all', '6m', '12m'].includes(range.timeframe)) return 'month';
  const span = (calendarDate(range.end) - calendarDate(range.start)) / 86400000 + 1;
  return span <= 31 ? 'day' : span <= 92 ? 'week' : 'month';
}

/**
 * Every day, week (from Monday) or month in a period, with what was counted in it.
 * `days` has a `{ day, checks, analyses }` for each day that had any, and
 * `firstDays` is the day each kind was first recorded: `{ check, analysis }`.
 */
export function buildActivitySeries(days, range, { grouping, firstDays }) {
  const buckets = [];
  for (let key = bucketStart(range.start, grouping); key <= range.end; key = nextBucket(key, grouping)) {
    const end = shiftDay(nextBucket(key, grouping), -1);
    buckets.push({
      key,
      label:
        grouping === 'month'
          ? monthFormatter.format(calendarDate(key)).replace('Sept', 'Sep')
          : formatAnalyticsDay(key),
      start: key < range.start ? range.start : key,
      end: end > range.end ? range.end : end,
      partial: key < range.start || end > range.end,
    });
  }
  const counted = new Map();
  for (const { day, checks, analyses } of days) {
    const key = bucketStart(day, grouping);
    const sum = counted.get(key) || { checks: 0, analyses: 0 };
    counted.set(key, { checks: sum.checks + checks, analyses: sum.analyses + analyses });
  }
  // Null is deliberately distinct from zero: there is no dated history for
  // this series before its first recorded event. Never invent historical bars.
  const values = (name, firstDay) =>
    buckets.map(
      (bucket) => counted.get(bucket.key)?.[name] || (firstDay && bucket.end >= firstDay ? 0 : null),
    );
  return {
    buckets,
    checks: values('checks', firstDays.check),
    analyses: values('analyses', firstDays.analysis),
  };
}
