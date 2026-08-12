import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isAutomatedChallengeResponse,
  recoverAutomatedChallenge,
} from '../api/_lib/practiceAccess/challengeRecovery.js';
import { extractPage } from '../api/_lib/practiceAccess/pageParser.js';
import { validatePractice } from '../api/_lib/practiceAccess/validator.js';

const rootUrl = 'https://orchard-practice.nhs.uk/';

const challenge = (overrides = {}) => ({
  status: 202,
  finalUrl: rootUrl,
  headers: {
    'content-type': 'text/html; charset=utf-8',
    'x-amzn-waf-action': 'challenge',
  },
  body: '<html><script>AwsWafIntegration.getToken()</script><p>Verify that you are human</p></html>',
  ...overrides,
});

const response = (url, body, overrides = {}) => ({
  status: 200,
  finalUrl: url,
  requestedUrl: url,
  durationMs: 2,
  bytes: body.length,
  rawBytes: body.length,
  redirectChain: [],
  headers: { 'content-type': 'text/html; charset=utf-8' },
  tls: { authorised: true, validTo: '1 Jan 2027' },
  body,
  ...overrides,
});

function fakeClient(routes) {
  const calls = [];
  return {
    calls,
    async request(url, options) {
      const key = String(url);
      calls.push({ url: key, options });
      const configured = routes[key];
      if (!configured) throw Object.assign(new Error(`Unexpected request: ${key}`), { code: 'unexpected_request' });
      return configured;
    },
  };
}

test('challenge detection requires a known response header or challenge marker on a challenge status', () => {
  assert.equal(isAutomatedChallengeResponse(challenge()), true);
  assert.equal(isAutomatedChallengeResponse(challenge({ headers: {}, body: '<p>captcha</p>' })), true);
  assert.equal(isAutomatedChallengeResponse(challenge({ status: 200, headers: {}, body: '<p>captcha</p>' })), false);
  assert.equal(isAutomatedChallengeResponse(response(rootUrl, '<h1>Normal practice page</h1>')), false);
});

test('a challenge can recover bounded same-origin WordPress content declared by the website', async () => {
  const robotsUrl = 'https://orchard-practice.nhs.uk/robots.txt';
  const sitemapUrl = 'https://orchard-practice.nhs.uk/sitemap.xml';
  const apiRoot = 'https://orchard-practice.nhs.uk/wp-json/';
  const pagesPrefix = 'https://orchard-practice.nhs.uk/wp-json/wp/v2/pages?';
  const robots = response(robotsUrl, '<html><h1>Not found</h1></html>', {
    status: 404,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      link: `<${apiRoot}>; rel="https://api.w.org/"`,
    },
  });
  const sitemap = response(sitemapUrl, `<?xml version="1.0"?><urlset>
    <url><loc>${rootUrl}contact/</loc></url>
    <url><loc>https://attacker.example/contact/</loc></url>
  </urlset>`, { headers: { 'content-type': 'application/xml' } });
  const api = response(apiRoot, JSON.stringify({ name: 'Orchard Practice', url: 'https://vendor.example/upstream' }), {
    headers: { 'content-type': 'application/json' },
  });
  const items = [
    {
      slug: 'contact',
      link: `${rootUrl}contact/`,
      title: { rendered: 'Contact' },
      content: { rendered: '<h2>Contact us</h2>\n<p>AB1 2CD 01234 567890</p>\n<p><a href="/appointments/">Appointments</a> and registration</p>' },
    },
    {
      slug: 'fake',
      link: 'https://attacker.example/fake',
      title: { rendered: 'Fake' },
      content: { rendered: '<p>Must never be included</p>' },
    },
  ];
  const client = fakeClient({
    [robotsUrl]: robots,
    [sitemapUrl]: sitemap,
    [apiRoot]: api,
  });
  client.request = async function request(url, options) {
    const key = String(url);
    this.calls.push({ url: key, options });
    if (key.startsWith(pagesPrefix)) {
      return response(key, JSON.stringify(items), { headers: { 'content-type': 'application/json' } });
    }
    const configured = { [robotsUrl]: robots, [sitemapUrl]: sitemap, [apiRoot]: api }[key];
    if (!configured) throw Object.assign(new Error(`Unexpected request: ${key}`), { code: 'unexpected_request' });
    return configured;
  };

  const recovered = await recoverAutomatedChallenge({
    rootResponse: challenge(),
    httpClient: client,
    limits: { maxHtmlBytes: 1_000_000 },
  });

  assert.equal(recovered.validationResponse.finalUrl, `${rootUrl}contact/`);
  assert.deepEqual(recovered.crawlResponses.map((item) => item.finalUrl), [`${rootUrl}contact/`]);
  assert.equal(recovered.validationResponse.discoveryFallback.kind, 'wordpress_rest');
  assert.equal(recovered.validationResponse.body.includes('Orchard Practice'), true);
  assert.equal(recovered.validationResponse.body.includes('\n'), true);
  assert.equal(recovered.validationResponse.body.includes('href="/appointments/"'), true);
  assert.equal(client.calls.every((call) => new URL(call.url).hostname === 'orchard-practice.nhs.uk'), true);
  assert.equal(client.calls.find((call) => call.url === sitemapUrl).options.allowDocumentPath, true);
});

test('same-origin fallback HTML from an unrelated commercial site still cannot pass ODS validation', async () => {
  const commercialRoot = 'https://commercial-shop.co.uk/';
  const robotsUrl = 'https://commercial-shop.co.uk/robots.txt';
  const sitemapUrl = 'https://commercial-shop.co.uk/sitemap.xml';
  const robots = response(robotsUrl, `<!doctype html><html><head><title>Discount trainers</title></head>
    <body><h1>Online shoe sale</h1><p>Buy now at AB1 2CD</p><p>Appointments registration</p>
    <p>Discount footwear, delivery information, returns, seasonal products and commercial offers.</p>
    <p>This extra storefront copy makes the synthetic public error page representative of a normal bounded HTML response.</p>
    </body></html>`, {
    status: 404,
  });
  const client = fakeClient({
    [robotsUrl]: robots,
    [sitemapUrl]: response(sitemapUrl, '<urlset/>', { headers: { 'content-type': 'application/xml' } }),
  });
  const recovered = await recoverAutomatedChallenge({
    rootResponse: challenge({ finalUrl: commercialRoot }),
    httpClient: client,
    limits: { maxHtmlBytes: 1_000_000 },
  });
  assert.equal(recovered.validationResponse.finalUrl, robotsUrl);

  const page = extractPage(recovered.validationResponse.body, recovered.validationResponse.finalUrl);
  const validation = await validatePractice({
    page,
    websiteUrl: commercialRoot,
    odsClient: { async search() { return []; } },
  });
  assert.equal(validation.state, 'unable');
});

test('a standard sitemap can recover same-origin rendered HTML when no content API is declared', async () => {
  const robotsUrl = `${rootUrl}robots.txt`;
  const sitemapUrl = `${rootUrl}sitemap.xml`;
  const contactUrl = `${rootUrl}contact/`;
  const client = fakeClient({
    [robotsUrl]: response(robotsUrl, `User-agent: *\nSitemap: ${sitemapUrl}`, {
      headers: { 'content-type': 'text/plain' },
    }),
    [sitemapUrl]: response(sitemapUrl, `<urlset>
      <url><loc>${contactUrl}</loc></url>
      <url><loc>https://attacker.example/contact/</loc></url>
    </urlset>`, { headers: { 'content-type': 'application/xml' } }),
    [contactUrl]: response(contactUrl, '<html><head><title>Orchard Practice</title></head><body><h1>Contact</h1><p>AB1 2CD 01234 567890</p></body></html>'),
  });

  const recovered = await recoverAutomatedChallenge({
    rootResponse: challenge(),
    httpClient: client,
    limits: { maxHtmlBytes: 1_000_000 },
  });
  assert.equal(recovered.validationResponse.finalUrl, contactUrl);
  assert.equal(recovered.validationResponse.discoveryFallback.kind, 'sitemap_html');
  assert.equal(client.calls.some((call) => call.url.includes('attacker.example')), false);
});
