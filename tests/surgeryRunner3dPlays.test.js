import assert from 'node:assert/strict';
import test from 'node:test';
import games from '../api/games.js';
import { OUTCOMES, playRecord, summarisePlays } from '../src/games/surgery-runner-3d/playStats.js';
import { createBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const play = (extra) => playRecord({ level: '1-1', outcome: OUTCOMES.CLEARED, score: 5000, seconds: 60.7, ...extra });

test('a play is logged with the level and how it went, and nothing else', () => {
  assert.deepEqual(play({ cards: [true, false, true], lostTo: ['fall', 'germ'], newVisit: true }), {
    level: '1-1',
    outcome: 'cleared',
    score: 5000,
    seconds: 60,
    cards: 2,
    deaths: 2,
    lostTo: 'fall,germ',
    newVisit: true,
  });
});

test('a play always fits what the server accepts', async () => {
  const wild = play({ score: 9e9, seconds: Infinity, cards: [1, 1, 1], lostTo: Array(1200).fill('phone'), newVisit: undefined });
  assert.deepEqual([wild.score, wild.seconds, wild.deaths, wild.newVisit], [250000, 36000, 999, false]);
  assert.ok(wild.lostTo.length <= 200);
  assert.ok(
    wild.lostTo.split(',').every((cause) => cause === 'phone'),
    'no cause is cut in half',
  );
  assert.deepEqual([play({ score: NaN }).score, play({ score: -5 }).score], [0, 0]);
  const hard = play({ level: '5-3', hard: true });
  assert.equal(hard.level, '5-3H');

  const db = await createTestDatabase();
  const plays = [wild, hard, ...Object.values(OUTCOMES).map((outcome) => play({ outcome }))];
  for (const record of plays) {
    const { status } = await createBrowser().call(games, { method: 'POST', body: { event: '3d-play', ...record } });
    assert.equal(status, 200);
  }
  const { rows } = await db.query(`
    SELECT level, outcome, score, seconds, cards, deaths, lost_to AS "lostTo", new_visit AS "newVisit"
    FROM app.surgery_runner_3d_plays ORDER BY created_at
  `);
  assert.deepEqual(rows, plays, 'every field is kept as it was sent');
});

test('the admin figures add up', () => {
  const stats = summarisePlays([
    play({ newVisit: true, lostTo: ['fall'] }),
    play({ outcome: OUTCOMES.BURNOUT, score: 900, seconds: 30, lostTo: ['fall', 'fall', 'chase'] }),
    play({ level: '5-3', score: 15000, seconds: 120, newVisit: true, hard: true }),
    play({ level: '1-2', outcome: OUTCOMES.LEFT, score: 100, seconds: 10, lostTo: ['other'] }),
  ]);
  assert.deepEqual(
    [stats.plays, stats.visits, stats.cleared, stats.clearRate, stats.seconds, stats.bestScore, stats.finished],
    [4, 2, 2, 50, 220, 15000, 1],
  );
  assert.deepEqual(stats.causes, [
    { name: 'a long drop', count: 3 },
    { name: 'the 8am phone rush', count: 1 },
    { name: 'something else', count: 1 },
  ]);
  assert.equal(stats.levels.length, 15);
  assert.deepEqual(stats.levels[0], {
    id: '1-1',
    name: 'Morning Surgery',
    plays: 2,
    cleared: 1,
    deaths: 4,
    hard: 0,
    clearRate: 50,
    deathsPerPlay: 2,
  });
  assert.deepEqual([stats.hard, stats.hardCleared, stats.levels[14].plays, stats.levels[14].hard], [1, 1, 1, 1]);
  assert.deepEqual([stats.levels[2].plays, stats.levels[2].clearRate], [0, null]);
  assert.equal(summarisePlays([]).clearRate, null);
});
