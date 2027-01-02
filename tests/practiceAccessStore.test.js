import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase } from './helpers/testDatabase.js';
import { setSharedCache } from '../api/_lib/sharedCache.js';
import {
  claimWebsite, countCrawl, countDirectoryRequest, countInspection, countSelfVerification, finishSelfVerification,
  inspectionKey, keepRecentReport, readClientIp, readRecentReport, releaseWebsite, saveReports, startSelfVerification,
} from '../api/_lib/practiceAccess/store.js';

let db;
before(async () => { db = await createTestDatabase(); });
beforeEach(async () => {
  setSharedCache(db.cache);
  db.cache.values.clear();
  await db.exec('TRUNCATE app.rate_limits, app.inspector_locks, app.inspector_reports, app.inspector_self_verifications');
});

const request = ({ address = '203.0.113.8', agent = 'Synthetic browser' } = {}) => ({
  headers: { 'x-real-ip': address, 'user-agent': agent },
});
const use = async (times, count) => {
  let last;
  for (let time = 0; time < times; time += 1) last = await count();
  return last;
};
const unreachable = (failures, answer = db) => {
  let left = failures;
  return {
    query: async (...statement) => {
      left -= 1;
      if (left >= 0) throw new Error('fetch failed');
      return answer.query(...statement);
    },
  };
};

test('a recent report is kept in the shared cache for six hours, for one version of the rules', async () => {
  const kept = [];
  setSharedCache({ ...db.cache, set: (key, value, options) => { kept.push(options); return db.cache.set(key, value); } });
  const key = inspectionKey('examplepractice.nhs.uk', 'A12345');

  await keepRecentReport(key, { inspectionId: 'one', overallScore: 75 });
  assert.deepEqual(await readRecentReport(key), { inspectionId: 'one', overallScore: 75 });
  assert.deepEqual(kept, [{ ttl: 6 * 60 * 60 }]);
  assert.equal(await readRecentReport(inspectionKey('examplepractice.nhs.uk', '')), null, 'without the code it may match another practice');
  assert.match(key, /^\d+\.\d+\.\d+\|/);
});

test('a visitor and a browser each have an allowance, and neither is recorded by name', async () => {
  const visitor = request();
  assert.equal((await use(12, () => countInspection(db, visitor))).allowed, true);
  const refused = await countInspection(db, visitor);
  assert.equal(refused.allowed, false);
  assert.ok(refused.retryAfter > 14 * 60 && refused.retryAfter <= 15 * 60);
  assert.equal((await countInspection(db, request({ address: '203.0.113.9' }))).allowed, true);

  const { rows } = await db.query('SELECT key, count FROM app.rate_limits');
  const browser = rows.find(({ key, count }) => key.startsWith('inspect:browser:') && count === 12);
  assert.ok(browser, 'a request refused by one limit does not use up the other');
  assert.equal(/203\.0\.113|Synthetic/.test(JSON.stringify(rows)), false);

  // The next hour's visits, from the same browser.
  await db.query("UPDATE app.rate_limits SET resets_at = now() WHERE key LIKE 'inspect:visitor:%'");
  await db.query('UPDATE app.rate_limits SET count = 30 WHERE key = $1', [browser.key]);
  assert.equal((await countInspection(db, visitor)).allowed, false);
  assert.equal((await countInspection(db, request({ agent: 'Another browser' }))).allowed, true);
});

test('each website can be crawled four times an hour, whoever asks', async () => {
  assert.equal((await use(4, () => countCrawl(db, 'examplepractice.nhs.uk'))).allowed, true);
  assert.equal((await countCrawl(db, 'examplepractice.nhs.uk')).allowed, false);
  assert.equal((await countCrawl(db, 'otherpractice.nhs.uk')).allowed, true);
});

test('self-verification has an allowance of its own, and the NHS directory is asked four times a second at most', async () => {
  assert.equal((await use(5, () => countSelfVerification(db, request()))).allowed, true);
  assert.equal((await countSelfVerification(db, request({ agent: 'Another browser' }))).allowed, false);
  assert.equal((await countSelfVerification(db, request({ address: '203.0.113.9' }))).allowed, true);
  assert.equal((await countInspection(db, request())).allowed, true);

  const first = await countDirectoryRequest(db);
  assert.deepEqual(first, { allowed: true, count: 1, retryAfter: 1 });
  await db.query("UPDATE app.rate_limits SET count = 3, resets_at = now() + interval '1 minute' WHERE key LIKE 'inspect:directory:%'");
  assert.equal((await countDirectoryRequest(db)).allowed, true);
  assert.equal((await countDirectoryRequest(db)).allowed, false);
});

test('one inspection at a time can hold the lock on a website', async () => {
  assert.equal(await claimWebsite(db, 'practice', 'one'), true);
  assert.equal(await claimWebsite(db, 'practice', 'one'), true, 'asking again after a lost answer');
  assert.equal(await claimWebsite(db, 'practice', 'two'), false);
  assert.equal(await claimWebsite(db, 'another practice', 'two'), true);

  await releaseWebsite(db, 'practice', 'two');
  assert.equal(await claimWebsite(db, 'practice', 'two'), false, 'only its owner can release it');
  await releaseWebsite(db, 'practice', 'one');
  assert.equal(await claimWebsite(db, 'practice', 'two'), true);
});

test('an inspection that stopped without releasing its lock does not block the website for long', async () => {
  await claimWebsite(db, 'practice', 'one');
  const { rows: [{ minutes }] } = await db.query(
    'SELECT extract(epoch FROM expires_at - now()) / 60 AS minutes FROM app.inspector_locks',
  );
  assert.ok(minutes > 4.9 && minutes <= 5);

  await db.query('UPDATE app.inspector_locks SET expires_at = now()');
  assert.equal(await claimWebsite(db, 'practice', 'two'), true);
  await releaseWebsite(db, 'practice', 'one');
  assert.equal(await claimWebsite(db, 'practice', 'three'), false, 'the first owner cannot release the second one’s lock');
});

test('a moment without the database is waited out, and anything longer stops the inspection', async () => {
  assert.equal((await countCrawl(unreachable(1), 'examplepractice.nhs.uk')).allowed, true);
  assert.equal(await claimWebsite(unreachable(1), 'practice', 'one'), true);

  const isUnavailable = (error) => (
    error.code === 'inspector_temporarily_unavailable' && error.status === 503
    && error.retryable === true && error.message === 'fetch failed' && !/fetch/.test(error.publicMessage)
  );
  await Promise.all([
    countInspection(unreachable(2), request()),
    countCrawl(unreachable(2), 'examplepractice.nhs.uk'),
    countSelfVerification(unreachable(2), request()),
    countDirectoryRequest(unreachable(2)),
    claimWebsite(unreachable(2), 'practice', 'one'),
  ].map((asked) => assert.rejects(asked, isUnavailable)));
});

test('the result of an inspection is kept once, without its evidence', async () => {
  const report = {
    inspectionId: 'inspection-1',
    inspectedAt: '2026-12-10T09:30:00.000Z',
    normalizedUrl: 'https://examplepractice.nhs.uk/',
    validation: { state: 'verified', practice: { odsCode: 'A12345', name: 'Example Medical Practice' } },
    overallScore: 61.5,
    scoreBand: 'Developing',
    ruleSetVersion: '2.0.0',
    pages: { attempted: 9, succeeded: 8 },
    findings: [
      { id: 'NHSE-01', status: 'well', evidence: 'Call 0115 496 0000' },
      { id: 'NHSE-02', status: 'inadequate', evidence: 'No opening hours' },
    ],
  };
  assert.equal(await saveReports(db, [report]), 1);
  assert.equal(await saveReports(db, [{ ...report, overallScore: 1 }]), 0);
  // A report with nothing to score still counts.
  assert.equal(await saveReports(db, [{ ...report, inspectionId: 'inspection-2', overallScore: null, validation: {} }]), 1);

  const { rows } = await db.query('SELECT * FROM app.inspector_reports ORDER BY id');
  assert.deepEqual(rows[0], {
    id: 'inspection-1',
    inspected_at: new Date('2026-12-10T09:30:00.000Z'),
    website: 'https://examplepractice.nhs.uk/',
    ods_code: 'A12345',
    practice_name: 'Example Medical Practice',
    validation_state: 'verified',
    overall_score: 61.5,
    score_band: 'Developing',
    rule_set_version: '2.0.0',
    pages_attempted: 9,
    pages_succeeded: 8,
    ratings: { 'NHSE-01': 'well', 'NHSE-02': 'inadequate' },
  });
  assert.equal(rows[1].overall_score, null);
});

test('a self-verification keeps its declaration and its date when the outcome is added', async () => {
  const declared = {
    id: 'sv-1',
    submittedUrl: 'https://examplepractice.nhs.uk/',
    website: 'https://www.examplepractice.nhs.uk/',
    domain: 'examplepractice.nhs.uk',
    declaration: { practiceName: 'Example Medical Practice', odsCode: '', role: 'Practice manager' },
    automated: { state: 'unable', reason: 'Not enough public evidence.' },
    ipAddress: '198.51.100.25',
    userAgent: 'test-agent',
  };
  const read = async () => (await db.query('SELECT * FROM app.inspector_self_verifications')).rows[0];
  await startSelfVerification(db, declared);
  const started = await read();
  assert.equal(started.outcome, 'started');
  assert.equal(started.declared_ods_code, null);

  await startSelfVerification(db, declared);
  await finishSelfVerification(db, 'sv-1', { outcome: 'complete', inspectionId: 'inspection-1', overallScore: 61 });
  const { updated_at: updatedAt, ...finished } = await read();
  const { updated_at: startedAt, ...before } = started;
  assert.ok(updatedAt >= startedAt);
  assert.deepEqual(finished, { ...before, outcome: 'complete', inspection_id: 'inspection-1', overall_score: 61 });
  assert.equal(finished.ip_address, '198.51.100.25');
  assert.equal(finished.declared_practice_name, 'Example Medical Practice');
});

test('client IP parsing uses the trusted first forwarded value and bounds it', () => {
  assert.equal(readClientIp({
    headers: { 'x-vercel-forwarded-for': '198.51.100.1, 10.0.0.1' },
  }), '198.51.100.1');
  assert.equal(readClientIp({
    headers: { 'x-forwarded-for': '203.0.113.4, 10.0.0.2' },
  }), '203.0.113.4');
  assert.equal(readClientIp({ headers: {}, socket: { remoteAddress: '::1' } }), '::1');
  assert.equal(readClientIp({ headers: { 'x-real-ip': 'x'.repeat(400) } }).length, 128);
});
