/* global Buffer */
import { randomUUID } from 'node:crypto';
import { categoryResults, priorityFindings, summariseFindings } from '../../../src/utils/practiceWebsite/scoring.js';
import { CRITERIA_BY_ID } from '../../../src/utils/practiceWebsite/criteria.js';
import {
  CORE_HOURS,
  DEFAULT_LIMITS,
  DISCLAIMER,
  RULE_SET_VERSION,
  TOOL_VERSION,
} from './constants.js';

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
  return { ...finding, evidence: clean(finding.evidence), pageUrl: privacySafeUrl(finding.pageUrl) };
}

export function buildPriorityActions(findings, max = 10) {
  return priorityFindings(findings, max).map((item) => {
    const criterion = CRITERIA_BY_ID[item.id] || {};
    return {
      findingId: item.id,
      issue: item.checkName,
      evidence: item.evidence,
      whyItMatters: criterion.why || '',
      suggestedImprovement: criterion.action || '',
      owner: criterion.owner || '',
      impact: item.importance === 'high' ? 'High' : item.importance === 'medium' ? 'Medium' : 'Low',
      pageUrl: privacySafeUrl(item.pageUrl),
    };
  });
}

// A page that has been deleted is a finding about the website. Anything else
// that failed means the inspection itself is incomplete.
const isMissingPage = (failure) => [404, 410].includes(failure?.status);
const MAX_UNREAD_SHARE = 0.1;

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
    summary: null,
    categoryScores: [],
    findings: [],
    priorityActions: [],
    limitations: [
      'The crawl stopped after the homepage because the practice could not be verified safely.',
      validation?.reason || 'Practice verification did not complete.',
      DISCLAIMER,
    ],
  };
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
  const safeFindings = (findings || []).map(safeFinding);
  const summary = summariseFindings(safeFindings);
  const unread = (crawl?.failures || []).filter((failure) => !isMissingPage(failure)).length;
  const limitations = [
    DISCLAIMER,
    'Only public pages were read. Forms were never submitted, and nothing behind a sign-in was seen.',
    'The inspector reads page code. It cannot see the site as a patient does on a phone, so some checks are left for a person.',
  ];
  if (validation?.selfDeclared === true) {
    limitations.push('The practice identity was confirmed by the person requesting this report, not by NHS organisation data. Treat the practice name and ODS code as unconfirmed.');
  }
  if (summary.overallScore == null) {
    limitations.push(`There is no progress score yet, because only ${summary.usability.rated} of ${summary.usability.total} usability items could be rated automatically. Complete the remaining checks to get one.`);
  }
  if (unread) limitations.push(`${unread} page${unread === 1 ? '' : 's'} could not be read automatically.`);
  if (crawl?.stoppedReason) limitations.push(clean(crawl.stoppedReason));
  if ((crawl?.attempted || []).length >= (crawl?.limits?.maxPages || DEFAULT_LIMITS.maxPages)) {
    limitations.push(`The inspection stopped at its limit of ${crawl.limits?.maxPages || DEFAULT_LIMITS.maxPages} pages. Pages about patient tasks were read first.`);
  }
  const report = {
    ...baseReport({ submittedUrl, normalizedUrl, validation, inspectedAt }),
    status: crawl?.stoppedReason || unread > Math.max(2, (crawl?.attempted?.length || 0) * MAX_UNREAD_SHARE)
      ? 'partial' : 'complete',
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
    overallScore: summary.overallScore,
    scoreBand: summary.scoreBand,
    summary,
    categoryScores: categoryResults(safeFindings),
    findings: safeFindings,
    priorityActions: buildPriorityActions(safeFindings),
    limitations,
  };
  return enforceReportSize(report);
}

/**
 * Keeps a report inside the response limit by shortening its evidence. Findings
 * are never dropped: a missing row would silently change the counts.
 */
export function enforceReportSize(report, maxBytes = DEFAULT_LIMITS.maxReportBytes) {
  const fits = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= maxBytes;
  if (fits(report)) return report;
  for (const evidenceLength of [300, 160, 80]) {
    const value = {
      ...report,
      findings: (report.findings || []).map((item) => ({ ...item, evidence: clean(item.evidence, evidenceLength) })),
      priorityActions: (report.priorityActions || []).map((item) => ({ ...item, evidence: clean(item.evidence, evidenceLength) })),
      pages: {
        ...report.pages,
        inspectedUrls: (report.pages?.inspectedUrls || []).slice(0, 20),
        items: (report.pages?.items || []).slice(0, 20),
      },
      limitations: (report.limitations || []).slice(0, 12),
    };
    if (fits(value)) return value;
  }
  throw new RangeError('The generated inspection report exceeded the safe response size.');
}
