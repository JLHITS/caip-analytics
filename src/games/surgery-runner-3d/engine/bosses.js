import { DT } from './constants.js';
import { addEntity, award, bounce, emit, hurtPlayer, isFoe, killFoe, moveBody, overlap, playerStomps, random } from './sim.js';
import { powerOn } from './powers.js';

/**
 * Five bosses, one small state machine. Every boss telegraphs, attacks, then
 * leaves an opening. `guard` means it glows and cannot be stomped.
 */
const SPECS = {
  switchboard: { w: 2.6, h: 2.6, hp: 3 },
  printzilla: { w: 3.2, h: 2.6, hp: 4 },
  superbug: { w: 2.4, h: 2.4, hp: 4 },
  titan: { w: 2.8, h: 2.8, hp: 4 },
  backlog: { w: 3.6, h: 4, hp: 6 },
};
export const bossSpec = (kind) => SPECS[kind];

export const BOSS_NAMES = {
  switchboard: 'The Switchboard',
  printzilla: 'Printzilla',
  superbug: 'The Superbug',
  titan: 'The Red Tape Titan',
  backlog: 'The Backlog',
};

const go = (e, st) => {
  e.st = st;
  e.t = 0;
  e.f = 0;
};
const every = (e, seconds) => Math.floor(e.t / seconds) !== Math.floor((e.t - DT) / seconds);
const minions = (sim) => sim.ents.filter((e) => isFoe(e) && e.type !== 'patient' && !e.dead && !e.gone).length;

export function hitBoss(sim, e) {
  if (e.inv > 0 || e.st === 'dying') return;
  e.hp -= 1;
  e.inv = 1.5;
  e.guard = false;
  award(sim, 1000, e.x, e.y + e.h);
  if (e.hp <= 0) {
    go(e, 'dying');
    e.vx = 0;
    sim.ents.forEach((o) => {
      if (isFoe(o) && !o.dead) killFoe(sim, o, 'bump');
      else if (['wave', 'sheet', 'spore', 'lob', 'file'].includes(o.type)) o.gone = true;
    });
    emit(sim, 'bossDown', { x: e.x, y: e.y, kind: e.kind });
  } else {
    go(e, 'stagger');
    emit(sim, 'bossHit', { x: e.x, y: e.y + e.h * 0.7, hp: e.hp, kind: e.kind });
  }
}

function waves(sim, e, speed = 7) {
  for (const d of [-1, 1]) {
    addEntity(sim, {
      type: 'wave',
      x: e.x + d * (e.w / 2 + 0.3),
      y: sim.level.arena.floor,
      w: 0.7,
      h: 0.7,
      vx: d * speed,
      active: true,
    });
  }
}

function rain(sim, count, aimed) {
  const { x0, x1, floor } = sim.level.arena;
  for (let i = 0; i < count; i++) {
    const x = aimed && i === 0 ? sim.p.x : x0 + 1.5 + random(sim) * (x1 - x0 - 3);
    addEntity(sim, { type: 'file', x, y: floor + 11.5, w: 0.9, h: 0.9, active: true, warn: 0.85 + i * 0.22, floor: floor + 3.2 });
  }
}

function physics(sim, e, gravity = 42) {
  e.vy = Math.max(e.vy - gravity * DT, -24);
  const wasAir = !e.onGround;
  moveBody(sim, e, e.vx * DT, e.vy * DT, { oneWay: false });
  const { x0, x1 } = sim.level.arena;
  if (e.x < x0 + e.w / 2) {
    e.x = x0 + e.w / 2;
    e.hitWall = -1;
  }
  if (e.x > x1 - e.w / 2) {
    e.x = x1 - e.w / 2;
    e.hitWall = 1;
  }
  const landed = wasAir && e.onGround;
  if (e.onGround) e.vy = 0;
  return landed;
}

const slam = (sim, e, size = 2) => emit(sim, 'slam', { x: e.x, y: e.y, size });

const BRAINS = {
  // Hops after you and rings for reinforcements.
  switchboard(sim, e, rage) {
    if (e.st === 'idle') {
      physics(sim, e);
      e.vx = 0;
      if (e.t > 1 - rage * 0.35) {
        e.n += 1;
        go(e, e.n % 4 === 0 ? 'call' : 'hop');
      }
    } else if (e.st === 'hop') {
      if (!e.f) {
        e.f = 1;
        e.vy = 16;
        e.onGround = false;
        e.vx = Math.sign(sim.p.x - e.x || 1) * (3.6 + rage * 2.6);
      }
      if (physics(sim, e)) {
        e.vx = 0;
        slam(sim, e);
        waves(sim, e, 6 + rage * 2);
        go(e, 'idle');
      }
    } else if (e.st === 'call') {
      physics(sim, e);
      e.vx = 0;
      if (every(e, 0.28)) emit(sim, 'ring', { x: e.x, y: e.y + 2 });
      if (!e.f && e.t > 0.9) {
        e.f = 1;
        if (minions(sim) < 3)
          for (const d of [-1, 1])
            addEntity(sim, { type: 'phone', x: e.x + d * 1.6, y: e.y + 1.6, vx: d * 4, vy: 9, active: true });
      }
      if (e.t > 1.7) go(e, 'idle');
    }
  },

  // Sprays paper, then charges and jams against the wall.
  printzilla(sim, e, rage) {
    const { x0, x1, floor } = sim.level.arena;
    if (e.st === 'idle') {
      physics(sim, e);
      e.vx = 0;
      e.face = sim.p.x < e.x ? -1 : 1;
      if (e.t > 0.8) go(e, 'shoot');
    } else if (e.st === 'shoot') {
      physics(sim, e);
      e.vx = 0;
      if (every(e, 0.62 - rage * 0.15)) {
        const high = e.n % 3 === 1;
        e.n += 1;
        addEntity(sim, {
          type: 'sheet',
          x: e.x + e.face * 1.8,
          y: floor + (high ? 2.1 : 0.5),
          w: 0.8,
          h: 0.4,
          vx: e.face * (6.5 + rage * 2),
          active: true,
          life: 5,
        });
        emit(sim, 'fax', { x: e.x + e.face * 1.8, y: floor + 1 });
      }
      if (e.t > 2.4 + rage) go(e, 'rev');
    } else if (e.st === 'rev') {
      e.guard = true;
      physics(sim, e);
      e.vx = 0;
      if (e.t > 0.85) go(e, 'charge');
    } else if (e.st === 'charge') {
      e.guard = true;
      e.vx = e.face * (11 + rage * 3);
      physics(sim, e);
      if (e.x <= x0 + e.w / 2 + 0.05 || e.x >= x1 - e.w / 2 - 0.05) {
        if (e.hitWall === e.face) {
          e.guard = false;
          e.vx = 0;
          slam(sim, e, 3);
          if (rage > 0.4) rain(sim, 3, false);
          go(e, 'jam');
        }
      }
    } else if (e.st === 'jam') {
      physics(sim, e);
      if (e.t > 2.3 - rage * 0.5) go(e, 'idle');
    }
  },

  // Drifts about covered in spikes, then has to rest.
  superbug(sim, e, rage) {
    const { x0, x1, floor } = sim.level.arena;
    const drift = (tx, ty, speed) => {
      const dx = tx - e.x;
      const dy = ty - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const s = Math.min(speed, d * 3);
      e.x += (dx / d) * s * DT;
      e.y += (dy / d) * s * DT;
    };
    if (e.st === 'idle' || e.st === 'drift') {
      e.guard = true;
      drift(sim.p.x, floor + 3.6 + Math.sin(sim.time * 2) * 1.2, 3.4 + rage * 2);
      if (e.t > 2.6 - rage * 0.6) go(e, 'burst');
    } else if (e.st === 'burst') {
      e.guard = true;
      if (!e.f && e.t > 0.6) {
        e.f = 1;
        e.n += 1;
        const shots = 6 + Math.round(rage * 4);
        for (let i = 0; i < shots; i++) {
          const a = (i / shots) * Math.PI * 2 + e.n * 0.35;
          addEntity(sim, {
            type: 'spore',
            x: e.x + Math.cos(a) * 1.2,
            y: e.y + 1 + Math.sin(a) * 1.2,
            w: 0.45,
            h: 0.45,
            vx: Math.cos(a) * 4.4,
            vy: Math.sin(a) * 4.4,
            active: true,
          });
        }
        emit(sim, 'burst', { x: e.x, y: e.y + 1.2 });
      }
      if (e.t > 1.1) go(e, 'rest');
    } else if (e.st === 'rest') {
      e.guard = false;
      drift(Math.min(x1 - 3, Math.max(x0 + 3, e.x)), floor + 0.5, 5);
      if (e.t > 3 - rage * 0.7) go(e, 'drift');
    }
  },

  // Rolls wall to wall, then unravels.
  titan(sim, e, rage) {
    if (e.st === 'idle') {
      physics(sim, e);
      e.vx = 0;
      e.face = sim.p.x < e.x ? -1 : 1;
      if (e.t > 0.7) go(e, e.n % 2 ? 'throw' : 'rev');
    } else if (e.st === 'rev') {
      e.guard = true;
      physics(sim, e);
      e.vx = 0;
      if (e.t > 0.7) {
        go(e, 'roll');
        e.k = 0;
      }
    } else if (e.st === 'roll') {
      e.guard = true;
      e.vx = e.face * (8.6 + rage * 3.4);
      if (rage > 0.4 && e.onGround && every(e, 1.3)) {
        e.vy = 14;
        e.onGround = false;
      }
      if (physics(sim, e) && rage > 0.4) slam(sim, e, 1);
      if (e.hitWall) {
        e.face = -e.hitWall;
        e.k += 1;
        slam(sim, e, 2);
      }
      if (e.k >= 2) {
        e.guard = false;
        e.vx = 0;
        e.n += 1;
        go(e, 'dizzy');
      }
    } else if (e.st === 'dizzy') {
      physics(sim, e);
      e.vx *= 0.9;
      if (e.t > 2.7 - rage * 0.6) go(e, 'idle');
    } else if (e.st === 'throw') {
      physics(sim, e);
      e.vx = 0;
      if (every(e, 0.5)) {
        const dx = sim.p.x - e.x;
        addEntity(sim, {
          type: 'lob',
          x: e.x,
          y: e.y + 2.6,
          w: 0.7,
          h: 0.7,
          vx: Math.max(-11, Math.min(11, dx * 0.85 + (random(sim) - 0.5) * 3)),
          vy: 12,
          active: true,
        });
        emit(sim, 'fire', { x: e.x, y: e.y + 2.6 });
      }
      if (e.t > 1.6 + rage) {
        e.n += 1;
        go(e, 'idle');
      }
    }
  },

  // The final boss borrows a trick from everyone.
  backlog(sim, e, rage) {
    const { x0, x1, floor } = sim.level.arena;
    const phase = e.hp > 4 ? 0 : e.hp > 2 ? 1 : 2;
    if (e.st === 'idle') {
      physics(sim, e);
      e.vx = 0;
      e.face = sim.p.x < e.x ? -1 : 1;
      if (e.t > 1.1 - phase * 0.2) {
        e.n += 1;
        const plans = [
          ['hop', 'rain', 'hop'],
          ['hop', 'shoot', 'rain', 'call'],
          ['rev', 'hop', 'shoot', 'rain'],
        ];
        const plan = plans[phase];
        go(e, plan[e.n % plan.length]);
      }
    } else if (e.st === 'hop') {
      if (!e.f) {
        e.f = 1;
        e.vy = 17;
        e.onGround = false;
        e.vx = Math.max(-7, Math.min(7, (sim.p.x - e.x) * 1.1));
      }
      if (physics(sim, e)) {
        e.vx = 0;
        slam(sim, e, 3);
        waves(sim, e, 6.5 + phase);
        go(e, 'tired');
      }
    } else if (e.st === 'rain') {
      physics(sim, e);
      e.vx = 0;
      if (!e.f) {
        e.f = 1;
        emit(sim, 'roar', { x: e.x, y: e.y + 3 });
        rain(sim, 4 + phase * 2, true);
      }
      if (e.t > 2.3) go(e, 'tired');
    } else if (e.st === 'shoot') {
      physics(sim, e);
      e.vx = 0;
      if (every(e, 0.7 - phase * 0.1)) {
        const lane = Math.floor(e.t / 0.6) % 3;
        addEntity(sim, {
          type: 'sheet',
          x: e.x + e.face * 2,
          y: floor + 0.5 + lane * 1.6,
          w: 0.8,
          h: 0.4,
          vx: e.face * (6.5 + phase),
          active: true,
          life: 5,
        });
        emit(sim, 'fax', { x: e.x + e.face * 2, y: floor + 1.5 });
      }
      if (e.t > 2.4) go(e, 'tired');
    } else if (e.st === 'call') {
      physics(sim, e);
      e.vx = 0;
      if (!e.f && e.t > 0.6) {
        e.f = 1;
        if (minions(sim) < 3) {
          addEntity(sim, { type: 'phone', x: e.x - 2.4, y: e.y + 2, vx: -4, vy: 9, active: true });
          addEntity(sim, { type: 'germ', x: e.x + 2.4, y: e.y + 2, face: sim.p.x < e.x ? -1 : 1, active: true });
        }
        emit(sim, 'roar', { x: e.x, y: e.y + 3 });
      }
      if (e.t > 1.4) go(e, 'tired');
    } else if (e.st === 'rev') {
      e.guard = true;
      physics(sim, e);
      e.vx = 0;
      if (e.t > 0.9) go(e, 'charge');
    } else if (e.st === 'charge') {
      e.guard = true;
      e.vx = e.face * (10.5 + rage * 2);
      physics(sim, e);
      if ((e.x <= x0 + e.w / 2 + 0.05 || e.x >= x1 - e.w / 2 - 0.05) && e.hitWall === e.face) {
        e.guard = false;
        e.vx = 0;
        slam(sim, e, 3);
        rain(sim, 3, false);
        go(e, 'tired');
      }
    } else if (e.st === 'tired') {
      physics(sim, e);
      if (e.t > 1.7 - phase * 0.25) go(e, 'idle');
    }
  },
};

export function stepBoss(sim, e) {
  const p = sim.p;
  const { floor } = sim.level.arena;
  const held = p.state === 'play' && powerOn(p, 'hold') && e.st !== 'dying';
  if (!held) e.t += DT;
  if (e.inv > 0) e.inv -= DT;

  if (e.st === 'sleep') {
    physics(sim, e);
    if (Math.abs(p.x - e.x) < 14) {
      go(e, 'intro');
      emit(sim, 'bossIntro', { kind: e.kind, x: e.x, y: e.y });
    }
    return;
  }
  if (e.st === 'intro') {
    if (e.kind !== 'superbug') physics(sim, e);
    if (e.t > 1.8) go(e, 'idle');
    return;
  }
  if (e.st === 'dying') {
    if (every(e, 0.16) && e.t < 1.9) emit(sim, 'boom', { x: e.x + (random(sim) - 0.5) * e.w, y: e.y + random(sim) * e.h });
    if (e.t > 2.1) {
      e.gone = true;
      emit(sim, 'bossGone', { x: e.x, y: e.y + e.h / 2 });
      addEntity(sim, { type: 'heart', x: e.x, y: e.y + 4, w: 1.2, h: 1.2, active: true, floor: floor + 0.8 });
    }
    return;
  }
  if (held) {
    e.guard = false; // on hold: nothing to do but be stomped
  } else if (e.st === 'stagger') {
    e.vx *= 0.92;
    if (e.kind !== 'superbug') physics(sim, e);
    if (e.t > 1.05) go(e, 'idle');
  } else {
    e.guard = false;
    // On hard mode they turn up already cross.
    BRAINS[e.kind](sim, e, Math.min(1.15, 1 - e.hp / e.maxHp + (sim.hard ? 0.3 : 0)));
  }

  if (p.state !== 'play' || !overlap(p, e, 0.12)) return;
  if (playerStomps(sim, e)) {
    if (e.guard && p.powerHour <= 0) {
      p.vy = 13;
      hurtPlayer(sim, 'boss');
      return;
    }
    if (e.inv <= 0) {
      hitBoss(sim, e);
      emit(sim, 'stomp', { x: e.x, y: e.y + e.h, combo: 1 });
    }
    bounce(p, { jump: true });
    // Throw the hero clear so that one stomp never becomes two.
    p.vx = (p.x < e.x ? -1 : 1) * 7;
    p.lock = 0.25;
    return;
  }
  if (!held && (e.inv <= 0 || e.guard)) hurtPlayer(sim, 'boss');
}
