import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

import {
  MemoryInspectionStore,
  clearMemoryInspectionStore,
  consumeInspectionLimits,
  consumeSelfVerificationLimit,
  createInspectionStore,
  hmacKey,
  isProductionDeployment,
  listMemorySelfVerifications,
  publicCacheKey,
  readClientIp,
} from '../api/_lib/practiceAccess/store.js';
import { SELF_VERIFICATION } from '../api/_lib/practiceAccess/constants.js';

const originalFirebaseServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
const originalNodeEnv = process.env.NODE_ENV;
const originalVercelEnv = process.env.VERCEL_ENV;

beforeEach(() => {
  clearMemoryInspectionStore();
});

afterEach(() => {
  clearMemoryInspectionStore();
  if (originalFirebaseServiceAccount === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT;
  else process.env.FIREBASE_SERVICE_ACCOUNT = originalFirebaseServiceAccount;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = originalVercelEnv;
});

test('memory inspection cache and ODS cache honour TTLs', async () => {
  let now = 1_000;
  const store = new MemoryInspectionStore({ now: () => now });
  const report = { inspectionId: 'one', overallScore: 75 };

  await store.setCachedReport('domain-key', report, 500);
  await store.setOdsCache('ods-key', { odsCode: 'A12345' }, 300);
  assert.strictEqual(await store.getCachedReport('domain-key'), report);
  assert.deepEqual(await store.getOdsCache('ods-key'), { odsCode: 'A12345' });

  now = 1_301;
  assert.equal(await store.getOdsCache('ods-key'), null);
  assert.strictEqual(await store.getCachedReport('domain-key'), report);
  now = 1_501;
  assert.equal(await store.getCachedReport('domain-key'), null);
});

test('memory rate limits reset by fixed window and locks are owner-safe', async () => {
  let now = 10_000;
  const store = new MemoryInspectionStore({ now: () => now });
  assert.deepEqual(await store.consumeRateLimit({ key: 'client', limit: 2, windowMs: 1_000 }), {
    allowed: true,
    remaining: 1,
    retryAfterMs: 0,
  });
  assert.equal((await store.consumeRateLimit({ key: 'client', limit: 2, windowMs: 1_000 })).allowed, true);
  const blocked = await store.consumeRateLimit({ key: 'client', limit: 2, windowMs: 1_000 });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 1_000);

  const first = await store.acquireLock('practice', 'owner-one', 500);
  assert.deepEqual(first, { acquired: true, owner: 'owner-one' });
  assert.equal((await store.acquireLock('practice', 'owner-two', 500)).acquired, false);
  await store.releaseLock('practice', 'owner-two');
  assert.equal((await store.acquireLock('practice', 'owner-three', 500)).acquired, false);
  await store.releaseLock('practice', 'owner-one');
  assert.equal((await store.acquireLock('practice', 'owner-three', 500)).acquired, true);

  now = 11_000;
  assert.equal((await store.consumeRateLimit({ key: 'client', limit: 2, windowMs: 1_000 })).allowed, true);
});

test('inspection limits combine IP/client/domain limits without retaining raw identifiers', async () => {
  const calls = [];
  const store = {
    async consumeRateLimit(input) {
      calls.push(input);
      return { allowed: true, remaining: input.limit - 1, retryAfterMs: 0 };
    },
  };

  const result = await consumeInspectionLimits(store, {
    ip: '203.0.113.8',
    userAgent: 'Synthetic browser',
    domain: 'examplepractice.nhs.uk',
    freshScan: true,
    salt: 'unit-test-secret',
  });
  assert.equal(result.allowed, true);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map((call) => call.limit), [12, 30, 4]);
  assert.equal(calls.every((call) => /^[a-f0-9]{64}$/.test(call.key)), true);
  assert.equal(calls.some((call) => call.key.includes('203.0.113.8')), false);
  assert.notEqual(hmacKey('ip', '203.0.113.8', 'salt-one'), hmacKey('ip', '203.0.113.8', 'salt-two'));
  assert.match(publicCacheKey('https://examplepractice.nhs.uk'), /^[a-f0-9]{64}$/);
});

test('domain rate limiting applies only to fresh scans and identifies the blocked scope', async () => {
  const store = {
    calls: 0,
    async consumeRateLimit() {
      this.calls += 1;
      return this.calls === 3
        ? { allowed: false, remaining: 0, retryAfterMs: 60_000 }
        : { allowed: true, remaining: 1, retryAfterMs: 0 };
    },
  };
  const blocked = await consumeInspectionLimits(store, {
    ip: '198.51.100.9',
    userAgent: 'Synthetic browser',
    domain: 'examplepractice.nhs.uk',
    freshScan: true,
    salt: 'unit-test-secret',
  });
  assert.deepEqual(blocked, {
    allowed: false,
    remaining: 0,
    retryAfterMs: 60_000,
    scope: 'domain',
  });

  store.calls = 0;
  await consumeInspectionLimits(store, {
    ip: '198.51.100.9',
    userAgent: 'Synthetic browser',
    domain: 'examplepractice.nhs.uk',
    freshScan: false,
    salt: 'unit-test-secret',
  });
  assert.equal(store.calls, 2);
});

test('production-style store creation fails closed when durable storage is unavailable', () => {
  delete process.env.FIREBASE_SERVICE_ACCOUNT;
  assert.throws(
    () => createInspectionStore({ allowMemory: false }),
    (error) => error?.code === 'inspector_temporarily_unavailable' && error.status === 503,
  );
  assert.equal(createInspectionStore({ allowMemory: true }).kind, 'memory');
});

test('Vercel environment takes precedence when detecting production', () => {
  process.env.NODE_ENV = 'production';
  process.env.VERCEL_ENV = 'preview';
  assert.equal(isProductionDeployment(), false);

  process.env.VERCEL_ENV = 'production';
  assert.equal(isProductionDeployment(), true);

  delete process.env.VERCEL_ENV;
  assert.equal(isProductionDeployment(), true);

  process.env.NODE_ENV = 'development';
  assert.equal(isProductionDeployment(), false);
});

test('Firebase Admin remains loadable without synchronous ESM interop', () => {
  const probe = spawnSync(process.execPath, [
    '--no-experimental-require-module',
    '--input-type=commonjs',
    '--eval',
    "require('firebase-admin/auth'); require('firebase-admin/firestore');",
  ], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });

  assert.equal(probe.status, 0, probe.stderr || probe.stdout);
});

test('client IP parsing uses the trusted first forwarded value and bounds it', () => {
  assert.equal(readClientIp({
    headers: { 'x-vercel-forwarded-for': '198.51.100.1, 10.0.0.1' },
  }), '198.51.100.1');
  assert.equal(readClientIp({
    headers: { 'x-forwarded-for': '203.0.113.4, 10.0.0.2' },
  }), '203.0.113.4');
  assert.equal(readClientIp({ headers: {}, socket: { remoteAddress: '::1' } }), '::1');
});

test('self-verification records are merged, ordered newest first and expire', async () => {
  let now = 1_000;
  const store = new MemoryInspectionStore({ now: () => now });

  await store.saveSelfVerification('sv-1', {
    domain: 'examplepractice.nhs.uk',
    declaredPracticeName: 'Example Medical Practice',
    ipAddress: '198.51.100.25',
    outcome: 'started',
  });
  const createdAt = listMemorySelfVerifications(10, now)[0].createdAt;

  now += 5_000;
  await store.saveSelfVerification('sv-1', { outcome: 'complete', overallScore: 61 });
  now += 1_000;
  await store.saveSelfVerification('sv-2', {
    domain: 'otherpractice.nhs.uk',
    ipAddress: '198.51.100.26',
    outcome: 'complete',
  });

  const records = listMemorySelfVerifications(10, now);
  assert.deepEqual(records.map((record) => record.selfVerificationId), ['sv-2', 'sv-1']);
  const merged = records.find((record) => record.selfVerificationId === 'sv-1');
  // The completing write must not lose the declaration or move its timestamp.
  assert.equal(merged.declaredPracticeName, 'Example Medical Practice');
  assert.equal(merged.ipAddress, '198.51.100.25');
  assert.equal(merged.outcome, 'complete');
  assert.equal(merged.overallScore, 61);
  assert.deepEqual(merged.createdAt, createdAt);

  now += SELF_VERIFICATION.retentionMs;
  assert.deepEqual(listMemorySelfVerifications(10, now), []);
});

test('self-verification has an address allowance separate from inspection limits', async () => {
  let now = 0;
  const store = new MemoryInspectionStore({ now: () => now });
  const salt = 'test-salt';
  const consume = () => consumeSelfVerificationLimit(store, { ip: '198.51.100.25', salt });

  for (let attempt = 0; attempt < SELF_VERIFICATION.perIpLimit; attempt += 1) {
    assert.equal((await consume()).allowed, true);
  }
  const blocked = await consume();
  assert.equal(blocked.allowed, false);

  // A different address is unaffected, and the window eventually resets.
  assert.equal((await consumeSelfVerificationLimit(store, { ip: '203.0.113.9', salt })).allowed, true);
  now += SELF_VERIFICATION.perIpWindowMs;
  assert.equal((await consume()).allowed, true);
});
