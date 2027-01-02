import test, { before } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildEntityAnalysisRequest,
  buildEntityEvidence,
  buildPracticeAnalysisRequest,
  loadCaipNationalContext,
  loadLatestDataMonth,
} from '../api/_lib/caipNationalData.js';
import { getPreviousMonths } from '../src/utils/caipAnalysisPrompt.js';
import { fetchPublished as fetchImpl, publishSampleData } from './helpers/nationalData.js';
import { sampleCodes } from './helpers/nationalMonths.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const ORIGIN = 'https://caip.app';
const PRACTICES = 24;
let contextPromise;
const loadContext = () => {
  contextPromise ||= loadCaipNationalContext({ origin: ORIGIN, fetchImpl });
  return contextPromise;
};

// Four busier and busier months for 24 practices in three networks.
before(async () => {
  const db = await createTestDatabase();
  await publishSampleData(db, ['2026-03', '2026-04', '2026-05', '2026-06'], (position) => ({
    codes: sampleCodes(PRACTICES), scale: 10 + position,
  }));
});

test('scheduled runs read the newest published month and the three months before it', async () => {
  const latest = await loadLatestDataMonth({ origin: ORIGIN, fetchImpl });
  assert.deepEqual(latest, { id: '2026-06', label: 'June 2026' });

  const context = await loadContext();
  assert.equal(context.month, latest.label);
  assert.deepEqual(context.history.map(item => item.label), getPreviousMonths(latest.label, 3));
  assert.equal(context.practiceByOds.size, PRACTICES);
  assert.equal(context.nationalArrays.gpApptsPer1000.length, PRACTICES);
  assert.ok(context.nationalArrays.patientsPerGpWte.length > 20, 'workforce benchmarks are included');
});

test('a practice prompt is complete, with percentiles, trends and the figures for its email', async () => {
  const context = await loadContext();
  const odsCode = 'D00012';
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

test('a PCN prompt pools its member practices and benchmarks against other PCNs', async () => {
  const context = await loadContext();
  const practice = context.practiceByOds.get('D00012');
  const code = `PCN-${practice.pcnCode}`;
  const members = [...context.practiceByOds.values()].filter(item => item.pcnCode === practice.pcnCode);
  const request = buildEntityAnalysisRequest(context, code);

  assert.equal(request.entityType, 'pcn');
  assert.equal(request.odsCode, code);
  assert.match(request.userPrompt, /^Analyse this Primary Care Network's \(PCN\) demand and capacity/);
  assert.ok(request.userPrompt.includes(`Member practices: ${members.length}`));
  const listSize = members.reduce((sum, item) => sum + (item.listSize || 0), 0);
  assert.ok(request.userPrompt.includes(`Combined list size: ${listSize.toLocaleString()}`));
  members.forEach(member => assert.ok(request.userPrompt.includes(`(${member.odsCode}): list size`), member.odsCode));
  assert.doesNotMatch(request.userPrompt, /\{\{|undefined|NaN|Practice name:/);
  assert.match(request.userPrompt, /- GP appointments per 1000 patients: (Stable|Increasing|Decreasing)/, 'PCN history gives a trend');
  assert.ok(request.evidence.length >= 10);

  // Figures alone (used when archiving) match the figures in the full request.
  assert.deepEqual(buildEntityEvidence(context, code), request.evidence);
  assert.deepEqual(buildEntityEvidence(context, practice.odsCode), buildEntityAnalysisRequest(context, practice.odsCode).evidence);
  assert.equal(buildEntityAnalysisRequest(context, 'PCN-U99999'), null);
  assert.equal(buildEntityEvidence(context, 'PCN-U99999'), null);
});
