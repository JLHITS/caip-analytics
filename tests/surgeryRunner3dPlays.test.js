import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { OUTCOMES, playRecord, summarisePlays } from '../src/games/surgery-runner-3d/playStats.js';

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

test('a play always fits the database rules', () => {
  const wild = play({ score: 9e9, seconds: Infinity, lostTo: Array(1200).fill('phone'), newVisit: undefined });
  assert.deepEqual([wild.score, wild.seconds, wild.deaths, wild.newVisit], [250000, 36000, 999, false]);
  assert.ok(wild.lostTo.length <= 200);
  assert.ok(
    wild.lostTo.split(',').every((cause) => cause === 'phone'),
    'no cause is cut in half',
  );
  assert.deepEqual([play({ score: NaN }).score, play({ score: -5 }).score], [0, 0]);

  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const block = rules.slice(rules.indexOf('match /surgeryRunner3dPlays/'));
  const allowed = block.match(/hasOnly\(\[([\s\S]*?)\]\)/)[1].match(/\w+/g);
  assert.deepEqual([...Object.keys(wild), 'createdAt'].sort(), allowed.sort());
  const hard = play({ level: '5-3', hard: true });
  assert.equal(hard.level, '5-3H');
  assert.deepEqual(Object.keys(hard), Object.keys(wild), 'hard mode adds no field the rules would refuse');
  Object.values(OUTCOMES).forEach((outcome) => assert.ok(block.includes(`'${outcome}'`), outcome));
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
