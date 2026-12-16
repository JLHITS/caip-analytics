import { CRITERIA_BY_ID } from './criteria.js';
import { AUDIT_FORMAT, auditPractice, auditResult, cleanReview, isCurrentReport, samePractice } from './review.js';

/**
 * Audits kept in this browser, so a practice can come back to one and compare
 * it with the next. Nothing is sent to CAIP. A small index is kept apart from
 * the audits so the list can be shown without reading every report.
 */

const INDEX_KEY = 'caip-practice-website-audits-v1';
const AUDIT_PREFIX = 'caip-practice-website-audit-v1:';
export const MAXIMUM_SAVED_AUDITS = 150;

const storage = () => {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
};

const read = (key) => {
  try {
    return JSON.parse(storage()?.getItem(key) || 'null');
  } catch {
    return null;
  }
};

// Browsers allow about 5 million characters. Everything about a finding that the
// criteria already say is left out, which roughly halves the size of an audit.
const compact = (audit) => ({
  ...audit,
  report: {
    ...audit.report,
    findings: audit.report.findings.map(({ id, status, evidence, pageUrl, provisional }) => (
      { id, status, evidence, pageUrl, ...(provisional ? { provisional } : {}) })),
  },
});

const expand = (report) => ({
  ...report,
  findings: report.findings.filter((finding) => CRITERIA_BY_ID[finding.id]).map((finding) => {
    const { title, category, section, importance, owner } = CRITERIA_BY_ID[finding.id];
    return { version: report.ruleSetVersion, checkName: title, category, section, importance, owner, provisional: false, ...finding };
  }),
});

const newestFirst = (left, right) => String(right.inspectedAt).localeCompare(String(left.inspectedAt));

export function listSavedAudits() {
  const index = read(INDEX_KEY);
  return (Array.isArray(index) ? index : []).filter((entry) => entry?.id).sort(newestFirst);
}

export function loadSavedAudit(id) {
  const audit = read(`${AUDIT_PREFIX}${id}`);
  if (audit?.format !== AUDIT_FORMAT || !isCurrentReport(audit.report)) return null;
  return { ...audit, report: expand(audit.report), review: cleanReview(audit.review) };
}

function describe(audit) {
  const { summary, waiting, reviewed } = auditResult(audit);
  const { well, adequate, inadequate } = summary.usability;
  return {
    id: audit.id,
    ...auditPractice(audit.report),
    url: audit.report.normalizedUrl || audit.report.submittedUrl || '',
    inspectedAt: audit.report.inspectedAt,
    overallScore: summary.overallScore,
    well,
    adequate,
    inadequate,
    waiting,
    reviewed,
    // Someone's own work, which must never be removed to make room. The supplier
    // is not counted because it is copied from one audit to the next.
    edited: Object.keys(audit.review.ratings).length > 0 || audit.review.priorities.length > 0
      || Boolean(audit.review.reviewer),
  };
}

const remove = (id) => storage()?.removeItem(`${AUDIT_PREFIX}${id}`);

const writeIndex = (entries) => {
  try {
    storage()?.setItem(INDEX_KEY, JSON.stringify(entries));
  } catch {
    // Storage is full or switched off. The list is rebuilt on the next save.
  }
};

/**
 * Saves an audit and returns `{ saved, reason }`. When space runs out, the
 * oldest audits nobody has edited are removed first. Edited ones are kept, and
 * the person is told to export or delete something instead.
 */
export function saveAudit(audit) {
  const store = storage();
  if (!store || !audit?.id) return { saved: false, reason: 'unavailable' };
  const entry = describe(audit);
  const isNew = !listSavedAudits().some((item) => item.id === audit.id);
  let others = listSavedAudits().filter((item) => item.id !== audit.id);
  const makeRoom = () => {
    const oldest = others.filter((item) => !item.edited).at(-1);
    if (!oldest) return false;
    remove(oldest.id);
    others = others.filter((item) => item.id !== oldest.id);
    return true;
  };
  while (others.length >= MAXIMUM_SAVED_AUDITS) if (!makeRoom()) return { saved: false, reason: 'full' };
  for (;;) {
    try {
      store.setItem(`${AUDIT_PREFIX}${audit.id}`, JSON.stringify(compact(audit)));
      store.setItem(INDEX_KEY, JSON.stringify([entry, ...others]));
      return { saved: true, reason: '' };
    } catch {
      // Browsers throw here when storage is full or switched off.
      if (makeRoom()) continue;
      if (isNew) remove(audit.id);
      writeIndex(listSavedAudits().filter((item) => store.getItem(`${AUDIT_PREFIX}${item.id}`)));
      return { saved: false, reason: 'full' };
    }
  }
}

export function deleteSavedAudit(id) {
  remove(id);
  writeIndex(listSavedAudits().filter((entry) => entry.id !== id));
  return listSavedAudits();
}

/** Earlier audits of the same practice, newest first. */
export function earlierAudits(report) {
  const practice = auditPractice(report);
  return listSavedAudits().filter((item) => item.id !== report?.inspectionId
    && String(item.inspectedAt) < String(report?.inspectedAt) && samePractice(item, practice));
}
