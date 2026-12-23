import * as THREE from 'three';
import { Kit, geo, mats } from './kit.js';

/**
 * What tells the heroes apart: how they dress, how they wear their hair, and
 * the kit each one carries. hero.js supplies the body underneath.
 */

/** `gap` is how wide the front hangs open, in radians. `hem` is how low it hangs. */
export const OUTFITS = {
  coat: { gap: 0.82, hem: -0.17, flare: 0.315, tails: true },
  vest: { gap: 0, hem: -0.05, flare: 0.292 },
  cardigan: { gap: 0.95, hem: -0.1, flare: 0.3 },
  polo: { gap: 0, hem: -0.03, flare: 0.28, bare: true },
  tunic: { gap: 0, hem: -0.13, flare: 0.31 },
  suit: { gap: 0.6, hem: -0.11, flare: 0.3 },
};

/** Badges, collars, pockets and stripes, in torso space. */
export function trimmings(c) {
  const k = new Kit();
  const lanyard = () => k.box(0.09, 0.07, 0.02, '#2f86ff', { x: -0.19, y: 0.24, z: 0.195, ry: -0.7, r: 0.01 });
  switch (c.outfit) {
    case 'vest':
      for (const y of [0.05, 0.2])
        k.ring(0.272, 0.022, '#f4ff5a', { y, rx: Math.PI / 2, sy: 0.94, sz: 1.5 }).ring(0.276, 0.012, '#eef2f6', {
          y,
          rx: Math.PI / 2,
          sy: 0.94,
        });
      for (const s of [-1, 1]) k.cap(0.03, 0.22, '#f4ff5a', { x: s * 0.13, y: 0.32, z: 0.2, rx: -0.35 });
      k.box(0.2, 0.09, 0.02, '#ffffff', { y: 0.33, z: 0.235, rx: -0.35, r: 0.01 });
      k.box(0.15, 0.03, 0.025, '#1f7a4c', { y: 0.33, z: 0.243, rx: -0.35, r: 0.005 });
      break;
    case 'cardigan':
      for (const s of [-1, 1])
        k.box(0.05, 0.4, 0.03, c.trim, { x: s * 0.13, y: 0.18, z: 0.215, rz: s * -0.12, rx: -0.12, r: 0.012 });
      for (let i = 0; i < 3; i++) k.ball(0.018, '#ffffff', { x: 0.135 - i * 0.004, y: 0.06 + i * 0.09, z: 0.24, seg: 8 });
      lanyard();
      k.cap(0.008, 0.2, '#ff5f92', { x: -0.13, y: 0.36, z: 0.18, rz: 0.4 });
      break;
    case 'polo':
      for (const s of [-1, 1])
        k.box(0.13, 0.055, 0.03, c.trim, { x: s * 0.07, y: 0.43, z: 0.13, rz: s * 0.5, rx: -0.5, r: 0.012 });
      k.box(0.035, 0.13, 0.02, c.trim, { y: 0.35, z: 0.215, rx: -0.4, r: 0.006 });
      k.ball(0.035, '#ffffff', { x: 0.13, y: 0.28, z: 0.215, sz: 0.4, seg: 10 });
      k.ring(0.278, 0.014, c.trim, { y: -0.02, rx: Math.PI / 2, sy: 0.92 });
      break;
    case 'tunic':
      for (const s of [-1, 1])
        k.box(0.12, 0.06, 0.03, c.trim, { x: s * 0.075, y: 0.42, z: 0.14, rz: s * 0.6, rx: -0.5, r: 0.012 });
      k.cap(0.008, 0.42, c.trim, { y: 0.14, z: 0.272, rx: -0.1 });
      // A fob watch, worn upside down as they should be.
      k.cap(0.01, 0.05, '#ffd34d', { x: 0.13, y: 0.29, z: 0.215 }).ball(0.035, '#ffffff', {
        x: 0.13,
        y: 0.235,
        z: 0.23,
        sz: 0.4,
      });
      k.ring(0.034, 0.008, '#ffd34d', { x: 0.13, y: 0.235, z: 0.238 });
      k.ring(0.3, 0.014, c.trim, { y: -0.12, rx: Math.PI / 2, sy: 0.92 });
      break;
    case 'suit':
      for (const s of [-1, 1])
        k.box(0.085, 0.25, 0.03, '#2c3850', { x: s * 0.125, y: 0.31, z: 0.2, rz: s * -0.3, rx: -0.2, r: 0.014 });
      k.box(0.06, 0.055, 0.04, c.trim, { y: 0.4, z: 0.175, rx: -0.4, r: 0.014 })
        .box(0.075, 0.24, 0.022, c.trim, { y: 0.25, z: 0.225, rx: -0.13, r: 0.01 })
        .box(0.05, 0.05, 0.022, c.trim, { y: 0.125, z: 0.238, rz: Math.PI / 4, r: 0.008 });
      k.box(0.09, 0.03, 0.02, '#ffffff', { x: 0.17, y: 0.27, z: 0.215, ry: 0.6, r: 0.006 });
      break;
    default:
      for (const s of [-1, 1])
        k.box(0.075, 0.27, 0.03, c.trim, { x: s * 0.125, y: 0.31, z: 0.2, rz: s * -0.24, rx: -0.2, r: 0.014 });
      k.box(0.12, 0.13, 0.03, c.trim, { x: 0.2, y: 0.06, z: 0.2, ry: 0.7, r: 0.012 });
      lanyard();
      k.cap(0.012, 0.08, '#ff5a5a', { x: 0.185, y: 0.15, z: 0.215 }).cap(0.012, 0.08, '#2f6fe0', { x: 0.225, y: 0.15, z: 0.19 });
  }
  return k;
}

const brows = (k, color) => {
  for (const s of [-1, 1]) k.cap(0.018, 0.075, color, { x: s * 0.118, y: 0.425, z: 0.285, rz: Math.PI / 2 - s * 0.16, rx: 0.2 });
};

/** Head space: the skull is a ball of radius 0.335 centred at y 0.27. */
export function hair(c) {
  const k = new Kit();
  const col = c.hair;
  brows(k, c.style === 'hijab' ? '#2a1a14' : c.style === 'bald' ? '#a3a8b2' : col);
  if (!['hijab', 'bald', 'fade'].includes(c.style)) k.add(geo.dome(0.352, 1.45, 24), col, { y: 0.29, rx: -0.5, sz: 0.97 });
  switch (c.style) {
    case 'quiff':
      k.ball(0.15, col, { y: 0.585, z: 0.17, x: -0.05, sx: 1.4, sy: 0.85, rz: 0.2 })
        .ball(0.12, col, { y: 0.61, z: 0.13, x: 0.12, sx: 1.1 })
        .ball(0.13, col, { y: 0.6, z: 0.0, x: -0.02, sx: 1.6, sy: 0.7 });
      break;
    case 'bun':
      k.ball(0.15, col, { y: 0.68, z: -0.1 }).ring(0.09, 0.03, '#ffd34d', { y: 0.59, z: -0.08, rx: Math.PI / 2 - 0.4 });
      k.ball(0.13, col, { x: -0.16, y: 0.5, z: 0.18, sx: 1.2, sy: 0.7, rz: 0.5 }).ball(0.12, col, {
        x: 0.13,
        y: 0.52,
        z: 0.18,
        sx: 1.2,
        sy: 0.7,
        rz: -0.4,
      });
      for (const s of [-1, 1]) k.cap(0.045, 0.12, col, { x: s * 0.31, y: 0.2, z: 0.07 });
      break;
    case 'beard':
      k.ball(0.12, col, { y: 0.57, z: 0.14, sx: 1.9, sy: 0.6 }).ball(0.1, col, { x: 0.12, y: 0.6, z: 0.06, sx: 1.5, sy: 0.7 });
      k.add(geo.dome(0.3, 1.25, 22), col, { y: 0.2, z: 0.03, rx: Math.PI - 0.35, sz: 0.98, sy: 0.92 });
      k.cap(0.034, 0.1, col, { x: -0.05, y: 0.18, z: 0.325, rz: 1.35 }).cap(0.034, 0.1, col, {
        x: 0.05,
        y: 0.18,
        z: 0.325,
        rz: -1.35,
      });
      break;
    case 'afro': {
      k.ball(0.4, col, { y: 0.52, z: -0.16, sx: 1.1, seg: 22 });
      for (let i = 0; i < 22; i++) {
        const a = i * 2.4;
        const h = i / 22;
        const r = 0.4 * Math.sqrt(1 - (h * 0.9) ** 2);
        const z = Math.sin(a) * r - 0.16;
        if (z > 0.12 && h < 0.4) continue; // keep the face clear
        k.ball(0.1, col, { x: Math.cos(a) * r * 1.08, y: 0.52 + h * 0.37, z, seg: 9 });
      }
      k.ring(0.318, 0.03, '#ffe14a', { y: 0.45, z: 0.0, rx: Math.PI / 2 - 0.3, sy: 0.98, sz: 1.5 });
      break;
    }
    case 'bob':
      k.ball(0.35, col, { y: 0.29, z: -0.09, sx: 1.04, seg: 24 });
      for (const s of [-1, 1])
        k.ball(0.13, col, { x: s * 0.31, y: 0.13, z: 0.05, sy: 1.75, sx: 0.72, sz: 1.35 }).ball(0.1, col, {
          x: s * 0.29,
          y: -0.04,
          z: 0.09,
          sx: 0.8,
        });
      k.ball(0.27, col, { y: 0.06, z: -0.17, sx: 1.15, sy: 0.75, sz: 0.8 });
      for (let i = -3; i <= 3; i++)
        k.cap(0.045, 0.09, col, { x: i * 0.068, y: 0.475 - Math.abs(i) * 0.008, z: 0.272 - Math.abs(i) * 0.018, rx: -0.25 });
      k.ball(0.05, '#ff5f92', { x: 0.24, y: 0.5, z: 0.2, sz: 0.5 });
      break;
    case 'fade':
      k.add(geo.dome(0.345, 1.3, 24), col, { y: 0.28, rx: -0.4, sz: 0.98 });
      k.cyl(0.262, 0.312, 0.13, col, { y: 0.545, z: -0.02, seg: 26 }).ball(0.262, col, { y: 0.605, z: -0.02, sy: 0.16, seg: 22 });
      k.ring(0.322, 0.024, '#35d0ff', { y: 0.425, z: 0.004, rx: Math.PI / 2 - 0.2, sy: 0.99, sz: 1.5 });
      break;
    case 'hijab': {
      // A dome with its opening round to the front, then a soft drape below.
      k.add(geo.dome(0.372, 2.02, 28), col, { y: 0.28, z: -0.012, rx: -Math.PI / 2 + 0.16 });
      k.ring(0.322, 0.04, '#27a7a1', { y: 0.265, z: 0.17, rx: 0.16, sy: 1.02 });
      k.add(
        geo.lathe(
          [
            [0.2, 0.14],
            [0.27, 0.05],
            [0.285, -0.06],
            [0.235, -0.13],
            [0.1, -0.12],
          ],
          26,
        ),
        col,
        { y: 0.0, z: 0.02, sz: 0.95 },
      );
      k.cap(0.045, 0.3, '#27a7a1', { x: 0.03, y: -0.03, z: 0.255, rz: 1.25, rx: 0.1 }).ball(0.028, '#ffd34d', {
        x: -0.17,
        y: 0.02,
        z: 0.235,
      });
      break;
    }
    case 'bald':
      for (const s of [-1, 1]) k.ball(0.13, col, { x: s * 0.285, y: 0.3, z: -0.06, sx: 0.55, sy: 0.95, sz: 1.25 });
      k.ball(0.2, col, { y: 0.24, z: -0.2, sx: 1.4, sy: 0.75, sz: 0.75 });
      // A moustache that has seen a great many budgets.
      for (const s of [-1, 1]) k.cap(0.042, 0.1, col, { x: s * 0.075, y: 0.172, z: 0.33, rz: s * 1.25 });
      break;
    default:
      break;
  }
  return k;
}

const STETH = '#17324f';

/** A syringe pointing along +z, one unit long. */
export function syringe(k = new Kit(), liquid = '#35d0ff') {
  const o = { rx: Math.PI / 2 };
  k.cyl(0.12, 0.12, 0.56, '#e9fbff', { ...o, z: 0, seg: 20 })
    .cyl(0.125, 0.125, 0.32, liquid, { ...o, z: 0.1, seg: 20 })
    .cyl(0.19, 0.19, 0.035, '#ffffff', { ...o, z: -0.29 })
    .cyl(0.035, 0.035, 0.3, '#dfe7ee', { ...o, z: -0.42 })
    .cyl(0.13, 0.13, 0.04, '#ffffff', { ...o, z: -0.57 })
    .cyl(0.05, 0.1, 0.1, '#ffffff', { ...o, z: 0.33 })
    .cyl(0.008, 0.022, 0.34, '#cfd9e4', { ...o, z: 0.52, seg: 8 });
  for (let i = 0; i < 4; i++) k.box(0.1, 0.012, 0.012, '#17324f', { y: 0.122, z: -0.14 + i * 0.09, r: 0.002 });
  return k;
}

/**
 * Hangs the kit on a hero. Returns update(active, t): `active` is 0 to 1 as a
 * power comes on.
 */
export const GEAR = {
  stethoscope(h) {
    const k = new Kit();
    k.ring(0.15, 0.022, STETH, { y: 0.45, z: 0.02, rx: Math.PI / 2 - 0.35 })
      .cap(0.019, 0.2, STETH, { x: -0.09, y: 0.33, z: 0.21, rz: 0.12, rx: -0.18 })
      .cap(0.019, 0.14, STETH, { x: 0.1, y: 0.35, z: 0.2, rz: -0.12, rx: -0.18 });
    h.torso.add(k.mesh(h.gloss));
    const disc = (s) =>
      new Kit()
        .cyl(0.055 * s, 0.055 * s, 0.03 * s, '#e9f1f7', { rx: Math.PI / 2 })
        .cyl(0.03 * s, 0.04 * s, 0.03 * s, '#ffffff', { z: 0.017 * s, rx: Math.PI / 2 })
        .mesh(mats.metal());
    const worn = disc(1);
    worn.position.set(-0.075, 0.2, 0.245);
    h.torso.add(worn);
    const held = new THREE.Group();
    const big = disc(4.4);
    const tube = new Kit()
      .cap(0.03, 0.5, STETH, { z: -0.3, y: 0.05, rx: Math.PI / 2 - 0.2 })
      .ring(0.245, 0.03, '#ff4d6d')
      .mesh(h.gloss);
    held.add(big, tube);
    held.position.set(0, -0.36, 0.05);
    held.rotation.x = Math.PI / 2; // faces forwards once the arm is out
    h.arms[1].add(held);
    return (on, t) => {
      held.scale.setScalar(Math.max(0.001, on * (1 + Math.pow(Math.abs(Math.sin(t * 9)), 6) * 0.35)));
      worn.visible = on < 0.5;
    };
  },

  syringe(h) {
    const back = syringe().mesh(h.gloss);
    back.position.set(0.02, 0.22, -0.31);
    back.rotation.set(-Math.PI / 2 + 0.15, 0.0, 0.75, 'ZXY');
    back.scale.setScalar(0.92);
    h.torso.add(back);
    const front = syringe().mesh(h.gloss);
    const level = new THREE.Group(); // keeps the needle straight while the hero leans in
    level.position.set(0, 0.95, 0.75);
    level.rotation.x = -0.5;
    level.add(front);
    h.tilt.add(level);
    return (on, t) => {
      back.visible = on < 0.4;
      front.scale.setScalar(Math.max(0.001, on * 1.9));
      front.rotation.z = t * 16;
    };
  },

  dosette(h) {
    const k = new Kit();
    k.box(0.4, 0.1, 0.24, '#f2f7ff', { r: 0.03 });
    ['#ff5f7a', '#ff9a2e', '#ffd34d', '#5fdc8a', '#35d0ff', '#4a7dff', '#c58bff'].forEach((c, i) =>
      k.box(0.046, 0.03, 0.2, c, { x: -0.159 + i * 0.053, y: 0.055, r: 0.01 }),
    );
    const m = k.mesh(h.gloss);
    m.position.set(0.02, -0.4, 0.08);
    m.rotation.set(0.25, 0.3, 0);
    h.arms[0].add(m);
    return (on, t) => {
      m.scale.setScalar(1 + on * 0.7);
      m.rotation.y = 0.3 + on * t * 6;
    };
  },

  paddles(h) {
    const pads = h.arms.map((arm) => {
      const k = new Kit();
      k.box(0.2, 0.05, 0.24, '#ffe14a', { y: -0.05, r: 0.02 })
        .box(0.17, 0.025, 0.21, '#d6dee6', { y: -0.085, r: 0.01 })
        .box(0.06, 0.07, 0.16, '#e2323c', { y: 0.0, r: 0.02 });
      const m = k.mesh(h.gloss);
      m.position.set(0, -0.37, 0.02);
      arm.add(m);
      return m;
    });
    const pack = new Kit();
    pack
      .box(0.36, 0.34, 0.16, '#ffcf1f', { y: 0.2, z: -0.31, r: 0.05 })
      .box(0.24, 0.16, 0.03, '#26344f', { y: 0.24, z: -0.395, r: 0.01 })
      .add(geo.heart(), '#ff3b4e', { y: 0.24, z: -0.41, s: 0.05, sz: 0.03 });
    h.torso.add(pack.mesh(h.gloss));
    return (on, t) =>
      pads.forEach((m, i) => {
        m.scale.setScalar(1 + on * (0.6 + Math.sin(t * 40 + i) * 0.1));
      });
  },

  headset(h) {
    const k = new Kit();
    k.ring(0.375, 0.024, '#26233a', { y: 0.27, z: -0.01, arc: Math.PI })
      .cyl(0.095, 0.095, 0.07, '#26233a', { x: 0.375, y: 0.25, rz: Math.PI / 2 })
      .cyl(0.07, 0.07, 0.08, '#ff5fb0', { x: 0.385, y: 0.25, rz: Math.PI / 2 })
      .cyl(0.095, 0.095, 0.07, '#26233a', { x: -0.375, y: 0.25, rz: Math.PI / 2 })
      .cap(0.013, 0.26, '#26233a', { x: 0.29, y: 0.12, z: 0.2, rx: Math.PI / 2 - 0.35, rz: 0.62 })
      .ball(0.042, '#ff5fb0', { x: 0.17, y: 0.085, z: 0.335, sx: 1.2 });
    const m = k.mesh(h.gloss);
    h.head.add(m);
    return (on, t) => {
      m.scale.setScalar(1 + on * 0.07 * (1 + Math.sin(t * 14)));
    };
  },

  band(h) {
    const k = new Kit();
    k.ring(0.335, 0.034, '#5fdc3a', { y: 0.2, rx: Math.PI / 2, ry: 0.72, sx: 1.05, sy: 0.92, sz: 0.75, seg: 34 });
    h.torso.add(k.mesh(h.gloss));
    const coil = new Kit();
    for (let i = 0; i < 3; i++)
      coil.ring(0.1, 0.02, i % 2 ? '#7cf056' : '#4cc42c', { y: -0.01 - i * 0.03, rx: Math.PI / 2 + 0.2 });
    const m = coil.mesh(h.gloss);
    m.position.set(0, -0.34, 0.03);
    h.arms[1].add(m);
    return (on) => {
      m.visible = on < 0.5;
    };
  },

  cuff(h) {
    const k = new Kit();
    k.cyl(0.122, 0.118, 0.15, '#27549e', { y: -0.1, seg: 20 })
      .ring(0.122, 0.012, '#9fd0ff', { y: -0.03, rx: Math.PI / 2 })
      .ring(0.12, 0.012, '#9fd0ff', { y: -0.17, rx: Math.PI / 2 });
    const cuff = k.mesh(h.gloss);
    h.arms[0].add(cuff);
    const g = new Kit();
    g.cyl(0.075, 0.075, 0.035, '#ffffff', { rx: Math.PI / 2 })
      .ring(0.075, 0.014, '#27549e')
      .box(0.012, 0.055, 0.01, '#ff3b4e', { y: 0.02, z: 0.024, rz: -0.6 })
      .cap(0.012, 0.18, '#27549e', { x: -0.1, y: 0.06, z: -0.04, rz: 1.05 })
      .ball(0.045, '#27549e', { x: 0.02, y: -0.12, sy: 1.3 });
    const gauge = g.mesh(h.gloss);
    gauge.position.set(-0.17, 0.02, 0.27);
    h.torso.add(gauge);
    return (on, t) => {
      cuff.scale.set(1 + on * 0.5, 1 + on * 0.25, 1 + on * 0.5);
      gauge.rotation.z = on * Math.sin(t * 20) * 0.25;
    };
  },

  calculator(h) {
    const k = new Kit();
    k.box(0.27, 0.36, 0.055, '#26344f', { r: 0.025 }).box(0.21, 0.085, 0.02, '#8dffb0', { y: 0.11, z: 0.028, r: 0.005 });
    for (let i = 0; i < 12; i++)
      k.box(0.046, 0.036, 0.02, i === 11 ? '#ff5a5a' : i % 4 === 3 ? '#ffc62e' : '#e9eef5', {
        x: -0.075 + (i % 4) * 0.05,
        y: 0.02 - Math.floor(i / 4) * 0.055,
        z: 0.03,
        r: 0.005,
      });
    k.box(0.05, 0.012, 0.01, '#0e3f23', { x: 0.05, y: 0.11, z: 0.04 });
    const m = k.mesh(h.gloss);
    m.position.set(0, -0.42, 0.07);
    m.rotation.set(-0.35, 0, 0.12);
    h.arms[0].add(m);
    return (on, t) => {
      m.scale.setScalar(1 + on * 0.9);
      m.rotation.x = -0.35 + on * (1.35 + Math.sin(t * 30) * 0.08);
    };
  },
};
