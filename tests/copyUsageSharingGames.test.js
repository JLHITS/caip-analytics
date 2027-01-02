import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { brotliDecompress } from 'node:zlib';
import LZString from 'lz-string';
import { openShare } from '../api/_lib/shares.js';
import { recordLookUp, usageTotals } from '../api/_lib/usage.js';
import { COLLECTIONS } from '../scripts/firestore-copy/index.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const at = (day) => new Date(`${day}T09:30:00Z`);
const inDays = (days) => new Date(Date.now() + days * 86_400_000);
const jobFor = (collection) => COLLECTIONS.find((job) => job.collection === collection);

/** Copies documents the way the script does. Returns how many were left out and how many rows there are now. */
async function copy(collection, documents) {
  const { save, held } = jobFor(collection);
  const leftOut = await save(db, documents.map(({ id, ...data }) => ({ id, path: `${collection}/${id}`, data })));
  const { rows: [{ count }] } = await db.query(`SELECT count(*) AS count FROM ${held}`);
  return { leftOut: leftOut || 0, rows: count };
}
const all = async (sql) => (await db.query(sql)).rows;

test('usage events are copied once, whatever fields they have', async () => {
  const events = [
    { id: 'a', createdAt: at('2026-09-01'), eventType: 'national_lookup', odsCode: 'A12345', gpName: ' Oak Surgery ', pcnName: '', icbName: 'North ICB' },
    { id: 'b', createdAt: at('2026-09-02'), odsCode: 'B12345' },
    { id: 'c', createdAt: at('2026-09-03'), eventType: 'local_tool', tool: 'gsf', action: 'rpt_downloaded', surface: 'guide', source: '', system: 'emis' },
    { id: 'd', createdAt: at('2026-09-04'), eventType: 'local_tool', tool: 7, action: null },
    { id: 'e', createdAt: at('2026-09-05'), eventType: 'national_lookup', odsCode: '', gpName: 'Nul\0l' },
  ];
  assert.deepEqual(await copy('usageEvents', events), { leftOut: 0, rows: 5 });
  assert.deepEqual(await copy('usageEvents', events), { leftOut: 0, rows: 5 });
  assert.deepEqual(
    await all('SELECT created_at, kind, ods_code, practice_name, pcn_name, icb_name, month FROM app.usage_events ORDER BY created_at'),
    [
      { created_at: at('2026-09-01'), kind: 'look_up', ods_code: 'A12345', practice_name: 'Oak Surgery', pcn_name: null, icb_name: 'North ICB', month: null },
      { created_at: at('2026-09-02'), kind: 'look_up', ods_code: 'B12345', practice_name: null, pcn_name: null, icb_name: null, month: null },
      { created_at: at('2026-09-05'), kind: 'look_up', ods_code: null, practice_name: 'Null', pcn_name: null, icb_name: null, month: null },
    ],
  );
  assert.deepEqual(await all('SELECT tool, action, surface, source, system FROM app.tool_events ORDER BY created_at'), [
    { tool: 'gsf', action: 'rpt_downloaded', surface: 'guide', source: null, system: 'emis' },
    { tool: 'unknown', action: 'unknown', surface: null, source: null, system: null },
  ]);
});

test('analyses are copied once, by people and by the monthly runs, and an undated one is counted', async () => {
  const events = [
    { id: 'a', createdAt: at('2026-10-02'), odsCode: 'A12345', practiceName: 'Oak Surgery', pcnName: 'North PCN', icbName: 'North ICB', month: 'September 2026', scope: 'month', promptVersion: '6.1' },
    { id: 'b', createdAt: at('2026-10-01'), odsCode: 'B12345', practiceName: 'B12345', month: 'September 2026', scope: 'month', promptVersion: '6.1', source: 'scheduled' },
    { id: 'c', odsCode: 'C12345', practiceName: 'Pine Surgery' },
  ];
  assert.deepEqual(await copy('analysisEvents', events), { leftOut: 1, rows: 2 });
  // One that was written earlier but arrived later is still picked up.
  events.push({ id: 'd', createdAt: at('2026-09-30'), odsCode: 'A12345', practiceName: 'Oak Surgery' });
  assert.deepEqual(await copy('analysisEvents', events), { leftOut: 1, rows: 3 });
  assert.deepEqual(
    await all(`SELECT ods_code, practice_name, icb_name, month, scope, prompt_version, source
      FROM app.usage_events WHERE kind = 'analysis' ORDER BY created_at DESC LIMIT 2`),
    [
      { ods_code: 'A12345', practice_name: 'Oak Surgery', icb_name: 'North ICB', month: 'September 2026', scope: 'month', prompt_version: '6.1', source: null },
      { ods_code: 'B12345', practice_name: 'B12345', icb_name: null, month: 'September 2026', scope: 'month', prompt_version: '6.1', source: 'scheduled' },
    ],
  );
});

test('the lifetime counters take the larger figure and never go back', async () => {
  const global = { id: 'global', totalChecks: 18_250, totalAnalyses: 940, updatedAt: at('2026-10-01') };
  assert.deepEqual(await copy('usageStatsV3', [global, { id: 'something-else', totalChecks: 99_999 }]), { leftOut: 1, rows: 1 });
  assert.deepEqual(await usageTotals(db), { totalChecks: 18_250, totalAnalyses: 940 });
  await recordLookUp(db, { odsCode: 'N12345', practiceName: 'New Surgery', pcnName: null, icbName: null });
  await copy('usageStatsV3', [{ ...global, totalAnalyses: 941 }]);
  assert.deepEqual(await usageTotals(db), { totalChecks: 18_251, totalAnalyses: 941 });
  await copy('usageStatsV3', [{ id: 'global' }]);
  assert.deepEqual(await usageTotals(db), { totalChecks: 18_251, totalAnalyses: 941 });
});

test('a practice keeps its newest names, its latest date and its largest counter', async () => {
  const practice = async (odsCode) => (await db.query(
    'SELECT practice_name, pcn_name, icb_name, look_ups, last_used_at FROM app.practice_usage WHERE ods_code = $1', [odsCode],
  )).rows[0];
  const held = (await all('SELECT count(*) AS count FROM app.practice_usage'))[0].count;
  const oak = { id: 'A12345', odsCode: 'A12345', gpName: 'Oak Surgery', pcnName: 'North PCN', icbName: 'North ICB', lastUsed: at('2026-10-10'), count: 12 };
  const first = await copy('practiceUsage', [
    oak,
    { id: 'B12345', gpName: '', subICBName: 'South ICB' },
    { id: 'PCN-U12345', odsCode: 'PCN-U12345', gpName: 'North PCN', lastUsed: at('2026-10-09'), count: 3 },
  ]);
  assert.deepEqual(first, { leftOut: 0, rows: held + 3 });
  assert.deepEqual(await practice('B12345'), { practice_name: null, pcn_name: null, icb_name: 'South ICB', look_ups: 0, last_used_at: null });

  // Looked up on the new site since, under a new name.
  await db.query("UPDATE app.practice_usage SET practice_name = 'Oak Medical Centre', look_ups = 13, last_used_at = $1 WHERE ods_code = 'A12345'", [at('2026-10-12')]);
  await copy('practiceUsage', [oak]);
  const newer = { practice_name: 'Oak Medical Centre', pcn_name: 'North PCN', icb_name: 'North ICB', look_ups: 13, last_used_at: at('2026-10-12') };
  assert.deepEqual(await practice('A12345'), newer);
  // Old pages went on counting, but not as lately.
  await copy('practiceUsage', [{ ...oak, lastUsed: at('2026-10-11'), count: 15 }]);
  assert.deepEqual(await practice('A12345'), { ...newer, look_ups: 15 });
  // And then the old site had the latest word.
  await copy('practiceUsage', [{ ...oak, gpName: 'The Oaks', lastUsed: at('2026-10-20'), count: 16 }]);
  assert.deepEqual(await practice('A12345'), { ...newer, practice_name: 'The Oaks', look_ups: 16, last_used_at: at('2026-10-20') });
});

test('a shared dashboard opens from the same link, with its views, and those nobody could open are counted', async () => {
  const dashboard = { processedData: [{ month: 'Sep 2026', appointments: 1234 }], config: { surgeryName: 'Oak Surgery – “new”' } };
  const pack = (value) => LZString.compressToBase64(JSON.stringify(value));
  const shared = {
    id: 'aB3dE6gH', type: 'demand-capacity', data: pack(dashboard), createdAt: inDays(-10), expiresAt: inDays(355), version: '0.5.18', views: 7, lastViewedAt: inDays(-1),
  };
  const documents = [
    shared,
    { ...shared, id: 'expired1', expiresAt: inDays(-1) },
    { ...shared, id: 'undated1', expiresAt: undefined },
    { ...shared, id: 'broken11', data: 'not a dashboard' },
    { ...shared, id: 'nothing1', data: null },
    { ...shared, id: 'unknown1', type: 'something-else' },
  ];
  assert.deepEqual(await copy('sharedDashboards', documents), { leftOut: 5, rows: 1 });
  const open = async () => JSON.parse(await promisify(brotliDecompress)(await openShare(db, shared.id)));
  assert.deepEqual(await open(), { ...dashboard, type: 'demand-capacity' });

  const row = async () => (await all('SELECT created_at, expires_at, views, last_viewed_at FROM app.shared_dashboards'))[0];
  const { last_viewed_at: lastViewed, ...opened } = await row();
  assert.deepEqual(opened, { created_at: shared.createdAt, expires_at: shared.expiresAt, views: 8 });
  assert.ok(lastViewed > shared.lastViewedAt);
  assert.deepEqual(await copy('sharedDashboards', documents), { leftOut: 5, rows: 1 });
  assert.deepEqual(await row(), { ...opened, last_viewed_at: lastViewed });
  await copy('sharedDashboards', [{ ...shared, views: 20 }]);
  assert.equal((await row()).views, 20);
});

test('scores and plays are copied once, within what the games allow', async () => {
  const createdAt = at('2026-10-01');
  const everything = {
    surgeryRunnerScores: [
      { id: 'a', createdAt, name: 'DRBEAR', score: 385, days: 2 },
      { id: 'b', createdAt, name: 'FARTOOLONGANAME', score: 2 ** 60, days: -1 },
      { id: 'c', createdAt, score: 'lots' },
    ],
    surgeryRunnerPlays: [
      { id: 'a', createdAt, score: 21, days: 0, hitBy: 'Fax', maxCombo: 4, powerHours: 1 },
      { id: 'b', createdAt, score: 9, days: 0, patients: 9 },
    ],
    surgeryRunner3dScores: [{ id: 'a', createdAt, name: 'GP', score: 4_000_000, levels: 15 }],
    surgeryRunner3dPlays: [
      { id: 'a', createdAt, level: '5-3H', outcome: 'cleared', score: 21_000, seconds: 190, cards: 3, deaths: 1, lostTo: 'germ', newVisit: true },
      { id: 'b', createdAt, level: 'not-a-level-at-all', outcome: 'bored', score: 1e9, seconds: 1e9, cards: 9, deaths: 1e9, lostTo: 'x'.repeat(300) },
    ],
  };
  for (let round = 0; round < 2; round += 1) {
    for (const [collection, documents] of Object.entries(everything)) {
      assert.deepEqual(await copy(collection, documents), { leftOut: 0, rows: documents.length }, collection);
    }
  }
  assert.deepEqual(await all('SELECT name, score, days FROM app.surgery_runner_scores ORDER BY score'), [
    { name: 'ANON', score: 0, days: 0 },
    { name: 'DRBEAR', score: 385, days: 2 },
    { name: 'FARTOOLONG', score: Number.MAX_SAFE_INTEGER, days: 0 },
  ]);
  assert.deepEqual(await all('SELECT score, days, patients, hit_by, max_combo, power_hours FROM app.surgery_runner_plays ORDER BY score'), [
    { score: 9, days: 0, patients: 9, hit_by: null, max_combo: 0, power_hours: 0 },
    { score: 21, days: 0, patients: null, hit_by: 'Fax', max_combo: 4, power_hours: 1 },
  ]);
  assert.deepEqual(await all('SELECT name, score, levels FROM app.surgery_runner_3d_scores'), [{ name: 'GP', score: 3_750_000, levels: 15 }]);
  assert.deepEqual(await all('SELECT level, outcome, score, seconds, cards, deaths, lost_to, new_visit FROM app.surgery_runner_3d_plays ORDER BY score'), [
    { level: '5-3H', outcome: 'cleared', score: 21_000, seconds: 190, cards: 3, deaths: 1, lost_to: 'germ', new_visit: true },
    { level: 'not-a-le', outcome: 'left', score: 250_000, seconds: 36_000, cards: 3, deaths: 999, lost_to: 'x'.repeat(200), new_visit: false },
  ]);
});
