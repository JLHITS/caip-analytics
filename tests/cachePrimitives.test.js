import test from 'node:test';
import assert from 'node:assert/strict';

import { AsyncRequestCache, LruCache } from '../src/data/cachePrimitives.js';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

test('AsyncRequestCache deduplicates in-flight work and reuses the completed value', async () => {
  const cache = new AsyncRequestCache();
  const pending = deferred();
  const value = { practices: [] };
  let calls = 0;

  const loader = () => {
    calls += 1;
    return pending.promise;
  };

  const first = cache.get('/data/example.json', loader);
  const second = cache.get('/data/example.json', loader);
  pending.resolve(value);

  const [firstValue, secondValue] = await Promise.all([first, second]);
  assert.equal(calls, 1);
  assert.strictEqual(firstValue, value);
  assert.strictEqual(secondValue, value);

  const cachedValue = await cache.get('/data/example.json', loader);
  assert.equal(calls, 1);
  assert.strictEqual(cachedValue, value);
});

test('aborting one subscriber does not abort shared work needed by another', async () => {
  const cache = new AsyncRequestCache();
  const pending = deferred();
  const firstController = new AbortController();
  let requestSignal;
  let calls = 0;

  const loader = ({ signal }) => {
    calls += 1;
    requestSignal = signal;
    return pending.promise;
  };

  const first = cache.get('shared', loader, { signal: firstController.signal });
  const second = cache.get('shared', loader);
  const firstRejected = assert.rejects(first, { name: 'AbortError' });

  await Promise.resolve();
  firstController.abort();
  await firstRejected;

  assert.equal(calls, 1);
  assert.equal(requestSignal.aborted, false);

  pending.resolve('ok');
  assert.equal(await second, 'ok');
});

test('the underlying request aborts when every subscriber has cancelled', async () => {
  const cache = new AsyncRequestCache();
  const firstController = new AbortController();
  const secondController = new AbortController();
  let calls = 0;
  let underlyingAborts = 0;

  const loader = ({ signal }) => {
    calls += 1;
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        underlyingAborts += 1;
        reject(signal.reason);
      }, { once: true });
    });
  };

  const first = cache.get('cancel-all', loader, { signal: firstController.signal });
  const second = cache.get('cancel-all', loader, { signal: secondController.signal });
  const firstRejected = assert.rejects(first, { name: 'AbortError' });
  const secondRejected = assert.rejects(second, { name: 'AbortError' });

  await Promise.resolve();
  firstController.abort();
  assert.equal(underlyingAborts, 0);
  secondController.abort();

  await Promise.all([firstRejected, secondRejected]);
  assert.equal(underlyingAborts, 1);
  assert.equal(cache.size, 0);

  assert.equal(await cache.get('cancel-all', async () => {
    calls += 1;
    return 'retried';
  }), 'retried');
  assert.equal(calls, 2);
});

test('failed and non-cacheable requests can be retried', async () => {
  const cache = new AsyncRequestCache({ shouldCache: (value) => value.available });
  let calls = 0;

  await assert.rejects(
    cache.get('retry-error', async () => {
      calls += 1;
      throw new Error('temporary failure');
    }),
    /temporary failure/,
  );

  assert.equal(await cache.get('retry-error', async () => {
    calls += 1;
    return { available: true };
  }).then((value) => value.available), true);

  const unavailableLoader = async () => {
    calls += 1;
    return { available: false };
  };
  await cache.get('retry-unavailable', unavailableLoader);
  await cache.get('retry-unavailable', unavailableLoader);

  assert.equal(calls, 4);
});

test('a failing cache predicate rejects subscribers and leaves the key retryable', async () => {
  let shouldThrow = true;
  const cache = new AsyncRequestCache({
    shouldCache: () => {
      if (shouldThrow) throw new Error('predicate failed');
      return true;
    },
  });

  await assert.rejects(
    cache.get('predicate-error', async () => 'first'),
    /predicate failed/,
  );
  assert.equal(cache.size, 0);

  shouldThrow = false;
  assert.equal(await cache.get('predicate-error', async () => 'retried'), 'retried');
  assert.equal(cache.size, 1);
});

test('clear aborts pending subscribers and removes completed values', async () => {
  const cache = new AsyncRequestCache();
  let requestAborted = false;

  const pending = cache.get('pending', ({ signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {
      requestAborted = true;
      reject(signal.reason);
    }, { once: true });
  }));
  const pendingRejected = assert.rejects(pending, { name: 'AbortError' });

  await Promise.resolve();
  cache.clear();
  await pendingRejected;

  assert.equal(requestAborted, true);
  assert.equal(cache.size, 0);
});

test('LruCache refreshes on get and evicts the least recently used value', () => {
  const evictions = [];
  const cache = new LruCache(2, {
    onEvict: (value, key, reason) => evictions.push({ value, key, reason }),
  });

  cache.set('April', 1).set('May', 2);
  assert.equal(cache.get('April'), 1);
  cache.set('June', 3);

  assert.equal(cache.has('May'), false);
  assert.equal(cache.peek('April'), 1);
  assert.equal(cache.peek('June'), 3);
  assert.deepEqual(evictions, [{ value: 2, key: 'May', reason: 'capacity' }]);
  assert.throws(() => new LruCache(0), /positive integer/);
});
