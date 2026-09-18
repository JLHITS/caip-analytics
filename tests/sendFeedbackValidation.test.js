import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';

import handler from '../api/send-feedback.js';

const EMAIL_ENV_KEYS = ['RESEND_API_KEY', 'BREVO_API_KEY', 'EMAIL_PROVIDER', 'EMAIL_FROM'];

/** Configure a provider and answer every outbound send with a 200. */
function harness(t) {
  const originalEnv = {};
  for (const key of EMAIL_ENV_KEYS) {
    originalEnv[key] = process.env[key];
    delete process.env[key];
  }
  process.env.RESEND_API_KEY = 're_test';
  process.env.EMAIL_FROM = 'noreply@caip.app';

  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push({ url, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({ id: 'resend-1' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const key of EMAIL_ENV_KEYS) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  });

  return sent;
}

const post = async (body) => {
  const res = {
    statusCode: null,
    payload: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end() { return this; },
  };
  await handler({ method: 'POST', headers: {}, body }, res);
  return res;
};

test('feedback from an NHS organisation sub-domain is accepted', async (t) => {
  const sent = harness(t);

  const res = await post({
    feedbackType: 'Bug Report',
    name: 'George Gilby',
    email: 'george.gilby@stoke.nhs.uk',
    message: 'Online consultation figures look wrong.',
  });

  assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].body.reply_to, ['George Gilby <george.gilby@stoke.nhs.uk>']);
});

test('feedback from NHSmail is still accepted', async (t) => {
  const sent = harness(t);

  const res = await post({
    feedbackType: 'Bug Report',
    email: 'george.gilby@nhs.net',
    message: 'Hello.',
  });

  assert.equal(res.statusCode, 200);
  assert.equal(sent.length, 1);
});

test('feedback from a non-NHS address is rejected before any send', async (t) => {
  const sent = harness(t);

  const res = await post({
    feedbackType: 'Bug Report',
    email: 'someone@gmail.com',
    message: 'Hello.',
  });

  assert.equal(res.statusCode, 400);
  assert.match(res.payload.error, /NHS email address/);
  assert.equal(sent.length, 0);
});

test('a look-alike domain is rejected before any send', async (t) => {
  const sent = harness(t);

  const res = await post({
    feedbackType: 'Bug Report',
    email: 'someone@stoke.nhs.uk.example.com',
    message: 'Hello.',
  });

  assert.equal(res.statusCode, 400);
  assert.equal(sent.length, 0);
});

test('feedback without an email address is still accepted', async (t) => {
  const sent = harness(t);

  const res = await post({ feedbackType: 'General Feedback', message: 'Anonymous note.' });

  assert.equal(res.statusCode, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.reply_to, undefined);
});
