import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  clearDataCache,
  loadWorkforceDefinitions,
} from '../src/data/dataLoader.js';

const originalFetch = globalThis.fetch;

const deferred = () => {
  let resolve;
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

const jsonResponse = (data, { status = 200, onText } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => {
    onText?.();
    return JSON.stringify(data);
  },
});

beforeEach(() => {
  clearDataCache();
});

afterEach(() => {
  clearDataCache();
  globalThis.fetch = originalFetch;
});

test('workforce definitions share fetch and parse while one caller can abort', async () => {
  const responsePending = deferred();
  const firstController = new AbortController();
  let calls = 0;
  let textCalls = 0;
  let requestSignal;

  globalThis.fetch = (url, options) => {
    assert.equal(url, '/data/workforce-definitions.json');
    calls += 1;
    requestSignal = options.signal;
    return responsePending.promise;
  };

  const first = loadWorkforceDefinitions({ signal: firstController.signal });
  const second = loadWorkforceDefinitions();
  const firstRejected = assert.rejects(first, { name: 'AbortError' });

  await Promise.resolve();
  firstController.abort();
  await firstRejected;
  assert.equal(requestSignal.aborted, false);

  responsePending.resolve(jsonResponse(
    { definitions: [{ field: 'role' }] },
    { onText: () => { textCalls += 1; } },
  ));

  const data = await second;
  assert.equal(calls, 1);
  assert.equal(textCalls, 1);
  assert.strictEqual(await loadWorkforceDefinitions(), data);
});

test('unavailable workforce definitions are not cached and can retry', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) return jsonResponse(null, { status: 503 });
    return jsonResponse({ version: 2 });
  };

  assert.equal(await loadWorkforceDefinitions(), null);
  assert.deepEqual(await loadWorkforceDefinitions(), { version: 2 });
  assert.equal(calls, 2);
});

test('clearDataCache forces workforce definitions to refresh', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return jsonResponse({ version: calls });
  };

  assert.deepEqual(await loadWorkforceDefinitions(), { version: 1 });
  assert.deepEqual(await loadWorkforceDefinitions(), { version: 1 });

  clearDataCache();

  assert.deepEqual(await loadWorkforceDefinitions(), { version: 2 });
  assert.equal(calls, 2);
});
