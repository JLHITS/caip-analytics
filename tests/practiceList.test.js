import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { loadPracticeList, searchPracticeList } from '../src/data/practiceList.js';

const FILES = {
  '/data/v2/population/index.json': { practices: { url: '/data/v2/population/practices/2026-10.abc.json' } },
  '/data/v2/population/practices/2026-10.abc.json': {
    practices: [['A81001', 'TS18 1HU', 3774], ['B81002', null, 1000], ['C81003', 'NG2 7PG', 9000]],
  },
};

afterEach(() => mock.restoreAll());

test('a list that fails to load is asked for again next time', async () => {
  mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 503 }));
  await assert.rejects(loadPracticeList(), /could not be loaded \(HTTP 503\)/);
  mock.restoreAll();

  const fetched = mock.method(globalThis, 'fetch', async (url) => ({ ok: true, json: async () => FILES[url] }));
  assert.equal((await loadPracticeList()).length, 3);
  await loadPracticeList();
  assert.equal(fetched.mock.callCount(), 2);
});

test('practices are found by part of their code or postcode', async () => {
  const codes = async (query, limit) => (await searchPracticeList(query, limit)).map(({ odsCode }) => odsCode);
  assert.deepEqual(await codes('ts18'), ['A81001']);
  assert.deepEqual(await codes('810'), ['A81001', 'B81002', 'C81003']);
  assert.deepEqual(await codes('810', 2), ['A81001', 'B81002']);
  assert.deepEqual(await codes('a'), []);
  assert.deepEqual(await searchPracticeList('b81'), [{ odsCode: 'B81002', postcode: '', population: 1000 }]);
});
