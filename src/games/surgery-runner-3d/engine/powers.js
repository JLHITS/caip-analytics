import { DT, T } from './constants.js';
import { hitBoss } from './bosses.js';
import { addEntity, breakCrate, emit, isFoe, killFoe, overlap, random, tileAt } from './sim.js';

/**
 * What each hero's kit does. QOF points charge it, one press spends the lot.
 * `p.powT` counts down while a power runs and `p.powN` is its spare counter,
 * so the state stays plain numbers like the rest of the simulation.
 */
export const POWER_SECONDS = Object.freeze({
  heartbeat: 1,
  jab: 0.55,
  storm: 5,
  shock: 0.6,
  hold: 6,
  stretch: 8,
  bubble: 14,
  books: 1,
});
const PROJECTILES = new Set(['wave', 'sheet', 'spore', 'lob', 'file']);
export const isProjectile = (e) => PROJECTILES.has(e.type);
export const powerOn = (p, id) => p.powT > 0 && p.power === id;

const BATTERY_WAIT = 13;
const PULSES = [
  [1, 4.5],
  [0.67, 7.5],
  [0.34, 11],
];
export const BAND_REACH = 2.1;
const crossed = (p, was, at) => was >= at && p.powT < at;
const chest = (p) => p.y + 0.75;
const middle = (e) => e.y + (e.h || 0) / 2;
const away = (p, e) => Math.hypot(e.x - p.x, middle(e) - chest(p));

/** Bank charge. Anything over the top is not wasted: it still counts as coins. */
export function gainCharge(sim, n) {
  const { p } = sim;
  if (!p.power || p.charge >= p.cost) return;
  p.charge = Math.min(p.cost, p.charge + n);
  if (p.charge >= p.cost) emit(sim, 'charged', { x: p.x, y: p.y });
}

/** Clear foes and anything they have thrown from around a point. */
function sweep(sim, r, x = sim.p.x, y = chest(sim.p)) {
  for (const e of sim.ents) {
    if (e.dead || e.gone || Math.hypot(e.x - x, middle(e) - y) > r) continue;
    if (isFoe(e)) killFoe(sim, e, 'power');
    else if (isProjectile(e)) {
      e.gone = true;
      emit(sim, 'puff', { x: e.x, y: e.y });
    }
  }
}

const theBoss = (sim) => sim.ents.find((e) => e.type === 'boss' && !e.gone && !['sleep', 'intro', 'dying'].includes(e.st));

/** A power always lands, whether or not the boss has its guard up. */
function hitBossWithin(sim, r) {
  const e = theBoss(sim);
  if (!e || away(sim.p, e) > r + e.w / 2) return false;
  e.inv = 0;
  hitBoss(sim, e);
  return true;
}

function nearest(sim, x, y, r, skip) {
  let best = null;
  let d = r;
  for (const e of sim.ents) {
    if (e.dead || e.gone || (skip && skip.has(e.id))) continue;
    if (!isFoe(e) && !(e.type === 'boss' && e === theBoss(sim))) continue;
    const far = Math.hypot(e.x - x, middle(e) - y);
    if (far < d) {
      best = e;
      d = far;
    }
  }
  return best;
}

const START = {
  heartbeat(sim) {
    sim.stall = 3;
  },
  jab(sim, p) {
    p.powN = p.face;
    p.pound = 0;
  },
  shock(sim, p) {
    // Hop to whatever is closest, then on from there.
    const points = [p.x, chest(p)];
    const hit = new Set();
    let x = p.x;
    let y = chest(p);
    for (let i = 0; i < 10; i++) {
      const e = nearest(sim, x, y, i ? 8 : 11, hit);
      if (!e) break;
      hit.add(e.id);
      x = e.x;
      y = middle(e);
      points.push(x, y);
      if (e.type === 'boss') {
        e.inv = 0;
        hitBoss(sim, e);
        break; // the rest are cleared if that finished it
      }
      killFoe(sim, e, 'power');
    }
    sim.stall = 3;
    emit(sim, 'shock', { x: p.x, y: p.y, points });
  },
  stretch(sim, p) {
    p.powN = 1; // one good slap for a boss
  },
  bubble(sim, p) {
    p.powN = 3;
  },
  books(sim) {
    sim.stall = 2;
    hitBossWithin(sim, 14);
  },
};

const TICK = {
  heartbeat(sim, p, was) {
    PULSES.forEach(([at, r], i) => {
      if (!crossed(p, was, at)) return;
      emit(sim, 'pulse', { x: p.x, y: chest(p), r, n: i });
      sweep(sim, r);
      if (i === 2) hitBossWithin(sim, r);
    });
  },
  jab(sim, p) {
    for (const e of sim.ents) {
      if (e.dead || e.gone || !overlap(p, e, -0.45)) continue;
      if (isFoe(e)) killFoe(sim, e, 'power');
      else if (isProjectile(e)) e.gone = true;
      else if (e.type === 'boss' && e === theBoss(sim)) {
        e.inv = 0;
        hitBoss(sim, e);
        p.powT = 0;
        p.vx = -p.powN * 8;
        p.vy = 11;
        p.lock = 0.25;
        p.inv = 1.2;
        return;
      }
    }
  },
  storm(sim, p) {
    const n = Math.floor(p.powT / 0.2);
    if (n === Math.floor((p.powT + DT) / 0.2)) return;
    const e = nearest(sim, p.x, chest(p), 16);
    if (!e) return;
    const a = n * 2.4;
    addEntity(sim, {
      type: 'pill',
      home: true,
      x: p.x + Math.cos(a) * 0.7,
      y: chest(p) + 0.3 + Math.sin(a) * 0.7,
      w: 0.36,
      h: 0.36,
      active: true,
      vx: Math.cos(a) * 9,
      vy: Math.sin(a) * 9,
      face: e.x < p.x ? -1 : 1,
    });
    emit(sim, 'fire', { x: p.x, y: p.y + 1, home: true });
  },
  stretch(sim, p) {
    sweep(sim, BAND_REACH);
    if (p.powN && hitBossWithin(sim, BAND_REACH)) p.powN = 0;
  },
  books(sim, p) {
    if (Math.floor(p.powT / 0.06) === Math.floor((p.powT + DT) / 0.06)) return;
    let best = null;
    for (const e of sim.ents) {
      if (e.dead || e.gone || (!isFoe(e) && !isProjectile(e)) || away(p, e) > 15) continue;
      if (!best || away(p, e) < away(p, best)) best = e;
    }
    if (!best) return;
    emit(sim, 'audit', { x: best.x, y: middle(best) });
    if (isFoe(best)) killFoe(sim, best, 'power');
    else best.gone = true;
    for (let i = 0; i < 3; i++) {
      sim.coinCount += 1;
      sim.score += 50;
      emit(sim, 'coin', { i: -1, x: best.x + (i - 1) * 0.4, y: middle(best) + 0.3 });
    }
  },
};

const END = {
  jab(sim, p) {
    // A free jump at the far end, so the dash can always be finished safely.
    if (p.lock > 0) return; // bounced off a boss
    p.inv = Math.max(p.inv, 0.5);
    p.airJump = true;
    p.coyote = 0.14;
    p.vx = p.powN * 9;
  },
  bubble: (sim) => popBubble(sim),
};

function popBubble(sim) {
  const { p } = sim;
  p.powT = 0;
  p.powN = 0;
  emit(sim, 'bubblePop', { x: p.x, y: chest(p) });
  sweep(sim, 5);
  hitBossWithin(sim, 5);
}

/** Called once a tick with the hero in play. */
export function stepPower(sim, pressed) {
  const { p } = sim;
  if (!p.power) return;
  if (pressed && p.powT <= 0) {
    if (p.charge < p.cost) emit(sim, 'powerEmpty', { x: p.x, y: p.y, need: p.cost - p.charge });
    else {
      p.charge = 0;
      p.powT = POWER_SECONDS[p.power] + DT;
      p.powN = 0;
      emit(sim, 'powerUse', { kind: p.power, x: p.x, y: p.y });
      START[p.power]?.(sim, p);
    }
  }
  if (p.powT <= 0) return;
  const was = p.powT;
  p.powT = Math.max(0, p.powT - DT);
  TICK[p.power]?.(sim, p, was);
  if (p.powT <= 0 && was > 0) {
    END[p.power]?.(sim, p);
    emit(sim, 'powerEnd', { kind: p.power });
  }
}

/** Steers the dash. Runs after the controls, so nothing fights it. */
export function steerPower(sim) {
  const { p } = sim;
  if (powerOn(p, 'jab')) {
    p.vx = p.powN * 23;
    p.vy = 0;
    p.pound = 0;
    p.wall = 0;
    p.face = p.powN;
  }
  if (p.lift > 0) {
    p.lift -= DT;
    p.vy = 16;
    p.pound = 0;
  }
}

/** The dash goes through supplies boxes and stops at walls. */
export function dashInto(sim) {
  const { p } = sim;
  if (!powerOn(p, 'jab') || !p.hitWall) return;
  const cx = Math.floor(p.x + p.hitWall * (p.w / 2 + 0.1));
  let broke = false;
  for (let y = Math.floor(p.y + 0.01); y <= Math.floor(p.y + p.h - 0.01); y++)
    if (tileAt(sim, cx, y) === T.CRATE) {
      breakCrate(sim, cx, y);
      broke = true;
    }
  if (!broke) p.powT = Math.min(p.powT, DT / 2);
}

/** The cuff soaks up a knock. Returns true if it did. */
export function cushion(sim, by) {
  const { p } = sim;
  if (!powerOn(p, 'bubble')) return false;
  p.powN -= 1;
  p.inv = 1;
  emit(sim, 'bubbleHit', { x: p.x, y: chest(p), left: p.powN, by });
  if (p.powN <= 0) popBubble(sim);
  else sweep(sim, 2.2);
  return true;
}

/** ...and floats the hero back out of a pit, once. */
export function floatOut(sim) {
  const { p } = sim;
  if (!powerOn(p, 'bubble')) return false;
  popBubble(sim);
  p.y = Math.max(p.y, -2.4);
  p.lift = 0.62;
  p.airJump = true;
  p.inv = 1.4;
  return true;
}

/** Boss rooms have no points lying about, so spare batteries float down. */
export function stepBattery(sim) {
  const { p } = sim;
  if (!p.power || !sim.level.arena || p.charge >= p.cost || p.powT > 0 || !theBoss(sim)) return;
  sim.batteryT += DT;
  if (sim.batteryT < BATTERY_WAIT || sim.ents.some((e) => e.item === 'battery' && !e.gone)) return;
  sim.batteryT = 0;
  const { x0, x1, floor } = sim.level.arena;
  addEntity(sim, {
    type: 'item',
    item: 'battery',
    x: x0 + 3 + random(sim) * (x1 - x0 - 6),
    y: floor + 10,
    w: 0.8,
    h: 0.8,
    rise: 0,
    active: true,
    floats: true,
  });
}
