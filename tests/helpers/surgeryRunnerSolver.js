import { cloneSim, createSim, step } from '../../src/games/surgery-runner-3d/engine/sim.js';

/**
 * Plays Surgery Runner 3D with ordinary button presses and no power-ups.
 * Best-first search over the real simulation: if this finds a way to the end
 * of a level, so can a person.
 */
const hold = (frames, keys) => ({ frames, at: () => keys });
const jumpFor = (up, frames, keys) => ({ frames, at: (i) => (i < up ? { ...keys, jump: true } : keys) });
const R = { right: true, run: true };
const r = { right: true };
const L = { left: true, run: true };

const GROUND_MOVES = [
  hold(10, R),
  hold(10, r),
  hold(10, L),
  hold(12, {}),
  jumpFor(4, 16, R),
  jumpFor(12, 22, R),
  jumpFor(28, 34, R),
  jumpFor(12, 22, r),
  jumpFor(28, 34, r),
  jumpFor(28, 34, {}),
  jumpFor(28, 34, L),
  jumpFor(12, 20, L),
];
const TUBE_MOVES = [...GROUND_MOVES, hold(100, { down: true })];
const SWIM_MOVES = [
  hold(10, R),
  hold(10, r),
  hold(12, {}),
  hold(10, L),
  hold(10, { ...R, down: true }),
  jumpFor(3, 10, R),
  jumpFor(3, 14, R),
  jumpFor(3, 10, r),
  jumpFor(3, 12, {}),
  jumpFor(3, 12, L),
];

function defaultScore(level) {
  if (level.mode === 'boss') {
    return (sim) => {
      const boss = sim.ents.find((e) => e.type === 'boss' && !e.gone);
      const heart = sim.ents.find((e) => e.type === 'heart');
      if (sim.p.state === 'win') return 1e6;
      if (heart) return 5e5 - Math.abs(heart.x - sim.p.x);
      return boss ? -boss.hp * 1000 - Math.abs(boss.x - sim.p.x) * 0.5 - sim.time * 2 : 0;
    };
  }
  if (level.mode === 'climb') return (sim) => sim.p.y * 4 + (sim.p.y > level.goal.y - 0.5 ? sim.p.x * 4 : 0) - sim.time;
  return (sim) => sim.p.x - sim.time * 0.4;
}

export function solve(
  level,
  {
    maxNodes = 400000,
    score = defaultScore(level),
    won = (sim) => ['goal', 'win'].includes(sim.p.state),
    start,
    timeLimit = 90000,
    tubes = false,
  } = {},
) {
  const first = start || createSim(level, { mute: true });
  first.mute = true;
  const moves = level.mode === 'swim' ? SWIM_MOVES : tubes ? TUBE_MOVES : GROUND_MOVES;
  // Things move, so the same place at a different moment is a new situation.
  const slice = level.mode === 'boss' ? 0.4 : 0.8;
  const seen = new Set();
  const key = (sim) => {
    const boss = level.mode === 'boss' ? sim.ents.find((e) => e.type === 'boss') : null;
    return [
      Math.floor(sim.p.x * 1.5),
      Math.floor(sim.p.y),
      sim.p.onGround ? 1 : 0,
      Math.floor(sim.time / slice),
      boss ? boss.hp : '',
    ].join();
  };
  const heap = [];
  const push = (node) => {
    let i = heap.push(node) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up].s >= heap[i].s) break;
      [heap[up], heap[i]] = [heap[i], heap[up]];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const a = i * 2 + 1;
        const b = a + 1;
        let m = i;
        if (a < heap.length && heap[a].s > heap[m].s) m = a;
        if (b < heap.length && heap[b].s > heap[m].s) m = b;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  push({ s: score(first), sim: first, from: null, move: -1 });
  let nodes = 0;
  let best = first;
  let bestScore = -Infinity;
  const began = Date.now();
  while (heap.length && nodes < maxNodes && Date.now() - began < timeLimit) {
    const node = pop();
    for (let m = 0; m < moves.length; m++) {
      const move = moves[m];
      const sim = cloneSim(node.sim);
      nodes += 1;
      let ok = true;
      for (let i = 0; i < move.frames && ok; i++) {
        step(sim, move.at(i));
        if (won(sim)) return { solved: true, sim, nodes, path: trace({ from: node, move: m }) };
        if (sim.p.state === 'dead' || sim.done) ok = false;
      }
      if (!ok) continue;
      const k = key(sim);
      if (seen.has(k)) continue;
      seen.add(k);
      const s = score(sim);
      if (s > bestScore) {
        bestScore = s;
        best = sim;
      }
      push({ s, sim, from: node, move: m });
    }
  }
  return { solved: false, sim: best, nodes, path: [] };
}

function trace(node) {
  const path = [];
  for (let n = node; n && n.move >= 0; n = n.from) path.push(n.move);
  return path.reverse();
}

/** Turn a solution back into per-frame inputs, e.g. to replay it in a browser. */
export function inputsFor(level, path) {
  const moves = level.mode === 'swim' ? SWIM_MOVES : GROUND_MOVES;
  return path.flatMap((m) => Array.from({ length: moves[m].frames }, (_, i) => moves[m].at(i)));
}

/** Can card `n` be picked up, and the level still be finished afterwards? */
export function solveCard(level, n, { suit = 'none', timeLimit = 90000 } = {}) {
  const card = level.ents.filter((e) => e.type === 'card')[n];
  const main = level.zones[0];
  const inBonus = card.x > main.x1;
  const door = inBonus ? level.tubes.find((t) => t.to && t.x < main.x1 && t.to.x > main.x1) : null;
  const wayBack = inBonus ? level.tubes.find((t) => t.to && t.x > main.x1) : null;
  const near = (sim, at) => -Math.abs(sim.p.x - at.x) - Math.abs(sim.p.y - at.y) * 0.6 - sim.time * 0.15;
  const got = solve(level, {
    tubes: inBonus,
    timeLimit,
    maxNodes: 1e6,
    start: createSim(level, { suit, mute: true }),
    score: (sim) => (door && sim.p.x < main.x1 ? near(sim, door) - 500 : near(sim, card)),
    won: (sim) => sim.cards[n],
  });
  if (!got.solved) return { ...got, stage: 'card' };
  const end = solve(level, {
    tubes: inBonus,
    timeLimit,
    maxNodes: 1e6,
    start: got.sim,
    score:
      level.mode === 'climb'
        ? undefined
        : (sim) => (wayBack && sim.p.x > main.x1 ? near(sim, wayBack) - 500 : sim.p.x - sim.time * 0.4),
  });
  return { ...end, stage: 'finish' };
}

/** The same search in hard mode: more foes, crowds of patients, and no power to help. */
export const solveHard = (level, { timeLimit = 90000, ...options } = {}) =>
  solve(level, { maxNodes: 2e6, timeLimit, start: createSim(level, { mute: true, hard: true }), ...options });
