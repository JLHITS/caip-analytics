import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canonicalWebsiteHost,
  isPublicIp,
  isSameRegistrableDomain,
  isSameWebsite,
  normalizeDiscoveredUrl,
  normalizeIp,
  normalizeSubmittedUrl,
  normalizeUrlKey,
  resolvePublicAddresses,
} from '../api/_lib/practiceAccess/urlSafety.js';

test('submitted practice URLs are normalized and unnecessary tracking is removed', () => {
  const normalized = normalizeSubmittedUrl(
    '  WWW.ExamplePractice.NHS.UK/appointments/?utm_source=newsletter&keep=yes&FBCLID=abc#book  ',
  );

  assert.equal(normalized.protocol, 'https:');
  assert.equal(normalized.hostname, 'www.examplepractice.nhs.uk');
  assert.equal(normalized.hash, '');
  assert.equal(normalized.searchParams.get('keep'), 'yes');
  assert.equal(normalized.searchParams.has('utm_source'), false);
  assert.equal(normalized.searchParams.has('FBCLID'), false);
  assert.equal(canonicalWebsiteHost(normalized.hostname), 'examplepractice.nhs.uk');
  assert.equal(
    normalizeUrlKey('https://examplepractice.nhs.uk/contact/?b=2&a=1#team'),
    'https://examplepractice.nhs.uk/contact?a=1&b=2',
  );
});

test('submitted URLs reject malformed, internal, authenticated and download addresses', () => {
  const rejected = [
    '',
    'https://',
    'file:///etc/passwd',
    'ftp://examplepractice.nhs.uk',
    'https://user:secret@examplepractice.nhs.uk',
    'https://examplepractice.nhs.uk:8443/',
    'http://localhost',
    'http://service.internal',
    'http://metadata.google.internal/latest/meta-data',
    'http://host.local',
    'https://examplepractice.nhs.uk/login',
    'https://examplepractice.nhs.uk/account/profile',
    'https://examplepractice.nhs.uk/?token=secret',
    'https://examplepractice.nhs.uk/download/report.pdf',
  ];

  for (const value of rejected) {
    assert.throws(() => normalizeSubmittedUrl(value), (error) => (
      error?.name === 'UrlSafetyError' && error.status === 400
    ), value);
  }

  assert.equal(
    normalizeSubmittedUrl('https://examplepractice.nhs.uk/register').pathname,
    '/register',
  );
});

test('bounded discovery can opt into XML sitemaps without allowing sensitive paths', () => {
  assert.equal(
    normalizeSubmittedUrl('https://examplepractice.nhs.uk/sitemap.xml', { allowDocumentPath: true }).pathname,
    '/sitemap.xml',
  );
  assert.throws(
    () => normalizeSubmittedUrl('https://examplepractice.nhs.uk/report.pdf', { allowDocumentPath: true }),
    (error) => error?.code === 'unsupported_page_path',
  );
  assert.throws(
    () => normalizeSubmittedUrl('https://examplepractice.nhs.uk/admin/sitemap.xml', { allowDocumentPath: true }),
    (error) => error?.code === 'sensitive_url',
  );
});

test('IP classification blocks private, loopback, link-local, reserved and mapped ranges', () => {
  const blocked = [
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '192.0.2.5',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:192.168.1.1',
  ];
  blocked.forEach((address) => assert.equal(isPublicIp(address), false, address));

  assert.equal(isPublicIp('93.184.216.34'), true);
  assert.equal(isPublicIp('2001:4860:4860::8888'), true);
  assert.equal(normalizeIp('::ffff:93.184.216.34'), '93.184.216.34');
});

test('DNS resolution accepts only an all-public answer set and deduplicates addresses', async () => {
  const publicAnswers = await resolvePublicAddresses('examplepractice.nhs.uk', {
    lookup: async (hostname, options) => {
      assert.equal(hostname, 'examplepractice.nhs.uk');
      assert.equal(options.all, true);
      return [
        { address: '93.184.216.34', family: 4 },
        { address: '93.184.216.34', family: 4 },
        { address: '2001:4860:4860::8888', family: 6 },
      ];
    },
  });
  assert.deepEqual(publicAnswers, [
    { address: '93.184.216.34', family: 4 },
    { address: '2001:4860:4860:0:0:0:0:8888', family: 6 },
  ]);

  await assert.rejects(
    resolvePublicAddresses('examplepractice.nhs.uk', {
      lookup: async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '10.0.0.7', family: 4 },
      ],
    }),
    (error) => error?.code === 'unsafe_url',
  );
});

test('literal private addresses are rejected without consulting DNS', async () => {
  let lookupCalls = 0;
  const lookup = async () => {
    lookupCalls += 1;
    return [{ address: '93.184.216.34', family: 4 }];
  };

  await assert.rejects(resolvePublicAddresses('127.0.0.1', { lookup }), /private/i);
  await assert.rejects(resolvePublicAddresses('::1', { lookup }), /private/i);
  assert.equal(lookupCalls, 0);
});

test('discovered URLs remain crawl-safe and same-site comparisons tolerate only www aliases', () => {
  const base = 'https://www.examplepractice.nhs.uk/appointments/';
  assert.equal(
    normalizeDiscoveredUrl('../contact?utm_source=nav#phone', base)?.toString(),
    'https://www.examplepractice.nhs.uk/contact',
  );
  assert.equal(normalizeDiscoveredUrl('/login', base), null);
  assert.equal(normalizeDiscoveredUrl('/forms/registration.pdf', base), null);
  assert.equal(normalizeDiscoveredUrl('mailto:reception@examplepractice.nhs.uk', base), null);
  assert.equal(isSameWebsite(base, 'https://examplepractice.nhs.uk/contact'), true);
  assert.equal(isSameWebsite(base, 'https://branch.examplepractice.nhs.uk/contact'), false);
  assert.equal(isSameRegistrableDomain(base, 'https://branch.examplepractice.nhs.uk/contact'), false);
  assert.equal(isSameRegistrableDomain(base, 'https://external-provider.co.uk/'), false);
});
