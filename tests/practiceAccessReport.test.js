import test from 'node:test';
import assert from 'node:assert/strict';

import { DISCLAIMER, RULE_SET_VERSION } from '../api/_lib/practiceAccess/constants.js';
import {
  buildExecutiveSummary,
  buildInspectionReport,
  buildPriorityActions,
  buildValidationFailedReport,
  londonTimeContext,
  privacySafeUrl,
} from '../api/_lib/practiceAccess/report.js';

const validation = {
  state: 'verified',
  label: 'Verified GP practice',
  evidence: ['The domain matches the active ODS record.'],
  practice: {
    name: 'Example Medical Practice',
    odsCode: 'A12345',
    postcode: 'NG1 1AA',
  },
};

const finding = (overrides = {}) => ({
  id: 'PAI-ROUTES-003',
  version: RULE_SET_VERSION,
  checkName: 'Non-digital contact remains available',
  category: 'access_routes',
  categoryLabel: 'Access routes',
  status: 'significant_issue',
  importance: 'high',
  evidence: 'No clear telephone contact route was detected.',
  pageUrl: 'https://examplepractice.nhs.uk/contact?utm_source=test#number',
  explanation: 'Patients who cannot use online services need an alternative.',
  recommendedAction: 'Publish a clear telephone route.',
  manualVerificationRequired: false,
  ...overrides,
});

test('report URLs remove credentials, query strings and fragments', () => {
  assert.equal(
    privacySafeUrl('https://person:secret@examplepractice.nhs.uk/path?utm_source=test&token=secret#form'),
    'https://examplepractice.nhs.uk/path',
  );
  assert.equal(privacySafeUrl('javascript:alert(1)'), null);

  const report = buildInspectionReport({
    submittedUrl: 'https://examplepractice.nhs.uk/?utm_source=test',
    normalizedUrl: 'https://examplepractice.nhs.uk/',
    validation,
    inspectedAt: new Date('2026-08-05T10:00:00.000Z'),
    crawl: {
      pages: [{ url: 'https://examplepractice.nhs.uk/?page=home' }],
      attempted: ['https://examplepractice.nhs.uk/'],
      failures: [],
      externalChecks: [],
      limits: { maxPages: 20 },
    },
    findings: [finding()],
  });

  assert.equal(report.submittedUrl, 'https://examplepractice.nhs.uk/');
  assert.equal(report.pages.inspectedUrls[0], 'https://examplepractice.nhs.uk/');
  assert.equal(report.findings[0].pageUrl, 'https://examplepractice.nhs.uk/contact');
  assert.equal(report.ruleSetVersion, RULE_SET_VERSION);
  assert.equal(report.findings[0].version, report.ruleSetVersion);
  assert.equal(JSON.stringify(report).includes('utm_source'), false);
  assert.equal(JSON.stringify(report).includes('token=secret'), false);
});

test('validation failure stops with no score/findings and includes the product disclaimer', () => {
  const report = buildValidationFailedReport({
    submittedUrl: 'https://unrelated.example.com/',
    normalizedUrl: 'https://unrelated.example.com/',
    validation: {
      state: 'unable',
      label: 'Unable to verify',
      reason: 'No active GP practice match was found.',
      evidence: [],
    },
    inspectedAt: new Date('2026-08-05T10:00:00.000Z'),
  });

  assert.equal(report.status, 'validation_failed');
  assert.equal(report.overallScore, null);
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.priorityActions, []);
  assert.equal(report.limitations.includes(DISCLAIMER), true);
  assert.match(report.executiveSummary.limitations.join(' '), /crawl stopped after the homepage/i);
});

test('executive summary describes priority issues with observed evidence rather than positive check wording', () => {
  const summary = buildExecutiveSummary([
    finding({
      id: 'PAI-A11Y-003',
      checkName: 'Pages have one clear main heading',
      status: 'significant_issue',
      evidence: '4 page(s) did not have exactly one H1 heading.',
      explanation: 'A predictable heading structure supports scanning and assistive navigation.',
    }),
    finding({
      id: 'PAI-URGENT-005',
      checkName: 'Opening-time differences need manual review',
      status: 'manual_review',
      evidence: 'Different hours may describe separate sites or services.',
      manualVerificationRequired: true,
    }),
  ]);

  assert.deepEqual(summary.barriers, [
    'Significant issue. Observed: 4 page(s) did not have exactly one H1 heading. Why this matters: A predictable heading structure supports scanning and assistive navigation.',
  ]);
  assert.equal(summary.barriers[0].startsWith('Pages have one clear main heading'), false);
  assert.equal(summary.barriers.some((item) => /opening-time differences/i.test(item)), false);
});

test('partial reports retain structured evidence and deterministic priority ordering', () => {
  const findings = [
    finding({
      id: 'PAI-CONTENT-001',
      checkName: 'Metadata needs attention',
      category: 'content_quality',
      categoryLabel: 'Content quality',
      status: 'needs_attention',
      importance: 'low',
    }),
    finding(),
    finding({
      id: 'PAI-URGENT-001',
      checkName: 'NHS 111 is signposted',
      category: 'urgent_out_of_hours',
      categoryLabel: 'Urgent and out-of-hours information',
      status: 'good',
      importance: 'high',
    }),
    finding({
      id: 'PAI-A11Y-004',
      checkName: 'Keyboard review',
      category: 'accessibility_usability',
      categoryLabel: 'Accessibility and usability',
      status: 'manual_review',
      importance: 'high',
      manualVerificationRequired: true,
    }),
  ];
  const report = buildInspectionReport({
    submittedUrl: 'https://examplepractice.nhs.uk/',
    normalizedUrl: 'https://examplepractice.nhs.uk/',
    validation,
    crawl: {
      pages: [{ url: 'https://examplepractice.nhs.uk/' }],
      attempted: ['https://examplepractice.nhs.uk/', 'https://examplepractice.nhs.uk/contact'],
      failures: [{ url: 'https://examplepractice.nhs.uk/contact', code: 'request_timeout' }],
      externalChecks: [],
      limits: { maxPages: 20 },
    },
    findings,
    inspectedAt: new Date('2026-08-05T10:00:00.000Z'),
  });

  assert.equal(report.status, 'partial');
  assert.equal(report.pages.failed, 1);
  assert.deepEqual(report.priorityActions.map((action) => action.findingId), [
    'PAI-ROUTES-003',
    'PAI-CONTENT-001',
  ]);
  assert.equal(report.positiveFindings.includes('NHS 111 is signposted'), true);
  assert.equal(report.executiveSummary.barriers.length >= 2, true);
  assert.match(report.executiveSummary.barriers[0], /^Significant issue\. Observed: No clear telephone contact route/i);
  assert.equal(report.overallScore, null);
  assert.equal(report.scoreBand, 'Not scored');
  assert.equal(report.scoring.coverage.headlineScoreAvailable, false);
});

test('separate reports receive unique archive identifiers even for the same hour', () => {
  const input = {
    submittedUrl: 'https://examplepractice.nhs.uk/',
    normalizedUrl: 'https://examplepractice.nhs.uk/',
    validation,
    inspectedAt: new Date('2026-08-05T10:00:00.000Z'),
  };
  const first = buildValidationFailedReport(input);
  const second = buildValidationFailedReport(input);
  assert.match(first.inspectionId, /^[a-f0-9]{24}$/);
  assert.match(second.inspectionId, /^[a-f0-9]{24}$/);
  assert.notEqual(first.inspectionId, second.inspectionId);
});

test('time context records Europe/London core-hours observation without claiming ongoing availability', () => {
  const weekday = londonTimeContext(new Date('2026-08-05T10:00:00.000Z'));
  assert.equal(weekday.timezone, 'Europe/London');
  assert.equal(weekday.insideCoreHours, true);
  assert.equal(weekday.requiresRepeatedTesting, true);

  const weekend = londonTimeContext(new Date('2026-08-09T10:00:00.000Z'));
  assert.equal(weekend.insideCoreHours, false);
});

test('priority actions only include actionable findings and respect the configured cap', () => {
  const findings = [
    finding({ id: 'good', status: 'good' }),
    finding({ id: 'manual', status: 'manual_review' }),
    ...Array.from({ length: 10 }, (_, index) => finding({
      id: `issue-${String(index).padStart(2, '0')}`,
      status: index % 2 ? 'needs_attention' : 'significant_issue',
    })),
  ];
  const actions = buildPriorityActions(findings, 3);
  assert.equal(actions.length, 3);
  assert.equal(actions.every((action) => action.findingId.startsWith('issue-')), true);
});
