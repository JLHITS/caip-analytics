import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  buildPracticeAnalysisRequest,
  loadCaipNationalContext,
  loadLatestDataMonth,
} from '../api/_lib/caipNationalData.js';
import { getPreviousMonths } from '../src/utils/caipAnalysisPrompt.js';

// Serves the committed v2 artifacts as if they came from the deployed site.
const fetchImpl = async (url) => {
  const { pathname } = new URL(url);
  try {
    const text = await readFile(new URL(`../public${pathname}`, import.meta.url), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const ORIGIN = 'https://caip.app';
let contextPromise;
const loadContext = () => {
  contextPromise ||= loadCaipNationalContext({ origin: ORIGIN, fetchImpl });
  return contextPromise;
};

test('scheduled runs read the newest published month and the three months before it', async () => {
  const index = JSON.parse(await readFile(new URL('../public/data/v2/appointments/index.json', import.meta.url), 'utf8'));
  const latest = await loadLatestDataMonth({ origin: ORIGIN, fetchImpl });
  assert.equal(latest.id, index.latest);

  const context = await loadContext();
  assert.equal(context.month, latest.label);
  assert.deepEqual(context.history.map(item => item.label), getPreviousMonths(latest.label, 3));
  assert.ok(context.practiceByOds.size > 5000);
  assert.ok(context.nationalArrays.gpApptsPer1000.length > 5000);
  assert.ok(context.nationalArrays.patientsPerGpWte.length > 4000, 'workforce benchmarks are included');
});

test('a practice prompt is complete, with percentiles, trends and the figures for its email', async () => {
  const context = await loadContext();
  const odsCode = context.practiceByOds.has('A81002') ? 'A81002' : [...context.practiceByOds.keys()][0];
  const practice = context.practiceByOds.get(odsCode);
  const request = buildPracticeAnalysisRequest(context, odsCode.toLowerCase());

  assert.equal(request.odsCode, odsCode);
  assert.equal(request.month, context.month);
  assert.match(request.systemPrompt, /Whats working well/);
  assert.ok(request.userPrompt.includes(`Practice name: ${practice.gpName}`));
  assert.ok(request.userPrompt.includes(`Practice list size: ${practice.listSize.toLocaleString()}`));
  assert.doesNotMatch(request.userPrompt, /\{\{|undefined|NaN/);
  assert.match(request.userPrompt, /GP appointments per 1000 patients\n {2}Value=\d+\.\d{2}, Percentile=\d+/);
  assert.match(request.userPrompt, /- GP appointments per 1000 patients: (Stable|Increasing|Decreasing)/, 'three prior months give a trend');
  assert.ok(request.evidence.length >= 10);
  request.evidence.forEach((metric) => {
    assert.ok(Number.isFinite(metric.value), metric.key);
    assert.ok(metric.percentile >= 0 && metric.percentile <= 100, metric.key);
  });

  assert.equal(buildPracticeAnalysisRequest(context, 'Z99999'), null);
});

test('only the site’s own data paths are fetched', async () => {
  const requested = [];
  const spy = async (url) => {
    requested.push(url);
    return { ok: true, status: 200, json: async () => ({ latest: '2026-10', months: [{ id: '2026-10', label: 'October 2026', snapshot: { url: '/data/../secrets.json' } }] }) };
  };
  await assert.rejects(
    loadCaipNationalContext({ origin: ORIGIN, fetchImpl: spy }),
    error => error.code === 'invalid-path',
  );
  assert.ok(requested.every(url => url.startsWith(`${ORIGIN}/data/v2/`)));
});
