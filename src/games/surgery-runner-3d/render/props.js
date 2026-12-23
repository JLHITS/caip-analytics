import * as THREE from 'three';
import { Kit, geo, mats } from './kit.js';
import { painted, textTexture } from './textures.js';

/** Pickups, scenery you can touch, and the goal. */

export function coinGeometry() {
  const k = new Kit();
  k.add(
    geo.lathe(
      [
        [0, 0.05],
        [0.24, 0.05],
        [0.25, 0.085],
        [0.32, 0.085],
        [0.345, 0.05],
        [0.345, -0.05],
        [0.32, -0.085],
        [0.25, -0.085],
        [0.24, -0.05],
        [0, -0.05],
      ],
      28,
    ),
    '#ffc62e',
    { rx: Math.PI / 2 },
  );
  for (const s of [-1, 1])
    k.box(0.09, 0.3, 0.05, '#fff0a8', { z: s * 0.06, r: 0.02 }).box(0.3, 0.09, 0.05, '#fff0a8', { z: s * 0.06, r: 0.02 });
  return k.geometry();
}
export const coinMaterial = () =>
  new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.45,
    roughness: 0.2,
    emissive: '#ffb400',
    emissiveIntensity: 0.3,
  });

const halo = (color, size = 1.8) => {
  const m = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: painted(
        'halo',
        128,
        128,
        (g) => {
          const r = g.createRadialGradient(64, 64, 6, 64, 64, 64);
          r.addColorStop(0, 'rgba(255,255,255,.4)');
          r.addColorStop(0.4, 'rgba(255,255,255,.12)');
          r.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = r;
          g.fillRect(0, 0, 128, 128);
        },
        { repeat: false },
      ),
      color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  m.scale.setScalar(size);
  return m;
};

const ITEMS = {
  coffee: (g) => {
    const k = new Kit();
    k.add(
      geo.lathe([
        [0, 0],
        [0.24, 0.01],
        [0.3, 0.12],
        [0.33, 0.56],
        [0.29, 0.56],
        [0.27, 0.46],
        [0, 0.46],
      ]),
      '#ffffff',
    )
      .cyl(0.28, 0.28, 0.02, '#6b3a17', { y: 0.47 })
      .ring(0.15, 0.045, '#ffffff', { x: 0.36, y: 0.3 })
      .cyl(0.42, 0.34, 0.05, '#19b8a6', { y: 0 });
    k.add(geo.heart(), '#19b8a6', { y: 0.29, z: 0.29, s: 0.1 });
    g.add(k.mesh(mats.gloss()));
    const steam = [0, 1, 2].map((i) => {
      const s = halo('#ffffff', 0.3);
      s.material = s.material.clone();
      s.position.x = (i - 1) * 0.12;
      g.add(s);
      return s;
    });
    return (t) =>
      steam.forEach((s, i) => {
        const c = (t * 0.7 + i * 0.33) % 1;
        s.position.y = 0.55 + c * 0.6;
        s.material.opacity = Math.sin(c * Math.PI) * 0.5;
      });
  },
  pills: (g) => {
    const k = new Kit();
    k.cyl(0.29, 0.29, 0.5, '#ff9a2e', { y: 0.29, seg: 26 })
      .cyl(0.33, 0.33, 0.18, '#ffffff', { y: 0.62, seg: 26 })
      .cyl(0.297, 0.297, 0.26, '#ffffff', { y: 0.28, seg: 26 })
      .box(0.06, 0.2, 0.05, '#22b866', { y: 0.28, z: 0.29, r: 0.01 })
      .box(0.2, 0.06, 0.05, '#22b866', { y: 0.28, z: 0.29, r: 0.01 });
    g.add(k.mesh(mats.gloss()));
  },
  boots: (g) => {
    const k = new Kit();
    for (const s of [-1, 1]) {
      k.box(0.24, 0.17, 0.46, '#ff7a1a', { x: s * 0.17, y: 0.26, z: 0.03, r: 0.07 })
        .cyl(0.11, 0.12, 0.26, '#ff7a1a', { x: s * 0.17, y: 0.44, z: -0.08 })
        .box(0.26, 0.06, 0.48, '#fff2d8', { x: s * 0.17, y: 0.17, z: 0.03, r: 0.02 });
      for (let i = 0; i < 3; i++) k.ring(0.1, 0.02, '#c5d2df', { x: s * 0.17, y: 0.02 + i * 0.055, rx: Math.PI / 2 });
    }
    g.add(k.mesh(mats.gloss()));
  },
  magnet: (g) => {
    const k = new Kit();
    k.ring(0.24, 0.095, '#ff3f86', { y: 0.36, arc: Math.PI, rz: Math.PI });
    for (const s of [-1, 1])
      k.cyl(0.095, 0.095, 0.16, '#ff3f86', { x: s * 0.24, y: 0.43 }).cyl(0.097, 0.097, 0.13, '#eef4fa', { x: s * 0.24, y: 0.57 });
    k.add(geo.heart(), '#ffffff', { y: 0.14, z: 0.09, s: 0.07 });
    g.add(k.mesh(mats.gloss()));
  },
  power: (g) => {
    const k = new Kit();
    k.cyl(0.4, 0.4, 0.14, '#ffc62e', { y: 0.42, rx: Math.PI / 2, seg: 32 })
      .cyl(0.32, 0.32, 0.03, '#fffdf0', { y: 0.42, z: 0.075, rx: Math.PI / 2, seg: 32 })
      .cap(0.022, 0.18, '#17324f', { y: 0.5, z: 0.1 })
      .cap(0.022, 0.12, '#e2323c', { x: 0.06, y: 0.42, z: 0.1, rz: Math.PI / 2 });
    for (const s of [-1, 1]) k.add(geo.dome(0.14), '#ffc62e', { x: s * 0.25, y: 0.76, rz: s * -0.6 });
    const m = k.mesh(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, emissive: '#ffae00', emissiveIntensity: 0.55 }),
    );
    g.add(m);
    return (t) => {
      m.material.emissive.setHSL((t * 0.8) % 1, 1, 0.5);
      m.rotation.z = Math.sin(t * 25) * 0.08;
    };
  },
  battery: (g) => {
    const k = new Kit();
    k.cyl(0.21, 0.21, 0.46, '#2bd46a', { y: 0.32, seg: 24 })
      .cyl(0.213, 0.213, 0.1, '#20262e', { y: 0.13, seg: 24 })
      .cyl(0.21, 0.21, 0.05, '#ffd34d', { y: 0.57, seg: 24 })
      .cyl(0.09, 0.09, 0.08, '#e9eef5', { y: 0.63 })
      .box(0.05, 0.2, 0.04, '#ffffff', { x: 0.025, y: 0.41, z: 0.2, rz: -0.5, r: 0.01 })
      .box(0.05, 0.2, 0.04, '#ffffff', { x: -0.025, y: 0.29, z: 0.2, rz: -0.5, r: 0.01 });
    g.add(k.mesh(mats.gloss()));
    const c = new Kit();
    c.add(geo.dome(0.62, 1.15, 18), '#ff5f7a', { y: 1.0, sy: 0.75 });
    for (const s of [-1, 1]) c.cap(0.012, 0.62, '#ffffff', { x: s * 0.27, y: 0.95, rz: s * -0.72, seg: 5 });
    const chute = c.mesh(mats.toy());
    chute.visible = false;
    g.add(chute);
    return (t, e) => {
      chute.visible = Boolean(e.floats && !e.onGround);
      g.rotation.z = chute.visible ? Math.sin(t * 2.4) * 0.12 : 0;
    };
  },
  locum: (g) => {
    const k = new Kit();
    k.box(0.66, 0.46, 0.24, '#7a4422', { y: 0.27, r: 0.09 })
      .ring(0.12, 0.03, '#4c2812', { y: 0.52, arc: Math.PI })
      .box(0.68, 0.06, 0.26, '#5c3216', { y: 0.34, r: 0.02 })
      .box(0.1, 0.12, 0.05, '#ffd34d', { y: 0.33, z: 0.13, r: 0.02 });
    k.add(geo.heart(), '#3be07b', { y: 0.19, z: 0.13, s: 0.09 });
    g.add(k.mesh(mats.gloss()));
  },
};
const ITEM_GLOW = {
  coffee: '#ffd9a0',
  pills: '#7dffb6',
  boots: '#ffb36b',
  magnet: '#ff8fc0',
  power: '#fff3a0',
  locum: '#8dffb0',
  battery: '#8dff6a',
};

export function makeItem(kind) {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);
  const extra = ITEMS[kind](inner);
  const h = halo(ITEM_GLOW[kind]);
  h.position.set(0, 0.4, -0.3);
  group.add(h);
  return {
    group,
    update(e, t) {
      inner.rotation.y = Math.sin(t * 2.4) * 0.5;
      inner.position.y = 0.04 + Math.sin(t * 4) * 0.03;
      h.material.rotation = t;
      if (extra) extra(t, e);
    },
  };
}

export function makeCard() {
  const group = new THREE.Group();
  const card = new THREE.Group();
  card.position.y = 0.55;
  group.add(card);
  const k = new Kit();
  k.box(0.6, 0.78, 0.035, '#fff6ea', { x: 0.02, z: -0.09, ry: 0.28, r: 0.015 })
    .box(0.6, 0.78, 0.035, '#ff5f92', { z: 0.05, r: 0.015 })
    .box(0.52, 0.7, 0.02, '#ff86ad', { z: 0.066, r: 0.012 });
  k.add(geo.heart(), '#ffffff', { y: 0.09, z: 0.1, s: 0.17 })
    .box(0.34, 0.045, 0.02, '#ffffff', { y: -0.2, z: 0.085, r: 0.01 })
    .box(0.24, 0.045, 0.02, '#ffffff', { y: -0.28, z: 0.085, r: 0.01 });
  const m = k.mesh(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.35,
      clearcoat: 0.6,
      emissive: '#ff3f7a',
      emissiveIntensity: 0.18,
    }),
  );
  card.add(m);
  const h = halo('#ff9ec0', 2.6);
  h.position.set(0, 0.55, -0.4);
  group.add(h);
  return {
    group,
    update(e, t) {
      card.rotation.y = t * 1.8;
      card.position.y = 0.55 + Math.sin(t * 2.5) * 0.09;
      h.material.opacity = 0.75 + Math.sin(t * 4) * 0.2;
    },
  };
}

export function makeHeartPiece() {
  const group = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#ff2f5f',
    roughness: 0.14,
    clearcoat: 1,
    emissive: '#ff1140',
    emissiveIntensity: 0.65,
  });
  const m = new THREE.Mesh(geo.heart(), mat);
  m.scale.setScalar(0.62);
  m.position.y = 0.7;
  m.castShadow = true;
  group.add(m);
  const h = halo('#ff7a9a', 5);
  h.position.set(0, 0.7, -0.5);
  group.add(h);
  return {
    group,
    update(e, t) {
      const beat = Math.pow(Math.abs(Math.sin(t * 3)), 6) * 0.12;
      m.rotation.y = t * 1.5;
      m.scale.setScalar(0.62 * (1 + beat));
      h.material.rotation = t * 0.4;
    },
  };
}

/** Pharmacy cross block: the glowing green sign from every high street. */
export function makeRx() {
  const group = new THREE.Group();
  const shell = new Kit();
  shell.box(0.98, 0.98, 1.0, '#0f3d36', { r: 0.15 });
  for (const s of [-1, 1]) shell.box(1.02, 0.1, 1.04, '#d8fff0', { y: s * 0.45, r: 0.04 });
  const box = shell.mesh(mats.gloss());
  group.add(box);
  const cross = new Kit();
  cross.box(0.2, 0.62, 0.06, '#29f58e', { z: 0.5, r: 0.03 }).box(0.62, 0.2, 0.06, '#29f58e', { z: 0.5, r: 0.03 });
  for (const s of [-1, 1])
    cross.box(0.06, 0.62, 0.2, '#29f58e', { x: s * 0.49, r: 0.03 }).box(0.06, 0.2, 0.62, '#29f58e', { x: s * 0.49, r: 0.03 });
  const glow = cross.mesh(new THREE.MeshBasicMaterial({ vertexColors: true }), { cast: false, receive: false });
  group.add(glow);
  const spent = new Kit();
  spent
    .box(0.96, 0.96, 0.98, '#6d7885', { r: 0.15 })
    .box(0.18, 0.56, 0.05, '#525c68', { z: 0.48, r: 0.02 })
    .box(0.56, 0.18, 0.05, '#525c68', { z: 0.48, r: 0.02 });
  const used = spent.mesh(mats.toy());
  used.visible = false;
  group.add(used);
  let bump = 0;
  return {
    group,
    hit() {
      bump = 0.24;
    },
    use() {
      box.visible = glow.visible = false;
      used.visible = true;
      bump = 0.24;
    },
    update(t, dt, phase) {
      const k = 1.25 + Math.max(0, Math.sin(t * 3.4 - phase * 0.35)) * 1.7;
      glow.material.color.setScalar(k);
      if (bump > 0) {
        bump -= dt;
        group.position.y = group.userData.y + Math.sin((Math.max(0, bump) / 0.24) * Math.PI) * 0.4;
      }
    },
  };
}

export function makeSpring() {
  // A blood-pressure bulb: squeeze it and up you go.
  const group = new THREE.Group();
  const k = new Kit();
  k.cyl(0.46, 0.52, 0.16, '#33415c', { y: 0.08 }).cyl(0.3, 0.34, 0.1, '#aebccb', { y: 0.2 });
  group.add(k.mesh(mats.gloss()));
  const b = new Kit();
  b.ball(0.4, '#1d9bf0', { y: 0.3, sy: 0.85, seg: 26 })
    .ring(0.385, 0.035, '#ffffff', { y: 0.3, rx: Math.PI / 2 })
    .cyl(0.36, 0.3, 0.09, '#ffcf3d', { y: 0.62 });
  const bulb = b.mesh(mats.gloss());
  bulb.position.y = 0.2;
  group.add(bulb);
  return {
    group,
    update(e, t) {
      const s = e.squash > 0 ? 1 + Math.sin(e.squash * 32) * e.squash * 1.6 : 1 + Math.sin(t * 4) * 0.02;
      bulb.scale.set(2 - s, s, 2 - s);
    },
  };
}

export function makeMover(e, style) {
  const group = new THREE.Group();
  const k = new Kit();
  const w = e.w;
  if (style === 'cloud') {
    k.box(w, 0.34, 1.9, '#fff', { y: 0.32, r: 0.16 });
    for (let i = 0; i < w * 2; i++)
      k.ball(0.36, '#ffffff', { x: -w / 2 + 0.3 + i * ((w - 0.6) / (w * 2 - 1)), y: 0.14, z: (i % 2) * 0.7 - 0.3 });
  } else {
    // A hospital trolley.
    k.box(w, 0.2, 1.8, '#eaf4f8', { y: 0.4, r: 0.08 })
      .box(w - 0.1, 0.12, 1.7, '#18b4a4', { y: 0.27, r: 0.05 })
      .box(0.5, 0.12, 1.3, '#ffffff', { x: -w / 2 + 0.4, y: 0.47, r: 0.05 });
    for (const s of [-1, 1]) {
      k.cap(0.04, w - 0.3, '#c6d3df', { y: 0.12, z: s * 0.86, rz: Math.PI / 2 });
      for (const x of [-1, 1])
        k.cyl(0.12, 0.12, 0.08, '#24324a', { x: x * (w / 2 - 0.25), y: -0.06, z: s * 0.72, rx: Math.PI / 2 });
    }
  }
  group.add(k.mesh(style === 'cloud' ? mats.matte() : mats.gloss()));
  return { group, update() {} };
}

export function makeFaller(e) {
  const group = new THREE.Group();
  const k = new Kit();
  const w = e.w;
  const c = ['#e3ad5a', '#f6ecd6', '#d8604f', '#6fa8c9'];
  for (let i = 0; i < 4; i++)
    k.box(w - (i % 2) * 0.12, 0.13, 1.7 - (i % 2) * 0.1, c[i], { y: 0.065 + i * 0.122, ry: (i % 2 ? 1 : -1) * 0.03, r: 0.03 });
  const m = k.mesh(mats.toy());
  group.add(m);
  return {
    group,
    update(x, t) {
      m.position.x = x.st === 1 ? Math.sin(t * 60) * 0.06 : 0;
      m.rotation.z = x.st === 1 ? Math.sin(t * 45) * 0.03 : 0;
    },
  };
}

export function makeBar(e) {
  // Spinning thermometer.
  const group = new THREE.Group();
  const arm = new THREE.Group();
  arm.position.set(0, 0, 0.62);
  group.add(arm);
  const k = new Kit();
  k.cap(0.13, e.len - 0.1, '#eaf6ff', { x: e.len / 2 + 0.1, rz: Math.PI / 2 });
  arm.add(k.mesh(mats.gloss()));
  const h = new Kit();
  h.cap(0.07, e.len - 0.35, '#ff3527', { x: e.len / 2 + 0.05, z: 0.1, rz: Math.PI / 2 })
    .ball(0.27, '#ff3527', { x: e.len })
    .ball(0.2, '#ff3527', {});
  arm.add(h.mesh(mats.glow(), { cast: false }));
  arm.position.z = 0;
  return {
    group,
    update(x) {
      arm.rotation.z = x.a || 0;
    },
  };
}

export function makeStamp() {
  const group = new THREE.Group();
  const k = new Kit();
  k.cyl(0.34, 0.3, 0.5, '#7a4422', { y: 1.95 })
    .ball(0.44, '#8d5229', { y: 2.35, sy: 0.85 })
    .box(1.8, 0.95, 1.5, '#8d5229', { y: 1.2, r: 0.16 })
    .box(1.86, 0.4, 1.56, '#3b2210', { y: 0.55, r: 0.06 })
    .box(1.7, 0.36, 1.4, '#d6202e', { y: 0.2, r: 0.05 });
  for (const s of [-1, 1])
    k.box(0.52, 0.12, 0.06, '#2c1608', { x: s * 0.38, y: 1.5, z: 0.75, rz: s * 0.4, r: 0.03 })
      .ball(0.13, '#ffffff', { x: s * 0.36, y: 1.28, z: 0.74, sz: 0.5 })
      .ball(0.07, '#2c1608', { x: s * 0.34, y: 1.25, z: 0.8, sz: 0.5 });
  group.add(k.mesh(mats.toy()));
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.32),
    new THREE.MeshBasicMaterial({ map: textTexture('DECLINED', { w: 512, h: 110, bg: '#fff3e0', fg: '#d6202e', size: 90 }) }),
  );
  label.position.set(0, 0.55, 0.79);
  group.add(label);
  return {
    group,
    update(e, t) {
      group.rotation.z = e.st === 'shake' ? Math.sin(t * 70) * 0.05 : 0;
    },
  };
}

export function makeEmber() {
  const group = new THREE.Group();
  const k = new Kit();
  k.ball(0.32, '#ff5a14').ball(0.2, '#ffd23d', { z: 0.2 }).cone(0.24, 0.6, '#ff7a1a', { y: -0.36, rx: Math.PI });
  const m = k.mesh(mats.glow(), { cast: false });
  m.position.y = 0.35;
  group.add(m);
  return {
    group,
    update(e, t) {
      m.rotation.z = e.vy > 0 ? 0 : Math.PI;
      m.rotation.y = t * 9;
    },
  };
}

/** Checkpoint: a reception bell and a green flag. */
export function makeCheck() {
  const group = new THREE.Group();
  const k = new Kit();
  k.cyl(0.07, 0.09, 3, '#e8eef4', { y: 1.5 }).ball(0.13, '#ffd34d', { y: 3.05 }).cyl(0.42, 0.5, 0.16, '#33415c', { y: 0.08 });
  group.add(k.mesh(mats.gloss()));
  group.position.z = -0.8;
  const flags = ['#94a3b8', '#1fd07a'].map((c) => {
    const f = new Kit();
    f.box(1.15, 0.74, 0.05, c, { x: 0.62, r: 0.03 })
      .box(0.13, 0.42, 0.07, '#ffffff', { x: 0.62, r: 0.02 })
      .box(0.42, 0.13, 0.07, '#ffffff', { x: 0.62, r: 0.02 });
    const m = f.mesh(mats.toy());
    group.add(m);
    return m;
  });
  let k2 = 0;
  return {
    group,
    depth: -0.8,
    update(e, t, dt) {
      if (e.on) k2 = Math.min(1, k2 + dt * 1.6);
      flags[0].visible = !e.on;
      flags[1].visible = e.on;
      const y = 0.75 + (e.on ? 1 - (1 - k2) ** 3 : 0) * 1.75;
      flags.forEach((f) => {
        f.position.y = y;
        f.rotation.y = Math.sin(t * 3) * 0.16;
      });
    },
  };
}

/** The end of every level: a giant height chart, then the surgery door. */
export function makeGoal() {
  const group = new THREE.Group();
  const k = new Kit();
  k.box(1.5, 0.3, 1.3, '#33415c', { y: 0.15, r: 0.08 }).box(0.42, 9.4, 0.22, '#fdf6e4', { y: 4.9, z: -0.32, r: 0.06 });
  const bands = ['#ff5f6d', '#ff9f43', '#ffd34d', '#5fdc8a', '#2ec5d3', '#3f7bff', '#9a5cff', '#ff5fb0'];
  bands.forEach((c, i) => k.box(0.44, 0.98, 0.1, c, { y: 0.9 + i * 1.08, z: -0.2, r: 0.03 }));
  for (let i = 0; i < 32; i++)
    k.box(i % 4 ? 0.14 : 0.27, 0.035, 0.04, '#33415c', { x: i % 4 ? 0.12 : 0.06, y: 0.5 + i * 0.27, z: -0.14, r: 0.01 });
  k.cyl(0.055, 0.055, 9.2, '#e6eef5', { y: 4.9 }).ball(0.3, '#ffd34d', { y: 9.75 });
  group.add(k.mesh(mats.gloss()));
  const arrow = new Kit();
  arrow.box(1.2, 0.14, 0.7, '#ffffff', { r: 0.05 }).box(0.22, 0.4, 0.5, '#19b8a6', { x: -0.5, y: 0.12, r: 0.05 });
  const slider = arrow.mesh(mats.gloss());
  slider.position.set(0, 7.8, 0);
  group.add(slider);
  return { group, slider };
}

export function makeSurgery(name = 'SURGERY') {
  const group = new THREE.Group();
  const k = new Kit();
  k.box(7.4, 3.9, 4, '#fff8ec', { y: 1.95, r: 0.16 })
    .box(8, 0.5, 4.6, '#1aa99b', { y: 4.0, r: 0.14 })
    .box(5, 2.1, 3.4, '#fff8ec', { y: 5.1, r: 0.14 })
    .box(5.5, 0.45, 3.9, '#1aa99b', { y: 6.3, r: 0.12 });
  k.box(8, 0.35, 4.6, '#c9a27a', { y: 0.12, r: 0.08 })
    .box(2.5, 2.75, 0.3, '#ffffff', { y: 1.45, z: 1.95, r: 0.08 })
    .box(3.2, 0.24, 1.5, '#1aa99b', { y: 3.0, z: 2.5, r: 0.09 });
  for (const s of [-1, 1]) {
    k.cyl(0.09, 0.09, 2.9, '#ffffff', { x: s * 1.45, y: 1.45, z: 3.05 }).box(1.45, 1.35, 0.2, '#ffffff', {
      x: s * 2.55,
      y: 2.0,
      z: 1.96,
      r: 0.06,
    });
    k.box(1.45, 0.34, 0.5, '#8a5a34', { x: s * 2.55, y: 1.15, z: 2.2, r: 0.06 });
    for (let i = 0; i < 6; i++)
      k.ball(0.17, ['#ff5f8f', '#ffd34d', '#ffffff'][i % 3], { x: s * 2.55 - 0.6 + i * 0.24, y: 1.42, z: 2.24, seg: 8 }).ball(
        0.16,
        '#48a548',
        { x: s * 2.55 - 0.55 + i * 0.22, y: 1.32, z: 2.3, seg: 8 },
      );
  }
  k.box(0.5, 1.7, 0.36, '#22d07a', { y: 5.2, z: 1.72, r: 0.06 }).box(1.7, 0.5, 0.36, '#22d07a', { y: 5.2, z: 1.72, r: 0.06 });
  group.add(k.mesh(mats.toy()));
  const g = new Kit();
  for (const s of [-1, 1])
    g.box(1.02, 2.3, 0.08, '#ffe9a8', { x: s * 0.56, y: 1.3, z: 2.08, r: 0.03 }).box(1.2, 1.1, 0.08, '#ffe9a8', {
      x: s * 2.55,
      y: 2.0,
      z: 2.06,
      r: 0.03,
    });
  g.box(1.2, 0.9, 0.08, '#ffe9a8', { x: -1.7, y: 5.2, z: 1.7, r: 0.03 }).box(1.2, 0.9, 0.08, '#ffe9a8', {
    x: 1.7,
    y: 5.2,
    z: 1.7,
    r: 0.03,
  });
  group.add(g.mesh(new THREE.MeshBasicMaterial({ vertexColors: true }), { cast: false }));
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 0.92),
    new THREE.MeshBasicMaterial({
      map: textTexture(name, { w: 1024, h: 204, bg: '#0e3f63', fg: '#ffffff', size: 150, radius: 40 }),
      transparent: true,
    }),
  );
  sign.position.set(0, 3.68, 2.36);
  group.add(sign);
  return group;
}

export function makeTube(h) {
  const group = new THREE.Group();
  const k = new Kit();
  k.cyl(1.08, 1.08, 0.5, '#23c4b0', { y: h - 0.25, seg: 30 }).cyl(0.98, 0.98, 0.1, '#0d5f58', { y: h - 0.03, seg: 30 });
  for (let y = 0.3; y < h - 0.6; y += 1) k.cyl(0.99, 0.99, 0.13, '#23c4b0', { y, seg: 30 });
  k.cyl(0.74, 0.74, 0.06, '#04211f', { y: h + 0.01, seg: 26 }).ring(0.9, 0.17, '#35e0c9', {
    y: h - 0.1,
    rx: Math.PI / 2,
    seg: 30,
  });
  group.add(k.mesh(mats.gloss()));
  const inner = new Kit();
  inner.cyl(0.86, 0.86, h - 0.4, '#0e6f67', { y: h / 2 - 0.2, seg: 28 });
  group.add(inner.mesh(mats.gloss()));
  return group;
}

export function makeBike() {
  const group = new THREE.Group();
  const k = new Kit();
  const bar = (x1, y1, x2, y2, c, r = 0.045) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    k.cap(r, len, c, { x: (x1 + x2) / 2, y: (y1 + y2) / 2, rz: Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2 });
  };
  bar(-0.55, 0.32, -0.1, 0.36, '#19b8a6');
  bar(-0.1, 0.36, -0.28, 0.78, '#19b8a6');
  bar(-0.55, 0.32, -0.28, 0.72, '#19b8a6');
  bar(-0.28, 0.7, 0.42, 0.78, '#19b8a6');
  bar(-0.1, 0.36, 0.42, 0.72, '#19b8a6');
  bar(0.42, 0.92, 0.6, 0.32, '#19b8a6');
  k.box(0.34, 0.08, 0.2, '#26344f', { x: -0.3, y: 0.85, r: 0.04 })
    .cap(0.03, 0.5, '#26344f', { x: 0.4, y: 0.97, rx: Math.PI / 2 })
    .box(0.36, 0.3, 0.42, '#7a4422', { x: -0.72, y: 0.82, r: 0.05 })
    .box(0.1, 0.18, 0.44, '#ffffff', { x: -0.72, y: 0.84 })
    .ball(0.08, '#fff6c0', { x: 0.55, y: 0.84 });
  group.add(k.mesh(mats.gloss()));
  const wheels = [-0.55, 0.6].map((x) => {
    const w = new Kit();
    w.ring(0.29, 0.05, '#1c2638').ring(0.24, 0.015, '#e6eef5');
    for (let i = 0; i < 6; i++) w.cap(0.01, 0.44, '#e6eef5', { rz: (i / 6) * Math.PI, seg: 5 });
    const m = w.mesh(mats.gloss());
    m.position.set(x, 0.33, 0);
    group.add(m);
    return m;
  });
  return {
    group,
    update(p, dt) {
      wheels.forEach((w) => {
        w.rotation.z -= (p.vx * dt) / 0.33;
      });
      group.rotation.z = p.onGround ? 0 : Math.max(-0.35, Math.min(0.35, p.vy * 0.025));
    },
  };
}
