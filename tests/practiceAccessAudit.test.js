import test from 'node:test';
import assert from 'node:assert/strict';

import {
  detectContradictoryOpeningTimes,
  runPracticeAccessAudit,
} from '../api/_lib/practiceAccess/audit.js';
import { CATEGORY_DEFINITIONS, RULE_SET_VERSION } from '../api/_lib/practiceAccess/constants.js';
import { extractPage } from '../api/_lib/practiceAccess/pageParser.js';

const baseHtml = `<!doctype html><html lang="en"><head>
  <title>Example Medical Practice</title>
  <meta name="description" content="Patient services and access information">
</head><body><h1>Example Medical Practice</h1>
  <p>Call reception on 0115 123 4567 or visit the practice in person. Our postcode is NG1 1AA.</p>
  <p>Opening times Monday 08:00 to 18:30. Walk-in and telephone access are available.</p>
  <p>Book an appointment or use our online consultation. You can also use the NHS App.</p>
  <p>Register as a new patient. Read our catchment and practice boundary information.</p>
  <p>For urgent help and out-of-hours care call NHS 111. In an emergency call 999.</p>
  <p>Order a repeat prescription, request test results, ask about referrals, fit notes and home visits.</p>
  <p>Ask reception for an interpreter or help if you cannot use the internet.</p>
  <p>Read our privacy notice.</p>
</body></html>`;

function page(html = baseHtml, url = 'https://examplepractice.nhs.uk/') {
  const parsed = extractPage(html, url, {
    status: 200,
    headers: { 'content-type': 'text/html', 'strict-transport-security': 'max-age=31536000' },
    tls: { authorised: true, validTo: '1 Jan 2027' },
  });
  parsed.accessibility = {
    state: 'tested',
    violations: [],
    incomplete: [],
    passes: 25,
    violationNodeCount: 0,
    seriousOrCriticalCount: 0,
    manualChecks: ['Keyboard behaviour needs manual review.'],
  };
  return parsed;
}

function audit({ pages = [page()], externalChecks = [], failures = [] } = {}) {
  return runPracticeAccessAudit({
    validation: {
      state: 'verified',
      label: 'Verified GP practice',
      evidence: ['The website domain matches the active ODS record.'],
    },
    crawl: {
      pages,
      externalChecks,
      failures,
      attempted: pages.map((item) => item.url),
    },
  });
}

const byId = (findings, id) => {
  const result = findings.find((finding) => finding.id === id);
  assert.ok(result, `missing audit finding ${id}`);
  return result;
};

test('audit manifest has stable versioned IDs and the documented status/category contract', () => {
  const findings = audit();
  const allowedStatuses = new Set([
    'good',
    'needs_attention',
    'significant_issue',
    'manual_review',
    'unable_to_test',
    'not_applicable',
  ]);
  const expectedCategories = new Set(CATEGORY_DEFINITIONS.map((category) => category.id));

  assert.equal(new Set(findings.map((finding) => finding.id)).size, findings.length);
  assert.deepEqual(new Set(findings.map((finding) => finding.category)), expectedCategories);
  for (const finding of findings) {
    assert.match(finding.id, /^PAI-[A-Z0-9]+-\d{3}$/);
    assert.equal(finding.version, RULE_SET_VERSION);
    assert.equal(expectedCategories.has(finding.category), true);
    assert.equal(allowedStatuses.has(finding.status), true);
    assert.equal(['high', 'medium', 'low'].includes(finding.importance), true);
    assert.equal(typeof finding.evidence, 'string');
    assert.equal(typeof finding.explanation, 'string');
    assert.equal(typeof finding.recommendedAction, 'string');
    assert.equal(typeof finding.manualVerificationRequired, 'boolean');
  }
});

test('opening times are detected while differing access-route availability is kept for manual review', () => {
  const findings = audit();
  assert.equal(byId(findings, 'PAI-URGENT-004').status, 'manual_review');

  const availability = byId(findings, 'PAI-ROUTES-004');
  assert.equal(availability.status, 'manual_review');
  assert.equal(availability.manualVerificationRequired, true);
  assert.match(availability.evidence, /different access routes/i);
});

test('equivalent 12-hour and 24-hour schedules are not treated as contradictions', () => {
  const first = page(
    '<html><body><h1>Hours</h1><p>Monday 08:00 to 18:30</p><p>Monday 09:00 to 17:00</p></body></html>',
    'https://examplepractice.nhs.uk/hours',
  );
  const second = page(
    '<html><body><h1>Contact</h1><p>Monday 8am to 6:30pm</p></body></html>',
    'https://examplepractice.nhs.uk/contact',
  );
  assert.deepEqual(detectContradictoryOpeningTimes([first, second]), {
    contradictory: false,
    day: null,
    urls: [],
  });
});

test('different opening times on separate pages are flagged as a possible conflict for manual review', () => {
  const homepage = page(
    '<html lang="en"><head><title>Home</title><meta name="description" content="Home"></head><body><h1>Home</h1><p>Opening times Monday 08:00 to 18:30.</p></body></html>',
  );
  const contact = page(
    '<html lang="en"><head><title>Contact</title><meta name="description" content="Contact"></head><body><h1>Contact</h1><p>Opening hours Monday 09:00 to 17:00.</p></body></html>',
    'https://examplepractice.nhs.uk/contact',
  );

  assert.deepEqual(detectContradictoryOpeningTimes([homepage, contact]), {
    contradictory: true,
    day: 'mon',
    urls: ['https://examplepractice.nhs.uk/', 'https://examplepractice.nhs.uk/contact'],
  });
  const result = byId(audit({ pages: [homepage, contact] }), 'PAI-URGENT-005');
  assert.equal(result.status, 'manual_review');
  assert.equal(result.manualVerificationRequired, true);
  assert.match(result.checkName, /manual review/i);
  assert.match(result.evidence, /possible same-weekday time mismatch/i);
  assert.match(result.evidence, /different sites, services or access routes/i);
  assert.match(result.evidence, /not a confirmed contradiction/i);
  assert.match(result.evidence, /monday/i);
  assert.match(result.recommendedAction, /correct them only if they genuinely conflict/i);
});

test('broken online consultation and working registration destinations are distinguished', () => {
  const findings = audit({ externalChecks: [
    {
      url: 'https://online-provider.co.uk/request',
      label: 'Contact us online',
      kind: 'online',
      reachable: false,
      status: 503,
    },
    {
      url: 'https://register-with-a-gp.nhs.uk/',
      label: 'Register as a new patient',
      kind: 'register',
      reachable: true,
      status: 200,
    },
  ] });

  assert.equal(byId(findings, 'PAI-ONLINE-003').status, 'significant_issue');
  assert.equal(byId(findings, 'PAI-REGISTER-004').status, 'good');
});

test('anti-bot and throttling responses remain manual rather than broken-link findings', () => {
  const findings = audit({ externalChecks: [
    {
      url: 'https://online-provider.co.uk/request',
      label: 'Contact us online',
      kind: 'online',
      state: 'indeterminate',
      reachable: null,
      status: 403,
    },
    {
      url: 'https://111.nhs.uk/',
      label: 'NHS 111 urgent help',
      kind: 'urgent',
      state: 'indeterminate',
      reachable: null,
      status: 429,
    },
  ] });

  assert.equal(byId(findings, 'PAI-ONLINE-003').status, 'manual_review');
  assert.equal(byId(findings, 'PAI-URGENT-006').status, 'manual_review');
  assert.equal(byId(findings, 'PAI-TECH-003').status, 'manual_review');
});

test('scanner-limit page failures are unable to test rather than website issues', () => {
  const findings = audit({ failures: [{
    url: 'https://examplepractice.nhs.uk/appointments',
    code: 'request_timeout',
    message: 'The page took too long to respond.',
  }] });
  const result = byId(findings, 'PAI-TECH-002');
  assert.equal(result.status, 'unable_to_test');
  assert.equal(result.manualVerificationRequired, true);
});

test('missing non-digital access requires review while a broken urgent destination is high impact', () => {
  const digitalOnly = page(`<!doctype html><html lang="en"><head>
    <title>Example Medical Practice</title><meta name="description" content="Online access">
  </head><body><h1>Example Medical Practice</h1>
    <p>Use our online consultation for appointments.</p>
    <p>For urgent help use <a href="https://111.nhs.uk/">NHS 111</a>. Call 999 in an emergency.</p>
  </body></html>`);
  const findings = audit({
    pages: [digitalOnly],
    externalChecks: [{
      url: 'https://111.nhs.uk/',
      label: 'NHS 111 urgent help',
      kind: 'urgent',
      reachable: false,
      status: 503,
    }],
  });

  assert.equal(byId(findings, 'PAI-ROUTES-003').status, 'manual_review');
  assert.equal(byId(findings, 'PAI-INCLUSION-003').status, 'manual_review');
  assert.equal(byId(findings, 'PAI-ROUTES-003').manualVerificationRequired, true);
  assert.equal(byId(findings, 'PAI-URGENT-006').status, 'significant_issue');
});

test('accessibility violations, unable results and inherently manual checks remain distinct', () => {
  const violationPage = page();
  violationPage.accessibility = {
    state: 'tested',
    seriousOrCriticalCount: 2,
    violationNodeCount: 2,
    violations: [{ id: 'image-alt', impact: 'critical', count: 2 }],
  };
  assert.equal(byId(audit({ pages: [violationPage] }), 'PAI-A11Y-001').status, 'needs_attention');

  const unavailablePage = page();
  unavailablePage.accessibility = {
    state: 'unable',
    reason: 'Static audit did not finish.',
    violations: [],
  };
  const unavailable = audit({ pages: [unavailablePage] });
  const unableFinding = byId(unavailable, 'PAI-A11Y-001');
  assert.equal(unableFinding.status, 'unable_to_test');
  assert.equal(unableFinding.manualVerificationRequired, true);

  const manual = byId(unavailable, 'PAI-A11Y-004');
  assert.equal(manual.status, 'manual_review');
  assert.equal(manual.manualVerificationRequired, true);
});
