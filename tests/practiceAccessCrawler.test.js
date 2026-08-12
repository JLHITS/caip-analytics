import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import {
  classifyExternalError,
  classifyExternalResponse,
  collectExternalLinks,
  crawlPracticeWebsite,
  mapConcurrent,
} from '../api/_lib/practiceAccess/crawler.js';

const axeSource = `window.axe = { run: async () => ({ violations: [], incomplete: [], passes: [] }) };`;

function response(url, body, overrides = {}) {
  return {
    status: 200,
    finalUrl: url,
    durationMs: 5,
    bytes: Buffer.byteLength(body),
    redirectChain: [],
    headers: { 'content-type': 'text/html; charset=utf-8' },
    tls: { authorised: true, validTo: '1 Jan 2027' },
    body,
    ...overrides,
  };
}

function fakeClient(routes, { remaining = 100 } = {}) {
  const calls = [];
  return {
    calls,
    budget: { remaining },
    limits: { maxExternalBytes: 96_000 },
    async request(url, options = {}) {
      calls.push({ url: String(url), method: options.method });
      const configured = routes[String(url)];
      if (configured instanceof Error) throw configured;
      if (typeof configured === 'function') return configured(options);
      if (!configured) throw Object.assign(new Error('missing fake route'), { code: 'unexpected_request' });
      return configured;
    },
  };
}

test('crawler stays on the submitted website, respects the page cap and never submits forms', async () => {
  const rootUrl = 'https://examplepractice.nhs.uk/';
  const root = response(rootUrl, `<!doctype html><html lang="en"><head><title>Practice</title></head><body>
    <a href="/appointments">Appointments</a>
    <a href="/contact">Contact us</a>
    <a href="/registration">Register as a new patient</a>
    <a href="https://patient.example-provider.co.uk/request">Contact us online</a>
    <form method="post" action="https://patient.example-provider.co.uk/submit"><button>Send</button></form>
  </body></html>`);
  const client = fakeClient({
    'https://examplepractice.nhs.uk/appointments': response(
      'https://examplepractice.nhs.uk/appointments',
      '<html lang="en"><body><h1>Appointments</h1><a href="/appointments/deeper">More</a></body></html>',
    ),
    'https://examplepractice.nhs.uk/contact': response(
      'https://examplepractice.nhs.uk/contact',
      '<html lang="en"><body><h1>Contact</h1></body></html>',
    ),
    'https://examplepractice.nhs.uk/registration': response(
      'https://examplepractice.nhs.uk/registration',
      '<html lang="en"><body><h1>Registration</h1></body></html>',
    ),
    'https://patient.example-provider.co.uk/request': response(
      'https://patient.example-provider.co.uk/request',
      '',
      { status: 204, headers: {} },
    ),
  });

  const progress = [];
  const result = await crawlPracticeWebsite({
    rootResponse: root,
    httpClient: client,
    progress: (stage) => progress.push(stage),
    axeSource,
    limits: {
      maxPages: 3,
      maxConcurrency: 2,
      maxCrawlDepth: 2,
      maxAccessibilityPages: 0,
      maxExternalChecks: 3,
    },
  });

  assert.equal(result.attempted.length, 3);
  assert.equal(result.pages.length, 3);
  assert.equal(result.attempted.every((url) => new URL(url).hostname === 'examplepractice.nhs.uk'), true);
  assert.equal(client.calls.some((call) => call.url.endsWith('/submit')), false);
  assert.equal(client.calls.some((call) => call.url.includes('example-provider') && call.method === 'GET'), false);
  assert.deepEqual(
    client.calls.filter((call) => call.url.includes('example-provider')).map((call) => call.method),
    ['HEAD'],
  );
  assert.equal(progress.at(-1).message, 'Public-page inspection completed.');
  assert.equal(progress.at(-1).completed, result.attempted.length);
});

test('crawler records individual failures and off-site redirects as partial evidence', async () => {
  const rootUrl = 'https://examplepractice.nhs.uk/';
  const root = response(rootUrl, `<html lang="en"><body>
    <a href="/appointments">Appointments</a>
    <a href="/contact">Contact us</a>
  </body></html>`);
  const timeout = Object.assign(new Error('network detail must not leak'), { code: 'request_timeout' });
  const client = fakeClient({
    'https://examplepractice.nhs.uk/appointments': timeout,
    'https://examplepractice.nhs.uk/contact': response(
      'https://malicious.co.uk/contact',
      '<html><body>redirected</body></html>',
    ),
  });

  const result = await crawlPracticeWebsite({
    rootResponse: root,
    httpClient: client,
    axeSource,
    limits: { maxPages: 5, maxConcurrency: 2, maxExternalChecks: 0 },
  });

  assert.equal(result.pages.length, 1);
  assert.equal(result.failures.length, 2);
  assert.deepEqual(result.failures.map((failure) => failure.message).sort(), [
    'The page redirected away from the practice website.',
    'The page took too long to respond.',
  ]);
  assert.equal(JSON.stringify(result).includes('network detail must not leak'), false);
});

test('crawl depth prevents recursive discovery beyond the configured boundary', async () => {
  const rootUrl = 'https://examplepractice.nhs.uk/';
  const root = response(rootUrl, '<html lang="en"><body><a href="/appointments">Appointments</a></body></html>');
  const client = fakeClient({
    'https://examplepractice.nhs.uk/appointments': response(
      'https://examplepractice.nhs.uk/appointments',
      '<html lang="en"><body><a href="/appointments/change">Change appointment</a></body></html>',
    ),
  });

  const result = await crawlPracticeWebsite({
    rootResponse: root,
    httpClient: client,
    axeSource,
    limits: { maxPages: 10, maxConcurrency: 1, maxCrawlDepth: 1, maxExternalChecks: 0 },
  });

  assert.deepEqual(result.attempted, [rootUrl, 'https://examplepractice.nhs.uk/appointments']);
  assert.equal(client.calls.some((call) => call.url.endsWith('/appointments/change')), false);
});

test('identical links and links rediscovered on later pages are fetched only once', async () => {
  const rootUrl = 'https://examplepractice.nhs.uk/';
  const root = response(rootUrl, `<html lang="en"><body>
    <a href="/appointments">Appointments</a>
    <a href="/appointments#book">Book appointments</a>
    <a href="/appointments/">Change appointment</a>
    <a href="/contact">Contact us</a>
    <a href="/contact#details">Contact details</a>
  </body></html>`);
  const client = fakeClient({
    'https://examplepractice.nhs.uk/appointments': response(
      'https://examplepractice.nhs.uk/appointments',
      `<html lang="en"><body>
        <a href="/contact">Contact us again</a>
        <a href="/patient-information">Patient information</a>
      </body></html>`,
    ),
    'https://examplepractice.nhs.uk/contact': response(
      'https://examplepractice.nhs.uk/contact',
      `<html lang="en"><body>
        <a href="/appointments">Appointments again</a>
        <a href="/patient-information#top">Patient information again</a>
      </body></html>`,
    ),
    'https://examplepractice.nhs.uk/patient-information': response(
      'https://examplepractice.nhs.uk/patient-information',
      '<html lang="en"><body><h1>Patient information</h1></body></html>',
    ),
  });

  const result = await crawlPracticeWebsite({
    rootResponse: root,
    httpClient: client,
    axeSource,
    limits: { maxPages: 10, maxConcurrency: 2, maxCrawlDepth: 2, maxExternalChecks: 0 },
  });

  assert.deepEqual(result.attempted, [
    rootUrl,
    'https://examplepractice.nhs.uk/appointments',
    'https://examplepractice.nhs.uk/contact',
    'https://examplepractice.nhs.uk/patient-information',
  ]);
  for (const url of result.attempted.slice(1)) {
    assert.equal(client.calls.filter((call) => call.url === url).length, 1, url);
  }
});

test('external checks are deduplicated, prioritised, capped and never recursively crawled', () => {
  const pages = [{ links: [
    { url: 'https://provider.co.uk/other', label: 'Other', kind: 'other', sameSite: false },
    { url: 'https://provider.co.uk/book', label: 'Book appointment', kind: 'appointments', sameSite: false },
    { url: 'https://provider.co.uk/book#step', label: 'Book appointment again', kind: 'appointments', sameSite: false },
    { url: 'https://service.nhs.uk/help', label: 'NHS help', kind: 'other', sameSite: false },
  ] }];

  const links = collectExternalLinks(pages, 'https://examplepractice.nhs.uk/', 2);
  assert.deepEqual(links.map((link) => link.url), [
    'https://provider.co.uk/book',
    'https://service.nhs.uk/help',
  ]);
});

test('bounded concurrency helper preserves item order', async () => {
  let active = 0;
  let peak = 0;
  const results = await mapConcurrent([30, 5, 15, 1], 2, async (delay, index) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, delay));
    active -= 1;
    return index;
  });
  assert.equal(peak <= 2, true);
  assert.deepEqual(results, [0, 1, 2, 3]);
});

test('external reachability distinguishes confirmed failures from inconclusive responses', () => {
  assert.equal(classifyExternalResponse(200), 'reachable');
  assert.equal(classifyExternalResponse(302), 'reachable');
  assert.equal(classifyExternalResponse(404), 'unreachable');
  assert.equal(classifyExternalResponse(410), 'unreachable');
  assert.equal(classifyExternalResponse(401), 'indeterminate');
  assert.equal(classifyExternalResponse(403), 'indeterminate');
  assert.equal(classifyExternalResponse(429), 'indeterminate');
  assert.equal(classifyExternalResponse(503), 'indeterminate');
  assert.equal(classifyExternalError({ code: 'dns_failed' }), 'unreachable');
  assert.equal(classifyExternalError({ code: 'request_timeout' }), 'indeterminate');
  assert.equal(classifyExternalError({ code: 'request_budget_exhausted' }), 'indeterminate');
});

test('same-origin content recovery seeds a useful partial crawl without repeating challenged routes', async () => {
  const rootUrl = 'https://orchard-practice.nhs.uk/';
  const contact = response(`${rootUrl}contact/`, '<html><body><h1>Orchard Practice</h1><p>Contact AB1 2CD</p></body></html>', {
    discoveryFallback: { kind: 'wordpress_rest', accessibilityUnavailable: true },
  });
  const appointments = response(`${rootUrl}appointments/`, '<html><body><h1>Appointments</h1><a href="/more">More</a></body></html>', {
    discoveryFallback: { kind: 'wordpress_rest', accessibilityUnavailable: true },
  });
  const client = fakeClient({});
  const limitation = 'The homepage challenged the crawler; same-origin content was recovered.';

  const result = await crawlPracticeWebsite({
    rootResponse: contact,
    prefetchedResponses: [appointments],
    websiteRootUrl: rootUrl,
    recoveryLimitation: limitation,
    httpClient: client,
    axeSource,
    limits: { maxPages: 10, maxExternalChecks: 0 },
  });

  assert.deepEqual(result.attempted, [`${rootUrl}contact/`, `${rootUrl}appointments/`]);
  assert.equal(result.pages.length, 2);
  assert.equal(result.pages.every((page) => page.accessibility.state === 'unable'), true);
  assert.equal(result.stoppedReason, limitation);
  assert.equal(client.calls.length, 0);
});

test('an automated challenge on an internal page is inconclusive rather than a broken-page result', async () => {
  const rootUrl = 'https://examplepractice.nhs.uk/';
  const root = response(rootUrl, '<html><body><a href="/contact">Contact</a></body></html>');
  const client = fakeClient({
    [`${rootUrl}contact`]: response(`${rootUrl}contact`, '<p>Verify that you are human</p>', {
      status: 202,
      headers: { 'content-type': 'text/html', 'x-amzn-waf-action': 'challenge' },
    }),
  });
  const result = await crawlPracticeWebsite({
    rootResponse: root,
    httpClient: client,
    axeSource,
    limits: { maxPages: 3, maxExternalChecks: 0, maxAccessibilityPages: 0 },
  });
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].code, 'automated_challenge');
  assert.equal('status' in result.failures[0], false);
});
