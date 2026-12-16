import { EventEmitter } from 'node:events';
import { Buffer } from 'node:buffer';
import { setImmediate } from 'node:timers';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cachedReportMatchesUrl,
  createPracticeAccessHandler,
  parseRequestBody,
  parseSelfVerification,
  writeNdjson,
} from '../api/practice-access-inspect.js';

class FakeResponse extends EventEmitter {
  constructor() {
    super();
    this.statusCode = 200;
    this.headers = {};
    this.chunks = [];
    this.destroyed = false;
    this.writableEnded = false;
    this.headersSent = false;
  }

  setHeader(name, value) {
    this.headers[String(name).toLowerCase()] = String(value);
  }

  flushHeaders() {
    this.headersSent = true;
  }

  write(chunk) {
    this.headersSent = true;
    this.chunks.push(String(chunk));
    return true;
  }

  end(chunk) {
    if (chunk !== undefined) this.write(chunk);
    this.writableEnded = true;
  }

  destroy() {
    this.destroyed = true;
  }

  text() {
    return this.chunks.join('');
  }

  events() {
    return this.text().trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  }
}

function request({ method = 'POST', body = { url: 'examplepractice.nhs.uk' }, headers = {} } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.body = body;
  req.headers = { 'content-type': 'application/json', 'user-agent': 'test-agent', ...headers };
  req.socket = { remoteAddress: '198.51.100.25' };
  return req;
}

function fakeStore({ cached = null, rateResults = [], lock = { acquired: true, owner: 'owner-1' } } = {}) {
  const calls = {
    rates: [],
    cacheReads: [],
    cacheWrites: [],
    locks: [],
    releases: [],
    saves: [],
    selfVerifications: [],
  };
  return {
    calls,
    durable: true,
    async consumeRateLimit(input) {
      calls.rates.push(input);
      return rateResults.shift() || { allowed: true, retryAfterMs: 0 };
    },
    async getCachedReport(key) {
      calls.cacheReads.push(key);
      return cached;
    },
    async setCachedReport(key, report, ttlMs) {
      calls.cacheWrites.push({ key, report, ttlMs });
    },
    async acquireLock(key, owner, ttlMs) {
      calls.locks.push({ key, owner, ttlMs });
      return lock;
    },
    async releaseLock(key, owner) {
      calls.releases.push({ key, owner });
    },
    async saveInspection(id, report) {
      calls.saves.push({ id, report });
    },
    async saveSelfVerification(id, record, options) {
      calls.selfVerifications.push({ id, record, options });
    },
  };
}

function handlerFor({ store, inspect, logger, lockReleaseTimeoutMs } = {}) {
  const createServiceCalls = [];
  const handler = createPracticeAccessHandler({
    createStore: () => store,
    createService: (options) => {
      createServiceCalls.push(options);
      return { inspect };
    },
    logger: logger || { info() {}, error() {} },
    now: (() => {
      let value = 1_000;
      return () => { value += 10; return value; };
    })(),
    newOwner: () => 'owner-1',
    ...(lockReleaseTimeoutMs ? { lockReleaseTimeoutMs } : {}),
  });
  handler.createServiceCalls = createServiceCalls;
  return handler;
}

test('request parser accepts object/string/buffer JSON and rejects malformed or oversized bodies', () => {
  const expected = { url: 'examplepractice.nhs.uk', odsCode: 'A12345' };
  assert.deepEqual(parseRequestBody({ body: expected }), expected);
  assert.deepEqual(parseRequestBody({ body: JSON.stringify(expected) }), expected);
  assert.deepEqual(parseRequestBody({ body: Buffer.from(JSON.stringify(expected)) }), expected);
  assert.throws(() => parseRequestBody({ body: '{' }), (error) => error.code === 'invalid_json');
  assert.throws(() => parseRequestBody({ body: [] }), (error) => error.code === 'invalid_request');
  assert.throws(
    () => parseRequestBody({ body: JSON.stringify({ url: 'x'.repeat(13_000) }) }),
    (error) => error.code === 'request_too_large' && error.status === 413,
  );
  assert.throws(
    () => parseRequestBody({ body: { url: 'x'.repeat(13_000) } }),
    (error) => error.code === 'request_too_large' && error.status === 413,
  );
});

test('host cache matching accepts safe same-site paths but rejects unrelated paths and hosts', () => {
  assert.equal(cachedReportMatchesUrl(
    { normalizedUrl: 'https://www.examplepractice.nhs.uk/' },
    new URL('https://examplepractice.nhs.uk/appointments'),
  ), true);
  assert.equal(cachedReportMatchesUrl(
    { normalizedUrl: 'https://examplepractice.nhs.uk/practice-a' },
    new URL('https://examplepractice.nhs.uk/practice-a/contact'),
  ), true);
  assert.equal(cachedReportMatchesUrl(
    { normalizedUrl: 'https://examplepractice.nhs.uk/practice-a' },
    new URL('https://examplepractice.nhs.uk/practice-b'),
  ), false);
  assert.equal(cachedReportMatchesUrl(
    { normalizedUrl: 'https://otherpractice.nhs.uk/' },
    new URL('https://examplepractice.nhs.uk/'),
  ), false);
});

test('non-POST and invalid ODS requests return JSON errors without creating a service', async () => {
  const store = fakeStore();
  const handler = handlerFor({ store, inspect: async () => ({}) });

  const getResponse = new FakeResponse();
  await handler(request({ method: 'GET' }), getResponse);
  assert.equal(getResponse.statusCode, 405);
  assert.equal(getResponse.headers.allow, 'POST');
  assert.deepEqual(JSON.parse(getResponse.text()), {
    error: 'Method not allowed.',
    code: 'method_not_allowed',
    retryable: false,
  });

  const invalidOdsResponse = new FakeResponse();
  await handler(request({ body: { url: 'examplepractice.nhs.uk', odsCode: '**' } }), invalidOdsResponse);
  assert.equal(invalidOdsResponse.statusCode, 400);
  assert.equal(JSON.parse(invalidOdsResponse.text()).code, 'invalid_ods_code');
  assert.equal(handler.createServiceCalls.length, 0);
  assert.equal(store.calls.cacheReads.length, 0);
});

test('non-JSON and explicit cross-site requests are rejected before storage', async () => {
  const store = fakeStore();
  const handler = handlerFor({ store, inspect: async () => ({}) });

  const mediaResponse = new FakeResponse();
  await handler(request({ headers: { 'content-type': 'text/plain' } }), mediaResponse);
  assert.equal(mediaResponse.statusCode, 415);
  assert.equal(JSON.parse(mediaResponse.text()).code, 'unsupported_media_type');

  const crossSiteResponse = new FakeResponse();
  await handler(request({ headers: { 'sec-fetch-site': 'cross-site' } }), crossSiteResponse);
  assert.equal(crossSiteResponse.statusCode, 403);
  assert.equal(JSON.parse(crossSiteResponse.text()).code, 'cross_site_request');

  assert.equal(handler.createServiceCalls.length, 0);
  assert.equal(store.calls.rates.length, 0);
  assert.equal(store.calls.cacheReads.length, 0);
});

test('single-label and sensitive submitted paths are rejected before storage or streaming', async () => {
  const store = fakeStore();
  const handler = handlerFor({ store, inspect: async () => ({}) });
  const cases = [
    [{ url: 'practice' }, 'invalid_url'],
    [{ url: 'https://examplepractice.nhs.uk/login' }, 'sensitive_url'],
    [{ url: 'https://examplepractice.nhs.uk/?session=secret' }, 'sensitive_url'],
    [{ url: 'https://examplepractice.nhs.uk/report.pdf' }, 'unsupported_page_path'],
  ];

  for (const [body, expectedCode] of cases) {
    const res = new FakeResponse();
    await handler(request({ body }), res);
    assert.equal(res.statusCode, 400);
    assert.equal(JSON.parse(res.text()).code, expectedCode);
  }
  assert.equal(handler.createServiceCalls.length, 0);
  assert.equal(store.calls.rates.length, 0);
  assert.equal(store.calls.cacheReads.length, 0);
});

test('a cache hit streams progress and a frontend-compatible cached report without crawling', async () => {
  const cachedReport = {
    reportId: 'cached-report',
    status: 'complete',
    normalizedUrl: 'https://examplepractice.nhs.uk/',
    pages: { succeeded: 4 },
  };
  const store = fakeStore({ cached: cachedReport });
  let inspectCalls = 0;
  const loggerEntries = [];
  const handler = handlerFor({
    store,
    inspect: async () => { inspectCalls += 1; return {}; },
    logger: { info: (entry) => loggerEntries.push(JSON.parse(entry)), error() {} },
  });
  const res = new FakeResponse();

  await handler(request(), res);

  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /application\/x-ndjson/);
  const events = res.events();
  assert.deepEqual(events.map((event) => event.type), ['progress', 'result']);
  assert.equal(events[0].stage.id, 'cache');
  assert.equal(events[1].report.reportId, 'cached-report');
  assert.equal(events[1].report.cached, true);
  assert.equal(inspectCalls, 0);
  assert.equal(handler.createServiceCalls.length, 0);
  assert.equal(store.calls.locks.length, 0);
  assert.equal(store.calls.rates.length, 2);
  assert.equal(loggerEntries[0].event, 'practice_access_cache_hit');
  assert.equal(JSON.stringify(loggerEntries).includes('examplepractice.nhs.uk'), false);
});

test('a redirected canonical host can reuse its own cached report without a second crawl', async () => {
  const cachedReport = {
    reportId: 'canonical-cache',
    status: 'complete',
    normalizedUrl: 'https://canonicalpractice.nhs.uk/',
  };
  const store = fakeStore({ cached: cachedReport });
  const handler = handlerFor({
    store,
    inspect: async (input) => {
      const resolved = await input.onResolvedWebsite('https://canonicalpractice.nhs.uk/');
      assert.ok(resolved?.report);
      return resolved.report;
    },
  });
  const res = new FakeResponse();

  await handler(request({ body: { url: 'aliaspractice.nhs.uk' } }), res);

  assert.equal(res.events().at(-1).report.reportId, 'canonical-cache');
  assert.equal(res.events().at(-1).report.cached, true);
  assert.equal(store.calls.cacheReads.length, 2);
  assert.equal(store.calls.cacheWrites.length, 0);
  assert.equal(store.calls.saves.length, 0);
  assert.equal(store.calls.locks.length, 0);
  assert.equal(store.calls.releases.length, 0);
});

test('rate limiting and active locks stop before service creation with retry guidance', async () => {
  const limitedStore = fakeStore({
    rateResults: [{ allowed: false, retryAfterMs: 2_500 }],
  });
  const limitedHandler = handlerFor({ limitedStore, store: limitedStore, inspect: async () => ({}) });
  const limitedResponse = new FakeResponse();
  await limitedHandler(request(), limitedResponse);
  assert.equal(limitedResponse.statusCode, 429);
  assert.equal(limitedResponse.headers['retry-after'], '3');
  assert.equal(JSON.parse(limitedResponse.text()).code, 'rate_limited');

  const lockedStore = fakeStore({
    lock: { acquired: false, retryAfterMs: 61_000 },
  });
  const lockedHandler = handlerFor({
    store: lockedStore,
    inspect: async (input) => {
      await input.beforeCrawl({ finalUrl: 'https://examplepractice.nhs.uk/' });
      return { reportId: 'must-not-complete', status: 'complete' };
    },
  });
  const lockedResponse = new FakeResponse();
  await lockedHandler(request(), lockedResponse);
  assert.equal(lockedResponse.statusCode, 200);
  assert.equal(lockedResponse.events().at(-1).code, 'inspection_in_progress');
  assert.equal(lockedResponse.events().at(-1).status, 409);
  assert.equal(lockedResponse.events().at(-1).retryable, true);
  assert.equal(lockedHandler.createServiceCalls.length, 1);
  assert.equal(lockedStore.calls.rates.length, 2, 'a concurrent lock must not consume domain crawl quota');

  const domainLimitedStore = fakeStore({
    rateResults: [
      { allowed: true, retryAfterMs: 0 },
      { allowed: true, retryAfterMs: 0 },
      { allowed: false, retryAfterMs: 30_000 },
    ],
  });
  const domainLimitedHandler = handlerFor({
    store: domainLimitedStore,
    inspect: async (input) => {
      await input.beforeCrawl({ finalUrl: 'https://examplepractice.nhs.uk/' });
      return { reportId: 'must-not-complete', status: 'complete' };
    },
  });
  const domainLimitedResponse = new FakeResponse();
  await domainLimitedHandler(request(), domainLimitedResponse);
  assert.equal(domainLimitedResponse.events().at(-1).code, 'domain_rate_limited');
  assert.equal(domainLimitedResponse.events().at(-1).status, 429);
  assert.equal(domainLimitedStore.calls.locks.length, 1);
  assert.equal(domainLimitedStore.calls.releases.length, 1);
});

test('fresh inspection streams ordered progress/result, caches, persists and releases its lock', async () => {
  const store = fakeStore();
  const report = {
    reportId: 'report-123',
    status: 'complete',
    pages: { succeeded: 3 },
  };
  let received;
  const handler = handlerFor({
    store,
    inspect: async (input) => {
      received = input;
      await input.progress({ id: 'validate', label: 'Validate practice', completed: 1, total: 1 });
      await input.beforeCrawl({ finalUrl: 'https://examplepractice.nhs.uk/' });
      await input.progress({ id: 'crawl', label: 'Inspect public pages', completed: 3, total: 4 });
      return report;
    },
  });
  const res = new FakeResponse();

  await handler(request({ body: { url: 'examplepractice.nhs.uk', odsCode: 'a12345' } }), res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.events().map((event) => [event.type, event.stage?.id]), [
    ['progress', 'validate'],
    ['progress', 'crawl'],
    ['progress', 'report'],
    ['result', undefined],
  ]);
  assert.equal(received.websiteUrl, 'https://examplepractice.nhs.uk/');
  assert.equal(received.odsCode, 'A12345');
  assert.ok(received.signal instanceof AbortSignal);
  assert.equal(handler.createServiceCalls[0].store, store);
  assert.equal(store.calls.cacheWrites.length, 1);
  assert.equal(store.calls.cacheWrites[0].report, report);
  assert.equal(store.calls.cacheWrites[0].ttlMs, 6 * 60 * 60_000);
  assert.deepEqual(store.calls.saves, [{ id: 'report-123', report }]);
  assert.equal(store.calls.rates.length, 3);
  assert.equal(store.calls.releases.length, 1);
  assert.equal(store.calls.releases[0].owner, 'owner-1');
});

test('a fresh check ignores the recent result, still counts towards the website limit and refreshes the cache', async () => {
  const store = fakeStore({ cached: { reportId: 'last-week', status: 'complete', normalizedUrl: 'https://examplepractice.nhs.uk/' } });
  const handler = handlerFor({
    store,
    inspect: async (input) => {
      assert.equal(await input.onResolvedWebsite('https://examplepractice.nhs.uk/'), null);
      await input.beforeCrawl({ finalUrl: 'https://examplepractice.nhs.uk/' });
      return { reportId: 'today', status: 'complete' };
    },
  });
  const res = new FakeResponse();
  await handler(request({ body: { url: 'examplepractice.nhs.uk', fresh: true } }), res);

  assert.equal(res.events().at(-1).report.reportId, 'today');
  assert.equal(store.calls.cacheReads.length, 0);
  assert.equal(store.calls.rates.length, 3);
  assert.equal(store.calls.cacheWrites[0].report.reportId, 'today');

  const loose = new FakeResponse();
  await handler(request({ body: { url: 'examplepractice.nhs.uk', fresh: 'true' } }), loose);
  assert.equal(loose.events().at(-1).report.reportId, 'last-week', 'only a real true asks for a fresh check');
});

test('validation-failed results are streamed but not cached or persisted', async () => {
  const store = fakeStore();
  const handler = handlerFor({
    store,
    inspect: async () => ({ reportId: 'validation-1', status: 'validation_failed' }),
  });
  const res = new FakeResponse();

  await handler(request(), res);

  assert.equal(res.events().at(-1).report.status, 'validation_failed');
  assert.equal(store.calls.cacheWrites.length, 0);
  assert.equal(store.calls.saves.length, 0);
  assert.equal(store.calls.locks.length, 0);
  assert.equal(store.calls.releases.length, 0);
  assert.equal(store.calls.rates.length, 2, 'validation failures must not consume domain crawl quota');
});

test('partial reports are returned but never reused as a completed cache result', async () => {
  const store = fakeStore();
  const handler = handlerFor({
    store,
    inspect: async (input) => {
      await input.beforeCrawl({ finalUrl: 'https://examplepractice.nhs.uk/' });
      return { reportId: 'partial-1', status: 'partial', pages: { succeeded: 2 } };
    },
  });
  const res = new FakeResponse();

  await handler(request(), res);

  assert.equal(res.events().at(-1).type, 'result');
  assert.equal(res.events().at(-1).report.status, 'partial');
  assert.equal(store.calls.cacheWrites.length, 0);
  assert.equal(store.calls.saves.length, 0);
  assert.equal(store.calls.releases.length, 1);
});

test('client cancellation cannot be reported or cached as a completed inspection', async () => {
  const store = fakeStore();
  const handler = handlerFor({
    store,
    inspect: async ({ beforeCrawl, progress }) => {
      await beforeCrawl({ finalUrl: 'https://examplepractice.nhs.uk/' });
      await progress({ id: 'crawl', label: 'Inspect public pages', completed: 1, total: 5 });
      throw new DOMException('The client disconnected.', 'AbortError');
    },
  });
  const res = new FakeResponse();

  await handler(request(), res);

  const events = res.events();
  assert.deepEqual(events.map((event) => event.type), ['progress', 'error']);
  assert.equal(events.at(-1).code, 'inspection_cancelled');
  assert.equal(events.some((event) => event.type === 'result'), false);
  assert.equal(store.calls.cacheWrites.length, 0);
  assert.equal(store.calls.saves.length, 0);
  assert.equal(store.calls.releases.length, 1);
});

test('a lock acquired after cancellation is released and request listeners are cleaned up', async () => {
  let resolveAcquisition;
  const acquisition = new Promise((resolve) => { resolveAcquisition = resolve; });
  const store = fakeStore();
  store.acquireLock = async (key, owner, ttlMs) => {
    store.calls.locks.push({ key, owner, ttlMs });
    return acquisition;
  };
  const handler = handlerFor({
    store,
    inspect: async ({ beforeCrawl }) => {
      await beforeCrawl({ finalUrl: 'https://examplepractice.nhs.uk/' });
      return { reportId: 'must-not-complete', status: 'complete' };
    },
    lockReleaseTimeoutMs: 100,
  });
  const req = request();
  const res = new FakeResponse();
  const pending = handler(req, res);
  while (store.calls.locks.length === 0) await new Promise((resolve) => setImmediate(resolve));

  req.emit('aborted');
  resolveAcquisition({ acquired: true, owner: 'owner-1' });
  await pending;
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(res.events().at(-1).code, 'inspection_cancelled');
  assert.equal(store.calls.releases.length, 1);
  assert.equal(req.listenerCount('aborted'), 0);
  assert.equal(req.listenerCount('error'), 0);
  assert.equal(res.listenerCount('close'), 0);
  assert.equal(res.listenerCount('error'), 0);
});

test('post-stream failures expose only stable public errors and still release the lock', async () => {
  const store = fakeStore();
  const logged = [];
  const handler = handlerFor({
    store,
    inspect: async ({ progress }) => {
      await progress({ id: 'validate', label: 'Validate practice' });
      throw new Error('SECRET internal hostname and stack detail');
    },
    logger: { info() {}, error: (entry) => logged.push(JSON.parse(entry)) },
  });
  const res = new FakeResponse();

  await handler(request(), res);

  const events = res.events();
  assert.deepEqual(events.map((event) => event.type), ['progress', 'error']);
  assert.equal(events[1].code, 'inspection_failed');
  assert.equal(events[1].retryable, true);
  assert.equal(events[1].status, 500);
  assert.equal(res.text().includes('SECRET'), false);
  assert.equal(JSON.stringify(logged).includes('SECRET'), false);
  assert.equal(store.calls.releases.length, 0);
});

test('NDJSON backpressure is released by the inspection signal and cleans up listeners', async () => {
  const res = new FakeResponse();
  res.write = (chunk) => {
    res.chunks.push(String(chunk));
    return false;
  };
  const controller = new AbortController();
  const deadline = Object.assign(new Error('inspection deadline reached'), { code: 'inspection_deadline' });
  const pending = writeNdjson(res, { type: 'progress', stage: { id: 'crawl' } }, {
    signal: controller.signal,
    timeoutMs: 10_000,
  });
  controller.abort(deadline);

  await assert.rejects(pending, (error) => error === deadline);
  assert.equal(res.listenerCount('drain'), 0);
  assert.equal(res.listenerCount('close'), 0);
  assert.equal(res.listenerCount('error'), 0);
});

test('NDJSON backpressure has a bounded timeout even without drain, close or abort', async () => {
  const res = new FakeResponse();
  res.write = () => false;

  await assert.rejects(
    writeNdjson(res, { type: 'progress', stage: { id: 'crawl' } }, { timeoutMs: 5 }),
    (error) => error?.code === 'stream_backpressure_timeout' && error.retryable === true,
  );
  assert.equal(res.listenerCount('drain'), 0);
  assert.equal(res.listenerCount('close'), 0);
  assert.equal(res.listenerCount('error'), 0);
});

test('self-verification input must be confirmed and name a practice', () => {
  assert.equal(parseSelfVerification(undefined), null);
  assert.equal(parseSelfVerification(''), null);
  assert.throws(
    () => parseSelfVerification({ practiceName: 'Example Medical Practice' }),
    (error) => error.code === 'self_verification_not_confirmed' && error.status === 400,
  );
  assert.throws(
    () => parseSelfVerification({ confirmed: true, practiceName: 'x' }),
    (error) => error.code === 'invalid_self_verification_practice' && error.status === 400,
  );
  assert.throws(
    () => parseSelfVerification({ confirmed: true, practiceName: 'Example Medical Practice', odsCode: '@@' }),
    (error) => error.code === 'invalid_ods_code',
  );
  assert.throws(
    () => parseSelfVerification(['confirmed']),
    (error) => error.code === 'invalid_self_verification',
  );
  assert.deepEqual(
    parseSelfVerification({
      confirmed: true,
      practiceName: '  Example   Medical Practice ',
      odsCode: 'a12345',
      role: 'Practice manager',
    }),
    {
      confirmed: true,
      practiceName: 'Example Medical Practice',
      odsCode: 'A12345',
      role: 'Practice manager',
    },
  );
  assert.equal(parseSelfVerification({ confirmed: true, practiceName: 'y'.repeat(400) }).practiceName.length, 160);
});

test('a self-verified inspection is recorded with its address and never cached publicly', async () => {
  const store = fakeStore();
  const selfDeclaredReport = {
    status: 'complete',
    inspectionId: 'inspection-1',
    overallScore: 61,
    validation: { state: 'self_declared', selfDeclared: true, label: 'Self-verified by user' },
  };
  const handler = handlerFor({
    store,
    inspect: async ({ selfDeclaration, onSelfDeclared }) => {
      assert.equal(selfDeclaration.practiceName, 'Example Medical Practice');
      await onSelfDeclared({
        declaration: selfDeclaration,
        automatedValidation: { state: 'unable', reason: 'Not enough public evidence.' },
        finalUrl: 'https://www.examplepractice.nhs.uk/',
      });
      return selfDeclaredReport;
    },
  });

  const res = new FakeResponse();
  await handler(request({
    body: {
      url: 'examplepractice.nhs.uk',
      selfVerification: { confirmed: true, practiceName: 'Example Medical Practice' },
    },
  }), res);

  const events = res.events();
  assert.equal(events.at(-1).type, 'result');
  assert.equal(events.at(-1).report.validation.selfDeclared, true);

  const [created, completed] = store.calls.selfVerifications;
  assert.equal(created.options.initial, true);
  assert.equal(created.record.ipAddress, '198.51.100.25');
  assert.equal(created.record.userAgent, 'test-agent');
  assert.equal(created.record.declaredPracticeName, 'Example Medical Practice');
  assert.equal(created.record.domain, 'examplepractice.nhs.uk');
  assert.equal(created.record.automatedState, 'unable');
  assert.equal(created.record.automatedReason, 'Not enough public evidence.');
  assert.equal(created.record.outcome, 'started');
  assert.equal(completed.record.outcome, 'complete');
  assert.equal(completed.record.inspectionId, 'inspection-1');
  assert.equal(completed.record.overallScore, 61);

  // One person's declaration must not become every later visitor's report.
  assert.deepEqual(store.calls.cacheWrites, []);
  assert.equal(store.calls.saves.length, 1);
});

test('self-verification has its own address allowance beyond the inspection limits', async () => {
  const store = fakeStore({
    rateResults: [
      { allowed: true, retryAfterMs: 0 },
      { allowed: true, retryAfterMs: 0 },
      { allowed: false, retryAfterMs: 60_000 },
    ],
  });
  const handler = handlerFor({
    store,
    inspect: async ({ selfDeclaration, onSelfDeclared }) => {
      await onSelfDeclared({
        declaration: selfDeclaration,
        automatedValidation: { state: 'unable', reason: 'Not enough public evidence.' },
        finalUrl: 'https://www.examplepractice.nhs.uk/',
      });
      throw new Error('the declaration should have been refused');
    },
  });

  const res = new FakeResponse();
  await handler(request({
    body: {
      url: 'examplepractice.nhs.uk',
      selfVerification: { confirmed: true, practiceName: 'Example Medical Practice' },
    },
  }), res);

  const error = res.events().at(-1);
  assert.equal(error.type, 'error');
  assert.equal(error.code, 'self_verification_rate_limited');
  assert.equal(error.status, 429);
  assert.deepEqual(store.calls.selfVerifications, []);
});

test('an unconfirmed self-verification is refused before any inspection starts', async () => {
  const store = fakeStore();
  let inspected = false;
  const handler = handlerFor({ store, inspect: async () => { inspected = true; return {}; } });
  const res = new FakeResponse();

  await handler(request({
    body: {
      url: 'examplepractice.nhs.uk',
      selfVerification: { confirmed: false, practiceName: 'Example Medical Practice' },
    },
  }), res);

  assert.equal(res.statusCode, 400);
  assert.equal(JSON.parse(res.text()).code, 'self_verification_not_confirmed');
  assert.equal(inspected, false);
});
