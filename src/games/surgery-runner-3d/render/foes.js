import * as THREE from 'three';
import { Kit, eyes, geo, mats, rng } from './kit.js';
import { makePatient } from './patients.js';
import { textTexture, softDot } from './textures.js';

/**
 * Enemies, bosses and their projectiles. Each maker returns
 * { group, update(e, time, dt) }; groups are placed by their feet.
 */
const TAU = Math.PI * 2;
const part = (kit, material, parent) => {
  const m = kit.mesh(material);
  parent.add(m);
  return m;
};
const wrap = (build) => (e) => {
  const group = new THREE.Group();
  const update = build(group, e) || (() => {});
  return { group, update };
};

function spikes(kit, r, len, color, tip, count, cy, { rad = 0.09 } = {}) {
  // Evenly spread points on a sphere.
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.39996;
    const k = Math.sqrt(1 - y * y);
    dir.set(Math.cos(a) * k, y, Math.sin(a) * k);
    e.setFromQuaternion(q.setFromUnitVectors(up, dir));
    kit.cyl(rad * 0.45, rad, len, color, {
      x: dir.x * (r + len / 2),
      y: cy + dir.y * (r + len / 2),
      z: dir.z * (r + len / 2),
      rx: e.x,
      ry: e.y,
      rz: e.z,
      seg: 8,
    });
    kit.ball(rad * 1.15, tip, { x: dir.x * (r + len), y: cy + dir.y * (r + len), z: dir.z * (r + len), seg: 10 });
  }
}

const feet = (group, color, y = 0.1, dx = 0.2) =>
  [-1, 1].map((s) => {
    const f = part(new Kit().ball(0.15, color, { sz: 1.5, sy: 0.75, z: 0.05 }), mats.gloss(), group);
    f.position.set(s * dx, y, 0);
    return f;
  });
const waddle = (pair, t, on = true) =>
  pair.forEach((f, i) => {
    const k = Math.sin(t * 11 + i * Math.PI);
    f.position.z = on ? k * 0.18 : 0;
    f.position.y = 0.1 + (on ? Math.max(0, -k) * 0.1 : 0);
  });

const FOES = {
  germ: wrap((g) => {
    const body = new THREE.Group();
    g.add(body);
    const k = new Kit();
    k.ball(0.4, '#7ed957', { y: 0.47, sy: 0.92, seg: 26 });
    const r = rng(7);
    for (let i = 0; i < 12; i++) {
      const a = r() * TAU;
      const h = 0.25 + r() * 0.5;
      k.ball(0.05 + r() * 0.05, '#4fae3a', { x: Math.cos(a) * 0.36, y: h, z: Math.sin(a) * 0.36, seg: 10 });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      k.cap(0.035, 0.13, '#4fae3a', {
        x: Math.cos(a) * 0.24,
        y: 0.88,
        z: Math.sin(a) * 0.24,
        rz: -Math.cos(a) * 0.6,
        rx: Math.sin(a) * 0.6,
      });
      k.ball(0.065, '#c7ff8f', { x: Math.cos(a) * 0.3, y: 0.97, z: Math.sin(a) * 0.3, seg: 10 });
    }
    k.box(0.3, 0.07, 0.05, '#2c5a1e', { y: 0.3, z: 0.36, r: 0.02 });
    for (const s of [-1, 1]) k.cone(0.035, 0.08, '#ffffff', { x: s * 0.07, y: 0.28, z: 0.385, rx: Math.PI, seg: 8 });
    eyes(k, { y: 0.52, z: 0.3, x: 0.15, r: 0.11, angry: true, brow: '#2c5a1e' });
    part(k, mats.gloss(), body);
    const f = feet(g, '#39852a');
    return (e, t) => {
      waddle(f, t);
      body.rotation.z = Math.sin(t * 11) * 0.09;
      body.scale.y = 1 + Math.sin(t * 22) * 0.03;
    };
  }),

  phone: wrap((g) => {
    const k = new Kit();
    k.box(0.78, 0.42, 0.62, '#e8353b', { y: 0.32, r: 0.14 }).box(0.6, 0.18, 0.5, '#c4242c', { y: 0.12, r: 0.06 });
    k.cyl(0.2, 0.2, 0.05, '#fff4e4', { y: 0.36, z: 0.31, rx: Math.PI / 2 });
    eyes(k, { y: 0.4, z: 0.3, x: 0.16, r: 0.12, angry: true });
    k.box(0.26, 0.06, 0.04, '#5e0d12', { y: 0.19, z: 0.31, r: 0.02 });
    part(k, mats.gloss(), g);
    const h = new Kit();
    h.cap(0.075, 0.6, '#d42a31', { rz: Math.PI / 2 });
    for (const s of [-1, 1]) h.cyl(0.13, 0.16, 0.16, '#a81b22', { x: s * 0.36, y: -0.08 });
    const handset = part(h, mats.gloss(), g);
    const f = feet(g, '#2b3650', 0.06, 0.2);
    return (e, t) => {
      const ring = e.onGround ? Math.sin(t * 60) * (Math.sin(t * 9) > 0 ? 1 : 0) : 0;
      handset.position.set(0, 0.68 + (e.onGround ? Math.abs(ring) * 0.07 : 0.14), 0);
      handset.rotation.z = ring * 0.16;
      f.forEach((x) => {
        x.position.y = e.onGround ? 0.06 : -0.06;
      });
    };
  }),

  letter: wrap((g) => {
    const k = new Kit();
    k.box(0.86, 0.56, 0.12, '#f7efdf', { y: 0.32, r: 0.04 });
    for (const s of [-1, 1]) k.box(0.5, 0.03, 0.02, '#cbb894', { x: s * 0.2, y: 0.42, z: 0.066, rz: s * 0.58, r: 0.008 });
    k.ball(0.09, '#e23b3b', { y: 0.27, z: 0.07, sz: 0.5 });
    eyes(k, { y: 0.42, z: 0.06, x: 0.17, r: 0.085, angry: true });
    part(k, mats.toy(), g);
    const wings = [-1, 1].map((s) => {
      const w = new Kit();
      for (let i = 0; i < 3; i++)
        w.box(0.34 - i * 0.06, 0.05, 0.16, i % 2 ? '#dfeaf5' : '#ffffff', { x: s * (0.2 + i * 0.05), z: -i * 0.12, r: 0.02 });
      const m = part(w, mats.toy(), g);
      m.position.set(s * 0.36, 0.42, -0.05);
      return m;
    });
    return (e, t) => {
      wings[0].rotation.z = Math.sin(t * 17) * 0.7;
      wings[1].rotation.z = -Math.sin(t * 17) * 0.7;
    };
  }),

  // DNA: Did Not Attend. A no-show, trailing a double helix.
  ghost: wrap((g) => {
    const material = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.3,
      transparent: true,
      opacity: 0.9,
      emissive: '#7fb8ff',
      emissiveIntensity: 0.35,
    });
    const k = new Kit();
    k.ball(0.44, '#eef6ff', { y: 0.72, seg: 26 }).add(
      geo.lathe([
        [0.44, 0.72],
        [0.45, 0.45],
        [0.36, 0.22],
        [0.2, 0.06],
        [0, 0],
      ]),
      '#dbeaff',
    );
    for (const s of [-1, 1]) k.ball(0.1, '#eef6ff', { x: s * 0.46, y: 0.56, sx: 1.4 });
    eyes(k, { y: 0.8, z: 0.36, x: 0.15, r: 0.1 });
    k.ball(0.1, '#24304a', { y: 0.55, z: 0.4, sz: 0.4, sy: 1.2 });
    const body = part(k, material, g);
    const card = new THREE.Mesh(
      geo.box(0.42, 0.26, 0.03, 0.02),
      new THREE.MeshBasicMaterial({ map: textTexture('DNA', { bg: '#e8353b', size: 130 }), transparent: true }),
    );
    card.position.set(0.45, 0.36, 0.3);
    g.add(card);
    const helix = new Kit();
    for (let i = 0; i < 9; i++)
      for (const s of [0, Math.PI])
        helix.ball(0.055, s ? '#59d6ff' : '#ff79b8', {
          x: Math.cos(i * 0.8 + s) * 0.16,
          y: -i * 0.085,
          z: Math.sin(i * 0.8 + s) * 0.16,
          seg: 8,
        });
    const tail = part(helix, mats.glow(), g);
    tail.castShadow = false;
    tail.position.y = 0.05;
    return (e, t) => {
      const o = 0.92 - (e.fade || 0) * 0.78;
      material.opacity = o;
      card.material.opacity = o;
      tail.visible = o > 0.4;
      body.castShadow = o > 0.5;
      tail.rotation.y = t * 3;
      body.position.y = Math.sin(t * 3) * 0.06;
      card.rotation.z = Math.sin(t * 2) * 0.2;
    };
  }),

  clip: wrap((g) => {
    const board = new THREE.Group();
    g.add(board);
    const k = new Kit();
    k.box(0.74, 0.92, 0.12, '#9a6230', { y: 0.56, r: 0.05 }).box(0.6, 0.72, 0.04, '#fffdf5', { y: 0.52, z: 0.07, r: 0.02 });
    k.box(0.34, 0.14, 0.12, '#aebccb', { y: 1.0, z: 0.05, r: 0.04 }).ring(0.07, 0.022, '#aebccb', { y: 1.1, z: 0.05 });
    for (let i = 0; i < 3; i++) {
      k.box(0.06, 0.06, 0.02, '#e23b3b', { x: -0.2, y: 0.42 - i * 0.12, z: 0.1, r: 0.01 });
      k.box(0.28, 0.03, 0.02, '#8aa0b8', { x: 0.04, y: 0.42 - i * 0.12, z: 0.1, r: 0.01 });
    }
    eyes(k, { y: 0.68, z: 0.09, x: 0.14, r: 0.1, angry: true });
    part(k, mats.toy(), board);
    const f = feet(g, '#5e3a1a');
    return (e, t) => {
      const flat = e.shell ? 1 : 0;
      board.rotation.x = ((-flat * Math.PI) / 2) * 0.94;
      board.position.set(0, flat * 0.16, flat * 0.5);
      if (e.shell && Math.abs(e.vx) > 0.1) board.parent.rotation.y = t * 22;
      f.forEach((x) => {
        x.visible = !e.shell;
      });
      waddle(f, t);
    };
  }),

  tape: wrap((g) => {
    const wheel = new THREE.Group();
    wheel.position.y = 0.45;
    g.add(wheel);
    const k = new Kit();
    k.cyl(0.42, 0.42, 0.44, '#d81f34', { rx: Math.PI / 2, seg: 30 })
      .ring(0.3, 0.1, '#ff4d5e', { z: 0.2 })
      .ring(0.3, 0.1, '#ff4d5e', { z: -0.2 })
      .cyl(0.17, 0.17, 0.5, '#f1dfc0', { rx: Math.PI / 2 });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      k.cone(0.09, 0.2, '#ffe1e4', { x: Math.cos(a) * 0.49, y: Math.sin(a) * 0.49, rz: a - Math.PI / 2, seg: 8 });
    }
    part(k, mats.gloss(), wheel);
    const face = part(eyes(new Kit(), { y: 0.5, z: 0.28, x: 0.13, r: 0.1, angry: true }), mats.gloss(), g);
    return (e, t) => {
      wheel.rotation.z = -e.x * 2.2;
      face.position.y = Math.sin(t * 9) * 0.02;
    };
  }),

  virus: wrap((g) => {
    const k = new Kit();
    k.ball(0.34, '#b43df0', { seg: 24 });
    spikes(k, 0.32, 0.14, '#8e23cc', '#ff8bd6', 22, 0, { rad: 0.06 });
    const body = part(k, mats.gloss(), g);
    body.position.y = 0.45;
    const face = part(eyes(new Kit(), { z: 0.3, x: 0.13, r: 0.1, angry: true }), mats.gloss(), g);
    face.position.y = 0.47;
    return (e, t) => {
      body.rotation.set(t * 0.7, t * 0.9, 0);
      const s = 1 + Math.sin(t * 5) * 0.05;
      body.scale.setScalar(s);
    };
  }),

  rod: wrap((g) => {
    const k = new Kit();
    k.cap(0.27, 0.55, '#ff9f3d', { rx: Math.PI / 2, y: 0.3 });
    for (let i = 0; i < 3; i++) k.ring(0.275, 0.03, '#ffd08a', { y: 0.3, z: -0.24 + i * 0.22 });
    eyes(k, { y: 0.4, z: 0.42, x: 0.13, r: 0.09, angry: true });
    part(k, mats.gloss(), g);
    const tails = Array.from({ length: 6 }, (_, i) => {
      const m = part(new Kit().ball(0.07 - i * 0.008, '#ffb866', { seg: 8 }), mats.toy(), g);
      return m;
    });
    return (e, t) =>
      tails.forEach((m, i) => {
        m.position.set(Math.sin(t * 13 - i * 0.9) * 0.05 * i, 0.3 + Math.cos(t * 13 - i * 0.9) * 0.05 * i, -0.6 - i * 0.12);
      });
  }),

  fax: wrap((g) => {
    const k = new Kit();
    k.box(0.96, 0.62, 0.86, '#cfd3c4', { y: 0.33, r: 0.09 })
      .box(0.7, 0.1, 0.5, '#8d9182', { y: 0.67, z: -0.05, r: 0.03 })
      .box(0.66, 0.1, 0.05, '#20262e', { y: 0.2, z: 0.43, r: 0.02 });
    for (let i = 0; i < 6; i++)
      k.box(0.07, 0.03, 0.07, i % 2 ? '#5b6370' : '#e06c4a', {
        x: 0.12 + (i % 3) * 0.11,
        y: 0.73,
        z: 0.02 + Math.floor(i / 3) * 0.12,
        r: 0.01,
      });
    k.cap(0.06, 0.4, '#a9ad9c', { x: -0.36, y: 0.76, z: 0, rx: Math.PI / 2 });
    eyes(k, { y: 0.44, z: 0.42, x: 0.17, r: 0.11, angry: true });
    part(k, mats.toy(), g);
    const paper = part(new Kit().box(0.56, 0.5, 0.02, '#ffffff', { r: 0.005 }), mats.toy(), g);
    return (e, t) => {
      const w = Math.min(1, e.t / (e.every || 2.6));
      paper.position.set(0, 0.72 + w * 0.26, -0.18);
      g.position.x += w > 0.8 ? Math.sin(t * 70) * 0.025 : 0;
    };
  }),

  sheet: wrap((g) => {
    const k = new Kit();
    k.box(0.72, 0.05, 0.5, '#ffffff', { r: 0.01 })
      .box(0.5, 0.02, 0.05, '#5f7a99', { y: 0.03, z: -0.1 })
      .box(0.5, 0.02, 0.05, '#5f7a99', { y: 0.03, z: 0.05 })
      .box(0.14, 0.03, 0.14, '#e8353b', { x: 0.2, y: 0.03, z: 0.15 });
    const m = part(k, mats.toy(), g);
    m.position.y = 0.2;
    return (e, t) => {
      m.rotation.set(Math.sin(t * 14) * 0.25, 0, Math.sin(t * 11) * 0.2);
    };
  }),
  wave: wrap((g) => {
    const m = [0, 1, 2].map((i) => {
      const r = part(new Kit().ring(0.2 + i * 0.15, 0.045, '#ffb02e'), mats.glow(), g);
      r.castShadow = false;
      r.position.y = 0.32;
      r.rotation.y = Math.PI / 2;
      return r;
    });
    return (e, t) =>
      m.forEach((r, i) => {
        r.position.x = -Math.sign(e.vx) * i * 0.16;
        const s = 1 + Math.sin(t * 20 + i) * 0.12;
        r.scale.set(s, s, s);
      });
  }),
  spore: wrap((g) => {
    const k = new Kit();
    k.ball(0.2, '#ff5fc0');
    spikes(k, 0.18, 0.07, '#d92c98', '#ffd1ee', 12, 0, { rad: 0.035 });
    const m = part(k, mats.gloss(), g);
    m.position.y = 0.22;
    return (e, t) => {
      m.rotation.set(t * 4, t * 3, 0);
    };
  }),
  lob: wrap((g) => {
    const k = new Kit();
    k.cyl(0.34, 0.34, 0.3, '#d81f34', { rx: Math.PI / 2 })
      .cyl(0.14, 0.14, 0.34, '#f1dfc0', { rx: Math.PI / 2 })
      .ring(0.25, 0.08, '#ff4d5e', { z: 0.13 });
    const m = part(k, mats.gloss(), g);
    m.position.y = 0.35;
    return (e, t) => {
      m.rotation.z = t * 9;
    };
  }),
  patient: makePatient,
  file: wrap((g, e) => {
    const k = new Kit();
    if (e.memo) k.box(0.95, 1.15, 0.1, '#f4f6f8', { r: 0.03 }).box(0.95, 0.24, 0.11, '#c0392b', { y: 0.46, r: 0.02 });
    else
      k.box(0.86, 0.66, 0.2, '#e3ad5a', { r: 0.04 })
        .box(0.3, 0.12, 0.2, '#e3ad5a', { x: -0.22, y: 0.37, r: 0.03 })
        .box(0.78, 0.6, 0.08, '#fffdf5', { y: 0.06, z: 0.02, r: 0.01 })
        .box(0.88, 0.56, 0.05, '#f2c273', { y: -0.05, z: 0.11, r: 0.03 });
    const m = part(k, mats.toy(), g);
    if (e.memo)
      for (const s of [-1, 1]) {
        const label = new THREE.Mesh(
          new THREE.PlaneGeometry(0.88, 0.8),
          new THREE.MeshBasicMaterial({
            map: textTexture('NEW\nTARGET', { w: 256, h: 232, size: 84, fg: '#a12a1f' }),
            transparent: true,
          }),
        );
        label.position.set(0, -0.1, s * 0.058);
        if (s < 0) label.rotation.y = Math.PI;
        m.add(label);
      }
    m.position.y = 0.45;
    const mark = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.7),
      new THREE.MeshBasicMaterial({ map: softDot(), color: '#ff2b2b', transparent: true, depthWrite: false }),
    );
    mark.rotation.x = -Math.PI / 2;
    g.add(mark);
    return (e, t) => {
      const warn = e.t < e.warn;
      m.visible = !warn;
      mark.visible = warn;
      mark.position.y = e.floor - 3.18 - e.y;
      mark.material.opacity = 0.5 + Math.sin(t * 30) * 0.4;
      m.rotation.z = Math.sin(e.t * 9) * (e.memo ? 0.16 : 0.3);
      m.rotation.y = e.memo ? Math.sin(t * 3) * 0.5 : t * 2;
    };
  }),
  pill: wrap((g) => {
    const k = new Kit();
    k.add(geo.dome(0.16), '#ff4a5a', { y: 0.1 })
      .cyl(0.16, 0.16, 0.1, '#ff4a5a', { y: 0.05 })
      .cyl(0.16, 0.16, 0.1, '#ffffff', { y: -0.05 })
      .add(geo.dome(0.16), '#ffffff', { y: -0.1, rx: Math.PI });
    const m = part(k, mats.gloss(), g);
    m.position.y = 0.18;
    return (e, t) => {
      m.rotation.z = -t * 18 * Math.sign(e.vx || 1);
    };
  }),
};

// ----- Bosses ----------------------------------------------------------------

function bossBase(group, height) {
  const light = new THREE.PointLight('#ff3b2b', 0, 12, 1.5);
  light.position.set(0, height * 0.6, 2.5);
  group.add(light);
  return (e, t, mat) => {
    const hurt = e.inv > 0 && Math.floor(t * 18) % 2;
    light.intensity = e.guard ? 9 + Math.sin(t * 25) * 5 : 0;
    mat.emissive.set(hurt ? '#ffffff' : '#ff2a10');
    mat.emissiveIntensity = hurt ? 0.8 : e.guard ? 0.24 + Math.sin(t * 22) * 0.12 : 0;
  };
}
const bossMat = () =>
  new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 });

function dizzy(group, y) {
  const k = new Kit();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    k.add(geo.ico(0.17, 0), '#ffd94d', { x: Math.cos(a) * 1.1, z: Math.sin(a) * 1.1 });
  }
  const m = part(k, mats.glow(), group);
  m.position.y = y;
  m.castShadow = false;
  return (on, t) => {
    m.visible = on;
    m.rotation.y = t * 4;
  };
}

const BOSSES = {
  switchboard: wrap((g) => {
    const mat = bossMat();
    const body = new THREE.Group();
    g.add(body);
    const k = new Kit();
    k.box(2.6, 1.5, 1.9, '#e02f3a', { y: 0.95, r: 0.4 }).box(2.1, 0.5, 1.6, '#a51a24', { y: 0.3, r: 0.16 });
    k.cyl(0.62, 0.7, 0.14, '#fff4e4', { y: 0.92, z: 0.97, rx: Math.PI / 2, seg: 30 });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      k.cyl(0.1, 0.1, 0.06, '#3a1518', { x: Math.cos(a) * 0.46, y: 0.92 + Math.sin(a) * 0.46, z: 1.05, rx: Math.PI / 2 });
    }
    eyes(k, { y: 1.42, z: 0.86, x: 0.5, r: 0.3, angry: true, brow: '#4a0a10' });
    for (const s of [-1, 1]) k.cyl(0.17, 0.22, 0.42, '#c9242f', { x: s * 0.86, y: 1.85 });
    part(k, mat, body);
    const h = new Kit();
    h.cap(0.24, 2.0, '#c4242c', { rz: Math.PI / 2 });
    for (const s of [-1, 1])
      h.cyl(0.42, 0.5, 0.46, '#8c141c', { x: s * 1.2, y: -0.26, seg: 24 }).cyl(0.36, 0.36, 0.06, '#2b0a0d', {
        x: s * 1.2,
        y: -0.5,
        seg: 24,
      });
    const handset = part(h, mat, body);
    const f = [-1, 1].map((s) => {
      const m = part(new Kit().ball(0.42, '#2b3650', { sz: 1.5, sy: 0.7 }), mats.gloss(), g);
      m.position.set(s * 0.75, 0.24, 0.2);
      return m;
    });
    const glow = bossBase(g, 2.6);
    const stars = dizzy(g, 3.1);
    return (e, t) => {
      glow(e, t, mat);
      const calling = e.st === 'call' || e.st === 'intro';
      const ring = calling ? Math.sin(t * 55) : 0;
      handset.position.y = 2.35 + (calling ? Math.abs(ring) * 0.22 : Math.sin(t * 3) * 0.04);
      handset.rotation.z = ring * 0.14;
      body.scale.y = e.onGround ? (e.st === 'idle' ? 1 - Math.max(0, 0.16 - Math.abs(e.t - 0.75)) * 0.9 : 1) : 1.08;
      body.rotation.z = e.st === 'stagger' ? Math.sin(t * 20) * 0.14 : Math.sin(t * 2) * 0.03;
      f.forEach((m) => {
        m.position.y = e.onGround ? 0.24 : 0.02;
      });
      stars(e.st === 'stagger', t);
    };
  }),

  printzilla: wrap((g) => {
    const mat = bossMat();
    const body = new THREE.Group();
    g.add(body);
    const k = new Kit();
    k.box(3.1, 1.5, 2.2, '#dfe6ec', { y: 1.0, r: 0.22 })
      .box(3.2, 0.34, 2.3, '#3a4658', { y: 0.42, r: 0.1 })
      .box(2.7, 0.3, 1.8, '#4c5b71', { y: 1.8, r: 0.1 });
    k.box(2.3, 0.62, 0.3, '#1c2430', { y: 0.86, z: 1.02, r: 0.1 });
    for (let i = 0; i < 9; i++) {
      k.cone(0.12, 0.26, '#ffffff', { x: -0.96 + i * 0.24, y: 1.05, z: 1.2, rx: Math.PI, seg: 8 });
      k.cone(0.12, 0.24, '#ffffff', { x: -0.84 + i * 0.21, y: 0.68, z: 1.2, seg: 8 });
    }
    eyes(k, { y: 1.55, z: 1.04, x: 0.6, r: 0.32, angry: true, brow: '#1c2430' });
    for (let i = 0; i < 5; i++)
      k.cone(0.22, 0.5, '#27b3a4', { x: 0, y: 2.1 - Math.abs(i - 2) * 0.05, z: -0.85 + i * 0.36, seg: 10 });
    k.ball(0.09, '#54ff9a', { x: 1.2, y: 1.3, z: 1.1 }).ball(0.09, '#ff4d4d', { x: 1.2, y: 1.08, z: 1.1 });
    part(k, mat, body);
    const tray = part(
      new Kit().box(2.0, 0.08, 1.3, '#8fa0b4', { z: 0.6, r: 0.03 }).box(1.7, 0.1, 1.0, '#ffffff', { y: 0.08, z: 0.6, r: 0.02 }),
      mats.toy(),
      body,
    );
    tray.position.set(0, 0.55, 1.0);
    const lid = part(new Kit().box(2.6, 0.16, 1.7, '#f3f7fa', { z: 0.85, r: 0.06 }), mats.gloss(), body);
    lid.position.set(0, 2.02, -0.85);
    const f = [-1, 1].map((s) => {
      const m = part(new Kit().ball(0.42, '#27b3a4', { sz: 1.5, sy: 0.7 }), mats.gloss(), g);
      m.position.set(s * 0.95, 0.22, 0.3);
      return m;
    });
    const glow = bossBase(g, 2.6);
    const stars = dizzy(g, 3.4);
    return (e, t) => {
      glow(e, t, mat);
      lid.rotation.x = e.st === 'jam' ? -0.7 + Math.sin(t * 9) * 0.1 : e.st === 'shoot' ? -Math.abs(Math.sin(t * 9)) * 0.2 : 0;
      const shake = e.st === 'rev' || e.st === 'shoot' ? Math.sin(t * 60) * 0.05 : 0;
      body.position.set(shake, e.st === 'charge' ? Math.abs(Math.sin(t * 16)) * 0.14 : 0, 0);
      body.rotation.z = e.st === 'charge' ? -0.06 : e.st === 'stagger' || e.st === 'jam' ? Math.sin(t * 14) * 0.06 : 0;
      f.forEach((m, i) => {
        m.position.z = 0.3 + (e.st === 'charge' ? Math.sin(t * 22 + i * Math.PI) * 0.5 : 0);
      });
      stars(e.st === 'jam' || e.st === 'stagger', t);
    };
  }),

  superbug: wrap((g) => {
    const mat = bossMat();
    const body = new THREE.Group();
    body.position.y = 1.2;
    g.add(body);
    const k = new Kit();
    k.ball(1.02, '#7ad03a', { seg: 40 });
    const r = rng(3);
    for (let i = 0; i < 26; i++) {
      const y = r() * 2 - 1;
      const a = r() * TAU;
      const q = Math.sqrt(1 - y * y);
      k.ball(0.12 + r() * 0.16, i % 3 ? '#4d9e22' : '#b8f26b', {
        x: Math.cos(a) * q * 0.94,
        y: y * 0.94,
        z: Math.sin(a) * q * 0.94,
        seg: 12,
      });
    }
    part(k, mat, body);
    const s = new Kit();
    spikes(s, 0.95, 0.5, '#d92c98', '#ffd1ee', 34, 0, { rad: 0.13 });
    const thorns = part(s, mat, body);
    const f = new Kit();
    eyes(f, { z: 0.9, y: 0.2, x: 0.38, r: 0.32, angry: true, brow: '#24500e' });
    f.box(0.9, 0.22, 0.12, '#1d3d0c', { y: -0.4, z: 0.92, r: 0.08 });
    for (let i = 0; i < 5; i++) f.cone(0.08, 0.18, '#ffffff', { x: -0.32 + i * 0.16, y: -0.36, z: 1.0, rx: Math.PI, seg: 8 });
    f.add(geo.cone(0.2, 0.55, 5), '#ffd23d', { y: 1.25, rz: 0.1 }).cyl(0.42, 0.42, 0.16, '#ffd23d', { y: 1.02 });
    part(f, mats.gloss(), g).position.y = 1.2;
    const glow = bossBase(g, 2.4);
    const stars = dizzy(g, 2.9);
    return (e, t) => {
      glow(e, t, mat);
      const out = e.guard || e.st === 'intro' ? 1 : 0.35;
      thorns.scale.setScalar(thorns.scale.x + (out - thorns.scale.x) * 0.14);
      body.rotation.set(t * 0.5, t * 0.7, 0);
      g.children[1].rotation.z = Math.sin(t * 2.2) * 0.08;
      stars(!e.guard && e.st !== 'intro' && e.st !== 'sleep', t);
    };
  }),

  titan: wrap((g) => {
    const mat = bossMat();
    const wheel = new THREE.Group();
    wheel.position.y = 1.4;
    g.add(wheel);
    const k = new Kit();
    k.cyl(1.32, 1.32, 1.5, '#c5182c', { rx: Math.PI / 2, seg: 44 });
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++) k.ring(0.5 + i * 0.25, 0.11, i % 2 ? '#ff4d5e' : '#a30f22', { z: s * 0.74, seg: 40 });
    k.cyl(0.42, 0.42, 1.62, '#f1dfc0', { rx: Math.PI / 2, seg: 30 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      for (const z of [-0.45, 0.45])
        k.cone(0.17, 0.34, '#ffe1e4', { x: Math.cos(a) * 1.42, y: Math.sin(a) * 1.42, z, rz: a - Math.PI / 2, seg: 10 });
    }
    part(k, mat, wheel);
    const f = new Kit();
    eyes(f, { z: 0.92, y: 0.32, x: 0.44, r: 0.32, angry: true, brow: '#4a0710' });
    f.box(0.9, 0.2, 0.14, '#3d050c', { y: -0.42, z: 0.95, r: 0.07 });
    const face = part(f, mats.gloss(), g);
    face.position.y = 1.4;
    const arms = [-1, 1].map((s) => {
      const a = new Kit();
      for (let i = 0; i < 6; i++)
        a.box(0.36, 0.3, 0.08, i % 2 ? '#ff4d5e' : '#d81f34', { x: s * i * 0.2, y: Math.sin(i) * 0.12, r: 0.03 });
      a.ball(0.3, '#d81f34', { x: s * 1.3 });
      const m = part(a, mats.toy(), g);
      m.position.set(s * 1.3, 1.5, 0.3);
      return m;
    });
    const glow = bossBase(g, 2.8);
    const stars = dizzy(g, 3.3);
    return (e, t) => {
      glow(e, t, mat);
      const rolling = e.st === 'roll';
      if (rolling || e.st === 'rev') wheel.rotation.z = e.st === 'rev' ? -t * 14 * (e.face || 1) : -e.x * 0.75;
      else wheel.rotation.z *= 0.94;
      face.visible = !rolling;
      face.rotation.z = e.st === 'dizzy' ? Math.sin(t * 5) * 0.2 : 0;
      arms.forEach((m, i) => {
        m.visible = !rolling;
        m.rotation.z = Math.sin(t * (e.st === 'throw' ? 15 : 4) + i) * (e.st === 'throw' ? 0.9 : 0.25);
      });
      stars(e.st === 'dizzy' || e.st === 'stagger', t);
    };
  }),

  // A tower of everything nobody got round to.
  backlog: wrap((g) => {
    const mat = bossMat();
    const body = new THREE.Group();
    g.add(body);
    const r = rng(17);
    const k = new Kit();
    const colors = ['#e3ad5a', '#f6ecd6', '#cf8b3a', '#6fa8c9', '#f6ecd6', '#d8604f', '#e9d3a4'];
    for (let i = 0; i < 30; i++) {
      const y = 0.12 + i * 0.128;
      const w = 3.5 - Math.abs(i - 12) * 0.045;
      k.box(w * (0.86 + r() * 0.16), 0.15, 2.3 * (0.86 + r() * 0.18), colors[i % 7], {
        y,
        x: (r() - 0.5) * 0.3,
        ry: (r() - 0.5) * 0.25,
        r: 0.03,
      });
    }
    k.box(1.9, 0.75, 0.4, '#2a0f2b', { y: 1.35, z: 1.12, r: 0.2 });
    for (let i = 0; i < 7; i++) {
      k.cone(0.14, 0.34, '#fffdf5', { x: -0.72 + i * 0.24, y: 1.62, z: 1.3, rx: Math.PI, seg: 4 });
      k.cone(0.14, 0.3, '#fffdf5', { x: -0.62 + i * 0.21, y: 1.08, z: 1.3, seg: 4 });
    }
    k.box(0.7, 0.4, 0.5, '#e8353b', { x: -1.15, y: 4.05, z: 0.1, rz: 0.3, r: 0.12 }).cap(0.1, 0.7, '#c4242c', {
      x: -1.15,
      y: 4.36,
      z: 0.1,
      rz: Math.PI / 2 + 0.3,
    });
    part(k, mat, body);
    const eyesKit = new Kit();
    for (const s of [-1, 1]) {
      eyesKit
        .ball(0.44, '#ff7a1a', { x: s * 0.68, y: 2.6, z: 1.08, sz: 0.5 })
        .ball(0.22, '#fff3a8', { x: s * 0.62, y: 2.56, z: 1.27, sz: 0.5 });
    }
    const eye = part(eyesKit, mats.glow(), body);
    eye.castShadow = false;
    const brows = new Kit();
    for (const s of [-1, 1]) brows.box(1.05, 0.24, 0.3, '#2a0f2b', { x: s * 0.68, y: 3.06, z: 1.2, rz: s * 0.38, r: 0.08 });
    part(brows, mats.toy(), body);
    const arms = [-1, 1].map((s) => {
      const a = new Kit();
      for (let i = 0; i < 6; i++)
        a.box(0.62, 0.1, 0.8, colors[(i * 2) % 7], { x: s * i * 0.24, y: -i * 0.17, rz: s * -0.3, r: 0.02 });
      a.box(0.95, 0.72, 0.9, '#cf8b3a', { x: s * 1.55, y: -1.1, r: 0.14 });
      const m = part(a, mat, body);
      m.position.set(s * 1.7, 2.5, 0.2);
      return m;
    });
    const loose = Array.from({ length: 10 }, (_, i) =>
      part(new Kit().box(0.5, 0.02, 0.36, i % 3 ? '#ffffff' : '#ffd9a0', { r: 0.004 }), mats.toy(), g),
    );
    const glow = bossBase(g, 4);
    const stars = dizzy(g, 4.7);
    return (e, t) => {
      glow(e, t, mat);
      body.scale.y = 1 + Math.sin(t * 4) * 0.02;
      body.rotation.z =
        e.st === 'charge' ? -0.1 * (e.face || 1) : Math.sin(t * 1.7) * 0.035 + (e.st === 'stagger' ? Math.sin(t * 25) * 0.1 : 0);
      eye.scale.y = e.st === 'tired' ? 0.55 : 1;
      eye.position.y = e.st === 'tired' ? 1.15 : 0;
      arms.forEach((m, i) => {
        const s = i ? 1 : -1;
        m.rotation.z = e.st === 'rain' || e.st === 'call' ? s * (1.9 + Math.sin(t * 12) * 0.2) : s * Math.sin(t * 3) * 0.12;
      });
      loose.forEach((m, i) => {
        const a = t * (0.9 + i * 0.05) + i * 0.63;
        m.position.set(Math.cos(a) * (2.6 + (i % 3) * 0.4), 0.8 + (i % 5) * 0.8 + Math.sin(t * 2 + i) * 0.2, Math.sin(a) * 2);
        m.rotation.set(a, a * 1.3, 0);
      });
      stars(e.st === 'stagger', t);
    };
  }),
};

export function makeFoe(e) {
  return (e.type === 'boss' ? BOSSES[e.kind] : FOES[e.type])(e);
}
export const hasModel = (e) => e.type === 'boss' || Boolean(FOES[e.type]);
