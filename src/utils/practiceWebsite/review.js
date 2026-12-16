import { CRITERIA, CRITERIA_BY_ID, statusAllowed } from './criteria.js';
import { categoryResults, priorityFindings, summariseFindings } from './scoring.js';

/**
 * A person's review on top of an automatic inspection, and the comparison of
 * two audits. Pure functions: nothing here touches storage or the network.
 *
 * The automatic finding is never overwritten. A human rating sits beside it, so
 * a later audit can show what the inspector found and what a person decided.
 */

export const AUDIT_FORMAT = 'caip-practice-website-audit';
export const AUDIT_FORMAT_VERSION = 1;
export const REVIEW_LIMITS = Object.freeze({ note: 1_000, detail: 120, priorities: 30, priority: 300 });
export const PRIORITY_STATUSES = Object.freeze({
  not_started: 'Not started',
  in_progress: 'In progress',
  done: 'Done',
});

const text = (value, max) => String(value ?? '').slice(0, max);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const emptyReview = () => ({
  reviewer: '', supplier: '', testedOnPhone: false, ratings: {}, priorities: [],
});

/** Version 1 of the inspector used different checks, so its reports cannot be read. */
export const isCurrentReport = (report) => (
  isObject(report) && Array.isArray(report.findings)
  && report.findings.some((finding) => CRITERIA_BY_ID[finding?.id])
);

export function cleanReview(value) {
  const review = isObject(value) ? value : {};
  const ratings = {};
  for (const [id, entry] of Object.entries(isObject(review.ratings) ? review.ratings : {})) {
    if (!CRITERIA_BY_ID[id] || !isObject(entry)) continue;
    const status = entry.status && entry.status !== 'to_check' && statusAllowed(id, entry.status) ? entry.status : '';
    const note = text(entry.note, REVIEW_LIMITS.note);
    if (status || note) ratings[id] = { status, note };
  }
  return {
    reviewer: text(review.reviewer, REVIEW_LIMITS.detail),
    supplier: text(review.supplier, REVIEW_LIMITS.detail),
    testedOnPhone: review.testedOnPhone === true,
    ratings,
    priorities: (Array.isArray(review.priorities) ? review.priorities : []).filter(isObject).slice(0, REVIEW_LIMITS.priorities)
      .map((item, index) => ({
        id: text(item.id || `priority-${index + 1}`, 60),
        title: text(item.title, REVIEW_LIMITS.priority),
        status: PRIORITY_STATUSES[item.status] ? item.status : 'not_started',
      })),
  };
}

export const createAudit = (report, review = emptyReview()) => ({
  format: AUDIT_FORMAT,
  formatVersion: AUDIT_FORMAT_VERSION,
  id: String(report?.inspectionId || report?.reportId || ''),
  report,
  review: cleanReview(review),
});

/** Facts that stay true between audits carry over. Ratings never do: the site may have changed. */
export const reviewAfter = (previous) => ({
  ...emptyReview(),
  supplier: previous?.review?.supplier || '',
  priorities: (previous?.review?.priorities || []).filter((item) => item.status !== 'done'),
});

/** Adds, changes or clears one human rating. Choosing nothing restores the automatic one. */
export function rateCriterion(review, id, change) {
  const merged = { status: '', note: '', ...review.ratings[id], ...change };
  const ratings = { ...review.ratings };
  if (merged.status || merged.note) ratings[id] = merged;
  else delete ratings[id];
  return { ...review, ratings };
}

/** One entry per criterion, with the human rating applied where there is one. */
export function reviewedFindings(audit) {
  const byId = new Map((audit?.report?.findings || []).map((finding) => [finding.id, finding]));
  return CRITERIA.filter((criterion) => byId.has(criterion.id)).map((criterion) => {
    const finding = byId.get(criterion.id);
    const rating = audit.review?.ratings?.[criterion.id];
    return {
      ...finding,
      automaticStatus: finding.status,
      status: rating?.status || finding.status,
      reviewed: Boolean(rating?.status),
      note: rating?.note || '',
      provisional: !rating?.status && finding.provisional === true,
    };
  });
}

export function auditResult(audit) {
  const findings = reviewedFindings(audit);
  return {
    findings,
    summary: summariseFindings(findings),
    categories: categoryResults(findings),
    priorities: priorityFindings(findings),
    // Optional extras are left out so that finishing the work is possible.
    waiting: findings.filter((finding) => finding.status === 'to_check' && finding.section !== 'advisory').length,
    provisional: findings.filter((finding) => finding.provisional).length,
    reviewed: findings.filter((finding) => finding.reviewed).length,
  };
}

// ---- Comparing two audits ---------------------------------------------------

const RANK = Object.freeze({ inadequate: 0, adequate: 1, well: 2, fail: 0, pass: 1, not_found: 0, found: 1 });

const hostOf = (report) => {
  try {
    return new URL(report?.normalizedUrl || report?.submittedUrl || '').hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

export const auditPractice = (report) => {
  const practice = report?.validation?.practice || {};
  return {
    name: String(practice.name || '').trim(),
    odsCode: String(practice.odsCode || '').trim().toUpperCase(),
    host: hostOf(report),
  };
};

/** The same practice, by ODS code where both have one, otherwise by website. */
export const samePractice = (a, b) => (
  a.odsCode && b.odsCode ? a.odsCode === b.odsCode : Boolean(a.host) && a.host === b.host
);

/**
 * What changed between two audits. `checked` marks a change where either side is
 * a person's rating, because the inspector and a person can disagree about a
 * website that has not changed at all.
 */
export function compareAudits(previous, current) {
  const before = new Map(reviewedFindings(previous).map((finding) => [finding.id, finding]));
  const groups = { improved: [], worse: [], same: [], notComparable: [] };
  for (const now of reviewedFindings(current)) {
    const then = before.get(now.id);
    if (!then || now.section === 'advisory') continue;
    const change = {
      id: now.id,
      checkName: now.checkName,
      section: now.section,
      from: then.status,
      to: now.status,
      previousEvidence: then.evidence,
      previousNote: then.note,
      evidence: now.evidence,
      pageUrl: now.pageUrl,
      checked: then.reviewed || now.reviewed,
    };
    if (!(then.status in RANK) || !(now.status in RANK)) {
      if (then.status !== now.status) groups.notComparable.push(change);
    } else if (RANK[now.status] > RANK[then.status]) groups.improved.push(change);
    else if (RANK[now.status] < RANK[then.status]) groups.worse.push(change);
    else groups.same.push(change);
  }
  return {
    ...groups,
    before: summariseFindings(reviewedFindings(previous)),
    after: summariseFindings(reviewedFindings(current)),
    sameRules: previous?.report?.ruleSetVersion === current?.report?.ruleSetVersion,
    samePractice: samePractice(auditPractice(previous?.report), auditPractice(current?.report)),
  };
}

// ---- Audit files ------------------------------------------------------------

export class AuditFileError extends Error {}

/** Reads an exported audit, or the report inside one, from JSON text. */
export function parseAuditFile(contents) {
  let value;
  try {
    value = JSON.parse(contents);
  } catch {
    throw new AuditFileError('This file could not be read. Choose a JSON file exported from the Practice Website Inspector.');
  }
  const report = isObject(value?.report) ? value.report : value;
  if (!isCurrentReport(report)) {
    throw new AuditFileError(Array.isArray(report?.findings)
      ? 'This report came from an earlier version of the inspector, which used different checks. It cannot be compared with a new audit.'
      : 'This file is not a Practice Website Inspector audit. Choose a JSON file exported from the tool.');
  }
  const known = { ...report, findings: report.findings.filter((finding) => CRITERIA_BY_ID[finding?.id] && statusAllowed(finding.id, finding.status)) };
  return createAudit(known, value?.review);
}
