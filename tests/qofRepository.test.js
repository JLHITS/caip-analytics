import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  QofDataError, clearQofRepository, loadQofDirectory, loadQofNetwork, loadQofPractice, searchQofPractices,
} from '../src/data/qofRepository.js';

const originalFetch = globalThis.fetch;
let requests;
const serve = (override = () => null) => {
  requests = [];
  globalThis.fetch = async (url) => {
    requests.push(url);
    return override(url) || new Response(readFileSync(new URL(`../public${url}`, import.meta.url)));
  };
};

beforeEach(() => { clearQofRepository(); serve(); });
afterEach(() => { globalThis.fetch = originalFetch; });

test('one practice needs three files, and a neighbour in the same area needs none', async () => {
  const { practice, results, index } = await loadQofPractice('a81001');
  assert.equal(practice.name, 'THE DENSHAM SURGERY');
  assert.ok(practice.pcnName && practice.icbName && practice.postcode);
  assert.equal(index.latest, '2025-26');
  assert.ok(results.current.indicators.DM020.denominator > 0);
  assert.ok(results.previous.indicators.VI001);
  assert.ok(results.similarRates.HYP > 0);
  assert.equal(requests.length, 3);
  const network = await loadQofNetwork(practice.pcnCode);
  assert.ok(network.members.some((member) => member.practice.odsCode === 'A81001'));
  assert.ok(network.members.every((member) => member.practice.pcnCode === practice.pcnCode));
  assert.equal(requests.length, 3);
});

test('practices are found by name, code, postcode and network', async () => {
  const directory = await loadQofDirectory();
  const first = (query) => searchQofPractices(directory, query)[0]?.odsCode;
  const { postcode, pcnName } = directory.byCode.get('A81001');
  assert.equal(first('a81001'), 'A81001');
  assert.equal(first('densham surgery'), 'A81001');
  assert.ok(searchQofPractices(directory, postcode.replace(' ', '')).some((item) => item.odsCode === 'A81001'));
  assert.ok(searchQofPractices(directory, pcnName, 50).some((item) => item.odsCode === 'A81001'));
  assert.deepEqual(searchQofPractices(directory, 'a'), []);
  assert.deepEqual(searchQofPractices(directory, 'zzzzqq'), []);
});

test('failures are typed and can be retried', async () => {
  await assert.rejects(loadQofPractice('Z99999'), (error) => error instanceof QofDataError && error.code === 'unknown-practice');
  clearQofRepository();
  serve(() => new Response('gone', { status: 404 }));
  await assert.rejects(loadQofPractice('A81001'), { code: 'http-error', status: 404 });
  serve(() => new Response('<!DOCTYPE html>'));
  await assert.rejects(loadQofPractice('A81001'), { code: 'invalid-json' });
  serve((url) => (url.endsWith('index.json') ? new Response('{"schema":"other"}') : null));
  await assert.rejects(loadQofPractice('A81001'), { code: 'invalid-index' });
  serve();
  assert.equal((await loadQofPractice('A81001')).practice.odsCode, 'A81001');
});
