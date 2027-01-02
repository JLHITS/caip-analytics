import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cancelResponse,
  createBackgroundResponse,
  createResponse,
  extractResponseText,
  getCaipAiConfig,
  retrieveResponse,
  supportsDiscountedWindow,
  summariseUsage,
} from '../api/_lib/openaiBackground.js';

const ok = data => ({ ok: true, status: 200, json: async () => data });
const fail = (status, error) => ({ ok: false, status, json: async () => ({ error }) });

test('background requests ask for the discounted completion window on Standard processing', async () => {
  const calls = [];
  const result = await createBackgroundResponse({
    apiKey: 'sk-test',
    model: 'gpt-6.2-astra',
    instructions: 'SYSTEM',
    input: 'USER',
    reasoningEffort: 'high',
    maxOutputTokens: 25000,
    completionWindow: '8h',
    metadata: { caip_run: '2026-10-abc', ods_code: 'A81002' },
    fetchImpl: async (url, options) => {
      calls.push({ url, options, body: JSON.parse(options.body) });
      return ok({ id: 'resp_1', status: 'queued' });
    },
  });

  assert.deepEqual(result, { id: 'resp_1', status: 'queued', completionWindow: '8h', windowFallback: false });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-test');
  assert.deepEqual(calls[0].body, {
    model: 'gpt-6.2-astra',
    input: 'USER',
    background: true,
    store: true,
    instructions: 'SYSTEM',
    reasoning: { effort: 'high' },
    max_output_tokens: 25000,
    metadata: { caip_run: '2026-10-abc', ods_code: 'A81002' },
    background_options: { completion_window: '8h' },
    service_tier: 'default',
  });
});

test('the default window sends a plain background request', async () => {
  let body;
  await createBackgroundResponse({
    apiKey: 'sk-test', model: 'gpt-5.4', input: 'USER', completionWindow: 'soonest',
    fetchImpl: async (_, options) => { body = JSON.parse(options.body); return ok({ id: 'resp_2', status: 'queued' }); },
  });
  assert.equal(body.background, true);
  assert.equal('background_options' in body, false);
  assert.equal('service_tier' in body, false);
});

test('a model outside the beta falls back to the default window instead of failing the run', async () => {
  const bodies = [];
  const result = await createBackgroundResponse({
    apiKey: 'sk-test', model: 'gpt-5.4', input: 'USER', completionWindow: '8h',
    fetchImpl: async (_, options) => {
      bodies.push(JSON.parse(options.body));
      return bodies.length === 1
        ? fail(400, { message: 'completion_window is not supported for this model', param: 'background_options.completion_window' })
        : ok({ id: 'resp_3', status: 'queued' });
    },
  });
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0].background_options, { completion_window: '8h' });
  assert.equal('background_options' in bodies[1], false);
  assert.equal(result.windowFallback, true);
  assert.equal(result.completionWindow, 'soonest');
  assert.match(result.windowError, /not supported/);
});

test('other request errors are reported, with retryable set for rate limits and outages', async () => {
  await assert.rejects(
    createBackgroundResponse({
      apiKey: 'sk-test', model: 'gpt-6.2-astra', input: 'USER',
      fetchImpl: async () => fail(400, { message: 'Invalid input', code: 'invalid_value' }),
    }),
    error => error.status === 400 && error.retryable === false && /Invalid input/.test(error.message),
  );
  await assert.rejects(
    createBackgroundResponse({
      apiKey: 'sk-test', model: 'gpt-6.2-astra', input: 'USER',
      fetchImpl: async () => fail(429, { message: 'Batch queue limit reached' }),
    }),
    error => error.status === 429 && error.retryable === true,
  );
});

test('a request that someone waits for is neither in the background nor given a window', async () => {
  const calls = [];
  const response = await createResponse({
    apiKey: 'sk-test', model: 'gpt-5.4', instructions: 'SYSTEM', input: 'USER', reasoningEffort: 'xhigh', maxOutputTokens: 100, timeoutMs: 1000,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return ok({ id: 'resp_1', status: 'completed', output_text: 'Done' }); },
  });
  assert.equal(response.output_text, 'Done');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    model: 'gpt-5.4', input: 'USER', store: true, instructions: 'SYSTEM', reasoning: { effort: 'xhigh' }, max_output_tokens: 100,
  });
});

test('a connection that breaks is only worth trying again if nothing can have been sent', async () => {
  const breakWith = (code) => async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code } }); };
  for (const [code, retryable] of [['ENOTFOUND', true], ['UND_ERR_CONNECT_TIMEOUT', true], ['UND_ERR_SOCKET', false], ['ECONNRESET', false]]) {
    await assert.rejects(
      createResponse({ apiKey: 'sk-test', model: 'gpt-5.4', input: 'USER', fetchImpl: breakWith(code) }),
      error => !error.status && error.retryable === retryable && error.message.endsWith(code),
      code,
    );
  }
  await assert.rejects(
    createResponse({
      apiKey: 'sk-test', model: 'gpt-5.4', input: 'USER', timeoutMs: 5,
      fetchImpl: (url, { signal }) => new Promise((_, reject) => {
        const connection = setTimeout(() => {}, 1000);
        signal.addEventListener('abort', () => { clearTimeout(connection); reject(signal.reason); });
      }),
    }),
    error => error.retryable === false && /timeout/.test(error.message),
  );
});

test('responses are fetched and cancelled by their id', async () => {
  const calls = [];
  const fetchImpl = async (url, { method, headers }) => { calls.push([method, url, headers.Authorization]); return ok({ status: 'completed' }); };
  await retrieveResponse({ apiKey: 'sk-test', id: 'resp/1', fetchImpl });
  assert.deepEqual(await cancelResponse({ apiKey: 'sk-test', id: 'resp_2', fetchImpl }), { status: 'completed' });
  assert.deepEqual(calls, [
    ['GET', 'https://api.openai.com/v1/responses/resp%2F1', 'Bearer sk-test'],
    ['POST', 'https://api.openai.com/v1/responses/resp_2/cancel', 'Bearer sk-test'],
  ]);
});

test('the AI configuration shows models and settings but never the key', () => {
  const config = getCaipAiConfig({
    OPENAI_KEY: 'sk-secret',
    OPENAI_MODEL: 'gpt-6.2-astra',
    OPENAI_REASONING_EFFORT: 'xhigh',
  });
  assert.equal(config.apiKeyConfigured, true);
  assert.equal(config.onDemand.model, 'gpt-6.2-astra');
  assert.equal(config.onDemand.modelSource, 'OPENAI_MODEL');
  assert.equal(config.onDemand.reasoningEffort, 'xhigh');
  assert.equal(config.onDemand.maxOutputTokens, 25000);
  assert.equal(config.scheduled.model, 'gpt-6.2-astra');
  assert.equal(config.scheduled.completionWindow, '8h');
  assert.equal(config.scheduled.discountPct, 40);
  assert.equal(config.scheduled.windowSupported, true);
  assert.doesNotMatch(JSON.stringify(config), /sk-secret/);

  const defaults = getCaipAiConfig({});
  assert.equal(defaults.apiKeyConfigured, false);
  assert.equal(defaults.onDemand.model, 'gpt-5.4');
  assert.equal(defaults.onDemand.modelSource, 'default');
  assert.equal(defaults.scheduled.windowSupported, false);

  const overridden = getCaipAiConfig({ OPENAI_MODEL: 'gpt-5.4', CAIP_SCHEDULED_MODEL: 'gpt-6-luna', CAIP_SCHEDULED_COMPLETION_WINDOW: '2h' });
  assert.equal(overridden.scheduled.model, 'gpt-6-luna');
  assert.equal(overridden.scheduled.modelSource, 'CAIP_SCHEDULED_MODEL');
  assert.equal(overridden.scheduled.completionWindow, '2h');
  assert.equal(overridden.scheduled.discountPct, 30);

  assert.equal(getCaipAiConfig({ CAIP_SCHEDULED_COMPLETION_WINDOW: '24h' }).scheduled.completionWindow, '8h');
});

test('discounted windows are recognised for the beta models and their snapshots only', () => {
  assert.equal(supportsDiscountedWindow('gpt-6.2-astra'), true);
  assert.equal(supportsDiscountedWindow('GPT-6.2-Sol'), true);
  assert.equal(supportsDiscountedWindow('gpt-6.1-terra-2026-11-01'), true);
  assert.equal(supportsDiscountedWindow('gpt-6-luna'), true);
  assert.equal(supportsDiscountedWindow('gpt-6.2-astral'), false);
  assert.equal(supportsDiscountedWindow('gpt-5.4'), false);
});

test('response text and usage are read from a completed response', () => {
  const response = {
    status: 'completed',
    output: [
      { type: 'reasoning', summary: [] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '## Whats working well\n- Good' }] },
    ],
    usage: { input_tokens: 4000, input_tokens_details: { cached_tokens: 1200 }, output_tokens: 3000, output_tokens_details: { reasoning_tokens: 2000 } },
  };
  assert.equal(extractResponseText(response), '## Whats working well\n- Good');
  assert.equal(extractResponseText({ output_text: '  Direct  ' }), 'Direct');
  assert.deepEqual(summariseUsage(response), { inputTokens: 4000, cachedInputTokens: 1200, outputTokens: 3000, reasoningTokens: 2000 });
});
