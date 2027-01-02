import { EventEmitter } from 'node:events';
import { Buffer } from 'node:buffer';
import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { registeredBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';
import { setDatabase } from '../api/_lib/db/client.js';
import { claimWebsite, inspectionKey, keepRecentReport, readRecentReport } from '../api/_lib/practiceAccess/store.js';
import { setSharedCache } from '../api/_lib/sharedCache.js';
import inspectEndpoint, {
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

  status(code) {
    this.statusCode = code;
    return this;
  }

  json(body) {
    this.end(JSON.stringify(body));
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
  req.headers = {
    'content-type': 'application/json', 'user-agent': 'test-agent', 'sec-fetch-site': 'same-origin', cookie: signedIn, ...headers,
  };
  req.socket = { remoteAddress: '198.51.100.25' };
  return req;
}

let db;
let signedIn;
const cookieOf = ({ cookies }) => [...cookies].map((pair) => pair.join('=')).join('; ');
before(async () => {
  db = await createTestDatabase();
  signedIn = cookieOf(await registeredBrowser(db, 'test.person@nhs.net'));
});
beforeEach(async () => {
  setDatabase(db);
  setSharedCache(db.cache);
  db.cache.values.clear();
  await db.exec('TRUNCATE app.rate_limits, app.inspector_locks, app.inspector_reports, app.inspector_self_verifications');
});

const HOST = 'examplepractice.nhs.uk';
const KEY = inspectionKey(HOST, '');
const rows = async (sql) => (await db.query(sql)).rows;
const locks = () => rows('SELECT key, owner FROM app.inspector_locks');
const savedReports = async () => (await rows('SELECT id FROM app.inspector_reports ORDER BY id')).map(({ id }) => id);
const selfVerifications = () => rows('SELECT * FROM app.inspector_self_verifications');
/** What has been counted so far, such as { visitor: 1, browser: 1, website: 1 }. */
const counted = async () => Object.fromEntries(
  (await rows("SELECT split_part(key, ':', 2) AS name, count FROM app.rate_limits ORDER BY name")).map(({ name, count }) => [name, count]),
);
const useUp = (limit) => db.query('UPDATE app.rate_limits SET count = 1000 WHERE key LIKE $1', [`inspect:${limit}:%`]);

/** The same database, except that statements matching `pattern` fail. */
const failing = (pattern) => ({
  ...db,
  query: async (sql, ...rest) => {
    if (pattern.test(sql)) throw new Error('fetch failed');
    return db.query(sql, ...rest);
  },
});

const complete = (id, extra = {}) => ({
  reportId: id,
  status: 'complete',
  inspectedAt: '2026-12-10T09:30:00.000Z',
  normalizedUrl: `https://${HOST}/`,
  pages: { succeeded: 3 },
  ...extra,
});

function handlerFor({ inspect, lockReleaseTimeoutMs } = {}) {
  const services = [];
  const logged = [];
  const keep = (entry) => logged.push(JSON.parse(entry));
  const handler = createPracticeAccessHandler({
    createService: (options) => { services.push(options); return { inspect }; },
    logger: { info: keep, warn: keep, error: keep },
    now: (() => {
      let value = 1_000;
      return () => { value += 10; return value; };
    })(),
    ...(lockReleaseTimeoutMs ? { lockReleaseTimeoutMs } : {}),
  });
  return Object.assign(handler, { services, logged });
}

async function send(handler, options) {
  const res = new FakeResponse();
  await handler(request(options), res);
  return res;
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
  const handler = handlerFor({ inspect: async () => ({}) });

  const get = await send(handler, { method: 'GET' });
  assert.equal(get.statusCode, 405);
  assert.equal(get.headers.allow, 'POST');
  assert.deepEqual(JSON.parse(get.text()), {
    error: 'Method not allowed.',
    code: 'method_not_allowed',
    retryable: false,
  });

  const invalidOds = await send(handler, { body: { url: HOST, odsCode: '**' } });
  assert.equal(invalidOds.statusCode, 400);
  assert.equal(JSON.parse(invalidOds.text()).code, 'invalid_ods_code');
  assert.equal(handler.services.length, 0);
  assert.deepEqual(await counted(), {});
});

test('only people who have registered can inspect a website, and only from CAIP', async () => {
  const handler = handlerFor({ inspect: async () => ({}) });

  const media = await send(handler, { headers: { 'content-type': 'text/plain' } });
  assert.equal(media.statusCode, 415);
  assert.equal(JSON.parse(media.text()).code, 'unsupported_media_type');

  const unregistered = cookieOf(await signedInBrowser(db, 'not.registered@nhs.net'));
  for (const [headers, status, code] of [
    [{ cookie: '' }, 401, 'signed-out'],
    [{ cookie: unregistered }, 403, 'not-registered'],
    [{ 'sec-fetch-site': 'cross-site' }, 403, undefined],
  ]) {
    const refused = await send(handler, { headers });
    assert.deepEqual([refused.statusCode, JSON.parse(refused.text()).code], [status, code]);
  }

  assert.equal(handler.services.length, 0);
  assert.deepEqual(await counted(), {});
});

test('single-label and sensitive submitted paths are rejected before storage or streaming', async () => {
  const handler = handlerFor({ inspect: async () => ({}) });
  const cases = [
    [{ url: 'practice' }, 'invalid_url'],
    [{ url: 'https://examplepractice.nhs.uk/login' }, 'sensitive_url'],
    [{ url: 'https://examplepractice.nhs.uk/?session=secret' }, 'sensitive_url'],
    [{ url: 'https://examplepractice.nhs.uk/report.pdf' }, 'unsupported_page_path'],
  ];

  for (const [body, expectedCode] of cases) {
    const res = await send(handler, { body });
    assert.equal(res.statusCode, 400);
    assert.equal(JSON.parse(res.text()).code, expectedCode);
  }
  assert.equal(handler.services.length, 0);
  assert.deepEqual(await counted(), {});
});

test('a cache hit streams progress and a frontend-compatible cached report without crawling', async () => {
  await keepRecentReport(KEY, complete('cached-report', { pages: { succeeded: 4 } }));
  const handler = handlerFor({ inspect: async () => assert.fail('it must not inspect the website again') });
  const res = await send(handler);

  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /application\/x-ndjson/);
  const events = res.events();
  assert.deepEqual(events.map((event) => event.type), ['progress', 'result']);
  assert.equal(events[0].stage.id, 'cache');
  assert.equal(events[1].report.reportId, 'cached-report');
  assert.equal(events[1].report.cached, true);
  assert.equal(handler.services.length, 0);
  assert.deepEqual(await locks(), []);
  assert.deepEqual(await counted(), { browser: 1, visitor: 1 });
  assert.equal(handler.logged[0].event, 'practice_access_cache_hit');
  assert.equal(JSON.stringify(handler.logged).includes(HOST), false);
});

test('a recent report about another part of the same site is not shown', async () => {
  await keepRecentReport(KEY, complete('practice-a', { normalizedUrl: `https://${HOST}/practice-a` }));
  const handler = handlerFor({ inspect: async () => complete('practice-b') });
  const res = await send(handler, { body: { url: `https://${HOST}/practice-b` } });
  assert.equal(res.events().at(-1).report.reportId, 'practice-b');
});

test('a redirected canonical host can reuse its own cached report without a second crawl', async () => {
  await keepRecentReport(
    inspectionKey('canonicalpractice.nhs.uk', ''),
    complete('canonical-cache', { normalizedUrl: 'https://canonicalpractice.nhs.uk/' }),
  );
  const handler = handlerFor({
    inspect: async (input) => {
      const resolved = await input.onResolvedWebsite('https://canonicalpractice.nhs.uk/');
      assert.ok(resolved?.report);
      return resolved.report;
    },
  });
  const res = await send(handler, { body: { url: 'aliaspractice.nhs.uk' } });

  assert.equal(res.events().at(-1).report.reportId, 'canonical-cache');
  assert.equal(res.events().at(-1).report.cached, true);
  assert.equal(db.cache.values.size, 1);
  assert.deepEqual(await savedReports(), []);
  assert.deepEqual(await counted(), { browser: 1, visitor: 1 });
});

test('a redirected website is locked, limited and remembered under the address it ended at', async () => {
  let held;
  const handler = handlerFor({
    inspect: async (input) => {
      assert.equal(await input.onResolvedWebsite('https://www.canonicalpractice.nhs.uk/'), null);
      await input.beforeCrawl({ finalUrl: 'https://www.canonicalpractice.nhs.uk/' });
      held = await locks();
      return complete('canonical', { normalizedUrl: 'https://www.canonicalpractice.nhs.uk/' });
    },
  });
  await send(handler, { body: { url: 'aliaspractice.nhs.uk' } });
  const key = inspectionKey('canonicalpractice.nhs.uk', '');
  assert.deepEqual(held.map((lock) => lock.key), [key]);
  assert.equal((await rows("SELECT key FROM app.rate_limits WHERE key = 'inspect:website:canonicalpractice.nhs.uk'")).length, 1);
  assert.equal((await readRecentReport(key)).reportId, 'canonical');
  assert.equal(await readRecentReport(inspectionKey('aliaspractice.nhs.uk', '')), null);
});

test('rate limiting and active locks stop an inspection with retry guidance', async () => {
  const limited = handlerFor({ inspect: async () => complete('first') });
  await send(limited);
  await useUp('visitor');
  const refused = await send(limited);
  assert.equal(refused.statusCode, 429);
  assert.ok(Number(refused.headers['retry-after']) > 14 * 60);
  assert.equal(JSON.parse(refused.text()).code, 'rate_limited');
  assert.equal(limited.services.length, 1);

  await db.exec('TRUNCATE app.rate_limits');
  db.cache.values.clear();
  await claimWebsite(db, KEY, 'another inspection');
  const crawling = handlerFor({
    inspect: async (input) => {
      await input.beforeCrawl({ finalUrl: `https://${HOST}/` });
      return complete('must-not-complete');
    },
  });
  const locked = (await send(crawling)).events().at(-1);
  assert.equal(locked.code, 'inspection_in_progress');
  assert.equal(locked.status, 409);
  assert.equal(locked.retryable, true);
  assert.deepEqual(await counted(), { browser: 1, visitor: 1 }, 'a concurrent lock must not consume domain crawl quota');
  assert.deepEqual(await locks(), [{ key: KEY, owner: 'another inspection' }], 'the other inspection keeps its lock');

  await db.exec('TRUNCATE app.inspector_locks');
  await send(crawling);
  db.cache.values.clear();
  await useUp('website');
  const exhausted = (await send(crawling)).events().at(-1);
  assert.equal(exhausted.code, 'domain_rate_limited');
  assert.equal(exhausted.status, 429);
  assert.deepEqual(await locks(), []);
});

test('fresh inspection streams ordered progress/result, caches, persists and releases its lock', async () => {
  const lifetimes = [];
  setSharedCache({ ...db.cache, set: (key, value, { ttl }) => { lifetimes.push(ttl); return db.cache.set(key, value); } });
  const report = complete('report-123');
  let received;
  let held;
  const handler = handlerFor({
    inspect: async (input) => {
      received = input;
      await input.progress({ id: 'validate', label: 'Validate practice', completed: 1, total: 1 });
      await input.beforeCrawl({ finalUrl: `https://${HOST}/` });
      held = await locks();
      await input.progress({ id: 'crawl', label: 'Inspect public pages', completed: 3, total: 4 });
      return report;
    },
  });
  const res = await send(handler, { body: { url: HOST, odsCode: 'a12345' } });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.events().map((event) => [event.type, event.stage?.id]), [
    ['progress', 'validate'],
    ['progress', 'crawl'],
    ['progress', 'report'],
    ['result', undefined],
  ]);
  assert.equal(received.websiteUrl, `https://${HOST}/`);
  assert.equal(received.odsCode, 'A12345');
  assert.ok(received.signal instanceof AbortSignal);
  assert.equal(handler.services[0].db, db);
  const key = inspectionKey(HOST, 'A12345');
  assert.deepEqual(held.map((lock) => lock.key), [key]);
  assert.deepEqual(await readRecentReport(key), report);
  assert.deepEqual(lifetimes, [6 * 60 * 60]);
  assert.deepEqual(await savedReports(), ['report-123']);
  assert.deepEqual(await counted(), { browser: 1, visitor: 1, website: 1 });
  assert.deepEqual(await locks(), []);
});

test('a fresh check ignores the recent result, still counts towards the website limit and refreshes the cache', async () => {
  await keepRecentReport(KEY, complete('last-week'));
  const handler = handlerFor({
    inspect: async (input) => {
      assert.equal(await input.onResolvedWebsite(`https://${HOST}/`), null);
      await input.beforeCrawl({ finalUrl: `https://${HOST}/` });
      return complete('today');
    },
  });
  const loose = await send(handler, { body: { url: HOST, fresh: 'true' } });
  assert.equal(loose.events().at(-1).report.reportId, 'last-week', 'only a real true asks for a fresh check');

  const fresh = await send(handler, { body: { url: HOST, fresh: true } });
  assert.equal(fresh.events().at(-1).report.reportId, 'today');
  assert.equal((await counted()).website, 1);
  assert.equal((await readRecentReport(KEY)).reportId, 'today');
});

test('validation-failed results are streamed but not cached or persisted', async () => {
  const handler = handlerFor({ inspect: async () => ({ reportId: 'validation-1', status: 'validation_failed' }) });
  const res = await send(handler);

  assert.equal(res.events().at(-1).report.status, 'validation_failed');
  assert.equal(db.cache.values.size, 0);
  assert.deepEqual(await savedReports(), []);
  assert.deepEqual(await counted(), { browser: 1, visitor: 1 }, 'validation failures must not consume domain crawl quota');
});

test('partial reports are returned but never reused as a completed cache result', async () => {
  const handler = handlerFor({
    inspect: async (input) => {
      await input.beforeCrawl({ finalUrl: `https://${HOST}/` });
      return complete('partial-1', { status: 'partial' });
    },
  });
  const res = await send(handler);

  assert.equal(res.events().at(-1).type, 'result');
  assert.equal(res.events().at(-1).report.status, 'partial');
  assert.equal(db.cache.values.size, 0);
  assert.deepEqual(await savedReports(), []);
  assert.deepEqual(await locks(), []);
});

test('client cancellation cannot be reported or cached as a completed inspection', async () => {
  const handler = handlerFor({
    inspect: async ({ beforeCrawl, progress }) => {
      await beforeCrawl({ finalUrl: `https://${HOST}/` });
      await progress({ id: 'crawl', label: 'Inspect public pages', completed: 1, total: 5 });
      throw new DOMException('The client disconnected.', 'AbortError');
    },
  });
  const events = (await send(handler)).events();

  assert.deepEqual(events.map((event) => event.type), ['progress', 'error']);
  assert.equal(events.at(-1).code, 'inspection_cancelled');
  assert.equal(db.cache.values.size, 0);
  assert.deepEqual(await savedReports(), []);
  assert.deepEqual(await locks(), []);
});

test('a lock acquired after cancellation is released and request listeners are cleaned up', async () => {
  const claiming = Promise.withResolvers();
  const answer = Promise.withResolvers();
  let tookLock = false;
  setDatabase({
    ...db,
    query: async (sql, params) => {
      if (!sql.includes('INTO app.inspector_locks')) return db.query(sql, params);
      claiming.resolve();
      await answer.promise;
      const result = await db.query(sql, params);
      tookLock = result.rowCount === 1;
      return result;
    },
  });
  const handler = handlerFor({
    inspect: async ({ beforeCrawl }) => {
      await beforeCrawl({ finalUrl: `https://${HOST}/` });
      return complete('must-not-complete');
    },
  });
  const req = request();
  const res = new FakeResponse();
  const pending = handler(req, res);
  await claiming.promise;
  req.emit('aborted');
  answer.resolve();
  await pending;

  assert.equal(res.events().at(-1).code, 'inspection_cancelled');
  assert.equal(tookLock, true);
  assert.deepEqual(await locks(), []);
  assert.equal(req.listenerCount('aborted'), 0);
  assert.equal(req.listenerCount('error'), 0);
  assert.equal(res.listenerCount('close'), 0);
  assert.equal(res.listenerCount('error'), 0);
});

test('a lock that cannot be released is reported and does not hold up the function', async () => {
  setDatabase(failing(/DELETE FROM app\.inspector_locks/));
  const handler = handlerFor({
    lockReleaseTimeoutMs: 50,
    inspect: async ({ beforeCrawl }) => {
      await beforeCrawl({ finalUrl: `https://${HOST}/` });
      return complete('report-1');
    },
  });
  // Keeps Node running: nothing else is waiting while the time limit counts down.
  const running = setInterval(() => {}, 1_000);
  const res = await send(handler);
  clearInterval(running);
  assert.equal(res.events().at(-1).report.reportId, 'report-1');
  assert.equal(handler.logged.at(-1).event, 'practice_access_lock_release_failed');
  assert.equal((await locks()).length, 1, 'it opens by itself after five minutes');
});

test('post-stream failures expose only stable public errors and still release the lock', async () => {
  const handler = handlerFor({
    inspect: async ({ beforeCrawl, progress }) => {
      await beforeCrawl({ finalUrl: `https://${HOST}/` });
      await progress({ id: 'validate', label: 'Validate practice' });
      throw new Error('SECRET internal hostname and stack detail');
    },
  });
  const res = await send(handler);

  const events = res.events();
  assert.deepEqual(events.map((event) => event.type), ['progress', 'error']);
  assert.equal(events[1].code, 'inspection_failed');
  assert.equal(events[1].retryable, true);
  assert.equal(events[1].status, 500);
  assert.equal(res.text().includes('SECRET'), false);
  assert.equal(JSON.stringify(handler.logged).includes('SECRET'), false);
  assert.deepEqual(await locks(), []);
});

test('no website is inspected while its limits cannot be checked', async () => {
  setDatabase(failing(/rate_limits/));
  const handler = handlerFor({ inspect: async () => assert.fail('it must not inspect anything') });
  const res = await send(handler);
  assert.equal(res.statusCode, 503);
  const body = JSON.parse(res.text());
  assert.equal(body.code, 'inspector_temporarily_unavailable');
  assert.equal(body.retryable, true);
  assert.equal(body.error, 'The inspection service is temporarily unavailable. Please try again shortly.');
  assert.deepEqual(
    [handler.logged.at(-1).event, handler.logged.at(-1).reason],
    ['practice_access_failed', 'fetch failed'],
  );
  assert.equal(handler.services.length, 0);
});

test('an inspection that cannot take the lock stops before it reads the website', async () => {
  setDatabase(failing(/inspector_locks/));
  const handler = handlerFor({
    inspect: async (input) => {
      await input.beforeCrawl({ finalUrl: `https://${HOST}/` });
      assert.fail('it must not read the website');
    },
  });
  const error = (await send(handler)).events().at(-1);
  assert.equal(error.code, 'inspector_temporarily_unavailable');
  assert.equal(error.status, 503);
});

test('a report that cannot be kept still reaches the visitor', async () => {
  setDatabase(failing(/inspector_reports/));
  setSharedCache({ get: async () => { throw new Error('cache down'); }, set: async () => { throw new Error('cache down'); } });
  const handler = handlerFor({
    inspect: async (input) => {
      await input.beforeCrawl({ finalUrl: `https://${HOST}/` });
      return complete('report-1');
    },
  });
  const res = await send(handler);
  assert.equal(res.events().at(-1).report.reportId, 'report-1');
  assert.equal(res.writableEnded, true);
  const failure = handler.logged.find(({ event }) => event === 'practice_access_persistence_failed');
  assert.equal(failure.reason, 'fetch failed');
  assert.deepEqual(await locks(), []);
});

test('the function stays alive until the report is saved and the lock released', async () => {
  const context = Symbol.for('@vercel/request-context');
  const before = globalThis[context];
  const kept = [];
  globalThis[context] = { get: () => ({ waitUntil: (work) => kept.push(work) }) };
  try {
    const res = new FakeResponse();
    const finished = inspectEndpoint(request({ method: 'GET' }), res);
    assert.deepEqual(kept, [finished]);
    await finished;
    assert.equal(res.statusCode, 405);
  } finally {
    globalThis[context] = before;
  }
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

const SELF_VERIFIED = { url: HOST, selfVerification: { confirmed: true, practiceName: 'Example Medical Practice' } };
const declare = ({ selfDeclaration, onSelfDeclared }) => onSelfDeclared({
  declaration: selfDeclaration,
  automatedValidation: { state: 'unable', reason: 'Not enough public evidence.' },
  finalUrl: `https://www.${HOST}/`,
});

test('a self-verified inspection is recorded with its address and never cached publicly', async () => {
  let started;
  const handler = handlerFor({
    inspect: async (input) => {
      assert.equal(input.selfDeclaration.practiceName, 'Example Medical Practice');
      await declare(input);
      [started] = await selfVerifications();
      return complete('inspection-1', {
        overallScore: 61,
        validation: { state: 'self_declared', selfDeclared: true, label: 'Self-verified by user' },
      });
    },
  });
  const events = (await send(handler, { body: SELF_VERIFIED })).events();
  assert.equal(events.at(-1).type, 'result');
  assert.equal(events.at(-1).report.validation.selfDeclared, true);

  assert.equal(started.outcome, 'started');
  assert.equal(started.ip_address, '198.51.100.25');
  assert.equal(started.user_agent, 'test-agent');
  assert.equal(started.submitted_url, `https://${HOST}/`);
  assert.equal(started.website, `https://www.${HOST}/`);
  assert.equal(started.declared_practice_name, 'Example Medical Practice');
  assert.equal(started.domain, HOST);
  assert.equal(started.automated_state, 'unable');
  assert.equal(started.automated_reason, 'Not enough public evidence.');
  const [finished] = await selfVerifications();
  assert.equal(finished.id, started.id);
  assert.equal(finished.outcome, 'complete');
  assert.equal(finished.inspection_id, 'inspection-1');
  assert.equal(finished.overall_score, 61);

  // One person's declaration must not become every later visitor's report.
  assert.equal(db.cache.values.size, 0);
  assert.deepEqual(await savedReports(), ['inspection-1']);
  assert.equal(JSON.stringify(handler.logged).includes('198.51.100.25'), false);
});

test('a self-verified inspection that fails says so in its record', async () => {
  const handler = handlerFor({
    inspect: async (input) => { await declare(input); throw new Error('the website went away'); },
  });
  await send(handler, { body: SELF_VERIFIED });
  assert.deepEqual((await selfVerifications()).map(({ outcome }) => outcome), ['failed:inspection_failed']);
});

test('self-verification has its own address allowance beyond the inspection limits', async () => {
  const handler = handlerFor({
    inspect: async (input) => { await declare(input); return complete('inspection', { validation: { selfDeclared: true } }); },
  });
  await send(handler, { body: SELF_VERIFIED });
  await useUp('self-verification');

  const error = (await send(handler, { body: SELF_VERIFIED })).events().at(-1);
  assert.equal(error.type, 'error');
  assert.equal(error.code, 'self_verification_rate_limited');
  assert.equal(error.status, 429);
  assert.equal((await selfVerifications()).length, 1);
});

test('an inspection on someone’s word does not run unless their word can be recorded', async () => {
  setDatabase(failing(/inspector_self_verifications/));
  const handler = handlerFor({
    inspect: async (input) => { await declare(input); assert.fail('it must not go on'); },
  });
  const error = (await send(handler, { body: SELF_VERIFIED })).events().at(-1);
  assert.equal(error.code, 'inspector_temporarily_unavailable');
});

test('an unconfirmed self-verification is refused before any inspection starts', async () => {
  const handler = handlerFor({ inspect: async () => assert.fail('it must not inspect anything') });
  const res = await send(handler, {
    body: { url: HOST, selfVerification: { confirmed: false, practiceName: 'Example Medical Practice' } },
  });
  assert.equal(res.statusCode, 400);
  assert.equal(JSON.parse(res.text()).code, 'self_verification_not_confirmed');
  assert.deepEqual(await counted(), {});
});
