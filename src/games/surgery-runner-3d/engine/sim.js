import { DT, T, isSolid, PLAYER as P, SCORE, POWER_HOUR_SECONDS, MAGNET_SECONDS } from './constants.js';
import { stepBoss, bossSpec, hitBoss } from './bosses.js';
import { HARD, cutBacks, stepHorde } from './hard.js';
import { cushion, dashInto, floatOut, gainCharge, isProjectile, powerOn, steerPower, stepBattery, stepPower } from './powers.js';

/**
 * Deterministic, fixed-step game simulation.
 *
 * Coordinates: x is right, y is up, one unit is one tile. A body's x is its
 * centre and its y is its feet. All state is plain data so that it can be
 * cloned cheaply by the level solver in the tests.
 */

const EPS = 0.001;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

const FOE_SPECS = {
  germ: { w: 0.8, h: 0.8, stomp: true },
  phone: { w: 0.85, h: 0.85, stomp: true },
  letter: { w: 0.9, h: 0.6, stomp: true },
  ghost: { w: 0.9, h: 1.1, stomp: true },
  clip: { w: 0.8, h: 1.0, stomp: true },
  tape: { w: 0.9, h: 0.9, stomp: false },
  virus: { w: 0.9, h: 0.9, stomp: false },
  rod: { w: 1.1, h: 0.6, stomp: false },
  fax: { w: 1.0, h: 1.0, stomp: true },
  patient: { w: 0.75, h: 1.4, stomp: true },
};

const ITEM_POINTS = SCORE.ITEM;
export const isFoe = (e) => Boolean(FOE_SPECS[e.type]);

export function createSim(level, options = {}) {
  const spawn = options.spawn || level.spawn;
  const hard = Boolean(options.hard);
  const power = options.power || null; // { id, cost } of the hero's kit
  const sim = {
    level,
    W: level.w,
    H: level.h,
    grid: level.grid.slice(),
    contents: hard ? cutBacks(level.contents) : { ...level.contents },
    hard,
    coins: level.coins, // immutable positions; `taken` holds the state
    taken: options.taken ? options.taken.slice() : new Uint8Array(level.coins.length),
    cards: options.cards ? [...options.cards] : [false, false, false],
    ents: [],
    nextId: 1,
    seed: options.seed ?? 20260805,
    time: 0,
    world: 0, // stands still while everything is on hold
    clock: options.clock || 0, // level time carried through checkpoints
    score: options.score || 0,
    coinCount: 0,
    checkpoint: options.spawn ? { ...options.spawn } : null,
    events: [],
    mute: Boolean(options.mute),
    done: '', // '' | 'complete' | 'died'
    hitBy: '',
    chaseX: level.mode === 'chase' ? spawn.x - 13 : null,
    tideY: level.mode === 'climb' ? spawn.y - 7 : null,
    scrollX: level.mode === 'ride' ? spawn.x + 3 : null,
    wind: 0,
    stall: 0, // how long whatever is chasing the hero is held up for
    batteryT: 6,
    hordeT: HARD.FIRST_HORDE,
    hordes: 0,
    memoT: 0,
    bossId: 0,
    p: {
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      w: P.W,
      h: P.H,
      face: 1,
      onGround: false,
      surface: 0,
      wall: 0,
      coyote: 0,
      buffer: 0,
      airJump: false,
      spin: 0,
      suit: options.suit || 'none',
      inv: options.spawn ? 1.2 : 0,
      powerHour: 0,
      magnet: 0,
      state: 'play',
      t: 0,
      pound: 0,
      ride: 0,
      lock: 0,
      drop: 0,
      combo: 0,
      fireT: 0,
      pj: false,
      pf: false,
      pd: false,
      warp: null,
      poleY: 0,
      power: power ? power.id : '',
      cost: power ? power.cost : 0,
      charge: power ? Math.min(power.cost, options.charge || 0) : 0,
      powT: 0,
      powN: 0,
      pw: false,
      lift: 0,
    },
  };
  if (power) {
    // One of the plain pharmacy boxes holds a spare battery instead.
    const plain = Object.keys(sim.contents).filter((k) => sim.contents[k] === 'coin');
    if (plain.length) sim.contents[plain[plain.length >> 1]] = 'battery';
  }
  // A card already in the pocket stays there after a checkpoint restart.
  level.ents.forEach((def) => {
    if (def.type === 'card' && sim.cards[def.n]) return;
    const e = addEntity(sim, def);
    if (def.type === 'check' && options.spawn) e.on = def.x <= options.spawn.x + 0.5;
  });
  return sim;
}

export function cloneSim(sim) {
  return {
    ...sim,
    grid: sim.grid.slice(),
    contents: { ...sim.contents },
    taken: sim.taken.slice(),
    cards: [...sim.cards],
    ents: sim.ents.map((e) => ({ ...e })),
    events: [],
    checkpoint: sim.checkpoint ? { ...sim.checkpoint } : null,
    p: { ...sim.p },
  };
}

export function random(sim) {
  // mulberry32: tiny, seedable and identical in every browser.
  sim.seed = (sim.seed + 0x6d2b79f5) | 0;
  let t = sim.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function emit(sim, type, data) {
  if (!sim.mute) sim.events.push({ type, ...data });
}

export function addEntity(sim, def) {
  const spec = FOE_SPECS[def.type];
  const e = {
    vx: 0,
    vy: 0,
    t: 0,
    dead: 0,
    active: false,
    onGround: false,
    face: -1,
    ...(spec ? { w: spec.w, h: spec.h } : null),
    ...def,
    id: sim.nextId++,
    x0: def.x,
    y0: def.y,
  };
  if (def.type === 'boss') {
    const b = bossSpec(def.kind);
    const hp = b.hp + (sim.hard ? HARD.BOSS_HP : 0);
    Object.assign(e, { w: b.w, h: b.h, hp, maxHp: hp, st: 'sleep', n: 0, inv: 0, guard: false });
    sim.bossId = e.id;
  }
  sim.ents.push(e);
  return e;
}

export function tileAt(sim, x, y) {
  if (x < 0 || x >= sim.W) return T.STEEL;
  if (y < 0 || y >= sim.H) return T.EMPTY;
  return sim.grid[y * sim.W + x];
}

const overlap = (a, b, pad = 0) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 - pad && a.y < b.y + b.h - pad && b.y < a.y + a.h - pad;

/** Move a body one axis at a time against the tile grid. */
export function moveBody(sim, b, dx, dy, { oneWay = true } = {}) {
  const hw = b.w / 2;
  b.hitWall = 0;
  b.hitHead = false;
  if (dx) {
    b.x += dx;
    const y0 = Math.floor(b.y + EPS);
    const y1 = Math.floor(b.y + b.h - EPS);
    if (dx > 0) {
      const cx = Math.floor(b.x + hw - EPS);
      for (let y = y0; y <= y1; y++) {
        if (isSolid(tileAt(sim, cx, y))) {
          b.x = cx - hw;
          b.hitWall = 1;
          break;
        }
      }
    } else {
      const cx = Math.floor(b.x - hw + EPS);
      for (let y = y0; y <= y1; y++) {
        if (isSolid(tileAt(sim, cx, y))) {
          b.x = cx + 1 + hw;
          b.hitWall = -1;
          break;
        }
      }
    }
  }
  const wasY = b.y;
  b.y += dy;
  b.onGround = false;
  const x0 = Math.floor(b.x - hw + EPS);
  const x1 = Math.floor(b.x + hw - EPS);
  if (dy <= 0) {
    let nearest = Infinity;
    const cy = Math.floor(b.y - EPS);
    for (let x = x0; x <= x1; x++) {
      const t = tileAt(sim, x, cy);
      const lands = isSolid(t) || (t === T.SHELF && oneWay && wasY >= cy + 1 - EPS);
      if (lands && b.y < cy + 1 + EPS) {
        b.y = cy + 1;
        b.onGround = true;
        // Stand on whichever tile is most underfoot.
        const off = Math.abs(x + 0.5 - b.x);
        if (off < nearest) {
          nearest = off;
          b.surface = t;
          b.sx = x;
          b.sy = cy;
        }
      }
    }
  } else {
    const cy = Math.floor(b.y + b.h - EPS);
    for (let x = x0; x <= x1; x++) {
      if (isSolid(tileAt(sim, x, cy))) {
        b.y = cy - b.h;
        b.hitHead = true;
        b.headY = cy;
        break;
      }
    }
  }
}

// ----- Scoring and items ------------------------------------------------------

export function award(sim, points, x, y, label) {
  sim.score += points;
  emit(sim, 'score', { points, x, y, label });
}

function takeCoin(sim, i, magnet) {
  sim.taken[i] = 1;
  const c = sim.coins[i];
  sim.coinCount += 1;
  sim.score += SCORE.COIN;
  emit(sim, 'coin', { i, x: c.x, y: c.y, magnet });
  gainCharge(sim, 1);
}

function giveSuit(sim, suit, e) {
  const p = sim.p;
  if (suit === 'coffee') {
    if (p.suit === 'none') p.suit = 'coffee';
  } else {
    p.suit = suit;
  }
  award(sim, ITEM_POINTS, e.x, e.y + 1);
  emit(sim, 'power', { suit, x: p.x, y: p.y });
}

function collectItem(sim, e) {
  const p = sim.p;
  e.dead = 1;
  e.gone = true;
  switch (e.item) {
    case 'coffee':
    case 'pills':
    case 'boots':
      giveSuit(sim, e.item, e);
      break;
    case 'power':
      p.powerHour = POWER_HOUR_SECONDS;
      award(sim, ITEM_POINTS, e.x, e.y + 1);
      emit(sim, 'powerHour', { x: p.x, y: p.y });
      break;
    case 'magnet':
      p.magnet = MAGNET_SECONDS;
      award(sim, ITEM_POINTS, e.x, e.y + 1);
      emit(sim, 'power', { suit: 'magnet', x: p.x, y: p.y });
      break;
    case 'locum':
      emit(sim, 'life', { x: e.x, y: e.y });
      break;
    case 'battery':
      award(sim, ITEM_POINTS, e.x, e.y + 1);
      emit(sim, 'power', { suit: 'battery', x: p.x, y: p.y });
      gainCharge(sim, p.cost);
      break;
    default:
      break;
  }
}

function openRx(sim, cx, cy) {
  const key = cy * sim.W + cx;
  const what = sim.contents[key] || 'coin';
  sim.grid[key] = T.USED;
  emit(sim, 'rx', { cx, cy, what });
  if (what === 'coin') {
    sim.coinCount += 1;
    sim.score += SCORE.COIN;
    emit(sim, 'coin', { i: -1, x: cx + 0.5, y: cy + 1.5 });
    gainCharge(sim, 1);
    return;
  }
  if (what === 'empty') return;
  // A coffee is always useful: if the hero already has one, upgrade the prize.
  const item = what === 'coffee' && sim.p.suit !== 'none' ? sim.contents[`${key}+`] || 'pills' : what;
  const walks = item === 'coffee' || item === 'locum' || item === 'power';
  addEntity(sim, {
    type: 'item',
    item,
    x: cx + 0.5,
    y: cy + 0.1,
    w: 0.8,
    h: 0.8,
    rise: 0.55,
    active: true,
    vx: 0,
    walks: walks && sim.level.mode !== 'swim',
    dir: sim.p.x <= cx + 0.5 ? 1 : -1,
  });
}

function bumpAbove(sim, cx, cy) {
  for (const e of sim.ents) {
    if (e.dead || Math.abs(e.x - cx - 0.5) > 0.95 || Math.abs(e.y - cy - 1) > 0.3) continue;
    if (isFoe(e)) killFoe(sim, e, 'bump');
    else if (e.type === 'item') {
      e.vy = 9;
      e.y += 0.05;
    }
  }
}

export function breakCrate(sim, cx, cy) {
  sim.grid[cy * sim.W + cx] = T.EMPTY;
  sim.score += 20;
  emit(sim, 'crate', { cx, cy });
}

function headbutt(sim, p) {
  // Prefer the tile nearest the middle of the head, then either shoulder.
  const cy = p.headY;
  const mid = Math.floor(p.x);
  const reach = [mid, Math.floor(p.x - p.w / 2 + EPS), Math.floor(p.x + p.w / 2 - EPS)];
  const cx = reach.find((x) => isSolid(tileAt(sim, x, cy)));
  if (cx === undefined) return;
  const t = tileAt(sim, cx, cy);
  if (t === T.RX) {
    bumpAbove(sim, cx, cy);
    openRx(sim, cx, cy);
  } else if (t === T.CRATE) {
    bumpAbove(sim, cx, cy);
    if (p.suit !== 'none' || p.powerHour > 0) breakCrate(sim, cx, cy);
    else emit(sim, 'bump', { cx, cy });
  } else emit(sim, 'bonk', { x: p.x, y: p.y + p.h });
}

// ----- Damage -----------------------------------------------------------------

export function killPlayer(sim, by) {
  const p = sim.p;
  if (p.state !== 'play') return;
  p.state = 'dead';
  p.powT = 0;
  p.t = 0;
  p.vx = 0;
  p.vy = by === 'fall' || by === 'lava' ? 0 : 15;
  sim.hitBy = by;
  emit(sim, 'death', { x: p.x, y: p.y, by });
}

export function hurtPlayer(sim, by) {
  const p = sim.p;
  if (p.state !== 'play' || p.inv > 0 || p.powerHour > 0 || powerOn(p, 'jab')) return;
  if (cushion(sim, by)) return;
  if (p.suit === 'none') {
    killPlayer(sim, by);
    return;
  }
  p.suit = p.suit === 'coffee' ? 'none' : 'coffee';
  p.inv = sim.hard ? HARD.INVULNERABLE : P.INVULNERABLE;
  emit(sim, 'hurt', { x: p.x, y: p.y, by });
}

export function killFoe(sim, e, how) {
  if (e.dead) return;
  e.dead = 0.0001;
  e.how = how;
  e.vy = how === 'stomp' ? 0 : 9;
  if (how !== 'stomp') e.vx = (e.x >= sim.p.x ? 1 : -1) * 4;
  emit(sim, 'foe', { kind: e.type, how, x: e.x, y: e.y });
  if (how !== 'stomp') award(sim, SCORE.FOE, e.x, e.y + 1);
  if (how !== 'power') gainCharge(sim, 1);
}

const COMBO_POINTS = [200, 400, 800, 1000, 2000, 4000, 8000];
function comboAward(sim, e) {
  const p = sim.p;
  const points = COMBO_POINTS[Math.min(p.combo, COMBO_POINTS.length - 1)];
  award(sim, points, e.x, e.y + 1, p.combo > 0 ? `x${p.combo + 1}` : '');
  // Nobody sends a locum on hard mode, however well it is going.
  if (p.combo === 6 && !sim.hard) emit(sim, 'life', { x: e.x, y: e.y });
  p.combo += 1;
}

function bounce(p, inp) {
  p.vy = inp.jump ? 18 : 11.5;
  p.pound = 0;
  p.airJump = true;
}

// ----- Player -----------------------------------------------------------------

function touchingWall(sim, p, dir) {
  const cx = Math.floor(p.x + dir * (p.w / 2 + 0.06));
  const y0 = Math.floor(p.y + 0.35);
  const y1 = Math.floor(p.y + p.h - 0.35);
  for (let y = y0; y <= y1; y++) if (!isSolid(tileAt(sim, cx, y)) || cx < 0 || cx >= sim.W) return false;
  return true;
}

function stepPlayer(sim, inp) {
  const p = sim.p;
  const L = sim.level;
  const swim = L.mode === 'swim';
  const ride = L.mode === 'ride';
  const g = L.gravity || 1;

  const jumpPressed = inp.jump && !p.pj;
  const firePressed = inp.fire && !p.pf;
  const downPressed = inp.down && !p.pd;
  p.pj = inp.jump;
  p.pf = inp.fire;
  p.pd = inp.down;
  const powerPressed = Boolean(inp.power) && !p.pw;
  p.pw = Boolean(inp.power);

  if (p.inv > 0) p.inv -= DT;
  if (p.fireT > 0) p.fireT -= DT;
  if (p.magnet > 0) p.magnet -= DT;
  if (p.powerHour > 0) {
    p.powerHour -= DT;
    if (p.powerHour <= 0) {
      p.powerHour = 0;
      p.inv = Math.max(p.inv, 1);
      emit(sim, 'powerHourEnd', {});
    }
  }
  if (p.drop > 0) p.drop -= DT;
  stepPower(sim, powerPressed);
  const stretching = powerOn(p, 'stretch');

  let dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  if (p.lock > 0) {
    p.lock -= DT;
    dir = 0;
  }
  if (dir) p.face = dir;

  // ----- Horizontal -----
  const fast = p.powerHour > 0 ? 1.12 : 1;
  const ice = p.onGround && p.surface === T.ICE;
  if (ride) {
    const target = L.scrollSpeed + (dir > 0 ? 3.4 : dir < 0 ? -3.6 : 0);
    p.vx = approach(p.vx, target, 30 * DT);
    p.face = 1;
  } else if (swim) {
    const max = (inp.run ? 8 : 5.8) * fast;
    p.vx = approach(p.vx, dir * max, (dir ? 22 : 9) * DT);
  } else {
    const max = (inp.run ? P.RUN : P.WALK) * fast;
    let rate;
    if (p.onGround) {
      if (dir) {
        const turning = p.vx * dir < 0;
        rate = ice ? (turning ? 15 : 13) : turning ? 85 : Math.abs(p.vx) > max ? 20 : 42;
        if (turning && Math.abs(p.vx) > 5 && Math.floor(sim.time * 20) !== Math.floor((sim.time - DT) * 20)) {
          emit(sim, 'skid', { x: p.x, y: p.y });
        }
      } else rate = ice ? 4.5 : 46;
    } else rate = dir ? 36 : p.lock > 0 ? 0 : 9;
    p.vx = approach(p.vx, dir * max, rate * DT);
  }
  if (sim.wind) p.vx += sim.wind * (p.onGround ? 0.3 : 1) * DT;

  // ----- Vertical -----
  if (jumpPressed) p.buffer = P.BUFFER;
  else if (p.buffer > 0) p.buffer -= DT;
  if (p.onGround) {
    p.coyote = P.COYOTE;
    p.airJump = true;
    if (!p.pound) p.combo = 0;
  } else if (p.coyote > 0) p.coyote -= DT;

  p.wall = 0;
  if (!p.onGround && !swim && !ride && p.vy < 1 && dir && !p.pound && touchingWall(sim, p, dir)) p.wall = dir;

  if (swim) {
    if (jumpPressed) {
      p.vy = Math.min(p.vy + 7.5, 7.5);
      emit(sim, 'swim', { x: p.x, y: p.y });
    }
    if (inp.down) p.vy -= 16 * DT;
    p.vy = clamp(p.vy - 13 * DT, inp.down ? -7 : -4.2, 9);
  } else {
    if (p.buffer > 0) {
      const dropping = inp.down && p.onGround && (p.surface === T.SHELF || p.ride);
      if (dropping) {
        p.drop = 0.2;
        p.buffer = 0;
        p.coyote = 0;
        p.onGround = false;
        p.ride = 0;
        p.y -= 0.06;
        p.vy = -2;
      } else if (p.coyote > 0) {
        p.vy = (P.JUMP + Math.min(Math.abs(p.vx), 10) * 0.13) * Math.sqrt(g);
        p.buffer = 0;
        p.coyote = 0;
        p.ride = 0;
        p.onGround = false;
        emit(sim, 'jump', { x: p.x, y: p.y });
      } else if (p.wall) {
        p.vy = 16;
        p.vx = -p.wall * 8.2;
        p.face = -p.wall;
        p.lock = 0.16;
        p.buffer = 0;
        p.wall = 0;
        emit(sim, 'wallJump', { x: p.x + p.face * -0.35, y: p.y + 0.7 });
      } else if (jumpPressed && (stretching || (p.suit === 'boots' && p.airJump))) {
        p.vy = 16.4;
        if (!stretching) p.airJump = false;
        p.buffer = 0;
        p.pound = 0;
        p.spin = 0.45;
        emit(sim, 'doubleJump', { x: p.x, y: p.y });
      }
    }
    if (downPressed && !p.onGround && !p.pound && !ride && p.drop <= 0) {
      p.pound = 0.2;
      p.vy = 0;
      p.vx = 0;
      emit(sim, 'poundStart', { x: p.x, y: p.y });
    }
    if (p.pound > 0) {
      p.vx = 0;
      if (p.pound > DT * 1.5) {
        p.pound -= DT;
        p.vy = 0;
      } else {
        p.pound = DT;
        p.vy = -25;
      }
    } else {
      const gravity = p.vy > 0 ? (inp.jump ? P.GRAVITY_UP : p.vy > 6 ? P.GRAVITY_CUT : P.GRAVITY_DOWN) : P.GRAVITY_DOWN;
      p.vy = Math.max(p.vy - gravity * g * DT, p.wall ? -4.2 : -P.MAX_FALL);
    }
  }
  if (p.spin > 0) p.spin -= DT;

  steerPower(sim);

  // ----- Move -----
  let push = 0;
  if (p.onGround && p.surface === T.BELT_R) push = 3.2;
  if (p.onGround && p.surface === T.BELT_L) push = -3.2;
  const wasGround = p.onGround;
  const fell = p.vy;
  const wasY = p.y;
  p.ride = 0;
  moveBody(sim, p, (p.vx + push) * DT, p.vy * DT, { oneWay: p.drop <= 0 });
  if (p.hitWall) {
    dashInto(sim);
    p.vx = 0;
  }
  if (p.hitHead) {
    p.vy = swim ? -1 : -2;
    headbutt(sim, p);
  }

  // One-way moving platforms.
  if (!p.onGround && p.vy <= 0.01 && p.drop <= 0) {
    for (const e of sim.ents) {
      if ((e.type !== 'mover' && e.type !== 'faller') || e.gone) continue;
      const top = e.y + e.h;
      const wasTop = (e.py ?? e.y) + e.h;
      if (Math.abs(p.x - e.x) < (e.w + p.w) / 2 - 0.02 && wasY >= wasTop - 0.12 && p.y <= top + 0.02) {
        p.y = top;
        p.onGround = true;
        p.ride = e.id;
        p.surface = T.STEEL;
        if (e.type === 'faller' && !e.st) {
          e.st = 1;
          e.t = 0;
          emit(sim, 'creak', { x: e.x, y: e.y });
        }
        break;
      }
    }
  }

  if (p.onGround) {
    if (!wasGround && fell < -3) emit(sim, 'land', { x: p.x, y: p.y, speed: -fell });
    if (p.pound) landPound(sim, p);
    if (p.vy < 0) p.vy = 0;
  }

  // World limits.
  p.x = clamp(p.x, 0.4, sim.W - 0.4);
  if (swim && p.y > sim.H - 2) {
    p.y = sim.H - 2;
    p.vy = Math.min(0, p.vy);
  }
  if (p.y < -2.5 && !floatOut(sim)) {
    killPlayer(sim, 'fall');
    return;
  }

  // ----- Hazard tiles -----
  const tx0 = Math.floor(p.x - p.w / 2 + 0.14);
  const tx1 = Math.floor(p.x + p.w / 2 - 0.14);
  const ty0 = Math.floor(p.y + 0.02);
  const ty1 = Math.floor(p.y + p.h - 0.2);
  for (let y = ty0; y <= ty1; y++) {
    for (let x = tx0; x <= tx1; x++) {
      const t = tileAt(sim, x, y);
      if (t === T.LAVA && p.y < y + 0.7 && !(p.lift > 0) && !floatOut(sim)) {
        killPlayer(sim, 'lava');
        return;
      }
      if (t === T.SHARPS && p.y < y + 0.55) {
        if (p.inv <= 0 && p.powerHour <= 0) {
          hurtPlayer(sim, 'sharps');
          if (p.state === 'play') p.vy = 12;
        }
      }
    }
  }

  // ----- Coins -----
  const reach = p.magnet > 0 ? 4.2 : 0;
  const index = L.coinIndex;
  const cx0 = Math.floor(p.x - 0.75 - reach);
  const cx1 = Math.floor(p.x + 0.75 + reach);
  const cy0 = Math.floor(p.y - 0.3 - reach);
  const cy1 = Math.floor(p.y + p.h + 0.3 + reach);
  for (let y = cy0; y <= cy1; y++) {
    for (let x = cx0; x <= cx1; x++) {
      const i = index[y * sim.W + x];
      if (i === undefined || sim.taken[i]) continue;
      const c = sim.coins[i];
      const near = Math.abs(c.x - p.x) < 0.75 && c.y > p.y - 0.35 && c.y < p.y + p.h + 0.35;
      if (near) takeCoin(sim, i, false);
      else if (reach && Math.hypot(c.x - p.x, c.y - p.y - 0.7) < reach) takeCoin(sim, i, true);
    }
  }

  // ----- Pharmacist's pill blaster -----
  if (firePressed && p.suit === 'pills' && p.fireT <= 0) {
    let shots = 0;
    for (const e of sim.ents) if (e.type === 'pill' && !e.home && !e.gone) shots += 1;
    if (shots < 3) {
      p.fireT = 0.16;
      addEntity(sim, {
        type: 'pill',
        x: p.x + p.face * 0.5,
        y: p.y + 0.75,
        w: 0.36,
        h: 0.36,
        active: true,
        t: 0,
        vx: p.face * 13 + p.vx * 0.35,
        vy: swim ? 0 : 2.5,
        face: p.face,
      });
      emit(sim, 'fire', { x: p.x + p.face * 0.6, y: p.y + 0.8 });
    }
  }

  // ----- Pneumatic tubes -----
  if (p.onGround && p.surface === T.TUBE && inp.down) {
    const tube = L.tubes.find((t) => t.to && Math.abs(p.x - t.x) < 0.75 && Math.abs(p.y - t.y) < 0.1);
    if (tube) {
      p.state = 'warp';
      p.t = 0;
      p.warp = tube;
      p.x = tube.x;
      p.vx = 0;
      p.vy = 0;
      p.pound = 0;
      emit(sim, 'warp', { x: p.x, y: p.y });
    }
  }

  // ----- Height-chart goal -----
  const goal = L.goal;
  if (goal && p.x > goal.x - 0.35 && p.x < goal.x + 3 && p.y < goal.y + 11) {
    const height = clamp((p.y + 0.4 - goal.y) / 8, 0, 1);
    p.state = 'goal';
    p.powT = 0;
    p.t = 0;
    p.poleY = p.y;
    p.x = goal.x - 0.3;
    p.vx = 0;
    p.vy = 0;
    p.face = 1;
    p.pound = 0;
    const points = Math.max(100, Math.round((height * SCORE.POLE_MAX) / 100) * 100);
    sim.score += points;
    emit(sim, 'goal', { x: goal.x, y: p.y, height, points });
  }
}

function landPound(sim, p) {
  p.pound = 0;
  emit(sim, 'pound', { x: p.x, y: p.y });
  if (p.surface === T.CRATE) {
    const cy = Math.floor(p.y - 0.5);
    const x0 = Math.floor(p.x - p.w / 2 + EPS);
    const x1 = Math.floor(p.x + p.w / 2 - EPS);
    for (let x = x0; x <= x1; x++) if (tileAt(sim, x, cy) === T.CRATE) breakCrate(sim, x, cy);
    p.onGround = false;
    p.vy = -6;
  } else if (p.surface === T.RX) {
    const cx = p.sx;
    if (tileAt(sim, cx, p.sy) === T.RX) openRx(sim, cx, p.sy);
  }
  for (const e of sim.ents) {
    if (e.dead || !isFoe(e) || e.type === 'virus') continue;
    if (Math.abs(e.x - p.x) < 2 && Math.abs(e.y - p.y) < 0.6) killFoe(sim, e, 'pound');
  }
}

function stepScripted(sim) {
  const p = sim.p;
  p.t += DT;
  if (p.state === 'dead') {
    if (p.t > 0.45) {
      p.vy -= 42 * DT;
      p.y += p.vy * DT;
    }
    if (p.t > 1.9) sim.done = 'died';
    return;
  }
  if (p.state === 'warp') {
    if (p.t < 0.6) p.y -= 2.6 * DT;
    else if (p.t < 0.9) {
      const to = p.warp.to;
      p.x = to.x;
      p.y = to.y - 1.56;
    } else if (p.t < 1.5) p.y += 2.6 * DT;
    else {
      p.y = p.warp.to.y;
      p.state = 'play';
      p.warp = null;
      p.onGround = true;
      p.surface = T.TUBE;
      emit(sim, 'warpEnd', { x: p.x, y: p.y });
    }
    return;
  }
  if (p.state === 'goal') {
    const goal = sim.level.goal;
    if (p.t < 0.35) return;
    if (p.y > goal.y + 0.01 && p.t < 2.4) {
      p.y = Math.max(goal.y, p.y - 7.5 * DT);
      return;
    }
    if (!p.walkT) {
      p.walkT = p.t;
      p.y = goal.y;
      p.onGround = true;
      emit(sim, 'poleEnd', { x: p.x, y: p.y });
    }
    const w = p.t - p.walkT;
    if (w > 0.35 && p.x < goal.x + 5) {
      p.vx = 5;
      p.x += p.vx * DT;
    } else p.vx = 0;
    if (w > 2.6) complete(sim);
    return;
  }
  if (p.state === 'win') {
    p.vx = 0;
    if (!p.onGround) {
      p.vy -= 40 * DT;
      moveBody(sim, p, 0, p.vy * DT);
      if (p.onGround) p.vy = 0;
    }
    if (p.t > 3) complete(sim);
  }
}

function complete(sim) {
  if (sim.done) return;
  const left = Math.max(0, Math.ceil(sim.level.par - sim.clock));
  sim.timeBonus = left * SCORE.SECOND;
  sim.score += sim.timeBonus;
  if (sim.hard) sim.score *= HARD.SCORE; // unpaid overtime, at double points
  sim.done = 'complete';
}

// ----- Entities ---------------------------------------------------------------

function foeContact(sim, e, inp) {
  const p = sim.p;
  if (p.state !== 'play' || !overlap(p, e, 0.06)) return;
  if (p.powerHour > 0 || powerOn(p, 'jab') || powerOn(p, 'hold')) {
    killFoe(sim, e, 'power');
    return;
  }
  const spec = FOE_SPECS[e.type];
  if (e.type === 'ghost' && e.faded) return;
  const above = p.vy < 0 && p.y - p.vy * DT > e.y + e.h * 0.35;
  if (above && sim.level.mode !== 'swim' && spec.stomp) {
    if (e.type === 'clip') {
      if (e.shell && Math.abs(e.vx) > 0.1) {
        e.vx = 0;
      } else if (!e.shell) {
        e.shell = true;
        e.h = 0.55;
        e.vx = 0;
        e.t = 0;
      } else kick(sim, e);
      emit(sim, 'foe', { kind: 'clip', how: 'shell', x: e.x, y: e.y });
      comboAward(sim, e);
    } else {
      killFoe(sim, e, 'stomp');
      comboAward(sim, e);
    }
    e.grace = 0.25;
    bounce(p, inp);
    emit(sim, 'stomp', { x: e.x, y: e.y + e.h, combo: p.combo });
    return;
  }
  if (e.grace > 0) return;
  if (e.type === 'clip' && e.shell && Math.abs(e.vx) < 0.1) {
    kick(sim, e);
    return;
  }
  hurtPlayer(sim, e.type);
}

function kick(sim, e) {
  e.vx = (e.x >= sim.p.x ? 1 : -1) * 13;
  e.grace = 0.3;
  e.t = 0;
  emit(sim, 'kick', { x: e.x, y: e.y });
}

function walk(sim, e, speed, { turnAtEdge = false } = {}) {
  e.vy = Math.max(e.vy - 50 * DT, -18);
  const dir = e.face;
  if (turnAtEdge && e.onGround) {
    const ahead = Math.floor(e.x + dir * (e.w / 2 + 0.05));
    const below = tileAt(sim, ahead, Math.floor(e.y - 0.5));
    if (!isSolid(below) && below !== T.SHELF) e.face = -dir;
  }
  let push = 0;
  if (e.onGround && e.surface === T.BELT_R) push = 3.2;
  if (e.onGround && e.surface === T.BELT_L) push = -3.2;
  moveBody(sim, e, (e.face * speed + push) * DT, e.vy * DT);
  if (e.onGround) e.vy = 0;
  if (e.hitWall) e.face = -e.hitWall;
}

function stepFoe(sim, e, inp) {
  const p = sim.p;
  const aim = p.x < e.x ? -1 : 1;
  const k = sim.hard ? HARD.FOE_SPEED : 1;
  if (e.grace > 0) e.grace -= DT;
  switch (e.type) {
    case 'germ':
      walk(sim, e, (e.speed || 1.7) * k, { turnAtEdge: e.smart !== false });
      break;
    case 'phone':
      e.vy = Math.max(e.vy - 36 * DT, -18);
      if (e.onGround) {
        e.face = aim;
        if (e.t > (e.wait || 0.75) / k) {
          e.vy = e.jump || 13;
          e.vx = aim * 2.6;
          e.t = 0;
          emit(sim, 'ring', { x: e.x, y: e.y });
        } else e.vx = 0;
      } else e.t = 0;
      moveBody(sim, e, e.vx * DT, e.vy * DT);
      if (e.onGround && e.vy < 0) e.vy = 0;
      break;
    case 'letter':
      e.x += (e.speed ?? -2.6) * k * DT;
      e.y = e.y0 + Math.sin(e.t * 2.6 + (e.phase || 0)) * (e.amp ?? 1);
      e.face = (e.speed ?? -2.6) < 0 ? -1 : 1;
      break;
    case 'ghost': {
      const cycle = (e.t + (e.phase || 0)) % 5.4;
      e.faded = cycle > 3.2;
      e.fade = cycle > 3.2 ? 1 : cycle > 2.6 ? (cycle - 2.6) / 0.6 : 0;
      e.face = aim;
      const speed = e.faded ? 0.5 : 1.7;
      const dx = p.x - e.x;
      const dy = p.y + 0.3 - e.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 13) {
        e.x += (dx / d) * speed * DT;
        e.y += (dy / d) * speed * 0.8 * DT;
      }
      break;
    }
    case 'clip':
      if (!e.shell) walk(sim, e, 1.9 * k, { turnAtEdge: true });
      else {
        e.vy = Math.max(e.vy - 50 * DT, -18);
        moveBody(sim, e, e.vx * DT, e.vy * DT);
        if (e.onGround) e.vy = 0;
        if (e.hitWall) {
          e.vx = -e.hitWall * 13;
          emit(sim, 'kick', { x: e.x, y: e.y });
        }
        if (Math.abs(e.vx) > 0.1) {
          for (const o of sim.ents) if (o !== e && isFoe(o) && !o.dead && overlap(e, o)) killFoe(sim, o, 'shell');
        } else if (e.t > 6) {
          e.shell = false;
          e.h = 1;
        }
      }
      break;
    case 'tape':
      e.vy = Math.max(e.vy - 50 * DT, -18);
      walkRoll(sim, e);
      break;
    case 'virus':
      e.x = e.x0 + Math.sin(e.t * (e.rate || 1.2) + (e.phase || 0)) * (e.dx || 0);
      e.y = e.y0 + Math.cos(e.t * (e.rate || 1.2) + (e.phase || 0)) * (e.dy ?? 1.2);
      break;
    case 'rod':
      e.x += (e.speed || -3) * k * DT;
      e.y = e.y0 + Math.sin(e.t * 1.7 + (e.phase || 0)) * 0.7;
      break;
    case 'fax':
      e.face = aim;
      if (e.t > (e.every || 2.6) / k) {
        e.t = 0;
        const near = Math.abs(p.x - e.x);
        if (near < 17 && near > 1.6) {
          addEntity(sim, {
            type: 'sheet',
            x: e.x + aim * 0.7,
            y: e.y + 0.3,
            w: 0.7,
            h: 0.35,
            vx: aim * 5.4,
            active: true,
            life: 5,
          });
          emit(sim, 'fax', { x: e.x, y: e.y });
        }
      }
      break;
    case 'patient':
      stepPatient(sim, e, aim);
      break;
    default:
      break;
  }
  if (e.y < -3 || e.x < -3 || e.x > sim.W + 3) {
    e.gone = true;
    return;
  }
  foeContact(sim, e, inp);
}

function walkRoll(sim, e) {
  moveBody(sim, e, e.face * (e.speed || 4.2) * DT, e.vy * DT);
  if (e.onGround) e.vy = 0;
  if (e.hitWall) e.face = -e.hitWall;
}

/**
 * Hard mode's waiting room. They walk to wherever the hero is, hop over
 * whatever is in the way, and some of them arrive by umbrella.
 */
function stepPatient(sim, e, aim) {
  const { p } = sim;
  if (Math.abs(p.x - e.x) > 30) {
    e.gone = true;
    return;
  }
  if (e.way === 'swim') {
    e.x += e.face * e.speed * DT;
    e.y += clamp(p.y + 0.2 - e.y, -1, 1) * 0.9 * DT;
    if (Math.abs(p.x - e.x) > 24) e.gone = true;
    return;
  }
  if (e.way === 'brolly') {
    e.face = aim;
    e.vy = -2.7;
    moveBody(sim, e, (aim * 1.1 + Math.sin(e.t * 2.2) * 1.4) * DT, e.vy * DT);
    if (e.onGround) {
      e.way = 'walk';
      e.vy = 0;
    }
    return;
  }
  // They take a moment to turn round, so a well-timed jump leaves them behind.
  if (aim !== e.face) {
    e.turn = (e.turn || 0) + DT;
    if (e.turn > 0.55) {
      e.face = aim;
      e.turn = 0;
    }
  } else e.turn = 0;
  e.vy = Math.max(e.vy - 50 * DT, -18);
  if (e.onGround) {
    const ahead = Math.floor(e.x + e.face * (e.w / 2 + 0.25));
    const below = tileAt(sim, ahead, Math.floor(e.y - 0.5));
    if (e.stuck || (!isSolid(below) && below !== T.SHELF && tileAt(sim, ahead, Math.floor(e.y - 1.5)) === T.EMPTY)) e.vy = 16;
  }
  moveBody(sim, e, e.face * e.speed * (e.onGround ? 1 : 1.35) * DT, e.vy * DT);
  e.stuck = Boolean(e.hitWall);
  if (e.onGround) e.vy = 0;
  if (e.hitHead) e.vy = -1;
}

function touchHazard(sim, e, by, pad = 0.12) {
  if (sim.p.state === 'play' && overlap(sim.p, e, pad)) {
    hurtPlayer(sim, by);
    return true;
  }
  return false;
}

function stepEntity(sim, e, inp) {
  const p = sim.p;
  e.t += DT;
  if (isFoe(e)) {
    stepFoe(sim, e, inp);
    return;
  }
  switch (e.type) {
    case 'item':
      if (e.rise > 0) {
        e.rise -= DT;
        e.y += 1.7 * DT;
        break;
      }
      if (e.floats) {
        moveBody(sim, e, 0, -2.6 * DT);
      } else if (e.item === 'power') {
        e.vy -= 34 * DT;
        moveBody(sim, e, e.dir * 4 * DT, e.vy * DT);
        if (e.onGround) e.vy = 12;
        if (e.hitWall) e.dir = -e.hitWall;
      } else if (e.walks || e.vy) {
        e.vy = Math.max(e.vy - 45 * DT, -16);
        moveBody(sim, e, (e.walks ? e.dir * 2.8 : 0) * DT, e.vy * DT);
        if (e.onGround) e.vy = 0;
        if (e.hitWall) e.dir = -e.hitWall;
      }
      if (e.y < -3) {
        e.gone = true;
        break;
      }
      if (p.state === 'play' && overlap(p, e, -0.1)) collectItem(sim, e);
      break;
    case 'card':
      if (p.state === 'play' && overlap(p, e, -0.15)) {
        e.gone = true;
        sim.cards[e.n] = true;
        award(sim, SCORE.CARD, e.x, e.y + 1);
        emit(sim, 'card', { n: e.n, x: e.x, y: e.y });
      }
      break;
    case 'check':
      if (!e.on && p.state === 'play' && Math.abs(p.x - e.x) < 0.8 && p.y > e.y - 1 && p.y < e.y + 5) {
        e.on = true;
        sim.checkpoint = { x: e.x, y: e.y };
        emit(sim, 'check', { x: e.x, y: e.y });
        // There is always a coffee here, unless the machine has been cut.
        if (p.suit === 'none' && !sim.hard) {
          p.suit = 'coffee';
          emit(sim, 'power', { suit: 'coffee', x: p.x, y: p.y });
        }
      }
      break;
    case 'spring':
      if (e.squash > 0) e.squash -= DT;
      if (p.state === 'play' && p.vy <= 0 && Math.abs(p.x - e.x) < 0.85 && p.y < e.y + 0.85 && p.y > e.y + 0.1) {
        p.vy = inp.jump ? 26 : 21;
        p.pound = 0;
        p.airJump = true;
        p.y = e.y + 0.86;
        e.squash = 0.35;
        emit(sim, 'spring', { x: e.x, y: e.y });
      }
      break;
    case 'bar': {
      const a = (e.phase || 0) + sim.world * (e.speed || 1.6);
      e.a = a;
      if (p.state !== 'play') break;
      for (let r = 0.6; r <= e.len; r += 0.55) {
        const bx = e.x + Math.cos(a) * r;
        const by = e.y + Math.sin(a) * r;
        if (Math.abs(bx - p.x) < p.w / 2 + 0.12 && by > p.y - 0.1 && by < p.y + p.h + 0.05) {
          hurtPlayer(sim, 'bar');
          break;
        }
      }
      break;
    }
    case 'stamp':
      stepStamp(sim, e);
      break;
    case 'ember': {
      const c = (sim.world + (e.phase || 0)) % (e.every || 2.8);
      const up = 1.5;
      e.y = c < up ? e.y0 + Math.sin((c / up) * Math.PI) * (e.rise || 6) : e.y0 - 3;
      e.vy = c < up / 2 ? 1 : -1;
      touchHazard(sim, e, 'ember');
      break;
    }
    case 'pill':
      stepPill(sim, e);
      break;
    case 'sheet':
      e.x += e.vx * DT;
      if (e.t > (e.life || 6)) {
        e.gone = true;
        break;
      }
      if (p.state === 'play' && overlap(p, e, 0.05)) {
        const above = p.vy < 0 && p.y - p.vy * DT > e.y + 0.1;
        if (above || p.powerHour > 0) {
          e.gone = true;
          if (above) bounce(p, inp);
          emit(sim, 'foe', { kind: 'sheet', how: 'stomp', x: e.x, y: e.y });
          comboAward(sim, e);
        } else {
          hurtPlayer(sim, 'sheet');
        }
      }
      break;
    case 'wave':
      e.x += e.vx * DT;
      if (e.t > (e.life || 2.6) || isSolid(tileAt(sim, Math.floor(e.x), Math.floor(e.y + 0.3)))) {
        e.gone = true;
        break;
      }
      touchHazard(sim, e, 'wave');
      break;
    case 'spore':
      e.x += e.vx * DT;
      e.y += e.vy * DT;
      if (e.t > 5) {
        e.gone = true;
        break;
      }
      if (touchHazard(sim, e, 'spore')) e.gone = true;
      break;
    case 'lob':
      e.vy -= 24 * DT;
      e.x += e.vx * DT;
      e.y += e.vy * DT;
      if (e.y < -2 || (e.vy < 0 && isSolid(tileAt(sim, Math.floor(e.x), Math.floor(e.y))))) {
        e.gone = true;
        emit(sim, 'puff', { x: e.x, y: e.y });
        break;
      }
      touchHazard(sim, e, 'lob');
      break;
    case 'file':
      if (e.t < e.warn) break;
      e.vy = Math.max(e.vy - 30 * DT, -15);
      e.y += e.vy * DT;
      if (e.y < -2 || (e.y < e.floor && isSolid(tileAt(sim, Math.floor(e.x), Math.floor(e.y))))) {
        e.gone = true;
        emit(sim, 'puff', { x: e.x, y: Math.ceil(e.y) });
        break;
      }
      touchHazard(sim, e, e.memo ? 'memo' : 'file');
      break;
    case 'heart':
      e.y = Math.max(e.floor, e.y - 2.4 * DT);
      if (p.state === 'play' && overlap(p, e, -0.35)) {
        e.gone = true;
        p.state = 'win';
        p.t = 0;
        p.powerHour = 0;
        award(sim, SCORE.BOSS, e.x, e.y + 1);
        emit(sim, 'heart', { x: e.x, y: e.y });
      }
      break;
    default:
      break;
  }
}

function stepPill(sim, e) {
  if (e.home) {
    seek(sim, e);
  } else if (sim.level.mode === 'swim') {
    e.vx *= 0.995;
  } else e.vy -= 42 * DT;
  if (!e.home) moveBody(sim, e, e.vx * DT, e.vy * DT);
  if (e.onGround) {
    e.vy = 9.5;
  }
  if (e.hitWall || e.t > (e.home ? 2.6 : 1.9) || e.y < -2) {
    e.gone = true;
    emit(sim, 'pillPop', { x: e.x, y: e.y });
    return;
  }
  for (const o of sim.ents) {
    if (o.dead || o.gone) continue;
    if (o.type === 'boss') {
      if (o.st !== 'sleep' && o.st !== 'dying' && overlap(e, o, 0.1)) {
        e.gone = true;
        emit(sim, 'pillPop', { x: e.x, y: e.y });
        if (!o.guard && o.inv <= 0) {
          o.chip = (o.chip || 0) + 1;
          if (o.chip >= 5) {
            o.chip = 0;
            hitBoss(sim, o);
          } else emit(sim, 'chip', { x: e.x, y: e.y });
        }
        return;
      }
    } else if (isFoe(o) && (e.home || !(o.type === 'ghost' && o.faded)) && overlap(e, o, -0.05)) {
      e.gone = true;
      emit(sim, 'pillPop', { x: e.x, y: e.y });
      killFoe(sim, o, e.home ? 'power' : 'pill');
      return;
    }
  }
}

/** A dispensed capsule bends towards the nearest trouble, walls or no walls. */
function seek(sim, e) {
  let goal = null;
  let d = 18;
  for (const o of sim.ents) {
    if (o.dead || o.gone || !(isFoe(o) || (o.type === 'boss' && !['sleep', 'intro', 'dying'].includes(o.st)))) continue;
    const far = Math.hypot(o.x - e.x, o.y + o.h / 2 - e.y);
    if (far < d) {
      goal = o;
      d = far;
    }
  }
  if (goal) {
    const k = Math.min(1, 9 * DT);
    e.vx += (((goal.x - e.x) / (d || 1)) * 17 - e.vx) * k;
    e.vy += (((goal.y + goal.h / 2 - e.y) / (d || 1)) * 17 - e.vy) * k;
  }
  e.x += e.vx * DT;
  e.y += e.vy * DT;
}

function stepStamp(sim, e) {
  const p = sim.p;
  // y0 is the raised height, floor is where the stamp lands.
  if (!e.st) e.st = 'wait';
  if (e.st === 'wait') {
    const near = Math.abs(p.x - e.x) < 3.4 && p.y < e.y0 + 1;
    if (e.auto ? (sim.world + (e.phase || 0)) % e.auto < DT : near && e.t > 0.5) {
      e.st = 'shake';
      e.t = 0;
    }
  } else if (e.st === 'shake') {
    if (e.t > 0.32) {
      e.st = 'slam';
      e.vy = 0;
    }
  } else if (e.st === 'slam') {
    e.vy -= 95 * DT;
    e.y += e.vy * DT;
    if (e.y <= e.floor) {
      e.y = e.floor;
      e.vy = 0;
      e.st = 'rest';
      e.t = 0;
      emit(sim, 'slam', { x: e.x, y: e.y, size: 1 });
    }
  } else if (e.st === 'rest') {
    if (e.t > 0.7) e.st = 'rise';
  } else if (e.st === 'rise') {
    e.y = Math.min(e.y0, e.y + 3.2 * DT);
    if (e.y >= e.y0) {
      e.st = 'wait';
      e.t = 0;
    }
  }
  touchHazard(sim, e, 'stamp', 0.16);
}

function stepPlatform(sim, e) {
  e.px = e.x;
  e.py = e.y;
  if (e.type === 'mover') {
    const a = ((sim.time + (e.phase || 0)) / e.period) * Math.PI * 2;
    const k = (1 - Math.cos(a)) / 2;
    e.x = e.x0 + e.dx * k;
    e.y = e.y0 + e.dy * k;
    return;
  }
  // Wobbling stack: shakes, drops, then comes back.
  e.t += DT;
  if (e.st === 1 && e.t > 0.55) {
    e.st = 2;
    e.t = 0;
    e.vy = 0;
  } else if (e.st === 2) {
    e.vy = Math.max(e.vy - 26 * DT, -14);
    e.y += e.vy * DT;
    if (e.t > 3.4) {
      e.st = 0;
      e.y = e.y0;
      e.py = e.y0;
      e.vy = 0;
      emit(sim, 'puff', { x: e.x, y: e.y });
    }
  }
}

// ----- The tick ---------------------------------------------------------------

export const NO_INPUT = Object.freeze({
  left: false,
  right: false,
  down: false,
  jump: false,
  run: false,
  fire: false,
  power: false,
});

export function step(sim, inp = NO_INPUT) {
  if (sim.done) return sim;
  const p = sim.p;
  const L = sim.level;
  sim.time += DT;
  const held = p.state === 'play' && powerOn(p, 'hold');
  if (!held) sim.world += DT;
  if (p.state === 'play') sim.clock += DT;

  if (L.wind) {
    // Gusts build and drop on a steady rhythm so they can be learnt.
    const c = sim.time % L.wind.period;
    const k = c < L.wind.calm ? 0 : Math.sin(((c - L.wind.calm) / (L.wind.period - L.wind.calm)) * Math.PI);
    sim.wind = held ? 0 : L.wind.force * k;
  }

  // Platforms move first and carry whoever is standing on them.
  for (const e of sim.ents) {
    if (e.type !== 'mover' && e.type !== 'faller') continue;
    stepPlatform(sim, e);
    if (p.ride === e.id && p.state === 'play') {
      const dx = e.x - e.px;
      if (e.type === 'faller' && e.st === 2 && e.vy < -10) {
        p.ride = 0;
        continue;
      }
      const { onGround, surface, vy } = p;
      moveBody(sim, p, dx, 0, { oneWay: false });
      p.y = e.y + e.h;
      p.onGround = onGround;
      p.surface = surface;
      p.vy = vy;
    }
  }

  if (p.state === 'play') stepPlayer(sim, inp);
  else stepScripted(sim);

  // Whatever is chasing the hero.
  if (sim.stall > 0) sim.stall -= DT;
  if (p.state === 'play' && !held) {
    const rate = sim.stall > 0 ? 0 : sim.hard ? HARD.CHASE : 1;
    if (sim.chaseX !== null && sim.time > 1.6) {
      sim.chaseX = Math.max(sim.chaseX + L.scrollSpeed * rate * DT, p.x - 13.5);
      if (L.goal) sim.chaseX = Math.min(sim.chaseX, L.goal.x - 7);
      if (p.x - 0.5 < sim.chaseX) killPlayer(sim, 'chase');
    }
    if (sim.tideY !== null && sim.time > 2) {
      sim.tideY = Math.min(L.goal.y - 5, Math.max(sim.tideY + L.scrollSpeed * rate * DT, p.y - 9.5));
      if (p.y < sim.tideY - 0.2) killPlayer(sim, 'tide');
    }
    if (sim.scrollX !== null) {
      const end = L.goal ? L.goal.x + 2 : sim.W - 10;
      sim.scrollX = Math.min(end, sim.scrollX + L.scrollSpeed * DT);
      if (sim.scrollX < end) p.x = Math.min(p.x, sim.scrollX + 9);
      if (p.x < sim.scrollX - 10.5) killPlayer(sim, 'squash');
    }
  }

  if (p.state === 'play' && !held) {
    if (sim.hard) stepHorde(sim);
    stepBattery(sim);
  }

  // Entities. New ones may be appended while iterating; they start next tick.
  const count = sim.ents.length;
  for (let i = 0; i < count; i++) {
    const e = sim.ents[i];
    if (e.gone || e.type === 'mover' || e.type === 'faller') continue;
    if (e.dead) {
      e.dead += DT;
      if (e.how !== 'stomp') {
        e.vy -= 40 * DT;
        e.x += e.vx * DT;
        e.y += e.vy * DT;
      }
      if (e.dead > 1.1) e.gone = true;
      continue;
    }
    if (!e.active) {
      if (Math.abs(e.x - p.x) < 19 && Math.abs(e.y - p.y) < 16) e.active = true;
      else continue;
    }
    if (e.type === 'boss') {
      stepBoss(sim, e);
      continue;
    }
    if (held && (isFoe(e) || isProjectile(e) || e.type === 'stamp')) {
      if (isFoe(e)) foeContact(sim, e, inp);
      continue;
    }
    if (p.state === 'play' || !isFoe(e)) stepEntity(sim, e, inp);
  }
  if (Math.floor(sim.time * 2) !== Math.floor((sim.time - DT) * 2)) {
    sim.ents = sim.ents.filter((e) => !e.gone);
  }
  return sim;
}

/** Shared by the boss code: a stomp that lands on something large. */
export function playerStomps(sim, e) {
  const p = sim.p;
  return p.vy < 0 && p.y - p.vy * DT > e.y + e.h * 0.62;
}
export { overlap, bounce };
