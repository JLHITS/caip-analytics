import test from 'node:test';
import assert from 'node:assert/strict';

import { CRITERIA } from '../src/utils/practiceWebsite/criteria.js';
import {
  AUDIT_FORMAT, AuditFileError, auditResult, cleanReview, compareAudits, createAudit, emptyReview, parseAuditFile, rateCriterion, reviewAfter, reviewedFindings,
} from '../src/utils/practiceWebsite/review.js';
import {
  MAXIMUM_SAVED_AUDITS, deleteSavedAudit, earlierAudits, listSavedAudits, loadSavedAudit, saveAudit,
} from '../src/utils/practiceWebsite/savedAudits.js';

const POSITIVE = { rating: 'well', passfail: 'pass', advisory: 'found' };

function report(overrides = {}, { id = 'audit-1', inspectedAt = '2026-12-16T09:00:00.000Z', odsCode = 'A12345', host = 'www.example.nhs.uk', ruleSetVersion = '2.0.0' } = {}) {
  return {
    inspectionId: id,
    ruleSetVersion,
    inspectedAt,
    status: 'complete',
    normalizedUrl: `https://${host}/`,
    validation: { state: 'verified', practice: { name: 'Example Medical Practice', odsCode } },
    pages: { items: [] },
    limitations: [],
    findings: CRITERIA.map((criterion) => ({
      id: criterion.id,
      version: ruleSetVersion,
      checkName: criterion.title,
      category: criterion.category,
      section: criterion.section,
      importance: criterion.importance,
      owner: criterion.owner,
      status: POSITIVE[criterion.scale],
      evidence: 'Found on the homepage.',
      pageUrl: `https://${host}/`,
      provisional: false,
      ...overrides[criterion.id],
    })),
  };
}

class FakeStorage {
  constructor(limit = Infinity) {
    this.limit = limit;
    this.values = new Map();
  }

  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }

  removeItem(key) { this.values.delete(key); }

  setItem(key, value) {
    const others = [...this.values].filter(([name]) => name !== key).reduce((sum, [, text]) => sum + text.length, 0);
    if (others + value.length > this.limit) throw new DOMException('Full', 'QuotaExceededError');
    this.values.set(key, String(value));
  }
}
const withStorage = (storage, work) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  try {
    work(storage);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
};
const day = (number) => new Date(Date.UTC(2026, 0, number)).toISOString();

test('a person’s rating replaces the automatic one but never erases it', () => {
  const audit = createAudit(report({ 'NHSE-01': { status: 'to_check' }, 'NHSE-03': { provisional: true } }));
  const rated = { ...audit, review: rateCriterion(rateCriterion(audit.review, 'NHSE-01', { status: 'inadequate' }), 'NHSE-01', { note: 'A pop-up covers the menu.' }) };
  const finding = reviewedFindings(rated)[0];
  assert.deepEqual([finding.status, finding.automaticStatus, finding.reviewed, finding.note], ['inadequate', 'to_check', true, 'A pop-up covers the menu.']);
  assert.equal(audit.report.findings[0].status, 'to_check');

  assert.equal(auditResult(audit).waiting, 1);
  assert.equal(auditResult(rated).waiting, 0);
  assert.equal(auditResult(rated).priorities[0].id, 'NHSE-01');
  assert.equal(auditResult(rated).summary.overallScore, 98);
});

test('a note on its own does not count as a rating, and clearing both removes the entry', () => {
  const review = rateCriterion(emptyReview(), 'NHSE-03', { note: 'Ask the supplier.' });
  const finding = reviewedFindings({ report: report({ 'NHSE-03': { provisional: true } }), review }).find((item) => item.id === 'NHSE-03');
  assert.equal(finding.reviewed, false);
  assert.equal(finding.provisional, true);
  assert.deepEqual(rateCriterion(review, 'NHSE-03', { note: '' }).ratings, {});
});

test('unknown checks, wrong scales and oversized text are dropped from a review', () => {
  const review = cleanReview({
    reviewer: 'x'.repeat(500),
    testedOnPhone: 'yes',
    ratings: { 'NHSE-01': { status: 'pass' }, 'NHSE-02': { status: 'adequate', note: 'n'.repeat(5_000) }, 'PAI-OLD-001': { status: 'well' } },
    priorities: [{ title: 'Add a search box', status: 'finished' }, 'nonsense'],
  });
  assert.equal(review.reviewer.length, 120);
  assert.equal(review.testedOnPhone, false);
  assert.deepEqual(Object.keys(review.ratings), ['NHSE-02']);
  assert.equal(review.ratings['NHSE-02'].note.length, 1_000);
  assert.deepEqual(review.priorities.map(({ title, status }) => [title, status]), [['Add a search box', 'not_started']]);
  assert.deepEqual(cleanReview(null), emptyReview());
});

test('a re-audit carries over the supplier and unfinished priorities, never ratings or who reviewed', () => {
  const previous = { review: {
    ...emptyReview(),
    reviewer: 'Alex',
    supplier: 'Example Web Ltd',
    testedOnPhone: true,
    ratings: { 'NHSE-01': { status: 'well', note: '' } },
    priorities: [{ id: 'a', title: 'Search box', status: 'in_progress' }, { id: 'b', title: 'Staff photos', status: 'done' }],
  } };
  assert.deepEqual(reviewAfter(previous), { ...emptyReview(), supplier: 'Example Web Ltd', priorities: [previous.review.priorities[0]] });
  assert.deepEqual(reviewAfter(null), emptyReview());
});

test('comparing two audits separates improved, worse, unchanged and not comparable', () => {
  const before = createAudit(report({ 'NHSE-02': { status: 'inadequate' }, 'NHSE-03': { status: 'well' }, 'COMP-71': { status: 'fail' }, 'NHSE-01': { status: 'to_check' } }, { id: 'old', inspectedAt: day(1) }));
  const after = createAudit(report({ 'NHSE-02': { status: 'adequate' }, 'NHSE-03': { status: 'inadequate' } }));
  const change = compareAudits(before, after);
  assert.deepEqual(change.improved.map((item) => item.id), ['NHSE-02', 'COMP-71']);
  assert.deepEqual(change.worse.map((item) => item.id), ['NHSE-03']);
  assert.deepEqual(change.notComparable.map((item) => item.id), ['NHSE-01']);
  assert.equal(change.same.some((item) => item.section === 'advisory'), false);
  assert.ok(change.sameRules && change.samePractice);
});

test('a comparison warns about different rules, different practices and human ratings', () => {
  const before = createAudit(report({}, { id: 'old', ruleSetVersion: '1.9.0', odsCode: 'B99999' }));
  const after = createAudit(report(), { ...emptyReview(), ratings: { 'NHSE-04': { status: 'inadequate', note: '' } } });
  const change = compareAudits(before, after);
  assert.equal(change.sameRules, false);
  assert.equal(change.samePractice, false);
  assert.equal(change.worse[0].checked, true);
});

test('an exported audit can be opened again, with its review', () => {
  const audit = createAudit(report(), { ...emptyReview(), reviewer: 'Alex', ratings: { 'NHSE-04': { status: 'adequate', note: 'Long page.' } } });
  assert.deepEqual(parseAuditFile(JSON.stringify(audit)), audit);
  assert.equal(parseAuditFile(JSON.stringify(report())).format, AUDIT_FORMAT);
});

test('files that are not audits are refused with a reason', () => {
  assert.throws(() => parseAuditFile('not json'), AuditFileError);
  assert.throws(() => parseAuditFile('{"hello":1}'), /not a Practice Website Inspector audit/);
  assert.throws(() => parseAuditFile('null'), AuditFileError);
  assert.throws(() => parseAuditFile(JSON.stringify({ findings: [{ id: 'PAI-ROUTES-003', status: 'good' }] })), /earlier version of the inspector/);
});

test('a saved audit comes back complete', () => {
  withStorage(new FakeStorage(), (storage) => {
    const audit = createAudit(report({ 'NHSE-03': { provisional: true, status: 'adequate' } }), { ...emptyReview(), reviewer: 'Alex' });
    assert.deepEqual(saveAudit(audit), { saved: true, reason: '' });
    assert.deepEqual(loadSavedAudit('audit-1'), audit);
    const stored = [...storage.values.values()].reduce((sum, text) => sum + text.length, 0);
    assert.ok(stored < JSON.stringify(audit).length * 0.75, 'saved audits are stored compactly');

    const [entry] = listSavedAudits();
    assert.deepEqual([entry.name, entry.odsCode, entry.url, entry.well, entry.adequate], ['Example Medical Practice', 'A12345', 'https://www.example.nhs.uk/', 49, 1]);
    assert.deepEqual(deleteSavedAudit('audit-1'), []);
    assert.equal(loadSavedAudit('audit-1'), null);
  });
});

test('earlier audits are matched by ODS code, or by website where there is none', () => {
  withStorage(new FakeStorage(), () => {
    saveAudit(createAudit(report({}, { id: 'moved', inspectedAt: day(1), host: 'old-address.co.uk' })));
    saveAudit(createAudit(report({}, { id: 'recent', inspectedAt: day(3) })));
    saveAudit(createAudit(report({}, { id: 'no-code', inspectedAt: day(2), odsCode: '', host: 'example.nhs.uk' })));
    saveAudit(createAudit(report({}, { id: 'other', inspectedAt: day(2), odsCode: 'B99999', host: 'other.nhs.uk' })));
    assert.deepEqual(earlierAudits(report({}, { id: 'now' })).map((entry) => entry.id), ['recent', 'no-code', 'moved']);
    assert.deepEqual(earlierAudits(report({}, { id: 'recent', inspectedAt: day(3) })).map((entry) => entry.id), ['no-code', 'moved']);
  });
});

test('when space runs out, audits nobody has edited go first and edited ones are kept', () => {
  const size = JSON.stringify(createAudit(report())).length;
  withStorage(new FakeStorage(size * 2), () => {
    const edited = createAudit(report({}, { id: 'edited', inspectedAt: day(1) }), { ...emptyReview(), reviewer: 'Alex' });
    saveAudit(edited);
    for (let number = 2; number <= 8; number += 1) {
      assert.equal(saveAudit(createAudit(report({}, { id: `audit-${number}`, inspectedAt: day(number) }))).saved, true);
    }
    const kept = listSavedAudits().map((entry) => entry.id);
    assert.ok(kept.includes('edited') && kept.includes('audit-8'));
    assert.equal(kept.includes('audit-2'), false);
    assert.ok(kept.every((id) => loadSavedAudit(id)), 'the list only holds audits that can be opened');
  });
});

test('a full browser is reported instead of losing someone’s review', () => {
  const size = JSON.stringify(createAudit(report())).length;
  withStorage(new FakeStorage(size), () => {
    const review = { ...emptyReview(), reviewer: 'Alex' };
    assert.equal(saveAudit(createAudit(report({}, { id: 'first', inspectedAt: day(1) }), review)).saved, true);
    let result = { saved: true };
    for (let number = 2; result.saved && number < 6; number += 1) result = saveAudit(createAudit(report({}, { id: `next-${number}`, inspectedAt: day(number) }), review));
    assert.deepEqual(result, { saved: false, reason: 'full' });
    assert.equal(loadSavedAudit('first').review.reviewer, 'Alex');
  });
  withStorage(undefined, () => assert.deepEqual(saveAudit(createAudit(report())), { saved: false, reason: 'unavailable' }));
});

test('the list never grows past its limit', () => {
  withStorage(new FakeStorage(), () => {
    for (let number = 1; number <= MAXIMUM_SAVED_AUDITS + 3; number += 1) saveAudit(createAudit(report({}, { id: `audit-${number}`, inspectedAt: day(number) })));
    assert.equal(listSavedAudits().length, MAXIMUM_SAVED_AUDITS);
    assert.equal(loadSavedAudit('audit-1'), null);
  });
});
