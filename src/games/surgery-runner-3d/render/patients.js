import * as THREE from 'three';
import { PATIENT_LINES } from '../ui/quips.js';
import { Kit, eyes, geo, mats, shared } from './kit.js';
import { painted, textTexture } from './textures.js';

let said = 0; // they take turns, so no two neighbours say the same thing

/**
 * Hard mode's waiting room. Eight people, all with a perfectly good reason to
 * be there. Geometry is shared, because they arrive in numbers.
 */
const LOOKS = [
  { skin: '#f0bf9c', hair: '#c9c9cf', top: '#7d8f5a', legs: '#5c5348', style: 'cap', prop: 'stick', w: 1.05 },
  { skin: '#8a5a3a', hair: '#1c1512', top: '#d8843a', legs: '#33405e', style: 'puffs', prop: 'phone', w: 1 },
  { skin: '#f3c9a8', hair: '#8a4b2a', top: '#c8506a', legs: '#2c3850', style: 'long', prop: 'baby', w: 1 },
  { skin: '#c48a5c', hair: '#20180f', top: '#4d86b8', legs: '#4a4a52', style: 'short', prop: 'list', w: 1.2 },
  { skin: '#e8b48e', hair: '#e3b34d', top: '#8e6cc0', legs: '#5a4a6a', style: 'pony', prop: 'tissue', w: 0.95 },
  { skin: '#5f3b26', hair: '#17110d', top: '#3f9a86', legs: '#3a3f4c', style: 'short', prop: 'cast', w: 1.1 },
  { skin: '#f1c6a6', hair: '#dcdce2', top: '#b9707a', legs: '#6b5a6b', style: 'perm', prop: 'bag', w: 1.05 },
  { skin: '#d9a273', hair: '#241a14', top: '#d6b24a', legs: '#3b4a66', style: 'short', prop: 'laptop', w: 1.15 },
];
const BROLLIES = ['#b8434f', '#3f6fa8', '#c79a3a', '#4d8a68', '#7a5a9c'];

const HAIR = {
  short: (k, c) => k.add(geo.dome(0.245, 1.35, 18), c, { y: 1.1, rx: -0.45 }),
  cap: (k, c) =>
    k
      .add(geo.dome(0.25, 1.3, 18), '#6b6350', { y: 1.13, rx: -0.15 })
      .cyl(0.14, 0.16, 0.03, '#6b6350', { y: 1.19, z: 0.22 })
      .ball(0.08, c, { x: 0.21, y: 1.06, z: -0.03 })
      .ball(0.08, c, { x: -0.21, y: 1.06, z: -0.03 }),
  puffs: (k, c) =>
    k
      .add(geo.dome(0.245, 1.35, 18), c, { y: 1.1, rx: -0.45 })
      .ball(0.13, c, { x: 0.2, y: 1.32, z: -0.06 })
      .ball(0.13, c, { x: -0.2, y: 1.32, z: -0.06 }),
  long: (k, c) =>
    k
      .add(geo.dome(0.25, 1.45, 18), c, { y: 1.1, rx: -0.5 })
      .cap(0.08, 0.3, c, { x: 0.19, y: 0.93, z: -0.08 })
      .cap(0.08, 0.3, c, { x: -0.19, y: 0.93, z: -0.08 }),
  pony: (k, c) =>
    k
      .add(geo.dome(0.25, 1.4, 18), c, { y: 1.1, rx: -0.5 })
      .cap(0.07, 0.24, c, { y: 1.08, z: -0.3, rx: 0.5 })
      .ball(0.05, '#ff7ab0', { y: 1.22, z: -0.24 }),
  perm: (k, c) => {
    k.ball(0.25, c, { y: 1.17, z: -0.07 });
    for (let i = 0; i < 9; i++)
      k.ball(0.09, c, { x: Math.cos(i * 0.7) * 0.22, y: 1.18 + Math.sin(i * 0.7) * 0.16, z: -0.02 - (i % 3) * 0.05, seg: 9 });
  },
};
const PROPS = {
  stick: (k) =>
    k
      .cap(0.022, 0.62, '#6b4524', { x: 0.36, y: 0.36, z: 0.2 })
      .cap(0.022, 0.12, '#6b4524', { x: 0.36, y: 0.68, z: 0.16, rx: Math.PI / 2 }),
  phone: (k) =>
    k
      .box(0.1, 0.18, 0.03, '#20242e', { x: 0.3, y: 0.78, z: 0.24, rx: -0.4 })
      .box(0.08, 0.14, 0.035, '#9fe0ff', { x: 0.3, y: 0.78, z: 0.235, rx: -0.4 }),
  baby: (k) =>
    k.cap(0.12, 0.16, '#fff3d8', { x: 0.05, y: 0.62, z: 0.27, rz: 1.2 }).ball(0.1, '#f3c9a8', { x: 0.2, y: 0.68, z: 0.27 }),
  // The list. It goes on.
  list: (k) => {
    k.box(0.24, 0.5, 0.02, '#fffdf2', { x: 0.27, y: 0.6, z: 0.27 }).box(0.24, 0.3, 0.02, '#fffdf2', {
      x: 0.27,
      y: 0.24,
      z: 0.33,
      rx: -0.5,
    });
    for (let i = 0; i < 6; i++) k.box(0.16, 0.018, 0.022, '#7a8496', { x: 0.27, y: 0.8 - i * 0.075, z: 0.275 });
  },
  tissue: (k) =>
    k.ball(0.09, '#ffffff', { x: 0.16, y: 0.93, z: 0.27, sx: 1.3, sz: 0.6 }).ball(0.05, '#ff6a6a', { y: 1.05, z: 0.25 }),
  cast: (k) =>
    k
      .cap(0.095, 0.24, '#f6f8fb', { x: 0.17, y: 0.6, z: 0.26, rz: 1.35 })
      .ring(0.14, 0.02, '#4d86b8', { x: 0.1, y: 0.78, z: 0.12, sy: 1.6 }),
  bag: (k) =>
    k
      .box(0.26, 0.2, 0.14, '#5b3f6b', { x: 0.36, y: 0.42, z: 0.08, r: 0.04 })
      .ring(0.09, 0.016, '#5b3f6b', { x: 0.36, y: 0.55, z: 0.08, arc: Math.PI }),
  laptop: (k) =>
    k
      .box(0.34, 0.02, 0.24, '#aab4c0', { x: 0.08, y: 0.62, z: 0.36 })
      .box(0.34, 0.24, 0.02, '#aab4c0', { x: 0.08, y: 0.74, z: 0.48, rx: 0.15 })
      .box(0.3, 0.2, 0.02, '#8fd0ff', { x: 0.08, y: 0.74, z: 0.468, rx: 0.15 }),
};

const bodyGeometry = (i) =>
  shared(`patient${i}`, () => {
    const L = LOOKS[i];
    const k = new Kit();
    k.cap(0.24 * L.w, 0.26, L.top, { y: 0.55 }).cyl(0.25 * L.w, 0.22 * L.w, 0.16, L.legs, { y: 0.3 });
    for (const s of [-1, 1]) k.cap(0.085, 0.12, L.legs, { x: s * 0.12, y: 0.19, seg: 10 });
    k.ball(0.235, L.skin, { y: 1.08, seg: 20 }).ball(0.045, L.skin, { y: 1.05, z: 0.235, seg: 10 });
    for (const s of [-1, 1]) k.ball(0.05, L.skin, { x: s * 0.235, y: 1.08, seg: 10 });
    eyes(k, { x: 0.085, y: 1.12, z: 0.185, r: 0.06 });
    for (const s of [-1, 1]) k.cap(0.012, 0.06, L.hair, { x: s * 0.09, y: 1.215, z: 0.2, rz: Math.PI / 2 - s * 0.45 });
    k.ring(0.045, 0.011, '#7a2c2c', { y: 0.97, z: 0.212, arc: Math.PI, rx: 0.2 }); // not a happy mouth
    for (const s of [-1, 1])
      k.cap(0.065, 0.2, L.top, { x: s * 0.27 * L.w, y: 0.6, z: 0.08, rz: s * 0.25, rx: -0.6 }).ball(0.065, L.skin, {
        x: s * 0.31 * L.w,
        y: 0.5,
        z: 0.2,
        seg: 10,
      });
    HAIR[L.style](k, L.hair);
    PROPS[L.prop](k);
    return k.geometry();
  });
const shoeGeometry = () =>
  shared('patientShoe', () => new Kit().ball(0.12, '#33333c', { sz: 1.5, sy: 0.75, z: 0.05 }).geometry());
const brollyGeometry = (i) =>
  shared(`brolly${i}`, () => {
    const k = new Kit();
    k.add(geo.dome(0.85, 1.05, 16), BROLLIES[i], { y: 1.28, sy: 0.8 })
      .cap(0.02, 0.95, '#2b2f3a', { y: 1.4 })
      .ball(0.04, '#2b2f3a', { y: 2.0 });
    for (let n = 0; n < 8; n++)
      k.cap(0.012, 0.72, '#2b2f3a', {
        x: Math.cos(n * 0.785) * 0.37,
        y: 1.8,
        z: Math.sin(n * 0.785) * 0.37,
        rz: Math.cos(n * 0.785) * 1.15,
        rx: -Math.sin(n * 0.785) * 1.15,
        seg: 5,
      });
    return k.geometry();
  });
const floatGeometry = () =>
  shared('rubberRing', () => {
    const k = new Kit();
    k.ring(0.42, 0.15, '#ffffff', { rx: Math.PI / 2 });
    for (let i = 0; i < 4; i++) k.add(geo.torus(0.42, 0.153, 0.7, 10), '#e0525c', { rx: Math.PI / 2, rz: i * (Math.PI / 2) });
    return k.geometry();
  });

const bubbleTexture = (text) =>
  painted(
    `bubble:${text}`,
    512,
    176,
    (g) => {
      g.fillStyle = 'rgba(250,250,246,.96)';
      g.strokeStyle = '#3c4654';
      g.lineWidth = 7;
      g.beginPath();
      g.roundRect(8, 8, 496, 122, 44);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(226, 126);
      g.lineTo(256, 168);
      g.lineTo(290, 126);
      g.fill();
      g.stroke();
      g.fillRect(224, 118, 68, 12);
      g.fillStyle = '#26303c';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let size = 54;
      const font = () => `${size}px 'Lilita One', 'Arial Rounded MT Bold', sans-serif`;
      g.font = font();
      size = Math.floor(size * Math.min(1, 450 / g.measureText(text).width));
      g.font = font();
      g.fillText(text, 256, 72);
    },
    { repeat: false },
  );

const mesh = (geometry, material, parent) => {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = m.receiveShadow = true;
  m.userData.keep = true; // shared: never thrown away with one patient
  parent.add(m);
  return m;
};
const sprite = (map, w, h, y, parent) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(w, h, 1);
  s.position.y = y;
  s.renderOrder = 6;
  parent.add(s);
  return s;
};

export function makePatient(e) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const look = (e.look || 0) % LOOKS.length;
  mesh(bodyGeometry(look), mats.toy(), body);
  const feet = [-1, 1].map((s) => {
    const f = mesh(shoeGeometry(), mats.gloss(), group);
    f.position.x = s * 0.13;
    return f;
  });
  const brolly = e.way === 'brolly' ? mesh(brollyGeometry((e.line || 0) % BROLLIES.length), mats.toy(), body) : null;
  if (e.way === 'swim') mesh(floatGeometry(), mats.gloss(), body).position.y = 0.42;
  // Two in five have something to say. Any more and nobody can hear.
  const talks = (e.line || 0) % 5 < 2;
  const bubble = talks ? sprite(bubbleTexture(PATIENT_LINES[said++ % PATIENT_LINES.length]), 2.5, 0.86, 0, group) : null;
  bubble?.material.color.set('#c4cad0'); // or the bloom washes the words out
  const seen = sprite(textTexture('SEEN', { w: 256, h: 112, size: 88, fg: '#5dffa0', stroke: '#0d3b26' }), 1.3, 0.57, 0.7, group);
  seen.material.depthTest = false; // the good news goes in front of everything
  seen.visible = false;
  let fold = brolly ? 1 : 0;
  return {
    group,
    update(p, t, dt) {
      const walk = p.way === 'walk' && !p.dead;
      const k = Math.sin(t * 12);
      feet.forEach((f, i) => {
        const q = i ? k : -k;
        f.position.set(
          f.position.x,
          p.way === 'walk' ? 0.09 + (p.onGround ? Math.max(0, -q) * 0.1 : -0.04) : -0.02,
          walk ? q * 0.17 : 0.02,
        );
      });
      body.rotation.z = walk ? Math.sin(t * 12) * 0.07 : Math.sin(t * 2.2) * 0.16;
      body.position.y = walk ? Math.abs(Math.cos(t * 12)) * 0.05 : 0;
      if (brolly) {
        fold = Math.max(p.way === 'brolly' ? 1 : 0, fold - dt * 4);
        brolly.scale.set(Math.max(0.12, fold), 1, Math.max(0.12, fold));
        brolly.visible = fold > 0.02;
      }
      if (bubble) {
        bubble.visible = !p.dead;
        bubble.position.y = (brolly?.visible ? 2.85 : 2.0) + Math.sin(t * 3) * 0.04;
      }
    },
    /** Being dealt with is all anyone wanted. */
    leave(p) {
      const k = Math.min(1, p.dead / 0.5);
      body.scale.setScalar(Math.max(0.001, 1 - k * k));
      body.rotation.y = k * 7;
      body.position.y = k * 0.9;
      feet.forEach((f) => {
        f.visible = false;
      });
      seen.visible = p.dead < 0.95;
      seen.position.y = 1.65 + k * 0.6;
      const s = Math.min(1, k * 4);
      seen.scale.set(1.3 * s, 0.57 * s, 1);
    },
  };
}
