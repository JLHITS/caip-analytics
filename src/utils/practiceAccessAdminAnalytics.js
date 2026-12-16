const asArray = (value) => (Array.isArray(value) ? value : []);

const asDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

const hasNumber = (value) => value !== '' && value !== null && value !== undefined
  && Number.isFinite(Number(value));

const majorVersion = (value) => Number.parseInt(value, 10) || 0;

const increment = (map, key) => {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + 1);
};

const humanise = (value) => String(value || '')
  .replace(/[_-]+/g, ' ')
  .replace(/\b\w/g, (letter) => letter.toUpperCase());

const rows = (map, label = humanise) => [...map.entries()]
  .map(([key, count]) => ({ key, label: label(key), count }))
  .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));

export const canonicalPracticeDomain = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/\.$/, '')
  .replace(/^www\./, '');

/**
 * Turn allow-listed inspector events into the dashboard model. Keeping this
 * calculation pure makes grouping and deduplication independently testable.
 */
export function summarisePracticeAccessAnalytics(eventRecords = [], feedbackRecords = []) {
  const events = asArray(eventRecords);
  const feedback = asArray(feedbackRecords);
  const eventCount = (type) => events.filter((event) => event.eventType === type).length;
  const starts = eventCount('inspection_started');
  const completed = eventCount('inspection_completed');
  const failed = eventCount('inspection_failed') + eventCount('validation_failed');
  const engagedEvents = events.filter((event) => event.eventType === 'report_engaged');
  const durations = engagedEvents
    .map((event) => Number(event.durationSeconds))
    .filter(Number.isFinite);
  const useful = feedback.filter((item) => item.usefulness === 'useful').length;
  const notUseful = feedback.filter((item) => item.usefulness === 'not_useful').length;
  const uniqueVisitors = new Set(events.map((event) => event.visitorId).filter(Boolean));
  const uniqueSessions = new Set(events.map((event) => event.sessionId).filter(Boolean));

  const byEvent = new Map();
  const bySection = new Map();
  const byScrollDepth = new Map();
  const byExportFormat = new Map();
  const byFailure = new Map();
  const byStatus = new Map();
  const byCache = new Map();
  const practices = new Map();

  events.forEach((event) => {
    increment(byEvent, event.eventType);
    if (event.eventType === 'section_viewed') increment(bySection, event.section || 'unknown');
    if (event.eventType === 'scroll_depth' && hasNumber(event.scrollDepth)) {
      increment(byScrollDepth, String(Math.round(Number(event.scrollDepth))));
    }
    if (event.eventType === 'export_used') increment(byExportFormat, event.exportFormat || 'unknown');
    if (['inspection_failed', 'validation_failed'].includes(event.eventType)) {
      increment(byFailure, event.errorCode || event.eventType);
    }
    if (['inspection_completed', 'validation_failed'].includes(event.eventType)) {
      increment(byStatus, event.status || event.eventType);
      if (typeof event.cached === 'boolean') increment(byCache, event.cached ? 'cached' : 'live');
    }

    if (!event.domain && !event.odsCode && !event.practiceName) return;
    const canonicalDomain = canonicalPracticeDomain(event.domain);
    const odsCode = String(event.odsCode || '').trim().toUpperCase();
    const practiceName = String(event.practiceName || '').trim();
    const key = canonicalDomain
      ? `domain:${canonicalDomain}`
      : (odsCode ? `ods:${odsCode}` : `name:${practiceName.toLowerCase()}`);
    const item = practices.get(key) || {
      key,
      practiceName,
      odsCode,
      domain: String(event.domain || '').trim().toLowerCase(),
      starts: 0,
      completed: 0,
      failures: 0,
      exports: 0,
      visitors: new Set(),
      completedScores: [],
      lastAt: null,
    };
    if (event.eventType === 'inspection_started') item.starts += 1;
    if (event.eventType === 'inspection_completed') {
      item.completed += 1;
      // Report interactions repeat overallScore. Only completed inspections
      // contribute so a highly engaged report cannot skew the average.
      if (hasNumber(event.overallScore)) {
        item.completedScores.push({ score: Number(event.overallScore), rules: majorVersion(event.ruleSetVersion) });
      }
    }
    if (['inspection_failed', 'validation_failed'].includes(event.eventType)) item.failures += 1;
    if (event.eventType === 'export_used') item.exports += 1;
    if (event.visitorId) item.visitors.add(event.visitorId);
    const createdAt = asDate(event.createdAt);
    if (createdAt && (!item.lastAt || createdAt > item.lastAt)) item.lastAt = createdAt;
    item.practiceName ||= practiceName;
    item.odsCode ||= odsCode;
    item.domain ||= String(event.domain || '').trim().toLowerCase();
    practices.set(key, item);
  });

  const practiceRows = [...practices.values()].map((item) => {
    const { completedScores, ...publicItem } = item;
    // Version 2 scores the NHS England items, so its scores are lower than
    // version 1's and the two must not be averaged together.
    const latestRules = Math.max(...completedScores.map((entry) => entry.rules));
    const scores = completedScores.filter((entry) => entry.rules === latestRules).map((entry) => entry.score);
    return {
      ...publicItem,
      visitors: item.visitors.size,
      averageScore: scores.length
        ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length)
        : null,
    };
  }).sort((left, right) => right.completed - left.completed || (right.lastAt || 0) - (left.lastAt || 0));

  return {
    starts,
    completed,
    failed,
    reportViews: eventCount('report_viewed'),
    engaged: engagedEvents.length,
    exports: eventCount('export_used'),
    prompts: eventCount('feedback_prompt_shown'),
    dismissals: eventCount('feedback_dismissed'),
    useful,
    notUseful,
    uniqueVisitors: uniqueVisitors.size,
    uniqueSessions: uniqueSessions.size,
    averageDuration: durations.length
      ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
      : 0,
    eventBreakdown: [...byEvent.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((left, right) => right.count - left.count || left.type.localeCompare(right.type)),
    sectionBreakdown: rows(bySection),
    scrollBreakdown: rows(byScrollDepth, (key) => `${key}%`)
      .sort((left, right) => Number(left.key) - Number(right.key)),
    exportBreakdown: rows(byExportFormat, (key) => key.toUpperCase()),
    failureBreakdown: rows(byFailure),
    statusBreakdown: rows(byStatus),
    cacheBreakdown: rows(byCache, (key) => key === 'cached' ? 'Cached reports' : 'Live inspections'),
    practiceRows,
  };
}
