import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  inspectPracticeWebsite,
  PracticeAccessClientError,
  validateOdsCode,
  validatePracticeWebsiteInput,
} from '../src/utils/practiceAccessClient.js';

const originalFetch = globalThis.fetch;

beforeEach(() => {
  globalThis.fetch = async () => {
    throw new Error('Unexpected network request');
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('practice access browser validation accepts public websites and supplies HTTPS', () => {
  assert.deepEqual(validatePracticeWebsiteInput('  examplepractice.nhs.uk  '), {
    valid: true,
    submitted: 'examplepractice.nhs.uk',
    normalizedForDisplay: 'https://examplepractice.nhs.uk/',
  });
  assert.equal(validatePracticeWebsiteInput('http://examplepractice.nhs.uk').valid, true);
  assert.deepEqual(validateOdsCode(' a12345 '), { valid: true, odsCode: 'A12345' });
});

test('practice access browser validation rejects malformed, authenticated and private URLs', () => {
  const cases = [
    '',
    'https://',
    'file:///etc/passwd',
    'https://user:secret@examplepractice.nhs.uk',
    'http://localhost:3000',
    'http://127.0.0.1',
    'http://10.10.0.4',
    'http://192.168.1.1',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]',
    'http://[fd00::1]',
  ];

  for (const value of cases) {
    assert.equal(validatePracticeWebsiteInput(value).valid, false, value);
  }
  assert.equal(validateOdsCode('***').valid, false);
});

test('inspection client consumes split NDJSON progress events and returns the report', async () => {
  const encoder = new TextEncoder();
  const chunks = [
    '{"type":"progress","stage":{"id":"validate","label":"Validating practice","status":"current"}}\n{"type":"pro',
    'gress","stage":{"id":"discover","label":"Finding important pages","status":"current","completed":1,"total":3}}\n',
    '{"type":"result","report":{"inspectionId":"inspection-1","overallScore":82}}\n',
  ];
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response(new ReadableStream({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
        controller.close();
      },
    }), { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
  };

  const progress = [];
  const report = await inspectPracticeWebsite({
    url: 'examplepractice.nhs.uk',
    odsCode: 'a12345',
    onProgress: (stage) => progress.push(stage),
  });

  assert.deepEqual(report, { inspectionId: 'inspection-1', overallScore: 82 });
  assert.deepEqual(progress.map((stage) => stage.id), ['validate', 'discover']);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/practice-access-inspect');
  assert.equal(requests[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    url: 'examplepractice.nhs.uk',
    odsCode: 'A12345',
  });
});

test('inspection client asks for a fresh check only when told to', async () => {
  const bodies = [];
  globalThis.fetch = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return new Response('{"type":"result","report":{"inspectionId":"one"}}\n', { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
  };
  await inspectPracticeWebsite({ url: 'examplepractice.nhs.uk' });
  await inspectPracticeWebsite({ url: 'examplepractice.nhs.uk', fresh: true });
  assert.deepEqual(bodies.map((body) => body.fresh), [undefined, true]);
});

test('inspection client surfaces streamed validation errors and does not invent a report', async () => {
  globalThis.fetch = async () => new Response(
    `${JSON.stringify({
      type: 'error',
      code: 'practice_not_verified',
      error: 'We could not confidently match this website to an active NHS GP practice.',
    })}\n`,
    { status: 422, headers: { 'Content-Type': 'application/x-ndjson' } },
  );

  await assert.rejects(
    inspectPracticeWebsite({ url: 'unrelated-commercial.example' }),
    (error) => (
      error instanceof PracticeAccessClientError
      && error.code === 'practice_not_verified'
      && error.status === 422
      && /could not confidently match/.test(error.message)
    ),
  );
});

test('inspection client preserves the semantic status and retryability of streamed errors', async () => {
  globalThis.fetch = async () => new Response(
    `${JSON.stringify({
      type: 'error',
      code: 'domain_rate_limited',
      error: 'The resolved website has reached its crawl allowance.',
      status: 429,
      retryable: true,
    })}\n`,
    { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } },
  );

  await assert.rejects(
    inspectPracticeWebsite({ url: 'examplepractice.nhs.uk' }),
    (error) => (
      error instanceof PracticeAccessClientError
      && error.code === 'domain_rate_limited'
      && error.status === 429
      && error.retryable === true
    ),
  );
});

test('inspection client preserves a pre-stream JSON error message and code', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: 'The practice directory is temporarily unavailable. Please retry.',
    code: 'ods_unavailable',
    retryable: true,
  }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

  await assert.rejects(
    inspectPracticeWebsite({ url: 'examplepractice.nhs.uk' }),
    (error) => (
      error instanceof PracticeAccessClientError
      && error.code === 'ods_unavailable'
      && error.status === 503
      && error.retryable === true
      && error.message === 'The practice directory is temporarily unavailable. Please retry.'
    ),
  );
});

test('inspection client maps an empty rate-limited response and validates before fetch', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('', { status: 429 });
  };

  await assert.rejects(
    inspectPracticeWebsite({ url: 'examplepractice.nhs.uk' }),
    (error) => error?.code === 'rate_limited' && /too many/i.test(error.message),
  );
  assert.equal(calls, 1);

  await assert.rejects(
    inspectPracticeWebsite({ url: 'http://127.0.0.1' }),
    (error) => error?.code === 'invalid_url',
  );
  assert.equal(calls, 1);
});
