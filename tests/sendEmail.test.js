import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';

import {
  getFromAddress,
  getProviderNames,
  isEmailConfigured,
  sendBatch,
  sendEmail,
} from '../api/_lib/sendEmail.js';

const EMAIL_ENV_KEYS = [
  'RESEND_API_KEY',
  'BREVO_API_KEY',
  'EMAIL_PROVIDER',
  'EMAIL_FROM',
  'EMAIL_FROM_NAME',
  'RESEND_FROM_EMAIL',
  'RESEND_FROM_NAME',
  'BREVO_FROM_EMAIL',
  'BREVO_FROM_NAME',
];

const RESEND_URL = 'https://api.resend.com/emails';
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

function jsonResponse(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/**
 * Point the provider env vars at a known state and record every outbound
 * request. `handle` receives { url, body } and returns the Response to answer
 * with; anything it does not handle succeeds with an empty 200.
 */
function harness(t, env, handle) {
  const originalEnv = {};
  for (const key of EMAIL_ENV_KEYS) {
    originalEnv[key] = process.env[key];
    delete process.env[key];
  }
  Object.assign(process.env, env);

  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const call = { url, options, body: JSON.parse(options.body) };
    calls.push(call);
    return handle ? handle(call) : jsonResponse(200, {});
  };

  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const key of EMAIL_ENV_KEYS) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  });

  return calls;
}

test('sendEmail uses Resend first with bearer auth and a User-Agent', async (t) => {
  const calls = harness(t, { RESEND_API_KEY: 're_test', BREVO_API_KEY: 'brevo_test' },
    () => jsonResponse(200, { id: 'resend-1' }));

  const result = await sendEmail({
    to: 'subscriber@nhs.net',
    subject: 'Monthly update',
    html: '<p>hi</p>',
    text: 'hi',
    headers: { 'List-Unsubscribe': '<https://caip.app/api/unsubscribe?token=abc>' },
  });

  assert.deepEqual(result, { id: 'resend-1', provider: 'resend' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, RESEND_URL);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer re_test');
  // Resend answers 403 to any request that arrives without a User-Agent.
  assert.ok(calls[0].options.headers['User-Agent']);
  assert.deepEqual(calls[0].body.to, ['subscriber@nhs.net']);
  assert.equal(calls[0].body.from, 'CAIP Analytics <alerts@caip.app>');
  assert.equal(calls[0].body.html, '<p>hi</p>');
  assert.equal(calls[0].body.text, 'hi');
  assert.equal(calls[0].body.headers['List-Unsubscribe'], '<https://caip.app/api/unsubscribe?token=abc>');
});

test('sendEmail maps from, to and replyTo into each provider dialect', async (t) => {
  const calls = harness(t, { RESEND_API_KEY: 're_test' }, () => jsonResponse(200, { id: 'resend-2' }));

  await sendEmail({
    from: { email: 'noreply@caip.app', name: 'CAIP.app Feedback' },
    to: { email: 'jason.gomez@nhs.net', name: 'Jason Gomez' },
    replyTo: { email: 'reporter@nhs.net', name: 'Reporter' },
    subject: 'Feedback',
    html: '<p>body</p>',
  });

  assert.equal(calls[0].body.from, 'CAIP.app Feedback <noreply@caip.app>');
  assert.deepEqual(calls[0].body.to, ['Jason Gomez <jason.gomez@nhs.net>']);
  assert.deepEqual(calls[0].body.reply_to, ['Reporter <reporter@nhs.net>']);
});

test('sendEmail falls back to Brevo when Resend rejects the send', async (t) => {
  const calls = harness(t, { RESEND_API_KEY: 're_test', BREVO_API_KEY: 'brevo_test' }, ({ url }) => (
    url === RESEND_URL
      ? jsonResponse(403, { name: 'validation_error', message: 'The caip.app domain is not verified.' })
      : jsonResponse(201, { messageId: 'brevo-1' })
  ));

  const result = await sendEmail({
    from: 'CAIP.app Feedback <noreply@caip.app>',
    to: 'jason.gomez@nhs.net',
    replyTo: 'reporter@nhs.net',
    subject: 'Feedback',
    html: '<p>body</p>',
    text: 'body',
  });

  assert.deepEqual(result, { id: 'brevo-1', provider: 'brevo' });
  assert.deepEqual(calls.map(c => c.url), [RESEND_URL, BREVO_URL]);

  const brevo = calls[1];
  assert.equal(brevo.options.headers['api-key'], 'brevo_test');
  assert.deepEqual(brevo.body.sender, { email: 'noreply@caip.app', name: 'CAIP.app Feedback' });
  assert.deepEqual(brevo.body.to, [{ email: 'jason.gomez@nhs.net' }]);
  assert.deepEqual(brevo.body.replyTo, { email: 'reporter@nhs.net' });
  assert.equal(brevo.body.htmlContent, '<p>body</p>');
  assert.equal(brevo.body.textContent, 'body');
});

test('sendEmail reports both providers and stays retryable if either fault was transient', async (t) => {
  harness(t, { RESEND_API_KEY: 're_test', BREVO_API_KEY: 'brevo_test' }, ({ url }) => (
    url === RESEND_URL
      ? jsonResponse(500, { message: 'internal error' })
      : jsonResponse(400, { message: 'invalid recipient' })
  ));

  const error = await sendEmail({ to: 'bad', subject: 's', html: '<p>x</p>' }).then(
    () => null,
    err => err,
  );

  assert.ok(error, 'expected the send to reject');
  assert.match(error.message, /Resend send failed \(500\)/);
  assert.match(error.message, /Brevo send failed \(400\)/);
  assert.equal(error.status, 400);
  // The Resend 500 is worth another attempt even though Brevo refused outright.
  assert.equal(error.retryable, true);
  assert.equal(error.providerErrors.length, 2);
});

test('a lone provider failure keeps its own status and retryable flag', async (t) => {
  harness(t, { RESEND_API_KEY: 're_test' }, () => jsonResponse(422, { message: 'invalid subject' }));

  const error = await sendEmail({ to: 'a@b.com', subject: '', html: '<p>x</p>' }).then(() => null, err => err);

  assert.equal(error.status, 422);
  assert.equal(error.retryable, false);
  assert.equal(error.provider, 'Resend');
});

test('EMAIL_PROVIDER pins Brevo ahead of Resend without removing the key', async (t) => {
  const calls = harness(t, {
    RESEND_API_KEY: 're_test',
    BREVO_API_KEY: 'brevo_test',
    EMAIL_PROVIDER: 'brevo',
  }, () => jsonResponse(201, { messageId: 'brevo-2' }));

  assert.deepEqual(getProviderNames(), ['brevo', 'resend']);

  const result = await sendEmail({ to: 'a@b.com', subject: 's', html: '<p>x</p>' });
  assert.equal(result.provider, 'brevo');
  assert.deepEqual(calls.map(c => c.url), [BREVO_URL]);
});

test('sendEmail refuses to silently drop a message when no provider is configured', async (t) => {
  harness(t, {}, () => jsonResponse(200, {}));

  assert.equal(isEmailConfigured(), false);
  assert.deepEqual(getProviderNames(), []);
  await assert.rejects(
    sendEmail({ to: 'a@b.com', subject: 's', html: '<p>x</p>' }),
    /No email provider configured/,
  );
});

test('Resend inherits the existing Brevo sender so only the API key has to be added', async (t) => {
  harness(t, { RESEND_API_KEY: 're_test', BREVO_FROM_EMAIL: 'alerts@caip.app', BREVO_FROM_NAME: 'CAIP Alerts' });

  assert.deepEqual(getFromAddress('resend'), { email: 'alerts@caip.app', name: 'CAIP Alerts' });
});

test('a provider-specific sender overrides the shared one', async (t) => {
  harness(t, {
    RESEND_API_KEY: 're_test',
    EMAIL_FROM: 'CAIP Analytics <alerts@caip.app>',
    RESEND_FROM_EMAIL: 'updates@caip.app',
  });

  assert.deepEqual(getFromAddress('resend'), { email: 'updates@caip.app', name: 'CAIP Analytics' });
  assert.deepEqual(getFromAddress('brevo'), { email: 'alerts@caip.app', name: 'CAIP Analytics' });
});

test('sendBatch retries transient faults and records only permanent failures', async (t) => {
  const attempts = new Map();
  harness(t, { RESEND_API_KEY: 're_test' }, ({ body }) => {
    const address = body.to[0];
    const seen = (attempts.get(address) || 0) + 1;
    attempts.set(address, seen);
    if (address === 'blocked@nhs.net') return jsonResponse(400, { message: 'blocked contact' });
    if (address === 'flaky@nhs.net' && seen === 1) return jsonResponse(429, { message: 'rate limited' });
    return jsonResponse(200, { id: `resend-${address}` });
  });

  const recipients = [
    { email: 'ok@nhs.net' },
    { email: 'flaky@nhs.net' },
    { email: 'blocked@nhs.net' },
  ];

  const result = await sendBatch(
    recipients,
    r => ({ to: r.email, subject: 'Update', html: '<p>x</p>' }),
    { delayMs: 0, backoffMs: 1 },
  );

  assert.equal(result.sent, 2);
  assert.equal(result.failed, 1);
  assert.deepEqual(result.failures.map(f => f.email), ['blocked@nhs.net']);
  assert.equal(attempts.get('flaky@nhs.net'), 2, 'the rate-limited recipient should be retried once');
  assert.equal(attempts.get('blocked@nhs.net'), 1, 'a 400 must not be retried');
});
