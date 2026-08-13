import test from 'node:test';
import assert from 'node:assert/strict';

import { PracticeAccessInspectionService } from '../api/_lib/practiceAccess/service.js';

const rootResponse = {
  status: 200,
  finalUrl: 'https://examplepractice.nhs.uk/',
  durationMs: 12,
  bytes: 240,
  redirectChain: [],
  headers: { 'content-type': 'text/html; charset=utf-8' },
  tls: { authorised: true, validTo: '1 Jan 2027' },
  body: '<!doctype html><html lang="en"><head><title>Example Medical Practice</title></head><body><h1>Example Medical Practice</h1><p>NG1 1AA 0115 123 4567</p></body></html>',
};

const verified = {
  state: 'verified',
  label: 'Verified GP practice',
  evidence: ['Exact active ODS domain match.'],
  practice: { name: 'Example Medical Practice', odsCode: 'A12345' },
};

function spy(implementation = () => undefined) {
  const calls = [];
  const fn = async (...args) => {
    calls.push(args);
    return implementation(...args);
  };
  fn.calls = calls;
  return fn;
}

function syncSpy(implementation = () => undefined) {
  const calls = [];
  const fn = (...args) => {
    calls.push(args);
    return implementation(...args);
  };
  fn.calls = calls;
  return fn;
}

test('invalid input is rejected before any external request', async () => {
  const request = spy(() => rootResponse);
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
  });

  await assert.rejects(
    service.inspect({ websiteUrl: 'http://localhost/admin' }),
    (error) => error.code === 'unsafe_url',
  );
  assert.equal(request.calls.length, 0);
});

test('unable validation stops after the homepage and returns the explicit fallback report', async () => {
  const request = spy(() => rootResponse);
  const validate = spy(() => ({
    state: 'unable',
    label: 'Unable to verify',
    reason: 'No active GP practice match was found.',
    evidence: [],
  }));
  const crawl = spy(() => { throw new Error('crawl must not run'); });
  const audit = spy(() => { throw new Error('audit must not run'); });
  const buildReport = spy(() => { throw new Error('full report must not run'); });
  const buildValidationFailure = spy((input) => ({ status: 'validation_failed', ...input }));
  const beforeCrawl = spy(() => { throw new Error('beforeCrawl must not run'); });
  const progress = [];
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate,
    crawl,
    audit,
    buildReport,
    buildValidationFailure,
    now: () => new Date('2026-08-05T10:00:00.000Z'),
  });

  const report = await service.inspect({
    websiteUrl: 'examplepractice.nhs.uk',
    odsCode: 'A12345',
    beforeCrawl,
    progress: (stage) => progress.push(stage),
  });

  assert.equal(report.status, 'validation_failed');
  assert.equal(request.calls.length, 1);
  assert.equal(validate.calls.length, 1);
  assert.equal(validate.calls[0][0].odsCode, 'A12345');
  assert.equal(validate.calls[0][0].page.title, 'Example Medical Practice');
  assert.equal(crawl.calls.length, 0);
  assert.equal(audit.calls.length, 0);
  assert.equal(buildReport.calls.length, 0);
  assert.equal(buildValidationFailure.calls.length, 1);
  assert.equal(beforeCrawl.calls.length, 0);
  assert.deepEqual(progress.map((stage) => [stage.id, stage.completed]), [
    ['homepage', undefined],
    ['homepage', 1],
  ]);
});

test('successful inspection streams real stage work and passes one evidence graph through audit/report', async () => {
  const request = spy((_url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.htmlRequired, true);
    return rootResponse;
  });
  const validate = spy(({ progress }) => {
    progress({ id: 'validate', label: 'Validate practice', message: 'Matched.', completed: 1, total: 1 });
    return verified;
  });
  const crawlResult = {
    rootUrl: rootResponse.finalUrl,
    pages: [{ url: rootResponse.finalUrl }],
    attempted: [rootResponse.finalUrl],
    failures: [],
    externalChecks: [],
  };
  const crawl = spy(({ progress }) => {
    progress({ id: 'crawl', label: 'Inspect public pages', message: 'One page.', completed: 1, total: 1 });
    return crawlResult;
  });
  const findings = [{ id: 'PAI-ROUTES-001', status: 'good' }];
  const audit = syncSpy(() => findings);
  const buildReport = syncSpy((input) => ({ status: 'complete', marker: input }));
  const progress = [];
  const beforeCrawl = spy(() => undefined);
  const controller = new AbortController();
  const inspectedAt = new Date('2026-08-05T10:00:00.000Z');
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate,
    crawl,
    audit,
    buildReport,
    now: () => inspectedAt,
  });

  const report = await service.inspect({
    websiteUrl: 'https://examplepractice.nhs.uk/?utm_source=test',
    signal: controller.signal,
    beforeCrawl,
    progress: (stage) => progress.push(stage),
  });

  assert.equal(report.status, 'complete');
  assert.equal(request.calls[0][0].toString(), 'https://examplepractice.nhs.uk/');
  assert.equal(request.calls[0][1].signal, controller.signal);
  assert.equal(crawl.calls[0][0].rootResponse, rootResponse);
  assert.equal(beforeCrawl.calls.length, 1);
  assert.equal(beforeCrawl.calls[0][0].finalUrl, rootResponse.finalUrl);
  assert.equal(beforeCrawl.calls[0][0].validation, verified);
  assert.equal(crawl.calls[0][0].signal, controller.signal);
  assert.deepEqual(audit.calls[0][0], { crawl: crawlResult, validation: verified, inspectedAt });
  assert.equal(buildReport.calls[0][0].findings, findings);
  assert.equal(buildReport.calls[0][0].crawl, crawlResult);
  assert.equal(buildReport.calls[0][0].inspectedAt, inspectedAt);
  assert.deepEqual(progress.map((stage) => stage.id), [
    'homepage',
    'homepage',
    'validate',
    'crawl',
    'analysis',
    'analysis',
  ]);
  assert.equal(progress.at(-1).completed, 1);
  assert.equal(progress.at(-1).total, 1);
});

test('a cache returned after the homepage redirect stops before validation and crawling', async () => {
  const request = spy(() => ({
    ...rootResponse,
    finalUrl: 'https://canonicalpractice.nhs.uk/',
  }));
  const validate = spy(() => { throw new Error('validation must not run'); });
  const crawl = spy(() => { throw new Error('crawl must not run'); });
  const cached = { reportId: 'canonical-cache', status: 'complete', cached: true };
  const resolvedUrls = [];
  const beforeCrawl = spy(() => { throw new Error('beforeCrawl must not run'); });
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate,
    crawl,
  });

  const report = await service.inspect({
    websiteUrl: 'https://aliaspractice.nhs.uk/',
    onResolvedWebsite: async (url) => {
      resolvedUrls.push(url);
      return { report: cached };
    },
    beforeCrawl,
  });

  assert.equal(report, cached);
  assert.deepEqual(resolvedUrls, ['https://canonicalpractice.nhs.uk/']);
  assert.equal(validate.calls.length, 0);
  assert.equal(crawl.calls.length, 0);
  assert.equal(beforeCrawl.calls.length, 0);
});

test('client cancellation after crawling cannot continue into audit or a completed report', async () => {
  const controller = new AbortController();
  const request = spy(() => rootResponse);
  const validate = spy(() => verified);
  const crawl = spy(() => {
    controller.abort(new DOMException('The client disconnected.', 'AbortError'));
    return { pages: [], attempted: [], failures: [], externalChecks: [] };
  });
  const audit = syncSpy(() => { throw new Error('audit must not run'); });
  const buildReport = syncSpy(() => { throw new Error('report must not run'); });
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate,
    crawl,
    audit,
    buildReport,
  });

  await assert.rejects(
    service.inspect({ websiteUrl: 'examplepractice.nhs.uk', signal: controller.signal }),
    (error) => error?.name === 'AbortError',
  );
  assert.equal(audit.calls.length, 0);
  assert.equal(buildReport.calls.length, 0);
});

test('deadline cancellation can build a partial report from work already completed', async () => {
  const controller = new AbortController();
  const request = spy(() => rootResponse);
  const validate = spy(() => verified);
  const crawlResult = { pages: [{ url: rootResponse.finalUrl }], attempted: [rootResponse.finalUrl], failures: [], externalChecks: [] };
  const crawl = spy(() => {
    controller.abort(Object.assign(new Error('deadline reached'), { code: 'inspection_deadline' }));
    return crawlResult;
  });
  const findings = [{ id: 'PAI-A11Y-001', status: 'unable_to_test' }];
  const audit = syncSpy(() => findings);
  const buildReport = syncSpy((input) => ({ status: 'partial', crawl: input.crawl }));
  const progress = [];
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate,
    crawl,
    audit,
    buildReport,
  });

  const report = await service.inspect({
    websiteUrl: 'examplepractice.nhs.uk',
    signal: controller.signal,
    progress: (stage) => progress.push(stage),
  });

  assert.equal(report.status, 'partial');
  assert.match(crawlResult.stoppedReason, /time limit/i);
  assert.equal(audit.calls.length, 1);
  assert.equal(buildReport.calls[0][0].findings, findings);
  assert.equal(progress.at(-1).id, 'analysis');
  assert.equal(progress.at(-1).completed, undefined);
});

test('homepage HTTP errors stop before validation and expose a stable public error', async () => {
  const request = spy(() => ({ ...rootResponse, status: 503 }));
  const validate = spy(() => verified);
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate,
  });

  await assert.rejects(
    service.inspect({ websiteUrl: 'https://examplepractice.nhs.uk/' }),
    (error) => {
      assert.equal(error.code, 'homepage_unavailable');
      assert.equal(error.status, 422);
      assert.equal(error.retryable, true);
      assert.match(error.publicMessage, /could not be opened/i);
      return true;
    },
  );
  assert.equal(validate.calls.length, 0);
});

test('a homepage challenge can use passive same-origin discovery before validation and crawling', async () => {
  const challenged = {
    ...rootResponse,
    status: 403,
    headers: { 'content-type': 'text/html', 'x-amzn-waf-action': 'challenge' },
    body: '<html><script>AwsWafIntegration.getToken()</script></html>',
  };
  const discoveryHtml = `<!doctype html><html lang="en"><head><title>Example Medical Practice</title></head>
    <body><h1>Example Medical Practice</h1><p>NG1 1AA 0115 123 4567</p>
    <p>Appointments, registration, prescriptions and online consultation information.</p>
    <p>This public practice discovery page contains contact information, patient services, opening details and navigation for patients who need another route to care.</p>
    </body></html>`;
  const discovery = {
    ...rootResponse,
    requestedUrl: 'https://examplepractice.nhs.uk/robots.txt',
    finalUrl: 'https://examplepractice.nhs.uk/robots.txt',
    status: 404,
    bytes: discoveryHtml.length,
    body: discoveryHtml,
  };
  const sitemap = {
    ...rootResponse,
    requestedUrl: 'https://examplepractice.nhs.uk/sitemap.xml',
    finalUrl: 'https://examplepractice.nhs.uk/sitemap.xml',
    headers: { 'content-type': 'application/xml' },
    body: '<urlset/>',
  };
  const request = spy((url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) return discovery;
    if (value.endsWith('/sitemap.xml')) return sitemap;
    return challenged;
  });
  const validate = spy(({ page, websiteUrl }) => {
    assert.equal(page.title, 'Example Medical Practice');
    assert.equal(websiteUrl, rootResponse.finalUrl);
    return verified;
  });
  const crawl = spy((input) => {
    assert.equal(input.rootResponse.finalUrl, discovery.finalUrl);
    assert.equal(input.websiteRootUrl, rootResponse.finalUrl);
    assert.match(input.recoveryLimitation, /automated access challenge/i);
    return { pages: [], attempted: [], failures: [], externalChecks: [] };
  });
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate,
    crawl,
    audit: syncSpy(() => []),
    buildReport: syncSpy(() => ({ status: 'partial' })),
  });

  const report = await service.inspect({ websiteUrl: rootResponse.finalUrl });
  assert.equal(report.status, 'partial');
  assert.equal(validate.calls.length, 1);
  assert.equal(crawl.calls.length, 1);
  assert.equal(request.calls.some(([url]) => String(url).endsWith('/sitemap.xml')), true);
});

test('a self-declaration lets a failed match continue and records the override', async () => {
  const unable = {
    state: 'unable',
    label: 'Unable to verify',
    reason: 'There was not enough public evidence.',
    evidence: ['The practice name partially matches the ODS record.'],
    practice: null,
    canSelfVerify: true,
  };
  const request = spy(() => rootResponse);
  const crawl = spy(() => ({ pages: [], failures: [], attempted: [], limits: {} }));
  const audit = syncSpy(() => []);
  const buildReport = syncSpy((input) => ({ status: 'complete', validation: input.validation }));
  const buildValidationFailure = syncSpy(() => ({ status: 'validation_failed' }));
  const onSelfDeclared = spy();
  const beforeCrawl = spy();
  const stages = [];

  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate: spy(() => unable),
    crawl,
    audit,
    buildReport,
    buildValidationFailure,
  });

  const report = await service.inspect({
    websiteUrl: 'https://examplepractice.nhs.uk/',
    selfDeclaration: { confirmed: true, practiceName: 'Example Medical Practice', odsCode: 'A12345' },
    onSelfDeclared,
    beforeCrawl,
    progress: async (stage) => stages.push(stage),
  });

  assert.equal(buildValidationFailure.calls.length, 0);
  assert.equal(crawl.calls.length, 1);
  assert.equal(beforeCrawl.calls.length, 1);
  assert.equal(report.status, 'complete');
  assert.equal(report.validation.state, 'self_declared');
  assert.equal(report.validation.selfDeclared, true);
  assert.equal(report.validation.automatedState, 'unable');
  assert.equal(report.validation.practice.name, 'Example Medical Practice');
  assert.equal(report.validation.practice.odsCode, 'A12345');

  const [declaredCall] = onSelfDeclared.calls;
  assert.equal(declaredCall[0].declaration.practiceName, 'Example Medical Practice');
  assert.equal(declaredCall[0].automatedValidation.state, 'unable');
  assert.equal(declaredCall[0].finalUrl, 'https://examplepractice.nhs.uk/');
  assert.equal(stages.some((stage) => /your own confirmation/i.test(stage.message || '')), true);
});

test('a refused self-verification stops the inspection before the crawl', async () => {
  const request = spy(() => rootResponse);
  const crawl = spy(() => ({ pages: [], failures: [], attempted: [], limits: {} }));
  const service = new PracticeAccessInspectionService({
    httpClient: { request, budget: { remaining: 20 }, limits: {} },
    odsClient: {},
    validate: spy(() => ({ state: 'unable', reason: 'no', evidence: [], practice: null })),
    crawl,
  });

  await assert.rejects(
    service.inspect({
      websiteUrl: 'https://examplepractice.nhs.uk/',
      selfDeclaration: { confirmed: true, practiceName: 'Example Medical Practice' },
      onSelfDeclared: async () => { throw Object.assign(new Error('refused'), { code: 'self_verification_rate_limited' }); },
    }),
    (error) => error.code === 'self_verification_rate_limited',
  );
  assert.equal(crawl.calls.length, 0);
});
