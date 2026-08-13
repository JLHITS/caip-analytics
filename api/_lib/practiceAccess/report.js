/* global Buffer */
import { randomUUID } from 'node:crypto';
import {
  CATEGORY_DEFINITIONS,
  CORE_HOURS,
  DEFAULT_LIMITS,
  DISCLAIMER,
  RULE_SET_VERSION,
  TOOL_VERSION,
} from './constants.js';
import { scoreFindings } from './scoring.js';

const STATUS_ORDER = Object.freeze({ significant_issue: 0, needs_attention: 1, manual_review: 2, unable_to_test: 3, good: 4, not_applicable: 5 });
const IMPORTANCE_ORDER = Object.freeze({ high: 0, medium: 1, low: 2 });
const clean = (value, max = 1_000) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function privacySafeUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

export function londonTimeContext(date = new Date()) {
  const instant = date instanceof Date ? date : new Date(date);
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: CORE_HOURS.timezone,
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  });
  const parts = Object.fromEntries(formatter.formatToParts(instant).map((part) => [part.type, part.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return {
    label: CORE_HOURS.label,
    observedAt: formatter.format(instant),
    timezone: CORE_HOURS.timezone,
    insideCoreHours: CORE_HOURS.weekdays.includes(weekday)
      && minutes >= CORE_HOURS.startMinutes && minutes < CORE_HOURS.endMinutes,
    requiresRepeatedTesting: true,
  };
}

function safeFinding(finding) {
  return {
    ...finding,
    evidence: clean(finding.evidence),
    pageUrl: privacySafeUrl(finding.pageUrl),
    explanation: clean(finding.explanation),
    recommendedAction: clean(finding.recommendedAction),
  };
}

function sortedFindings(findings) {
  return [...findings].sort((left, right) => (
    (STATUS_ORDER[left.status] ?? 99) - (STATUS_ORDER[right.status] ?? 99)
    || (IMPORTANCE_ORDER[left.importance] ?? 99) - (IMPORTANCE_ORDER[right.importance] ?? 99)
    || left.id.localeCompare(right.id)
  ));
}

export function buildPriorityActions(findings, max = 8) {
  return sortedFindings(findings)
    .filter((item) => ['significant_issue', 'needs_attention'].includes(item.status))
    .slice(0, max)
    .map((item) => ({
      findingId: item.id,
      issue: item.checkName,
      whyItMatters: item.explanation,
      evidence: item.evidence,
      pageUrl: privacySafeUrl(item.pageUrl),
      suggestedImprovement: item.recommendedAction,
      impact: item.importance === 'high' ? 'High' : item.importance === 'medium' ? 'Medium' : 'Low',
      effort: /migrat|replace.*system|redesign/i.test(item.recommendedAction) ? 'Large'
        : /template|every page|redirect|https|navigation/i.test(item.recommendedAction) ? 'Medium' : 'Small',
      manualVerificationRequired: item.manualVerificationRequired === true,
    }));
}

export function buildExecutiveSummary(findings, limitations = []) {
  const ordered = sortedFindings(findings);
  const strengths = ordered.filter((item) => item.status === 'good').slice(0, 5)
    .map((item) => `${item.checkName}: ${item.evidence}`);
  const barriers = ordered.filter((item) => ['significant_issue', 'needs_attention'].includes(item.status)).slice(0, 5)
    .map((item) => {
      const severity = item.status === 'significant_issue' ? 'Significant issue' : 'Needs attention';
      const evidence = clean(item.evidence || 'The automated check returned a negative result.');
      const whyItMatters = clean(item.explanation);
      return `${severity}. Observed: ${evidence}${whyItMatters ? ` Why this matters: ${whyItMatters}` : ''}`;
    });
  return {
    strengths: strengths.length ? strengths : ['No positive automated finding was strong enough to highlight.'],
    barriers: barriers.length ? barriers : ['No significant automated access issue was detected in the inspected public pages.'],
    limitations,
  };
}

function baseReport({ submittedUrl, normalizedUrl, validation, inspectedAt }) {
  const safeSubmitted = privacySafeUrl(submittedUrl || normalizedUrl);
  const safeNormalized = privacySafeUrl(normalizedUrl);
  // The cache has its own deterministic key. Archive/report identifiers must
  // be unique so two permitted scans of the same practice never overwrite one
  // another in Firestore.
  const inspectionId = randomUUID().replaceAll('-', '').slice(0, 24);
  return {
    inspectionId,
    reportId: inspectionId,
    toolVersion: TOOL_VERSION,
    ruleSetVersion: RULE_SET_VERSION,
    cached: false,
    submittedUrl: safeSubmitted,
    normalizedUrl: safeNormalized,
    inspectedAt: inspectedAt.toISOString(),
    timeContext: londonTimeContext(inspectedAt),
    validation,
    disclaimer: DISCLAIMER,
  };
}

export function buildValidationFailedReport({ submittedUrl, normalizedUrl, validation, inspectedAt = new Date() } = {}) {
  const report = {
    ...baseReport({ submittedUrl, normalizedUrl, validation, inspectedAt }),
    status: 'validation_failed',
    pages: {
      attempted: 1,
      succeeded: 1,
      failed: 0,
      inspectedUrls: [privacySafeUrl(normalizedUrl)].filter(Boolean),
      items: [{ url: privacySafeUrl(normalizedUrl), status: 200 }].filter((item) => item.url),
    },
    overallScore: null,
    scoreBand: 'Not scored',
    categoryScores: CATEGORY_DEFINITIONS.map((category) => ({ ...category, score: null, scoredChecks: 0, neutralChecks: 0 })),
    scoring: null,
    findings: [],
    priorityActions: [],
    positiveFindings: [],
    limitations: [
      'The crawl stopped after the homepage because the practice could not be verified safely.',
      validation?.reason || 'Practice verification did not complete.',
      DISCLAIMER,
    ],
  };
  report.executiveSummary = buildExecutiveSummary([], report.limitations);
  return enforceReportSize(report);
}

export function buildInspectionReport({
  submittedUrl,
  normalizedUrl,
  validation,
  crawl,
  findings,
  inspectedAt = new Date(),
} = {}) {
  const safeFindings = sortedFindings((findings || []).map(safeFinding));
  const scoring = scoreFindings(safeFindings);
  const limitations = [
    DISCLAIMER,
    'Only public HTML pages on the verified website were crawled; forms were never submitted.',
    'External links were checked for basic reachability only and were not crawled.',
    'Static automated checks cannot establish clinical accuracy, colour contrast, responsive layout, keyboard behaviour or authenticated journeys.',
  ];
  if (validation?.selfDeclared === true) {
    limitations.push('The practice identity was confirmed by the person requesting this report, not by NHS organisation data. Treat the practice name, ODS code and any comparison with national data as unconfirmed.');
  }
  if (!scoring.coverage?.headlineScoreAvailable) {
    const observedPercent = Math.round(Number(scoring.coverage?.observedCheckRatio || 0) * 100);
    const categoryPercent = Math.round(Number(scoring.coverage?.scoredCategoryWeightRatio || 0) * 100);
    limitations.push(`The headline score was withheld because automated evidence coverage was insufficient (${observedPercent}% of applicable checks observed; ${categoryPercent}% of category weight scored). Review the unscored categories and manual checks.`);
  }
  if ((crawl?.failures || []).length) {
    limitations.push(`${crawl.failures.length} prioritised internal page request(s) could not be completed.`);
  }
  if (crawl?.stoppedReason) limitations.push(clean(crawl.stoppedReason));
  if ((crawl?.attempted || []).length >= (crawl?.limits?.maxPages || DEFAULT_LIMITS.maxPages)) {
    limitations.push(`The crawl reached the ${crawl.limits?.maxPages || DEFAULT_LIMITS.maxPages}-page limit.`);
  }
  const report = {
    ...baseReport({ submittedUrl, normalizedUrl, validation, inspectedAt }),
    status: crawl?.stoppedReason || (crawl?.failures || []).length ? 'partial' : 'complete',
    pages: {
      attempted: crawl?.attempted?.length || 0,
      succeeded: crawl?.pages?.length || 0,
      failed: crawl?.failures?.length || 0,
      inspectedUrls: (crawl?.pages || []).map((page) => privacySafeUrl(page.url)).filter(Boolean),
      items: (crawl?.pages || []).map((page) => ({
        url: privacySafeUrl(page.url),
        status: page.fetch?.status || page.status || 'Inspected',
        depth: Number(page.crawlDepth || 0),
      })).filter((page) => page.url),
      externalLinksChecked: crawl?.externalChecks?.length || 0,
    },
    overallScore: scoring.overallScore,
    scoreBand: scoring.scoreBand,
    categoryScores: scoring.categoryScores,
    scoring: scoring.methodology,
    findings: safeFindings,
    priorityActions: buildPriorityActions(safeFindings),
    positiveFindings: safeFindings.filter((item) => item.status === 'good').slice(0, 8).map((item) => item.checkName),
    limitations,
  };
  report.executiveSummary = buildExecutiveSummary(safeFindings, limitations);
  return enforceReportSize(report);
}

export function enforceReportSize(report, maxBytes = DEFAULT_LIMITS.maxReportBytes) {
  let value = report;
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') <= maxBytes) return value;
  value = {
    ...value,
    findings: (value.findings || []).map((item) => ({
      ...item,
      evidence: clean(item.evidence, 300),
      explanation: clean(item.explanation, 300),
      recommendedAction: clean(item.recommendedAction, 300),
    })),
    pages: {
      ...value.pages,
      inspectedUrls: (value.pages?.inspectedUrls || []).slice(0, 20),
      items: (value.pages?.items || []).slice(0, 20),
    },
    limitations: (value.limitations || []).slice(0, 12),
  };
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') <= maxBytes) return value;
  value = { ...value, findings: value.findings.slice(0, 60), priorityActions: value.priorityActions.slice(0, 8) };
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > maxBytes) {
    throw new RangeError('The generated inspection report exceeded the safe response size.');
  }
  return value;
}
