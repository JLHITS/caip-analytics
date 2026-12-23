// Shared constants for Surgery Runner 3D. One world unit is one tile.
// Nothing in engine/ touches the DOM or three.js, so the whole game can be
// simulated (and every level proved beatable) from a plain Node test.

export const DT = 1 / 60;

export const T = Object.freeze({
  EMPTY: 0,
  GROUND: 1,
  STEEL: 2,
  CRATE: 3, // cardboard supplies box, breakable
  RX: 4, // pharmacy cross block, holds a prize
  USED: 5,
  SHELF: 6, // one-way platform
  SHARPS: 7, // needles
  ICE: 8,
  BELT_R: 9,
  BELT_L: 10,
  LAVA: 11, // molten burnout
  TUBE: 12, // pneumatic pod tube
});

const SOLID = new Uint8Array(16);
[T.GROUND, T.STEEL, T.CRATE, T.RX, T.USED, T.ICE, T.BELT_R, T.BELT_L, T.TUBE].forEach((t) => {
  SOLID[t] = 1;
});
export const isSolid = (t) => SOLID[t] === 1;

export const PLAYER = Object.freeze({
  W: 0.7,
  H: 1.5,
  WALK: 6.6,
  RUN: 10,
  JUMP: 17.6,
  GRAVITY_UP: 38,
  GRAVITY_CUT: 92,
  GRAVITY_DOWN: 56,
  MAX_FALL: 20,
  COYOTE: 0.1,
  BUFFER: 0.13,
  INVULNERABLE: 1.7,
});

export const SCORE = Object.freeze({
  COIN: 50,
  FOE: 200,
  CARD: 1000,
  ITEM: 500,
  BOSS_HIT: 1000,
  BOSS: 5000,
  POLE_MAX: 5000,
  SECOND: 25,
});

export const POWER_HOUR_SECONDS = 9;
export const MAGNET_SECONDS = 16;
export const START_LIVES = 5;
export const MAX_LIVES = 99;
export const COINS_PER_LIFE = 100;

/** What each enemy is called when it ends the shift. */
export const FOE_NAMES = Object.freeze({
  germ: 'a passing germ',
  phone: 'a ringing phone',
  letter: 'an unread letter',
  ghost: 'a DNA ghost',
  clip: 'a clipboard',
  tape: 'red tape',
  virus: 'a virus',
  rod: 'a rogue bacterium',
  fax: 'the last fax machine',
  sheet: 'a flying fax',
  wave: 'a ringtone shockwave',
  spore: 'a superbug spore',
  lob: 'a roll of red tape',
  file: 'a falling file',
  stamp: 'the DECLINED stamp',
  bar: 'a spinning thermometer',
  ember: 'burnout',
  boss: 'the boss',
  sharps: 'a stray sharp',
  lava: 'burnout',
  fall: 'a long drop',
  chase: 'the 8am phone rush',
  tide: 'the rising inbox',
  squash: 'a dead end',
  patient: 'the waiting room',
  memo: 'another new target',
});
