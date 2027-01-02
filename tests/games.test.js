import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import adminGames from '../api/admin/games.js';
import games from '../api/games.js';
import { setDatabase } from '../api/_lib/db/client.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const player = createBrowser();
const post = (event, details, options) => player.call(games, { method: 'POST', body: { event, ...details }, ...options });
const boards = async () => (await player.call(games)).body;
const list = (rows, ...fields) => rows.map((row) => fields.map((field) => row[field]).join(' '));
const count = async (table) => (await db.query(`SELECT count(*) AS n FROM app.${table}`)).rows[0].n;

const CLASSIC_PLAY = { score: 40, days: 2, hitBy: 'Fax machine', maxCombo: 3, powerHours: 1 };
const PLAY_3D = { level: '1-1', outcome: 'cleared', score: 5000, seconds: 60, cards: 2, deaths: 1, lostTo: 'fall', newVisit: true };

beforeEach(async () => {
  setDatabase(db);
  db.cache.values.clear();
  await db.exec('TRUNCATE app.surgery_runner_scores, app.surgery_runner_plays, app.surgery_runner_3d_scores, app.surgery_runner_3d_plays, app.rate_limits');
});

test('the classic board shows the five best scores, and a new one is on it straight away', async () => {
  for (const [name, score] of [['ANN', 10], ['BOB', 50], ['CAT', 30], ['DAN', 20], ['ANN', 40]]) await post('classic-score', { name, score, days: 1 });
  assert.deepEqual(list((await boards()).classic, 'name', 'score'), ['BOB 50', 'ANN 40', 'CAT 30', 'DAN 20', 'ANN 10']);

  const { status, body } = await post('classic-score', { name: 'EVE', score: 45, days: 3 });
  assert.equal(status, 200);
  assert.deepEqual(body.boards.classic[1], { id: body.id, name: 'EVE', score: 45, days: 3 });
  assert.deepEqual(await boards(), body.boards);
  assert.deepEqual(body.boards['3d'], [], 'the two games are kept apart');
});

test('the 3D board shows each name once, at its best, for the ten best careers', async () => {
  await post('3d-score', { name: 'ADA', score: 9000, levels: 3 });
  for (let index = 1; index <= 11; index += 1) await post('3d-score', { name: `P${index}`, score: index * 100, levels: 1 });
  const { body } = await post('3d-score', { name: 'ADA', score: 12000, levels: 4 });
  assert.deepEqual(body.boards['3d'][0], { id: body.id, name: 'ADA', score: 12000, levels: 4 });
  assert.deepEqual(list(body.boards['3d'], 'name'), ['ADA', 'P11', 'P10', 'P9', 'P8', 'P7', 'P6', 'P5', 'P4', 'P3']);
});

test('of two equal scores, the earlier one comes first', async () => {
  for (const name of ['FIRST', 'SECOND', 'THIRD']) {
    await post('classic-score', { name, score: 10, days: 0 });
    await post('3d-score', { name, score: 10, levels: 1 });
  }
  const { classic, '3d': threeD } = await boards();
  assert.deepEqual(list(classic, 'name'), ['FIRST', 'SECOND', 'THIRD']);
  assert.deepEqual(list(threeD, 'name'), ['FIRST', 'SECOND', 'THIRD']);
});

test('the boards are answered from the shared cache, and survive without the database', async () => {
  await post('classic-score', { name: 'ANN', score: 10, days: 0 });
  setDatabase({ query: async () => { throw new Error('asleep'); } });
  assert.deepEqual(list((await boards()).classic, 'name'), ['ANN']);
  db.cache.values.clear();
  assert.equal((await player.call(games)).status, 503);
});

test('scores outside today\'s limits are refused', async () => {
  const classic = { name: 'ANN', score: 10, days: 1 };
  for (const wrong of [
    { name: '' }, { name: 'ELEVENCHARS' }, { name: 'two words' }, { name: 'ann' }, { name: 7 }, { name: undefined },
    { score: -1 }, { score: 1.5 }, { score: '10' }, { score: 1e300 }, { score: null }, { days: -1 }, { days: 0.5 }, { days: undefined },
  ]) assert.equal((await post('classic-score', { ...classic, ...wrong })).status, 400, JSON.stringify(wrong));
  for (const wrong of [{ score: 3_750_001 }, { levels: 16 }, { levels: -1 }, { levels: undefined }]) {
    assert.equal((await post('3d-score', { name: 'ANN', score: 3_750_000, levels: 15, ...wrong })).status, 400, JSON.stringify(wrong));
  }
  assert.equal((await post('3d-score', { name: 'ANN', score: 3_750_000, levels: 15 })).status, 200);
  assert.equal(await count('surgery_runner_scores'), 0);
  assert.equal(await count('surgery_runner_3d_scores'), 1);
});

test('plays are recorded without saying who played', async () => {
  assert.equal((await post('classic-play', { ...CLASSIC_PLAY, name: 'ANN' })).status, 200);
  assert.equal((await post('classic-play', { score: 0, days: 0 })).status, 200);
  assert.equal((await post('3d-play', { ...PLAY_3D, hero: 'nurse' })).status, 200);
  const { rows } = await db.query('SELECT score, days, hit_by, max_combo, power_hours FROM app.surgery_runner_plays ORDER BY score DESC');
  assert.deepEqual(rows, [
    { score: 40, days: 2, hit_by: 'Fax machine', max_combo: 3, power_hours: 1 },
    { score: 0, days: 0, hit_by: null, max_combo: 0, power_hours: 0 },
  ]);

  for (const wrong of [{ score: -1 }, { days: 'two' }, { hitBy: 'x'.repeat(25) }, { maxCombo: -1 }, { powerHours: 0.5 }]) {
    assert.equal((await post('classic-play', { ...CLASSIC_PLAY, ...wrong })).status, 400, JSON.stringify(wrong));
  }
  for (const wrong of [
    { level: '123456789' }, { outcome: 'won' }, { score: 250_001 }, { seconds: 36_001 }, { cards: 4 }, { deaths: 1000 },
    { lostTo: 'x'.repeat(201) }, { newVisit: 'yes' }, { newVisit: undefined },
  ]) assert.equal((await post('3d-play', { ...PLAY_3D, ...wrong })).status, 400, JSON.stringify(wrong));
  assert.equal(await count('surgery_runner_3d_plays'), 1);
});

test('only known events from CAIP itself are taken', async () => {
  for (const event of [undefined, 'toString', 'constructor', 'classic']) assert.equal((await post(event, CLASSIC_PLAY)).status, 400);
  assert.equal((await player.call(games, { method: 'POST' })).status, 400);
  assert.equal((await post('classic-play', CLASSIC_PLAY, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await player.call(games, { method: 'DELETE' })).status, 405);
});

test('one address can only post so many scores and plays in an hour', async () => {
  const score = { name: 'ANN', score: 1, days: 0 };
  await post('classic-score', score);
  await post('classic-play', CLASSIC_PLAY);
  await db.query("UPDATE app.rate_limits SET count = CASE WHEN key LIKE 'game-scores%' THEN 30 ELSE 300 END");
  const refused = await post('classic-score', score);
  assert.deepEqual([refused.status, refused.body.error], [429, 'Too many have been sent. Please try again in 1 hour.']);
  assert.equal((await post('3d-score', { name: 'ANN', score: 1, levels: 1 })).status, 429);
  assert.equal((await post('classic-play', CLASSIC_PLAY)).status, 429);
  const other = createBrowser({ address: '10.0.0.2' });
  assert.equal((await other.call(games, { method: 'POST', body: { event: 'classic-score', ...score } })).status, 200);
});

test('an admin sees how both games are played', async () => {
  assert.equal((await player.call(adminGames)).status, 401);
  const admin = await signedInBrowser(db, 'test.admin@nhs.net', 'admin');
  const empty = (await admin.call(adminGames)).body;
  assert.deepEqual(empty.daily, []);
  assert.deepEqual(empty.classic, {
    plays: 0, bestScore: 0, averageScore: 0, averagePatients: 0, powerHours: 0, comboRuns: 0, causes: [], limit: 1000, board: [],
  });

  await post('classic-play', CLASSIC_PLAY);
  await post('classic-play', { ...CLASSIC_PLAY, score: 11, hitBy: 'FAX MACHINE', maxCombo: 0 });
  await post('classic-play', { score: 0, days: 0 });
  await post('3d-play', PLAY_3D);
  await post('3d-play', { ...PLAY_3D, outcome: 'burnout', level: '1-1H', newVisit: false });
  await db.query("UPDATE app.surgery_runner_plays SET created_at = '2026-08-31T23:30:00Z', patients = 20 WHERE score = 11");
  await db.query("UPDATE app.surgery_runner_3d_plays SET created_at = '2026-09-01T12:00:00Z' WHERE outcome = 'burnout'");
  for (let score = 1; score <= 6; score += 1) await post('3d-score', { name: `P${score}`, score, levels: 1 });

  const figures = (await admin.call(adminGames)).body;
  assert.deepEqual(figures.daily[0], { day: '2026-09-01', '3d': 1, classic: 1 });
  assert.deepEqual([figures.daily.length, figures.daily[1]['3d'], figures.daily[1].classic], [2, 1, 2]);
  const { board, ...classic } = figures.classic;
  assert.deepEqual(classic, {
    plays: 3, bestScore: 40, averageScore: 17, averagePatients: 20, powerHours: 2, comboRuns: 1, limit: 1000,
    causes: [{ name: 'FAX MACHINE', count: 2 }, { name: 'UNKNOWN', count: 1 }],
  });
  assert.deepEqual(board, []);
  assert.deepEqual([figures['3d'].plays, figures['3d'].visits, figures['3d'].hard, figures['3d'].clearRate], [2, 1, 1, 50]);
  assert.equal(figures['3d'].board.length, 5);
});

test('the chart of plays shows the last 14 days on which a game was played', async () => {
  const admin = await signedInBrowser(db, 'test.admin@nhs.net', 'admin');
  await db.query(`
    INSERT INTO app.surgery_runner_plays (created_at, score, days)
    SELECT '2026-01-01T12:00:00Z'::timestamptz + day * interval '2 days', 1, 0 FROM generate_series(0, 19) AS day
  `);
  const { daily } = (await admin.call(adminGames)).body;
  assert.equal(daily.length, 14);
  assert.deepEqual([daily[0].day, daily.at(-1).day], ['2026-01-13', '2026-02-08']);
});
