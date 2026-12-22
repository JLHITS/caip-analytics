import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { COINS_PER_LIFE, START_LIVES } from '../src/games/surgery-runner-3d/engine/constants.js';
import { LEVELS, WORLDS, levelById } from '../src/games/surgery-runner-3d/engine/levels.js';
import {
  CARD_TOTAL,
  addCoin,
  afterBurnout,
  cafeReady,
  cardCount,
  careerScore,
  drink,
  freshSave,
  loseLife,
  pieces,
  readSave,
  recordClear,
  starsFor,
} from '../src/games/surgery-runner-3d/engine/save.js';
import { createSim, step } from '../src/games/surgery-runner-3d/engine/sim.js';
import { EDGES, NODES, neighbours, route, step as mapStep, unlocked } from '../src/games/surgery-runner-3d/engine/worldMap.js';
import { SONGS } from '../src/games/surgery-runner-3d/ui/songs.js';
import { inputsFor, solve } from './helpers/surgeryRunnerSolver.js';

const clear = (save, id, extra = {}) =>
  recordClear(save, id, { score: 1000, time: 50, cards: [false, false, false], ...extra }).save;
const clearAll = (ids) => ids.reduce((s, id) => clear(s, id), freshSave());

// The solver presses ordinary buttons with no power-ups, so a pass means a
// person can do it too. A level edit that breaks a jump fails here.
for (const { id, name } of LEVELS) {
  test(`${id} ${name} can be finished`, () => {
    const level = levelById(id).build();
    const { solved, path } = solve(level);
    assert.ok(solved, 'no way through was found');
    // The same presses always give the same run.
    const sim = createSim(level);
    inputsFor(level, path).forEach((input) => step(sim, input));
    for (let i = 0; i < 600 && !sim.done; i++) step(sim);
    assert.equal(sim.done, 'complete');
    assert.ok(sim.score > 0);
  });
}

test('a level has somewhere to start and something to reach', () => {
  LEVELS.forEach((meta) => {
    const level = meta.build();
    assert.ok(level.spawn, meta.id);
    assert.ok(meta.mode === 'boss' ? level.arena && level.ents.some((e) => e.type === 'boss') : level.goal, meta.id);
    assert.ok(SONGS[meta.music], `${meta.id} has no music`);
    level.tubes.forEach((t) => assert.ok(!t.toId || t.to, `${meta.id} has a tube to nowhere`));
  });
});

test('every bar of music is full', () => {
  Object.entries(SONGS).forEach(([key, song]) => {
    const steps = song.steps || 16;
    const bars = song.lead.split('|');
    assert.equal(bars.length, song.chords.split('|').length, key);
    bars.forEach((bar, i) =>
      assert.equal(
        bar
          .trim()
          .split(/\s+/)
          .reduce((n, note) => n + Number(note.split(':')[1]), 0),
        steps,
        `${key} bar ${i + 1}`,
      ),
    );
    Object.values(song.drums).forEach((line) => assert.equal(line.length, steps, key));
  });
});

test('the map opens one step at a time and leads to every level', () => {
  assert.deepEqual(
    NODES.filter((n) => n.kind === 'level' || n.kind === 'boss').map((n) => n.id),
    LEVELS.map((l) => l.id),
  );
  let save = freshSave();
  LEVELS.forEach(({ id }, i) => {
    assert.ok(unlocked(id, save.done), `${id} should be open`);
    if (LEVELS[i + 1]) assert.ok(!unlocked(LEVELS[i + 1].id, save.done), `${LEVELS[i + 1].id} opened too early`);
    assert.ok(route('start', id, save.done));
    save = clear(save, id);
  });
  // Wherever the hero stands, every open path can be taken with the arrow keys.
  NODES.forEach(({ id }) =>
    neighbours(id, save.done).forEach((next) => {
      const taken = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ].map(([x, z]) => mapStep(id, x / Math.hypot(x, z), z / Math.hypot(x, z), save.done));
      assert.ok(taken.includes(next), `${id} to ${next}`);
    }),
  );
  assert.equal(EDGES.length, NODES.length - 1);
});

test('beating a boss wins back one piece of the Heart, once', () => {
  let save = clearAll(['1-1', '1-2']);
  assert.deepEqual(pieces(save), [false, false, false, false, false]);
  const first = recordClear(save, '1-3', { score: 5000, time: 40, cards: [false, false, false] });
  assert.equal(first.piece, 0);
  assert.equal(pieces(first.save).filter(Boolean).length, 1);
  assert.equal(recordClear(first.save, '1-3', { score: 6000, time: 40, cards: [] }).piece, null);
  save = clearAll(LEVELS.map((l) => l.id));
  assert.ok(pieces(save).every(Boolean));
  assert.ok(save.finished);
  assert.equal(WORLDS.length, 5);
});

test('a replay keeps the best of both runs', () => {
  let save = clear(freshSave(), '1-1', { score: 9000, time: 40, cards: [true, false, false] });
  const again = recordClear(save, '1-1', { score: 4000, time: 30, cards: [false, true, false], deaths: 2 });
  save = again.save;
  assert.equal(again.best, false);
  assert.deepEqual(save.done['1-1'], { score: 9000, time: 30, stars: 2, cards: [true, true, false] });
  assert.equal(careerScore(save), 9000);
  assert.equal(cardCount(save), 2);
  assert.equal(CARD_TOTAL, 30);
  assert.equal(starsFor(levelById('1-1'), { time: 50, deaths: 0, cards: [true, true, true] }), 3);
});

test('lives, points and coffee add up', () => {
  let save = { ...freshSave(), coins: COINS_PER_LIFE - 1 };
  const banked = addCoin(save);
  assert.deepEqual([banked.life, banked.save.lives, banked.save.coins], [true, START_LIVES + 1, 0]);
  assert.deepEqual(
    [loseLife({ ...save, suit: 'pills' }).lives, loseLife({ ...save, suit: 'pills' }).suit],
    [START_LIVES - 1, 'none'],
  );
  save = clear(freshSave(), '1-1');
  const over = afterBurnout({ ...save, lives: 0 });
  assert.equal(over.lives, START_LIVES);
  assert.ok(over.done['1-1'], 'burnout must not cost map progress');
  assert.ok(cafeReady(save, 'cafe-1'));
  const drunk = drink(save, 'cafe-1', 'boots');
  assert.equal(drunk.suit, 'boots');
  assert.equal(cafeReady(drunk, 'cafe-1'), false);
  assert.ok(cafeReady(clear(drunk, '1-2'), 'cafe-1'));
});

test('a save survives storage, and a damaged one does no harm', () => {
  const save = clear({ ...freshSave(), started: true, name: 'DOC' }, '1-1');
  assert.deepEqual(readSave(JSON.stringify(save)), save);
  for (const bad of [null, '', 'not json', '[]', '{"v":99}', '{"v":1,"done":7,"lives":"many","settings":null}'])
    assert.deepEqual(readSave(bad), freshSave());
  // Later levels cannot be claimed without the earlier ones.
  const cheat = readSave({ v: 1, at: '5-3', lives: -4, done: { '5-3': { score: 1e12, stars: 9 } } });
  assert.deepEqual([cheat.done, cheat.at, cheat.lives], [{}, 'start', 1]);
});

test('a checkpoint keeps what was collected and does not hand it out again', () => {
  const level = levelById('1-1').build();
  const check = level.ents.find((e) => e.type === 'check');
  const taken = new Uint8Array(level.coins.length);
  taken[0] = 1;
  const sim = createSim(level, { spawn: { x: check.x, y: check.y }, cards: [true, false, false], taken, score: 700, clock: 30 });
  assert.equal(sim.ents.filter((e) => e.type === 'card').length, 2);
  step(sim);
  assert.deepEqual([sim.score, sim.taken[0], sim.events.some((e) => e.type === 'check')], [700, 1, false]);
  assert.ok(sim.clock > 30);
});

test('the 3D score board has its own rules and collection', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const board = readFileSync(new URL('../src/games/surgery-runner-3d/ui/leaderboard.js', import.meta.url), 'utf8');
  assert.match(rules, /match \/surgeryRunner3dScores\/\{doc\}/);
  assert.match(board, /'surgeryRunner3dScores'/);
});
