import test from 'node:test';
import assert from 'node:assert/strict';

import { DISCLAIMER, RULE_SET_VERSION } from '../api/_lib/practiceAccess/constants.js';
import {
  buildInspectionReport,
  buildPriorityActions,
  buildValidationFailedReport,
  enforceReportSize,
  londonTimeContext,
  privacySafeUrl,
} from '../api/_lib/practiceAccess/report.js';
import { CRITERIA } from '../src/utils/practiceWebsite/criteria.js';

const SITE = 'https://examplepractice.nhs.uk/';
const validation = {
  state: 'verified',
  label: 'Verified GP practice',
  evidence: ['The domain matches the active ODS record.'],
  practice: { name: 'Example Medical Practice', odsCode: 'A12345', postcode: 'NG1 1AA' },
};
const POSITIVE = { rating: 'well', passfail: 'pass', advisory: 'found' };
const findings = (overrides = {}) => CRITERIA.map((criterion) => ({
  id: criterion.id,
  version: RULE_SET_VERSION,
  checkName: criterion.title,
  category: criterion.category,
  section: criterion.section,
  importance: criterion.importance,
  owner: criterion.owner,
  status: POSITIVE[criterion.scale],
  evidence: 'Found on the homepage.',
  pageUrl: `${SITE}contact?utm_source=test#number`,
  provisional: false,
  ...overrides[criterion.id],
}));
const crawl = (overrides = {}) => ({
  pages: [{ url: `${SITE}?page=home` }], attempted: [SITE], failures: [], externalChecks: [], limits: { maxPages: 40 }, ...overrides,
});
const build = (overrides = {}) => buildInspectionReport({
  submittedUrl: SITE, normalizedUrl: SITE, validation, crawl: crawl(), findings: findings(), inspectedAt: new Date('2026-08-05T10:00:00.000Z'), ...overrides,
});

test('report URLs remove credentials, query strings and fragments', () => {
  assert.equal(
    privacySafeUrl('https://person:secret@examplepractice.nhs.uk/path?utm_source=test&token=secret#form'),
    'https://examplepractice.nhs.uk/path',
  );
  assert.equal(privacySafeUrl('javascript:alert(1)'), null);

  const report = build({ submittedUrl: `${SITE}?utm_source=test` });
  assert.equal(report.submittedUrl, SITE);
  assert.equal(report.pages.inspectedUrls[0], SITE);
  assert.equal(report.findings[0].pageUrl, `${SITE}contact`);
  assert.equal(report.findings[0].version, report.ruleSetVersion);
  assert.equal(JSON.stringify(report).includes('utm_source'), false);
});

test('validation failure stops with no score or findings and says why', () => {
  const report = buildValidationFailedReport({
    submittedUrl: 'https://unrelated.example.com/',
    normalizedUrl: 'https://unrelated.example.com/',
    validation: { state: 'unable', label: 'Unable to verify', reason: 'No active GP practice match was found.', evidence: [] },
  });
  assert.equal(report.status, 'validation_failed');
  assert.equal(report.overallScore, null);
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.priorityActions, []);
  assert.ok(report.limitations.includes(DISCLAIMER));
  assert.ok(report.limitations.includes('No active GP practice match was found.'));
  assert.match(report.limitations.join(' '), /crawl stopped after the homepage/i);
});

test('a report carries the counts, the score and what to fix', () => {
  const report = build({ findings: findings({
    'NHSE-02': { status: 'inadequate', evidence: 'No link called “Appointments” was found.' },
    'NHSE-04': { status: 'adequate' },
    'COMP-71': { status: 'fail' },
  }) });
  assert.equal(report.status, 'complete');
  assert.equal(report.overallScore, 97);
  assert.equal(report.summary.usability.well, 48);
  assert.equal(report.summary.compliance.fail, 1);
  assert.equal(report.priorityActions[0].findingId, 'NHSE-02');
  assert.equal(report.priorityActions[0].evidence, 'No link called “Appointments” was found.');
  assert.ok(report.priorityActions[0].suggestedImprovement && report.priorityActions[0].owner);
  assert.equal(report.priorityActions.some((action) => action.findingId === 'NHSE-04'), false);
});

test('a deleted page is a fault on the website, not an incomplete inspection', () => {
  const failure = (status) => ({ url: `${SITE}page-${status}`, status });
  assert.equal(build({ crawl: crawl({ failures: [failure(404), failure(404), failure(410), failure(404)] }) }).status, 'complete');
  const partial = build({ crawl: crawl({ failures: [503, 500, 502].map(failure) }) });
  assert.equal(partial.status, 'partial');
  assert.ok(partial.limitations.includes('3 pages could not be read automatically.'));
  assert.equal(build({ crawl: crawl({ stoppedReason: 'The time limit was reached.' }) }).status, 'partial');
});

test('a report with too few ratings says there is no score yet', () => {
  const unrated = Object.fromEntries(CRITERIA.filter((criterion) => criterion.scale === 'rating').slice(0, 30).map((criterion) => [criterion.id, { status: 'to_check' }]));
  const report = build({ findings: findings(unrated) });
  assert.equal(report.overallScore, null);
  assert.match(report.limitations.join(' '), /no progress score yet, because only 20 of 50/);
});

test('a self-declared practice is labelled as unconfirmed', () => {
  assert.match(build({ validation: { ...validation, selfDeclared: true } }).limitations.join(' '), /practice name and ODS code as unconfirmed/);
});

test('an oversized report shortens its evidence but never drops a finding', () => {
  const report = build({ findings: findings(Object.fromEntries(CRITERIA.map((criterion) => [criterion.id, { evidence: 'long text '.repeat(60) }]))) });
  const full = JSON.stringify(report).length;
  const smaller = enforceReportSize(report, Math.round(full * 0.6));
  assert.equal(smaller.findings.length, CRITERIA.length);
  assert.ok(JSON.stringify(smaller).length < full * 0.6);
  assert.throws(() => enforceReportSize(report, 500), RangeError);
});

test('separate reports receive unique archive identifiers even for the same hour', () => {
  const first = build();
  const second = build();
  assert.match(first.inspectionId, /^[a-f0-9]{24}$/);
  assert.notEqual(first.inspectionId, second.inspectionId);
});

test('time context records Europe/London core-hours observation without claiming ongoing availability', () => {
  const weekday = londonTimeContext(new Date('2026-08-05T10:00:00.000Z'));
  assert.equal(weekday.timezone, 'Europe/London');
  assert.equal(weekday.insideCoreHours, true);
  assert.equal(weekday.requiresRepeatedTesting, true);
  assert.equal(londonTimeContext(new Date('2026-08-09T10:00:00.000Z')).insideCoreHours, false);
});

test('priority actions respect the configured cap', () => {
  const failing = Object.fromEntries(['NHSE-02', 'NHSE-03', 'NHSE-04', 'NHSE-05'].map((id) => [id, { status: 'inadequate' }]));
  assert.equal(buildPriorityActions(findings(failing), 3).length, 3);
});
