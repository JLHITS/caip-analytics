import test from 'node:test';
import assert from 'node:assert/strict';
import { createTemplateHandler, generationUsage } from '../api/systmone-template.js';
import { validateExport } from '../api/_lib/systmOneTemplate.js';

const plan = { name: 'Asthma review', description: 'Review', category: 'Respiratory', summary: 'Asthma review draft', assumptions: ['England'], reviewNotes: ['Verify applicable QOF specification'], pages: [{ name: 'Review', sections: [{ title: 'Review', fields: [{ type: 'catalogueField', fieldId: 'qof.REV_COD' }] }] }] };
function response() { return { statusCode: 200, headers: {}, setHeader(name, value) { this.headers[name] = value; }, status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; } }; }
const req = (body = { prompt: 'Create an asthma review template' }) => ({ method: 'POST', body, headers: { 'sec-fetch-site': 'same-origin' } });
const completed = () => ({ ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(plan) }] }] }) });
const logger = { error() {} };

test('authentication rejects a request before any paid API call', async () => {
  let calls = 0;
  const handler = createTemplateHandler({ authenticate: async (_, res) => { res.status(403).json({ error: 'Forbidden' }); return null; }, fetchImpl: async () => { calls++; } });
  const res = response();
  await handler(req(), res);
  assert.equal(res.statusCode, 403);
  assert.equal(calls, 0);
  const realRes = response();
  await createTemplateHandler()(req(), realRes);
  assert.equal(realRes.statusCode, 401);
});

test('admin generation uses CAIP existing key and structured output and returns a validated downloadable export', async () => {
  let request;
  const handler = createTemplateHandler({ authenticate: async () => ({ uid: 'admin' }), env: { OPENAI_KEY: 'test-secret', OPENAI_MODEL: 'existing-model' }, logger, fetchImpl: async (url, options) => { request = { url, options, body: JSON.parse(options.body) }; return completed(); } });
  const res = response();
  await handler(req(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(request.body.model, 'existing-model');
  assert.equal(request.options.headers.Authorization, 'Bearer test-secret');
  assert.equal(request.body.text.format.type, 'json_schema');
  assert.equal(request.body.text.format.strict, true);
  assert.equal(request.body.store, false);
  assert.equal(request.body.reasoning.effort, 'low');
  assert.ok(request.body.text.format.schema.$defs.control.anyOf);
  assert.match(request.body.instructions, /OFFICIAL_QOF_SOURCE_JSON/);
  assert.match(request.body.instructions, /AST015/);
  assert.match(request.body.instructions, /2026\/27/);
  assert.ok(res.body.template.qof.codingReferences.length);
  assert.equal(validateExport(res.body.template.xml), true);
  assert.ok(res.body.template.filename.endsWith('.xml'));
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
});

test('invalid prompts, malformed JSON and wrong methods never call OpenAI', async () => {
  let calls = 0;
  const handler = createTemplateHandler({ authenticate: async () => ({}), env: { OPENAI_KEY: 'test-secret' }, fetchImpl: async () => { calls++; } });
  for (const body of [null, '{bad json', {}, { prompt: [] }, { prompt: 'short' }, { prompt: 'x'.repeat(6001) }]) {
    const res = response();
    await handler(req(body), res);
    assert.equal(res.statusCode, 400);
  }
  const res = response();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, 'POST');
  assert.equal(calls, 0);
});

test('missing key, upstream failures, incomplete output, refusals and invalid plans produce useful errors without leaking upstream details', async () => {
  const cases = [
    { env: {}, expected: 503 },
    { result: { ok: false, status: 429 }, expected: 429 },
    { result: { ok: false, status: 401 }, expected: 502 },
    { result: { ok: true, json: async () => ({ status: 'incomplete' }) }, expected: 502 },
    { result: { ok: true, json: async () => ({ output: [{ content: [{ type: 'refusal' }] }] }) }, expected: 422 },
    { result: { ok: true, json: async () => ({ status: 'completed', output: [] }) }, expected: 502 },
    { throws: true, expected: 502 },
  ];
  for (const item of cases) {
    const res = response();
    await createTemplateHandler({ authenticate: async () => ({}), env: item.env || { OPENAI_KEY: 'secret-not-for-clients' }, logger, fetchImpl: async () => { if (item.throws) throw new Error('secret-not-for-clients'); return item.result; } })(req(), res);
    assert.equal(res.statusCode, item.expected);
    assert.equal(typeof res.body.error, 'string');
    assert.doesNotMatch(JSON.stringify(res.body), /secret-not-for-clients/);
  }
});

test('an admin can trial only allowed models without changing the configured default', async () => {
  const calls = [];
  const handler = createTemplateHandler({ authenticate: async () => ({}), env: { OPENAI_KEY: 'test-secret', OPENAI_MODEL: 'gpt-6.1-sol' }, logger, fetchImpl: async (_, options) => { calls.push(JSON.parse(options.body)); return completed(); } });
  for (const model of ['gpt-6-luna', 'default']) {
    const res = response();
    await handler(req({ prompt: 'Create an asthma review template', model }), res);
    assert.equal(res.statusCode, 200);
  }
  assert.deepEqual(calls.map((call) => call.model), ['gpt-6-luna', 'gpt-6.1-sol']);
  const res = response();
  await handler(req({ prompt: 'Create an asthma review template', model: 'arbitrary-model' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(calls.length, 2);
});

test('usage includes cached input and reasoning once, with model-specific cost estimates', () => {
  const data = { usage: { input_tokens: 30000, input_tokens_details: { cached_tokens: 20000 }, output_tokens: 10000, output_tokens_details: { reasoning_tokens: 2000 } } };
  const sol = generationUsage(data, 'gpt-6.1-sol', 42000);
  const luna = generationUsage(data, 'gpt-6-luna', 42000);
  assert.equal(sol.estimatedCostUsd, 0.122);
  assert.equal(luna.estimatedCostUsd, 0.0062);
  assert.equal(sol.reasoningTokens, 2000);
  assert.equal(sol.durationMs, 42000);
  assert.equal(generationUsage(data, 'unknown-model', 1).estimatedCostUsd, null);
  assert.equal(generationUsage({}, 'gpt-6-luna', 1), null);
});

test('a Luna diabetes plan is completed from verified server fields and includes source eligibility text in its export', async () => {
  const sparsePlan = { ...plan, pages: [{ name: 'Review', sections: [{ title: 'Foot review', fields: [{ type: 'catalogueField', fieldId: 'diabetes.foot.left' }] }] }] };
  const res = response();
  await createTemplateHandler({ authenticate: async () => ({}), env: { OPENAI_KEY: 'test-secret' }, logger, fetchImpl: async () => ({ ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(sparsePlan) }] }] }) }) })(req({ prompt: 'Create all diabetes QOF requirements', model: 'gpt-6-luna' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.template.qof.coverage.requiredFieldIds.length, 14);
  assert.ok(res.body.template.qof.coverage.addedFieldIds.includes('diabetes.foot.right'));
  assert.match(res.body.template.xml, /text="Right foot risk classification"/);
  assert.match(res.body.template.xml, /79 years and under without moderate or severe frailty/);
  assert.equal(validateExport(res.body.template.xml), true);
});

test('a timeout, output limit and network failure have distinguishable errors without exposing secrets', async () => {
  for (const [name, status, message] of [['TimeoutError', 504, /260-second/], ['AbortError', 504, /260-second/], ['TypeError', 502, /connection to OpenAI/]]) {
    const res = response();
    await createTemplateHandler({ authenticate: async () => ({}), env: { OPENAI_KEY: 'test-secret' }, logger, fetchImpl: async () => { const error = new Error('secret upstream details'); error.name = name; throw error; } })(req(), res);
    assert.equal(res.statusCode, status);
    assert.match(res.body.error, message);
    assert.doesNotMatch(res.body.error, /secret/);
  }
  const res = response();
  await createTemplateHandler({ authenticate: async () => ({}), env: { OPENAI_KEY: 'test-secret' }, logger, fetchImpl: async () => ({ ok: true, json: async () => ({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }) }) })(req(), res);
  assert.match(res.body.error, /output limit/);
});
