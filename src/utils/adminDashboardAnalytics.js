// One dated event stream drives every national range, KPI, chart and export.
// Cumulative counters cannot be assigned to dates using a practice's last use.
export const ANALYTICS_TIMEZONE = 'Europe/London';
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

function validCalendarDay(day) {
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
    if (!validCalendarDay(start)) error = 'Choose a valid start date.';
    else if (!validCalendarDay(end)) error = 'Choose a valid end date.';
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

export function inAnalyticsRange(value, range) {
  const day = analyticsDay(value);
  return Boolean(range.valid && day && day <= range.end && (range.allTime || day >= range.start));
}

export function buildNationalActivity(usageEvents = [], analysisEvents = [], practiceUsage = []) {
  const practices = new Map(practiceUsage.map((practice) => [practice.odsCode, practice]));
  const normalize = (event, kind) => {
    const meta = practices.get(event.odsCode) || {};
    const date = analyticsDate(event.createdAt);
    return {
      id: event.id,
      kind,
      odsCode: event.odsCode || '',
      practiceName: event.practiceName || event.gpName || meta.gpName || event.odsCode || 'Unknown',
      icbName: event.icbName || meta.icbName || '',
      pcnName: event.pcnName || meta.pcnName || '',
      date,
      day: analyticsDay(date),
    };
  };
  return [
    ...usageEvents
      .filter((event) => event.eventType !== 'local_tool')
      .map((event) => normalize(event, 'check')),
    ...analysisEvents.map((event) => normalize(event, 'analysis')),
  ];
}

export function matchesAnalyticsFilters(record, { icb = '', pcn = '', practice = '' } = {}) {
  const query = practice.trim().toLowerCase();
  return (
    (!icb || record.icbName === icb) &&
    (!pcn || record.pcnName === pcn) &&
    (!query ||
      `${record.practiceName || record.gpName || ''} ${record.odsCode || ''}`
        .toLowerCase()
        .includes(query))
  );
}

export function filterNationalActivity(records, range, filters) {
  return records.filter(
    (record) => inAnalyticsRange(record.date, range) && matchesAnalyticsFilters(record, filters),
  );
}

export function activityTotals(records) {
  const practices = new Set(),
    pcns = new Set(),
    icbs = new Set();
  let checks = 0,
    analyses = 0;
  records.forEach((record) => {
    if (record.kind === 'check') checks += 1;
    if (record.kind === 'analysis') analyses += 1;
    if (record.odsCode) practices.add(record.odsCode);
    if (record.pcnName) pcns.add(record.pcnName);
    if (record.icbName) icbs.add(record.icbName);
  });
  return { checks, analyses, practices: practices.size, pcns: pcns.size, icbs: icbs.size };
}

function groupIdentity(record, dimension) {
  if (dimension === 'practice')
    return {
      key: record.odsCode || record.practiceName || 'Unknown',
      name: record.practiceName || record.gpName || record.odsCode || 'Unknown',
      odsCode: record.odsCode,
    };
  const name = record[dimension === 'pcn' ? 'pcnName' : 'icbName'] || 'Unknown';
  return { key: name, name };
}

export function activityBreakdown(records, dimension = 'icb') {
  const groups = new Map();
  records.forEach((record) => {
    const identity = groupIdentity(record, dimension);
    const row = groups.get(identity.key) || {
      ...identity,
      checks: 0,
      analyses: 0,
      lastActive: null,
    };
    if (record.kind === 'check') row.checks += 1;
    if (record.kind === 'analysis') row.analyses += 1;
    if (record.date && (!row.lastActive || record.date > row.lastActive))
      row.lastActive = record.date;
    groups.set(identity.key, row);
  });
  return [...groups.values()]
    .map((row) => ({ ...row, total: row.checks + row.analyses }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export function lifetimeBreakdown(practices, dimension, filters) {
  const groups = new Map();
  practices
    .filter((record) => matchesAnalyticsFilters(record, filters))
    .forEach((record) => {
      const identity = groupIdentity(record, dimension);
      const row = groups.get(identity.key) || { ...identity, checks: 0, lastActive: null };
      const count = Number(record.count);
      if (Number.isFinite(count) && count > 0) row.checks += count;
      const date = analyticsDate(record.lastUsed);
      if (date && (!row.lastActive || date > row.lastActive)) row.lastActive = date;
      groups.set(identity.key, row);
    });
  return [...groups.values()].sort((a, b) => b.checks - a.checks || a.name.localeCompare(b.name));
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

export function firstActivityDay(records, kind) {
  return records.reduce(
    (earliest, record) =>
      record.day && (!kind || record.kind === kind) && (!earliest || record.day < earliest)
        ? record.day
        : earliest,
    null,
  );
}

export function buildActivitySeries(records, range, { groupBy = 'auto', coverage = {} } = {}) {
  const span = (calendarDate(range.end) - calendarDate(range.start)) / 86400000 + 1;
  const granularity =
    groupBy !== 'auto'
      ? groupBy
      : ['all', '6m', '12m'].includes(range.timeframe)
        ? 'month'
        : span <= 31
          ? 'day'
          : span <= 92
            ? 'week'
            : 'month';
  if (!range.valid) return { buckets: [], checks: [], analyses: [], granularity };
  const buckets = [];
  for (
    let key = bucketStart(range.start, granularity);
    key <= range.end;
    key = nextBucket(key, granularity)
  ) {
    const end = shiftDay(nextBucket(key, granularity), -1);
    buckets.push({
      key,
      label:
        granularity === 'month'
          ? monthFormatter.format(calendarDate(key)).replace('Sept', 'Sep')
          : formatAnalyticsDay(key),
      start: key < range.start ? range.start : key,
      end: end > range.end ? range.end : end,
      partial: key < range.start || end > range.end,
    });
  }
  // Null is deliberately distinct from zero: there is no dated history for
  // this series before its first recorded event. Never invent historical bars.
  const values = (kind) =>
    buckets.map((bucket) => (coverage[kind] && bucket.end >= coverage[kind] ? 0 : null));
  const checks = values('check'),
    analyses = values('analysis');
  const indices = new Map(buckets.map((bucket, index) => [bucket.key, index]));
  records.forEach((record) => {
    if (!inAnalyticsRange(record.date, range)) return;
    const index = indices.get(bucketStart(record.day, granularity));
    if (index === undefined) return;
    const series = record.kind === 'check' ? checks : analyses;
    series[index] = (series[index] || 0) + 1;
  });
  return { buckets, checks, analyses, granularity };
}
