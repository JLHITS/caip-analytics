import test from 'node:test';
import assert from 'node:assert/strict';

import { createCaipAdminHandler } from '../api/caip-admin.js';
import { createSchedulerTickHandler } from '../api/caip-scheduler-tick.js';
import { SchedulerError } from '../api/_lib/caipScheduler.js';

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
}

async function call(handler, req) {
  const res = response();
  await handler(req, res);
  return res;
}

const admin = async () => ({ uid: 'u1', email: 'admin@nhs.net', admin: true });
const refuse = async (_req, res) => { res.status(401).json({ error: 'Administrator sign-in is required.' }); return null; };

test('admin endpoints require an administrator', async () => {
  const handler = createCaipAdminHandler({ authenticate: refuse, scheduler: {} });
  const res = await call(handler, { method: 'GET', query: {}, headers: {} });
  assert.equal(res.statusCode, 401);
});

test('the AI configuration view shows the model from the environment but never the key', async () => {
  const handler = createCaipAdminHandler({
    authenticate: admin,
    scheduler: {},
    env: { OPENAI_KEY: 'sk-live-secret', OPENAI_MODEL: 'gpt-6.2-sol', OPENAI_REASONING_EFFORT: 'medium' },
  });
  const res = await call(handler, { method: 'GET', query: { view: 'config' }, headers: {} });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.config.onDemand.model, 'gpt-6.2-sol');
  assert.equal(res.body.config.onDemand.reasoningEffort, 'medium');
  assert.equal(res.body.config.scheduled.completionWindow, '8h');
  assert.equal(res.body.config.apiKeyConfigured, true);
  assert.doesNotMatch(JSON.stringify(res.body), /sk-live-secret/);
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
});

test('starting a run passes the administrator and month through, and scheduler errors keep their status', async () => {
  const calls = [];
  const scheduler = {
    startRun: async (args) => {
      calls.push(args);
      if (args.force) return { runId: '2026-10-abcd1234', month: 'October 2026' };
      throw new SchedulerError('A run for October 2026 has already been started.', 'run-exists', 409);
    },
  };
  const handler = createCaipAdminHandler({ authenticate: admin, scheduler, logger: { info() {}, error() {} } });

  const conflict = await call(handler, { method: 'POST', headers: {}, body: { action: 'start-run', month: 'October 2026' } });
  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.body.code, 'run-exists');

  const forced = await call(handler, { method: 'POST', headers: {}, body: { action: 'start-run', month: 'October 2026', force: true } });
  assert.equal(forced.statusCode, 200);
  assert.equal(forced.body.run.runId, '2026-10-abcd1234');
  assert.deepEqual(calls[1], { month: 'October 2026', triggeredBy: 'admin@nhs.net', force: true, popularCount: 0 });

  const popular = await call(handler, { method: 'POST', headers: {}, body: { action: 'start-run', month: 'October 2026', force: true, popularCount: 25 } });
  assert.equal(popular.statusCode, 200);
  assert.equal(calls.at(-1).popularCount, 25);
  const tooMany = await call(handler, { method: 'POST', headers: {}, body: { action: 'start-run', month: 'October 2026', force: true, popularCount: 5000 } });
  assert.equal(tooMany.statusCode, 400);

  const badMonth = await call(handler, { method: 'POST', headers: {}, body: { action: 'start-run', month: 'Oct 26' } });
  assert.equal(badMonth.statusCode, 400);
  const badRun = await call(handler, { method: 'POST', headers: {}, body: { action: 'cancel-run', runId: '../x' } });
  assert.equal(badRun.statusCode, 400);
});

test('the cron tick requires CRON_SECRET when one is configured', async () => {
  let ticks = 0;
  const scheduler = { advance: async () => { ticks += 1; return { idle: true }; } };
  const secured = createSchedulerTickHandler({ scheduler, env: { CRON_SECRET: 's3cret' }, logger: { info() {}, error() {} } });

  const anonymous = await call(secured, { method: 'GET', headers: {} });
  assert.equal(anonymous.statusCode, 401);
  const wrong = await call(secured, { method: 'GET', headers: { authorization: 'Bearer nope' } });
  assert.equal(wrong.statusCode, 401);
  const vercel = await call(secured, { method: 'GET', headers: { authorization: 'Bearer s3cret' } });
  assert.equal(vercel.statusCode, 200);
  assert.deepEqual(vercel.body, { idle: true });
  assert.equal(ticks, 1);

  const open = createSchedulerTickHandler({ scheduler, env: {}, logger: { info() {}, error() {} } });
  assert.equal((await call(open, { method: 'GET', headers: {} })).statusCode, 200);
});
