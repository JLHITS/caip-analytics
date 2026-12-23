import { DT, isSolid, T } from './constants.js';
import { addEntity, emit, random, tileAt } from './sim.js';

/**
 * Hard mode, also known as primary care. The levels are the same ones; there
 * is just less of everything except patients.
 */
export const HARD = Object.freeze({
  LIVES: 3,
  INVULNERABLE: 1.25,
  FOE_SPEED: 1.22,
  CHASE: 1.07,
  BOSS_HP: 2,
  SCORE: 2,
  FIRST_HORDE: 3.5,
});

// How each kind of level fills up: seconds between groups, people in each, and
// how many can be about at once.
const HORDES = {
  run: { every: 4, size: 4, cap: 14 },
  chase: { every: 3, size: 3, cap: 10 },
  climb: { every: 3.6, size: 3, cap: 9 },
  swim: { every: 3.4, size: 3, cap: 11 },
  ride: { every: 2.6, size: 3, cap: 10 },
  boss: { every: 6.5, size: 2, cap: 4 },
};
const MEMO_EVERY = 6.5;
const RUSH = 4; // every fourth group is a big one
const LOOKS = 8;

/** Every third box is out of stock. The first coffee always gets through. */
export function cutBacks(contents) {
  const next = { ...contents };
  Object.keys(contents)
    .filter((k) => !k.endsWith('+'))
    .forEach((k, i) => {
      if (i % 3 === 2 && next[k] !== 'coffee') next[k] = 'empty';
    });
  return next;
}

/** The floor in a column, nearest to a given height. */
function floorAt(sim, x, y) {
  const cx = Math.floor(x);
  let best = null;
  for (let cy = Math.max(0, Math.floor(y) - 9); cy <= Math.min(sim.H - 3, Math.floor(y) + 7); cy++) {
    const t = tileAt(sim, cx, cy);
    if (!isSolid(t) && t !== T.SHELF) continue;
    if (tileAt(sim, cx, cy + 1) !== T.EMPTY || tileAt(sim, cx, cy + 2) !== T.EMPTY) continue;
    if (best === null || Math.abs(cy + 1 - y) < Math.abs(best - y)) best = cy + 1;
  }
  return best;
}

/** New targets drop from on high, roughly where the hero is about to be. */
function stepMemos(sim) {
  const { p, level: L } = sim;
  if (L.world < 1 || L.arena || L.mode === 'swim' || L.mode === 'climb') return;
  sim.memoT += DT;
  if (sim.memoT < MEMO_EVERY) return;
  sim.memoT = 0;
  const x = p.x + Math.max(-6, Math.min(9, p.vx * 1.1)) + (random(sim) - 0.5) * 2;
  if (L.goal && x > L.goal.x - 2) return;
  addEntity(sim, { type: 'file', memo: true, x, y: p.y + 11, w: 0.9, h: 0.9, active: true, warn: 0.9, floor: p.y + 3.2 });
  emit(sim, 'memo', { x });
}

/** Sends in the next group from just off screen. */
export function stepHorde(sim) {
  stepMemos(sim);
  sim.hordeT -= DT;
  if (sim.hordeT > 0) return;
  const { p, level: L } = sim;
  const plan = HORDES[L.mode];
  const overtime = sim.clock > L.par;
  sim.hordeT = plan.every * (overtime ? 0.6 : 1);
  let here = 0;
  for (const e of sim.ents) if (e.type === 'patient' && !e.dead && !e.gone) here += 1;
  sim.hordes += 1;
  const rush = sim.hordes % RUSH === 0;
  const count = Math.min(plan.cap - here, plan.size * (rush ? 2 : 1) + (overtime ? 1 : 0));
  if (count <= 0) return;
  const zone = L.zones.find((z) => p.x >= z.x0 - 1 && p.x <= z.x1 + 1) || L.zones[0];
  const x0 = (L.arena ? L.arena.x0 : zone.x0) + 1;
  const x1 = (L.arena ? L.arena.x1 : zone.x1) - 1;
  const chased = L.mode === 'chase' || L.mode === 'ride';
  let sent = 0;
  for (let i = 0; i < count; i++) {
    const side = !chased && random(sim) < 0.35 ? -1 : 1;
    const def = {
      type: 'patient',
      look: Math.floor(random(sim) * LOOKS),
      line: Math.floor(random(sim) * 1000),
      speed: 2.3 + random(sim) * 1.7,
      way: 'walk',
      active: true,
      face: -side,
    };
    if (L.mode === 'boss' || L.mode === 'climb') {
      def.way = 'brolly';
      def.x = Math.min(x1 - 1, Math.max(x0 + 1, p.x + (random(sim) - 0.5) * 18));
      def.y = p.y + 11 + i * 1.6;
    } else if (L.mode === 'swim') {
      def.way = 'swim';
      def.x = p.x + side * (17 + i * 1.7);
      def.y = Math.max(2, Math.min(sim.H - 4, p.y - 2.5 + random(sim) * 5));
      def.speed = 1.9 + random(sim) * 1.3;
    } else if (L.mode === 'ride') {
      def.way = 'brolly';
      def.x = p.x + 13 + i * 3.4 + random(sim) * 3;
      def.y = p.y + 6 + random(sim) * 3;
    } else {
      def.x = p.x + side * (17 + i * 1.5);
      const floor = floorAt(sim, def.x, p.y);
      if (floor === null) {
        def.way = 'brolly';
        def.y = p.y + 9;
      } else def.y = floor;
    }
    if (def.x < x0 || def.x > x1) continue;
    if (L.goal && def.x > L.goal.x - 1) continue;
    if (L.mode !== 'boss' && isSolid(tileAt(sim, Math.floor(def.x), Math.floor(def.y + 0.1)))) continue;
    addEntity(sim, def);
    sent += 1;
  }
  if (sent) emit(sim, 'horde', { n: sent, rush, overtime });
}
