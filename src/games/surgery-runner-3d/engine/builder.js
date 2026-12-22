import { T } from './constants.js';

/**
 * Level builder. A level is written as a string of segments; inside a segment
 * x counts from its left edge and dy counts tiles above its ground, so parts
 * can be moved around without recounting the whole map.
 */
export class LevelBuilder {
  constructor(meta) {
    this.meta = meta;
    this.h = meta.h || 18;
    this.groundTile = meta.groundTile || T.GROUND;
    this.cx = 0; // cursor
    this.gy = 0; // current ground height
    this.cells = new Map();
    this.contents = {};
    this.coins = [];
    this.ents = [];
    this.tubes = [];
    this.zones = [];
    this.cardCount = 0;
    this.goalAt = null;
    this.spawnAt = null;
    this.arena = null;
    this.signs = [];
  }

  // ----- Terrain -----
  put(x, y, tile) {
    if (y >= 0 && y < this.h) this.cells.set(`${x},${y}`, tile);
    return this;
  }

  /** Ground `len` tiles long with its surface at height `top`. */
  seg(len, top, fn, tile = this.groundTile) {
    this.ox = this.cx;
    this.gy = top;
    for (let x = 0; x < len; x++) for (let y = 0; y < top; y++) this.put(this.cx + x, y, y === top - 1 ? tile : T.GROUND);
    this.len = len;
    if (fn) fn(this);
    this.cx += len;
    return this;
  }

  /** A hole. dy still counts from the last ground height. */
  gap(len, fn, { lava = 0 } = {}) {
    this.ox = this.cx;
    this.len = len;
    for (let x = 0; x < len; x++) for (let y = 0; y < lava; y++) this.put(this.cx + x, y, T.LAVA);
    if (fn) fn(this);
    this.cx += len;
    return this;
  }

  lava(len, depth, fn) {
    return this.gap(len, fn, { lava: depth });
  }

  box(x, dy, w, h, tile) {
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) this.put(this.ox + x + i, this.gy + dy + j, tile);
    return this;
  }
  steel(x, dy, w = 1, h = 1) {
    return this.box(x, dy, w, h, T.STEEL);
  }
  crate(x, dy, w = 1, h = 1) {
    return this.box(x, dy, w, h, T.CRATE);
  }
  shelf(x, dy, w = 3) {
    return this.box(x, dy, w, 1, T.SHELF);
  }
  ice(x, dy, w = 3) {
    return this.box(x, dy, w, 1, T.ICE);
  }
  earth(x, dy, w = 1, h = 1) {
    return this.box(x, dy, w, h, T.GROUND);
  }
  sharps(x, w = 1, dy = 0) {
    return this.box(x, dy, w, 1, T.SHARPS);
  }
  belt(x, dy, w, dir) {
    return this.box(x, dy, w, 1, dir > 0 ? T.BELT_R : T.BELT_L);
  }
  ceiling(from, to, bottom, tile = T.GROUND) {
    for (let x = from; x < to; x++) for (let y = bottom; y < this.h; y++) this.put(x, y, tile);
    return this;
  }

  rx(x, dy, what = 'coin', alt) {
    const X = this.ox + x;
    const Y = this.gy + dy;
    this.put(X, Y, T.RX);
    this.pending = this.pending || [];
    this.pending.push([X, Y, what, alt]);
    return this;
  }

  // ----- Things to collect -----
  coin(x, dy) {
    this.coins.push({ x: this.ox + x + 0.5, y: this.gy + dy + 0.5 });
    return this;
  }
  row(x, dy, n = 3, step = 1) {
    for (let i = 0; i < n; i++) this.coin(x + i * step, dy);
    return this;
  }
  col(x, dy, n = 3) {
    for (let i = 0; i < n; i++) this.coin(x, dy + i);
    return this;
  }
  arc(x, dy, n = 5, height = 2) {
    for (let i = 0; i < n; i++) {
      const k = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      this.coin(x + i, dy + Math.round((1 - k * k) * height));
    }
    return this;
  }
  block(x, dy, w, h) {
    for (let j = 0; j < h; j++) this.row(x, dy + j, w);
    return this;
  }
  card(x, dy) {
    this.ents.push({ type: 'card', n: this.cardCount, x: this.ox + x + 0.5, y: this.gy + dy, w: 0.9, h: 1 });
    this.cardCount += 1;
    return this;
  }

  // ----- Things that move -----
  foe(type, x, dy = 0, opts = {}) {
    this.ents.push({ type, x: this.ox + x + 0.5, y: this.gy + dy, ...opts });
    return this;
  }
  mover(x, dy, { w = 3, dx = 0, up = 0, period = 5, phase = 0 } = {}) {
    this.ents.push({ type: 'mover', x: this.ox + x + w / 2, y: this.gy + dy + 0.5, w, h: 0.5, dx, dy: up, period, phase });
    return this;
  }
  faller(x, dy, w = 2) {
    this.ents.push({ type: 'faller', x: this.ox + x + w / 2, y: this.gy + dy + 0.5, w, h: 0.5, st: 0 });
    return this;
  }
  spring(x, dy = 0) {
    this.ents.push({ type: 'spring', x: this.ox + x + 0.5, y: this.gy + dy, w: 1, h: 0.9 });
    return this;
  }
  bar(x, dy, { len = 3, speed = 1.6, phase = 0 } = {}) {
    this.steel(x, dy);
    this.ents.push({ type: 'bar', x: this.ox + x + 0.5, y: this.gy + dy + 0.5, w: 1, h: 1, len, speed, phase });
    return this;
  }
  stamp(x, { up = 6, floor = 0, auto = 0, phase = 0 } = {}) {
    this.ents.push({ type: 'stamp', x: this.ox + x + 1, y: this.gy + up, floor: this.gy + floor, w: 1.8, h: 2, auto, phase });
    return this;
  }
  ember(x, { rise = 6, every = 2.8, phase = 0, dy = -2 } = {}) {
    this.ents.push({ type: 'ember', x: this.ox + x + 0.5, y: Math.max(0, this.gy + dy), w: 0.7, h: 0.7, rise, every, phase });
    return this;
  }
  check(x, dy = 0) {
    this.ents.push({ type: 'check', x: this.ox + x + 0.5, y: this.gy + dy, w: 1, h: 3 });
    return this;
  }
  sign(x, text, dy = 0) {
    this.signs.push({ x: this.ox + x + 0.5, y: this.gy + dy, text });
    return this;
  }

  /** A pneumatic pod tube. Give it an id, and `to` names where it leads. */
  tube(x, height, id, to = null) {
    this.box(x, 0, 2, height, T.TUBE);
    this.tubes.push({ id, toId: to, x: this.ox + x + 1, y: this.gy + height, h: height });
    return this;
  }

  spawn(x, dy = 0) {
    this.spawnAt = { x: this.ox + x + 0.5, y: this.gy + dy };
    return this;
  }
  goal(x) {
    this.goalAt = { x: this.ox + x + 0.5, y: this.gy };
    return this;
  }

  /** Everything from here on belongs to a separate room, e.g. a bonus store. */
  room(theme) {
    this.zones.push({ x0: this.zoneStart || 0, x1: this.cx, theme: this.zoneTheme || null });
    this.cx += 26;
    this.zoneStart = this.cx;
    this.zoneTheme = theme;
    return this;
  }

  boss(kind, x, dy = 0) {
    this.ents.push({ type: 'boss', kind, x: this.ox + x, y: this.gy + dy });
    return this;
  }

  build() {
    const w = this.cx;
    const grid = new Uint8Array(w * this.h);
    this.cells.forEach((tile, key) => {
      const [x, y] = key.split(',').map(Number);
      if (x >= 0 && x < w) grid[y * w + x] = tile;
    });
    const contents = {};
    (this.pending || []).forEach(([x, y, what, alt]) => {
      contents[y * w + x] = what;
      if (alt) contents[`${y * w + x}+`] = alt;
    });
    const coinIndex = {};
    this.coins.forEach((c, i) => {
      coinIndex[Math.floor(c.y) * w + Math.floor(c.x)] = i;
    });
    this.zones.push({ x0: this.zoneStart || 0, x1: w, theme: this.zoneTheme || null });
    const byId = Object.fromEntries(this.tubes.map((t) => [t.id, t]));
    const tubes = this.tubes.map((t) => ({ ...t, to: t.toId ? { x: byId[t.toId].x, y: byId[t.toId].y } : null }));
    return Object.freeze({
      ...this.meta,
      w,
      h: this.h,
      grid,
      contents,
      coins: this.coins,
      coinIndex,
      ents: this.ents,
      tubes,
      zones: this.zones,
      goal: this.goalAt,
      spawn: this.spawnAt,
      arena: this.arena,
      signs: this.signs,
      cardCount: this.cardCount,
    });
  }
}
