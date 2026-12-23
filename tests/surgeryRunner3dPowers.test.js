import assert from 'node:assert/strict';
import test from 'node:test';
import { FOE_NAMES } from '../src/games/surgery-runner-3d/engine/constants.js';
import { HARD } from '../src/games/surgery-runner-3d/engine/hard.js';
import { HEROES, heroById } from '../src/games/surgery-runner-3d/engine/heroes.js';
import { LEVELS, levelById } from '../src/games/surgery-runner-3d/engine/levels.js';
import { POWER_SECONDS } from '../src/games/surgery-runner-3d/engine/powers.js';
import {
  afterBurnout,
  freshSave,
  kitFor,
  readSave,
  recordClear,
  restartRun,
  switchMode,
} from '../src/games/surgery-runner-3d/engine/save.js';
import { addEntity, cloneSim, createSim, step } from '../src/games/surgery-runner-3d/engine/sim.js';
import { gloomier, parseSong } from '../src/games/surgery-runner-3d/ui/audio.js';
import {
  EMPTY_LINES,
  HARD_BLURBS,
  HARD_BOSS_LINES,
  HARD_SIGNS,
  NEWS,
  PATIENT_LINES,
} from '../src/games/surgery-runner-3d/ui/quips.js';
import { SONGS } from '../src/games/surgery-runner-3d/ui/songs.js';
import { BOSS_LINES, signsFor } from '../src/games/surgery-runner-3d/ui/text.js';

const heroWith = (power) => HEROES.find((h) => h.power.id === power);
const USE = { power: true };

/** A quiet stretch of the first level, with only the foes a test asks for. */
function room(id, { charge = 99, foes = [], level = '1-1', ...options } = {}) {
  const { power } = heroWith(id);
  const sim = createSim(levelById(level).build(), { power: { id: power.id, cost: power.cost }, charge, ...options });
  if (level === '1-1') sim.ents = [];
  for (let i = 0; i < 20; i++) step(sim);
  foes.forEach(([dx, extra]) =>
    addEntity(sim, { type: 'germ', x: sim.p.x + dx, y: sim.p.y, active: true, face: -1, speed: 0, ...extra }),
  );
  sim.events = [];
  return sim;
}
/** Plays on, and returns everything that happened. */
function run(sim, seconds, input = {}) {
  const seen = [];
  for (let i = 0; i < seconds * 60; i++) {
    step(sim, typeof input === 'function' ? input(i) : input);
    seen.push(...sim.events.splice(0));
  }
  return seen;
}
const press = (i) => (i === 0 ? USE : {});
const count = (events, type) => events.filter((e) => e.type === type).length;
const left = (sim) => sim.ents.filter((e) => e.type === 'germ' && !e.dead && !e.gone).length;

test('every hero has a kit of their own', () => {
  assert.equal(HEROES.length, 8);
  for (const key of ['id', 'name', 'gear']) assert.equal(new Set(HEROES.map((h) => h[key])).size, 8, key);
  assert.equal(new Set(HEROES.map((h) => h.power.id)).size, 8);
  HEROES.forEach(({ id, power }) => {
    assert.ok(POWER_SECONDS[power.id] > 0, `${id} has a power the game does not know`);
    assert.ok(power.cost >= 10 && power.cost <= 30 && power.name && power.kit && power.text, id);
  });
  assert.equal(heroById('nobody').id, 'ray');
});

test('points charge the kit, one press spends the lot, and too few does nothing', () => {
  const sim = room('heartbeat', { charge: 0 });
  const { cost } = sim.p;
  assert.equal(run(sim, 0.1, press).find((e) => e.type === 'powerEmpty').need, cost);
  // Walk through a row of real points.
  const row = sim.coins.filter((c) => c.y < 6).slice(0, 4);
  assert.ok(row.length === 4);
  row.forEach((c) => {
    sim.p.x = c.x;
    sim.p.y = c.y - 0.5;
    step(sim);
  });
  assert.ok(sim.p.charge > 0 && sim.p.charge < cost);
  sim.events = [];
  addEntity(sim, { type: 'item', item: 'battery', x: sim.p.x, y: sim.p.y, w: 0.8, h: 0.8, rise: 0, active: true });
  assert.equal(count(run(sim, 0.2), 'charged'), 1);
  assert.equal(sim.p.charge, cost);
  assert.equal(count(run(sim, 0.1, press), 'powerUse'), 1);
  assert.equal(sim.p.charge, 0);
});

test('stethoscope: three heartbeats, each reaching further', () => {
  const sim = room('heartbeat', { foes: [[3], [-6.5], [10], [15]] });
  const events = run(sim, 1.2, press);
  assert.deepEqual(
    events.filter((e) => e.type === 'pulse').map((e) => e.n),
    [0, 1, 2],
  );
  assert.equal(left(sim), 1, 'only the one out of earshot is left');
});

test('syringe: a dash through whatever is in front', () => {
  const sim = room('jab', { foes: [[4], [7]] });
  const x = sim.p.x;
  run(sim, 0.6, press);
  assert.ok(sim.p.x > x + 9, 'went nowhere');
  assert.equal(left(sim), 0);
  assert.equal(sim.p.state, 'play');
});

test('dosette box: the capsules find their own way', () => {
  const sim = room('storm', { foes: [[6], [-7], [9, { y: 9, type: 'letter' }]] });
  const events = run(sim, 5, press);
  assert.ok(count(events, 'fire') > 0);
  assert.equal(sim.ents.filter((e) => ['germ', 'letter'].includes(e.type) && !e.dead && !e.gone).length, 0);
});

test('defibrillator: the shock jumps from one to the next', () => {
  // The last is far beyond the first jump, but not beyond the one before it.
  const sim = room('shock', { foes: [[6], [12], [18], [40]] });
  const { points } = run(sim, 0.2, press).find((e) => e.type === 'shock');
  assert.equal(points.length, 8);
  assert.equal(left(sim), 1);
});

test('headset: the world waits, the hero does not', () => {
  const sim = room('hold', { foes: [[8, { speed: 3 }]], hard: true });
  const foe = sim.ents[0];
  step(sim, USE);
  const [x, me] = [foe.x, sim.p.x];
  const hordes = sim.hordes;
  run(sim, 5, (i) => ({ right: i < 20 }));
  assert.equal(foe.x, x);
  assert.equal(sim.hordes, hordes, 'even the waiting room waits');
  assert.ok(sim.p.x > me);
  run(sim, 2);
  assert.notEqual(foe.x, x);
});

test('resistance band: pings trouble away and never runs out of jumps', () => {
  const sim = room('stretch', { foes: [[1.8]] });
  step(sim, USE);
  const floor = sim.p.y;
  run(sim, 2.5, (i) => ({ jump: i % 14 < 6 }));
  assert.equal(left(sim), 0);
  assert.ok(sim.p.y > floor + 8, `only got to ${sim.p.y - floor}`);
});

test('blood pressure cuff: takes three knocks, then goes pop', () => {
  const sim = room('bubble');
  step(sim, USE);
  const knocks = [];
  for (let i = 0; i < 3; i++) {
    sim.p.inv = 0;
    addEntity(sim, { type: 'germ', x: sim.p.x + 0.2, y: sim.p.y, active: true, face: -1, speed: 0 });
    knocks.push(...run(sim, 0.3));
  }
  assert.deepEqual(
    knocks.filter((e) => e.type === 'bubbleHit').map((e) => e.left),
    [2, 1, 0],
  );
  assert.equal(count(knocks, 'bubblePop'), 1);
  assert.equal(sim.p.state, 'play');
  assert.equal(sim.p.powT, 0);
});

test('blood pressure cuff: floats the hero out of a pit once', () => {
  const sim = room('bubble');
  step(sim, USE);
  const { w, grid } = sim.level;
  const solid = (x) => [0, 1, 2, 3, 4, 5].some((y) => grid[y * w + x]);
  sim.p.x = 1.5 + Array.from({ length: w - 2 }, (_, x) => x).find((x) => !solid(x) && !solid(x + 1) && !solid(x + 2));
  sim.p.y = -2;
  sim.p.vy = -20;
  const events = run(sim, 0.4);
  assert.equal(count(events, 'bubblePop'), 1);
  assert.equal(count(events, 'death'), 0);
  assert.ok(sim.p.y > 0);
});

test('calculator: everything in sight becomes three points', () => {
  const sim = room('books', { foes: [[5], [-6], [9]] });
  const events = run(sim, 1.1, press);
  assert.equal(count(events, 'audit'), 3);
  assert.equal(count(events, 'coin'), 9);
  assert.equal(left(sim), 0);
});

test('every power can hurt a boss', () => {
  for (const { power } of HEROES.filter((h) => !['hold', 'bubble', 'stretch'].includes(h.power.id))) {
    const sim = room(power.id, { level: '1-3' });
    const boss = sim.ents.find((e) => e.type === 'boss');
    for (let i = 0; i < 1500 && ['sleep', 'intro'].includes(boss.st); i++) {
      sim.p.inv = 9;
      step(sim, { right: Math.abs(boss.x - sim.p.x) > 7 });
    }
    const { hp } = boss;
    sim.p.face = boss.x > sim.p.x ? 1 : -1;
    for (let i = 0; i < 320; i++) {
      sim.p.inv = 9;
      step(sim, press(i));
    }
    assert.ok(boss.hp < hp, `${power.id} did nothing`);
  }
});

test('a run with a power in use can be copied and replayed', () => {
  for (const { power } of HEROES) {
    const sim = room(power.id, { foes: [[4], [-5], [8]], hard: true });
    step(sim, USE);
    const copy = cloneSim(sim);
    const keys = (i) => ({ right: i % 90 < 60, jump: i % 40 < 12 });
    run(sim, 4, keys);
    run(copy, 4, keys);
    assert.deepEqual([copy.p, copy.score, copy.ents.length], [sim.p, sim.score, sim.ents.length], power.id);
  }
});

test('hard mode sends crowds, drops targets and pays double', () => {
  const crowd = (hard, level) => {
    const sim = createSim(levelById(level).build(), { hard });
    const events = [];
    for (let i = 0; i < 60 * 18; i++) {
      sim.p.inv = 9;
      step(sim, {});
      events.push(...sim.events.splice(0));
      if (sim.done) break;
    }
    return events;
  };
  const hard = crowd(true, '1-1').filter((e) => e.type === 'horde');
  assert.ok(hard.length >= 3 && hard.reduce((n, e) => n + e.n, 0) >= 10);
  assert.ok(hard.some((e) => e.rush));
  assert.equal(count(crowd(false, '1-1'), 'horde'), 0);
  assert.ok(count(crowd(true, '4-2'), 'memo') > 0);

  const boss = (h) => createSim(levelById('1-3').build(), { hard: h }).ents.find((e) => e.type === 'boss').maxHp;
  assert.equal(boss(true) - boss(false), HARD.BOSS_HP);
  const boxes = Object.values(createSim(levelById('1-1').build(), { hard: true }).contents);
  assert.ok(boxes.includes('empty') && boxes.includes('coffee'), 'some boxes are bare, but never the first coffee');
  assert.ok(!Object.values(createSim(levelById('1-1').build()).contents).includes('empty'));
});

test('hard mode is a journey of its own', () => {
  let save = recordClear({ ...freshSave(), started: true }, '1-1', { score: 5000, time: 40, cards: [true, true, true] }).save;
  save = { ...save, hero: 'dee', coins: 42, name: 'ADA' };
  const hard = switchMode(save, true);
  assert.deepEqual([hard.lives, hard.coins, Object.keys(hard.done), hard.started], [HARD.LIVES, 0, [], false]);
  assert.deepEqual([hard.hero, hard.name], ['dee', 'ADA']);
  assert.deepEqual(readSave(JSON.stringify(hard)), hard, 'both journeys survive storage');
  assert.deepEqual({ ...switchMode(hard, false), parked: null }, { ...save, parked: null });
  assert.equal(afterBurnout({ ...hard, lives: 0, charge: 9 }).lives, HARD.LIVES);
  assert.equal(afterBurnout({ ...hard, lives: 0, charge: 9 }).charge, 0);
  const again = restartRun({ ...hard, wins: 3 });
  assert.deepEqual([again.wins, again.parked], [0, hard.parked]);
  assert.deepEqual(readSave({ v: 1, hero: 'ray', done: {}, parked: 'nonsense', hard: 'yes' }).hard, false);
  assert.deepEqual(kitFor({ ...hard, charge: 999 }), { power: { id: 'shock', cost: 18 }, charge: 18 });
});

test('hard mode has something to say everywhere it needs to', () => {
  LEVELS.forEach(({ id }) => assert.ok(HARD_BLURBS[id], id));
  assert.deepEqual(Object.keys(HARD_BOSS_LINES).sort(), Object.keys(BOSS_LINES).sort());
  assert.deepEqual(Object.keys(HARD_SIGNS).sort(), Object.keys(signsFor(false)).sort());
  Object.values(HARD_SIGNS).forEach((s) => assert.equal(s.split('\n').length, 2, s));
  for (const list of [PATIENT_LINES, NEWS, EMPTY_LINES]) assert.equal(new Set(list).size, list.length);
  assert.ok(
    PATIENT_LINES.every((l) => l.length <= 22),
    'has to fit a speech bubble',
  );
  assert.ok(FOE_NAMES.patient && FOE_NAMES.memo);
});

test('the sad arrangement keeps every note and leaves none in a major key', () => {
  Object.entries(SONGS).forEach(([key, song]) => {
    const before = parseSong(song);
    const after = gloomier(before);
    assert.equal(after.notes.length, before.notes.length, key);
    assert.ok(after.bpm < before.bpm, key);
    const [first] = after.chords[0];
    assert.equal(
      first.notes[1] - first.notes[0] <= 3 || first.notes[1] - first.notes[0] === 5,
      true,
      `${key} still sounds cheerful`,
    );
    assert.ok(before.chords[0][0].notes[0] - first.notes[0] === 3, 'the first copy was left alone');
  });
});
