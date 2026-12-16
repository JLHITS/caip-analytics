import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';

import {
  RequestBudget,
  SafeHttpClient,
} from '../api/_lib/practiceAccess/safeHttp.js';

const PUBLIC_ADDRESS = '93.184.216.34';
const publicLookup = async () => [{ address: PUBLIC_ADDRESS, family: 4 }];

const makeResponse = ({
  status = 200,
  headers = { 'content-type': 'text/html; charset=utf-8' },
  body = '<html><title>Practice</title></html>',
  chunks,
} = {}) => {
  const response = Readable.from(chunks || [Buffer.from(body)]);
  response.statusCode = status;
  response.headers = headers;
  return response;
};

const scriptedTransport = (scripts, calls = []) => (options, callback) => {
  const script = scripts.shift();
  if (!script) throw new Error(`Unexpected request to ${options.hostname}${options.path}`);
  calls.push(options);

  const request = new EventEmitter();
  let settled = false;
  request.end = () => {
    if (script.neverRespond) return;
    queueMicrotask(() => {
      if (settled) return;
      settled = true;
      callback(script.response || makeResponse(script));
    });
  };
  request.destroy = (error) => {
    if (settled) return;
    settled = true;
    queueMicrotask(() => request.emit('error', error || new Error('destroyed')));
  };
  return request;
};

test('safe HTTP client pins a validated public DNS answer and reads bounded HTML', async () => {
  const calls = [];
  const client = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{ body: '<html><h1>Example Practice</h1></html>' }], calls),
  });

  const response = await client.request('examplepractice.nhs.uk?utm_source=test', {
    htmlRequired: true,
  });

  assert.equal(response.status, 200);
  assert.equal(response.finalUrl, 'https://examplepractice.nhs.uk/');
  assert.match(response.body, /Example Practice/);
  assert.equal(response.bytes, Buffer.byteLength(response.body));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].hostname, 'examplepractice.nhs.uk');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].headers['Accept-Encoding'], 'identity');

  const pinned = await new Promise((resolve, reject) => {
    calls[0].lookup('examplepractice.nhs.uk', { all: true }, (error, answers) => {
      if (error) reject(error);
      else resolve(answers);
    });
  });
  assert.deepEqual(pinned, [{ address: PUBLIC_ADDRESS, family: 4 }]);
});

test('every redirect is revalidated and a redirect to a private address is blocked', async () => {
  const calls = [];
  const client = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{
      status: 302,
      headers: { location: 'http://169.254.169.254/latest/meta-data' },
      body: '',
    }], calls),
  });

  await assert.rejects(
    client.request('https://examplepractice.nhs.uk/', { htmlRequired: true }),
    (error) => error?.name === 'UrlSafetyError' && error.code === 'unsafe_url',
  );
  assert.equal(calls.length, 1);
});

test('callers can restrict redirects to an exact trusted origin', async () => {
  const calls = [];
  const crossOrigin = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{
      status: 302,
      headers: { location: 'https://attacker.example.net/fake-ods' },
      body: '',
    }], calls),
  });

  await assert.rejects(
    crossOrigin.request('https://directory.spineservices.nhs.uk/ORD/2-0-0/organisations/A12345', {
      allowedRedirectOrigins: ['https://directory.spineservices.nhs.uk'],
    }),
    (error) => error?.code === 'redirect_not_allowed',
  );
  assert.equal(calls.length, 1);

  const sameOriginCalls = [];
  const sameOrigin = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([
      { status: 302, headers: { location: '/ORD/2-0-0/organisations/A12345?_format=json' }, body: '' },
      { headers: { 'content-type': 'application/json' }, body: '{}' },
    ], sameOriginCalls),
  });
  const response = await sameOrigin.request('https://directory.spineservices.nhs.uk/ORD/2-0-0/organisations/A12345', {
    allowedRedirectOrigins: ['https://directory.spineservices.nhs.uk'],
  });
  assert.equal(response.status, 200);
  assert.equal(sameOriginCalls.length, 2);
});

test('DNS answers are rechecked after a public redirect and reject a mixed/private result', async () => {
  let lookups = 0;
  const calls = [];
  const client = new SafeHttpClient({
    lookup: async () => {
      lookups += 1;
      return lookups === 1
        ? [{ address: PUBLIC_ADDRESS, family: 4 }]
        : [
          { address: '142.250.74.36', family: 4 },
          { address: '10.0.0.5', family: 4 },
        ];
    },
    requestImpl: scriptedTransport([{
      status: 302,
      headers: { location: 'https://services.examplepractice.nhs.uk/online' },
      body: '',
    }], calls),
  });

  await assert.rejects(
    client.request('https://examplepractice.nhs.uk/', { htmlRequired: true }),
    (error) => error?.name === 'UrlSafetyError',
  );
  assert.equal(lookups, 2);
  assert.equal(calls.length, 1);
});

test('the connected socket must match the DNS address that was approved', async () => {
  const requestImpl = () => {
    const request = new EventEmitter();
    request.end = () => {
      const socket = new EventEmitter();
      socket.remoteAddress = '10.0.0.8';
      socket.authorized = true;
      socket.getPeerCertificate = () => ({ valid_to: '1 Jan 2027' });
      request.emit('socket', socket);
      queueMicrotask(() => socket.emit('secureConnect'));
    };
    request.destroy = (error) => queueMicrotask(() => request.emit('error', error));
    return request;
  };
  const client = new SafeHttpClient({ lookup: publicLookup, requestImpl });

  await assert.rejects(
    client.request('https://examplepractice.nhs.uk/', { htmlRequired: true }),
    (error) => error?.name === 'UrlSafetyError' && error.code === 'dns_rebinding',
  );
});

test('a trailing-slash redirect is followed rather than reported as a loop', async () => {
  const client = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([
      { status: 301, headers: { location: 'https://examplepractice.nhs.uk/home/' }, body: '' },
      { status: 200, headers: { 'content-type': 'text/html' }, body: '<p>Home</p>' },
    ]),
  });
  const response = await client.request('https://examplepractice.nhs.uk/home', { htmlRequired: true });
  assert.equal(response.finalUrl, 'https://examplepractice.nhs.uk/home/');
});

test('redirect loops and excessive redirects are bounded', async () => {
  const loopClient = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{
      status: 302,
      headers: { location: 'https://examplepractice.nhs.uk/' },
      body: '',
    }]),
  });
  await assert.rejects(
    loopClient.request('https://examplepractice.nhs.uk/'),
    (error) => error?.code === 'redirect_loop',
  );

  const redirectClient = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([
      { status: 302, headers: { location: '/two' }, body: '' },
      { status: 302, headers: { location: '/three' }, body: '' },
    ]),
  });
  await assert.rejects(
    redirectClient.request('https://examplepractice.nhs.uk/one', { maxRedirects: 1 }),
    (error) => error?.code === 'too_many_redirects',
  );
});

test('invalid, incomplete and over-limit redirect responses are always disposed', async () => {
  const cases = [
    { headers: {}, expectedCode: 'invalid_redirect', maxRedirects: 4 },
    { headers: { location: 'http://[' }, expectedCode: 'invalid_redirect', maxRedirects: 4 },
    { headers: { location: '/next' }, expectedCode: 'too_many_redirects', maxRedirects: 0 },
  ];

  for (const item of cases) {
    const redirectResponse = makeResponse({ status: 302, headers: item.headers, body: 'slow redirect body' });
    const client = new SafeHttpClient({
      lookup: publicLookup,
      requestImpl: scriptedTransport([{ response: redirectResponse }]),
    });
    await assert.rejects(
      client.request('https://examplepractice.nhs.uk/', { maxRedirects: item.maxRedirects }),
      (error) => error?.code === item.expectedCode,
    );
    assert.equal(redirectResponse.destroyed, true, item.expectedCode);
  }
});

test('declared and streamed response sizes are independently capped', async () => {
  const declared = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{
      headers: { 'content-type': 'text/html', 'content-length': '2000' },
      body: '',
    }]),
  });
  await assert.rejects(
    declared.request('https://examplepractice.nhs.uk/', { maxBytes: 100 }),
    (error) => error?.code === 'response_too_large',
  );

  const streamed = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{
      headers: { 'content-type': 'text/html' },
      chunks: [Buffer.alloc(60), Buffer.alloc(60)],
    }]),
  });
  await assert.rejects(
    streamed.request('https://examplepractice.nhs.uk/', { maxBytes: 100 }),
    (error) => error?.code === 'response_too_large',
  );
});

test('responses that ignore identity encoding are rejected without decompression', async () => {
  const encodedResponse = makeResponse({
    headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' },
    body: 'attacker-controlled compressed bytes',
  });
  const client = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{ response: encodedResponse }]),
  });

  await assert.rejects(
    client.request('https://examplepractice.nhs.uk/', { htmlRequired: true }),
    (error) => error?.code === 'unsupported_encoding',
  );
  assert.equal(encodedResponse.destroyed, true);
});

test('request timeout remains active after headers during a slow body', async () => {
  let sentFirstChunk = false;
  const slowBody = new Readable({
    read() {
      if (!sentFirstChunk) {
        sentFirstChunk = true;
        this.push(Buffer.from('<html>'));
      }
    },
  });
  slowBody.statusCode = 200;
  slowBody.headers = { 'content-type': 'text/html' };
  const client = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{ response: slowBody }]),
  });

  await assert.rejects(
    client.request('https://examplepractice.nhs.uk/', { htmlRequired: true, timeoutMs: 5 }),
    (error) => error?.code === 'request_timeout',
  );
  assert.equal(slowBody.destroyed, true);
});

test('many tiny response chunks remain bounded and are assembled exactly once', async () => {
  const chunkCount = 20_000;
  const client = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{
      headers: { 'content-type': 'text/html' },
      chunks: Array.from({ length: chunkCount }, () => Buffer.from('x')),
    }]),
  });

  const response = await client.request('https://examplepractice.nhs.uk/', {
    htmlRequired: true,
    maxBytes: chunkCount,
  });
  assert.equal(response.bytes, chunkCount);
  assert.equal(response.rawBytes, chunkCount);
  assert.equal(response.body.length, chunkCount);
  assert.equal(response.body, 'x'.repeat(chunkCount));
});

test('the initial page must be HTML and slow responses time out', async () => {
  const nonHtml = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{
      headers: { 'content-type': 'application/pdf' },
      body: '%PDF',
    }]),
  });
  await assert.rejects(
    nonHtml.request('https://examplepractice.nhs.uk/report', { htmlRequired: true }),
    (error) => error?.code === 'non_html_response',
  );

  const slow = new SafeHttpClient({
    lookup: publicLookup,
    requestImpl: scriptedTransport([{ neverRespond: true }]),
  });
  await assert.rejects(
    slow.request('https://examplepractice.nhs.uk/', { timeoutMs: 5 }),
    (error) => error?.code === 'request_timeout',
  );
});

test('request budgets enforce both total attempts and the inspection deadline', () => {
  const budget = new RequestBudget({ maxAttempts: 1, deadlineAt: Date.now() + 10_000 });
  assert.equal(budget.claim(), 1);
  assert.equal(budget.remaining, 0);
  assert.throws(() => budget.claim(), (error) => error?.code === 'request_budget_exhausted');

  const expired = new RequestBudget({ maxAttempts: 10, deadlineAt: Date.now() - 1 });
  assert.throws(() => expired.claim(), (error) => error?.code === 'inspection_deadline');
});
