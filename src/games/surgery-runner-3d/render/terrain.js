import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { T, isSolid } from '../engine/constants.js';
import { Kit, mats, rng } from './kit.js';
import { surfaceMaterial, painted } from './textures.js';
import { makeLava } from './themes.js';
import { makeTube } from './props.js';

const BACK = -2.6;
const FRONT = 1.4;
const DEPTH = FRONT - BACK;
const MID = (FRONT + BACK) / 2;
const ground = (t) => t === T.GROUND || t === T.ICE || t === T.BELT_L || t === T.BELT_R;

/** Rounded box with texture coordinates taken from world position. */
function worldBox(x0, x1, y0, y1, z0, z1, r) {
  const g = new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 2, Math.min(r, (x1 - x0) / 2.1, (y1 - y0) / 2.1));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const flat = g.index ? g.toNonIndexed() : g;
  const { position: p, normal: n, uv } = flat.attributes;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i));
    const ny = Math.abs(n.getY(i));
    const nz = Math.abs(n.getZ(i));
    if (nz >= nx && nz >= ny) uv.setXY(i, p.getX(i) / 4, p.getY(i) / 4);
    else if (ny >= nx) uv.setXY(i, p.getX(i) / 4, p.getZ(i) / 4);
    else uv.setXY(i, p.getZ(i) / 4, p.getY(i) / 4);
  }
  return flat;
}

function mergeUv(list) {
  const total = list.reduce((s, g) => s + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [
    ['position', 3],
    ['normal', 3],
    ['uv', 2],
  ]) {
    const a = new Float32Array(total * size);
    let at = 0;
    list.forEach((g) => {
      a.set(g.attributes[name].array, at);
      at += g.attributes[name].array.length;
    });
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  list.forEach((g) => g.dispose());
  return out;
}

const chunk = 32;
function addChunks(group, boxes, material, opts = {}) {
  const buckets = new Map();
  boxes.forEach((b) => {
    const k = Math.floor(b.x / chunk);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(b.g);
  });
  buckets.forEach((list) => {
    const m = new THREE.Mesh(mergeUv(list), material);
    m.castShadow = opts.cast ?? true;
    m.receiveShadow = true;
    group.add(m);
  });
}

export function buildTerrain(level, theme, detail) {
  const group = new THREE.Group();
  const { w, h, grid } = level;
  const at = (x, y) => (x < 0 || x >= w || y < 0 || y >= h ? T.EMPTY : grid[y * w + x]);
  const updates = [];
  const r = rng(11);

  // ----- Ground, as wide rounded slabs -----
  const runs = [];
  const open = new Map();
  for (let x = 0; x <= w; x++) {
    const here = new Set();
    for (let y = 0; y < h; y++) {
      if (!ground(at(x, y)) || ground(at(x, y - 1))) continue;
      let top = y;
      while (top < h && ground(at(x, top))) top += 1;
      here.add(`${y},${top}`);
    }
    open.forEach((from, key) => {
      if (!here.has(key)) {
        const [a, b] = key.split(',').map(Number);
        runs.push({ x0: from, x1: x, y0: a, y1: b });
        open.delete(key);
      }
    });
    here.forEach((key) => {
      if (!open.has(key)) open.set(key, x);
    });
  }
  const bodies = [];
  const caps = new Kit();
  const capChunks = new Map();
  const capKit = (x) => {
    const k = Math.floor(x / chunk);
    if (!capChunks.has(k)) capChunks.set(k, new Kit());
    return capChunks.get(k);
  };
  const cap = theme.cap;
  const tops = [];
  for (const run of runs) {
    // Long slabs are split so off-screen pieces can be culled.
    for (let x = run.x0; x < run.x1; x += chunk) {
      const x1 = Math.min(run.x1, x + chunk);
      const floating = run.y0 > 0;
      bodies.push({
        x,
        g: worldBox(
          x + (x === run.x0 ? 0.02 : -0.2),
          x1 - (x1 === run.x1 ? 0.02 : -0.2),
          floating ? run.y0 : -9,
          run.y1 - 0.08,
          BACK,
          FRONT,
          floating ? 0.22 : 0.14,
        ),
      });
    }
    if (run.y1 >= h || (isSolid(at(run.x0, run.y1)) && run.x1 - run.x0 === 1)) continue;
    const surface = at(run.x0, run.y1 - 1);
    if (surface === T.BELT_L || surface === T.BELT_R) continue;
    tops.push(run);
    for (let x = run.x0; x < run.x1; x += chunk) {
      const x1 = Math.min(run.x1, x + chunk);
      const k = capKit(x);
      const a = x === run.x0 ? x - 0.1 : x - 0.02;
      const b = x1 === run.x1 ? x1 + 0.1 : x1 + 0.02;
      const icy = surface === T.ICE && cap.kind !== 'snow';
      const thick = cap.kind === 'grass' || cap.kind === 'snow' || cap.kind === 'flesh' ? 0.46 : 0.26;
      k.box(b - a, thick, DEPTH + 0.3, icy ? '#c8efff' : cap.color, {
        x: (a + b) / 2,
        y: run.y1 - thick / 2,
        z: MID + 0.05,
        r: thick * 0.42,
      });
      if (cap.kind === 'grass' || cap.kind === 'snow' || cap.kind === 'flesh') {
        for (let d = a + 0.2; d < b - 0.1; d += 0.42 + r() * 0.2)
          k.ball(0.2 + r() * 0.12, r() > 0.45 ? cap.color : cap.drip, {
            x: d,
            y: run.y1 - 0.34 - r() * 0.12,
            z: FRONT + 0.08,
            sy: 1.1 + r() * 0.9,
            sz: 0.6,
            seg: 10,
          });
        if (cap.icicles)
          for (let d = a + 0.3; d < b - 0.2; d += 0.7 + r() * 1.2)
            k.cone(0.09 + r() * 0.06, 0.45 + r() * 0.65, '#cfeeff', {
              x: d,
              y: run.y1 - 0.75 - r() * 0.2,
              z: FRONT + 0.1,
              rx: Math.PI,
              seg: 8,
            });
      } else {
        k.box(b - a, 0.12, 0.1, cap.drip, { x: (a + b) / 2, y: run.y1 - thick - 0.03, z: FRONT + 0.12, r: 0.03 });
        if (cap.kind === 'wood')
          for (let d = a + 1.6; d < b - 0.3; d += 1.6)
            k.box(0.05, 0.05, DEPTH + 0.31, '#5a3818', { x: d, y: run.y1 - 0.01, z: MID + 0.05, r: 0.01 });
        if (cap.kind === 'slate' || cap.kind === 'stone')
          for (let d = Math.ceil(a); d < b - 0.2; d += 1)
            k.box(0.84, 0.3, 0.16, d % 2 ? cap.color : cap.drip, { x: d + 0.42, y: run.y1 - 0.2, z: FRONT + 0.18, r: 0.06 });
        if (cap.kind === 'paper')
          for (let d = a + 0.4; d < b - 0.4; d += 0.9 + r())
            k.box(0.7, 0.03, 0.5, '#ffffff', {
              x: d,
              y: run.y1 + 0.005,
              z: r() > 0.5 ? 1 : -1.6 - r() * 0.6,
              ry: (r() - 0.5) * 1.2,
              r: 0.005,
            });
      }
    }
  }
  if (bodies.length)
    addChunks(
      group,
      bodies,
      surfaceMaterial(theme.body, {
        bumpScale: 2.2,
        color: theme.bodyTint || '#ffffff',
        metalness: theme.body === 'steel' ? 0.35 : 0,
        roughness: theme.body === 'ice' ? 0.25 : theme.body === 'flesh' ? 0.4 : 0.85,
      }),
    );
  capChunks.forEach((k) =>
    group.add(k.mesh(cap.kind === 'lino' || cap.kind === 'flesh' || cap.kind === 'snow' ? mats.toy() : mats.matte())),
  );
  caps.parts.length = 0;

  // ----- Conveyor belts -----
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = at(x, y);
      if (t !== T.BELT_L && t !== T.BELT_R) continue;
      let x1 = x;
      while (at(x1, y) === t) x1 += 1;
      const len = x1 - x;
      const dir = t === T.BELT_R ? 1 : -1;
      const tex = painted(`belt${dir}`, 128, 128, (g) => {
        g.fillStyle = '#2b3444';
        g.fillRect(0, 0, 128, 128);
        g.fillStyle = '#ffc62e';
        g.beginPath();
        const m = (v) => (dir > 0 ? v : 128 - v);
        g.moveTo(m(34), 24);
        g.lineTo(m(66), 24);
        g.lineTo(m(98), 64);
        g.lineTo(m(66), 104);
        g.lineTo(m(34), 104);
        g.lineTo(m(66), 64);
        g.fill();
      }).clone();
      tex.repeat.set(len / 1.2, 1);
      tex.needsUpdate = true;
      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(len, DEPTH - 0.4),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }),
      );
      top.rotation.x = -Math.PI / 2;
      top.position.set(x + len / 2, y + 1.004, MID);
      top.receiveShadow = true;
      group.add(top);
      const k = new Kit();
      k.box(len, 0.62, DEPTH - 0.2, '#3a465c', { x: x + len / 2, y: y + 0.68, z: MID, r: 0.28 }).box(len, 0.16, 0.12, '#ffc62e', {
        x: x + len / 2,
        y: y + 0.9,
        z: FRONT + 0.02,
      });
      for (let d = 0.5; d < len; d += 1)
        k.cyl(0.2, 0.2, 0.1, '#c8d4e0', { x: x + d, y: y + 0.6, z: FRONT - 0.02, rx: Math.PI / 2 });
      group.add(k.mesh(mats.gloss()));
      updates.push((time) => {
        tex.offset.x = -dir * (((time * 3.2) / 1.2) % 1);
      });
      x = x1 - 1;
    }
  }

  // ----- Shelves (one-way platforms) -----
  const shelves = new Kit();
  const [plank, edge] = theme.shelf;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (at(x, y) !== T.SHELF) continue;
      let x1 = x;
      while (at(x1, y) === T.SHELF) x1 += 1;
      const len = x1 - x;
      const c = x + len / 2;
      shelves
        .box(len, 0.28, 2.5, plank, { x: c, y: y + 0.86, z: -0.3, r: 0.1 })
        .box(len + 0.1, 0.13, 2.6, edge, { x: c, y: y + 0.68, z: -0.3, r: 0.05 });
      for (const s of len > 1 ? [-1, 1] : [0])
        shelves
          .box(0.16, 0.5, 0.16, edge, { x: c + s * (len / 2 - 0.35), y: y + 0.42, z: -0.9, r: 0.04 })
          .cap(0.055, 0.62, edge, { x: c + s * (len / 2 - 0.35), y: y + 0.42, z: -0.35, rx: 0.85 });
      x = x1 - 1;
    }
  }
  if (shelves.parts.length) group.add(shelves.mesh(mats.toy()));

  // ----- Needles, tubes and burnout -----
  const sharps = new Kit();
  const needles = new Kit();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (at(x, y) !== T.SHARPS) continue;
      sharps
        .box(1, 0.22, 1.5, '#ffd21f', { x: x + 0.5, y: y + 0.11, r: 0.05 })
        .box(1.02, 0.07, 1.52, '#e2323c', { x: x + 0.5, y: y + 0.21, r: 0.02 });
      for (let i = 0; i < 3; i++)
        for (const z of [-0.4, 0.05, 0.5]) {
          const X = x + 0.2 + i * 0.3;
          sharps.cyl(0.07, 0.07, 0.2, '#35d0ff', { x: X, y: y + 0.32, z, seg: 8 });
          needles.cone(0.045, 0.46, '#f1f7fc', { x: X, y: y + 0.63, z, seg: 8 });
        }
    }
  if (sharps.parts.length) {
    group.add(sharps.mesh(mats.gloss()));
    group.add(needles.mesh(mats.metal()));
  }
  level.tubes.forEach((t) => {
    const m = makeTube(t.h);
    m.position.set(t.x, t.y - t.h, 0);
    group.add(m);
  });
  for (let x = 0; x < w; x++) {
    if (at(x, 0) !== T.LAVA) continue;
    let x1 = x;
    let top = 0;
    while (at(x1, 0) === T.LAVA) x1 += 1;
    while (at(x, top) === T.LAVA) top += 1;
    const len = x1 - x;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len + 0.3, 8, Math.max(4, len * 3), 6), makeLava());
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x + len / 2, top - 0.3, -1);
    group.add(mesh);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(len + 0.3, 9), mesh.material);
    front.position.set(x + len / 2, top - 4.75, 2.9);
    group.add(front);
    updates.push((time) => {
      mesh.material.uniforms.uTime.value = time;
    });
    x = x1 - 1;
  }

  // ----- Grass, flowers and theme dressing -----
  if (cap.kind === 'grass' || theme.weather === 'blizzard') dressGrass(group, tops, cap, detail, updates, r);
  const deco = new Kit();
  tops.forEach((run) => {
    for (let x = run.x0 + 0.8; x < run.x1 - 0.8; x += 2.2 + r() * 3.4)
      if (!isSolid(at(Math.floor(x), run.y1)) && at(Math.floor(x), run.y1) !== T.SHARPS) dress(deco, theme, x, run.y1, r);
  });
  if (deco.parts.length) group.add(deco.mesh(mats.toy()));
  return { group, update: (time) => updates.forEach((u) => u(time)) };
}

function dressGrass(group, tops, cap, detail, updates, r) {
  const blades = new Kit();
  const green = cap.kind === 'grass';
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3;
    blades.cone(0.035, 0.3 + (i % 3) * 0.08, green ? '#3f9a2b' : '#8fa6c4', {
      x: Math.cos(a) * 0.09,
      y: 0.15,
      z: Math.sin(a) * 0.07,
      rz: Math.cos(a) * -0.45,
      rx: Math.sin(a) * 0.45,
      seg: 4,
      tip: green ? '#b6ee74' : '#e6f0ff',
    });
  }
  const spots = [];
  tops.forEach((run) => {
    const n = Math.round((run.x1 - run.x0) * 4.2 * detail);
    for (let i = 0; i < n; i++) {
      const front = r() > 0.62;
      spots.push([
        run.x0 + r() * (run.x1 - run.x0),
        run.y1 - 0.02,
        front ? 0.85 + r() * 0.5 : -2.4 + r() * 1.7,
        0.7 + r() * 0.8,
        r() * 3,
      ]);
    }
  });
  if (!spots.length) return;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const uniforms = { uTime: { value: 0 } };
  material.onBeforeCompile = (s) => {
    s.uniforms.uTime = uniforms.uTime;
    s.vertexShader = `uniform float uTime;\n${s.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vec3 ip=vec3(instanceMatrix[3]); transformed.x+=sin(uTime*2.2+ip.x*.9+ip.z)*.16*position.y;',
    );
  };
  const mesh = new THREE.InstancedMesh(blades.geometry(), material, spots.length);
  const o = new THREE.Object3D();
  spots.forEach(([x, y, z, s, a], i) => {
    o.position.set(x, y, z);
    o.scale.setScalar(s);
    o.rotation.y = a;
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  group.add(mesh);
  updates.push((t) => {
    uniforms.uTime.value = t;
  });
}

function dress(k, theme, x, y, r) {
  const z = -1.7 - r() * 0.5;
  const kind = theme.cap.kind;
  const v = r();
  if (kind === 'grass') {
    if (v < 0.5) {
      const c = ['#ff6f9f', '#ffd34d', '#ffffff', '#9a7bff'][Math.floor(r() * 4)];
      for (let i = 0; i < 3; i++) {
        const X = x + (r() - 0.5);
        const h = 0.3 + r() * 0.25;
        k.cyl(0.02, 0.025, h, '#4a9a34', { x: X, y: y + h / 2, z, seg: 5 });
        for (let p = 0; p < 5; p++)
          k.ball(0.07, c, { x: X + Math.cos(p * 1.257) * 0.08, y: y + h + Math.sin(p * 1.257) * 0.08, z, sz: 0.5, seg: 7 });
        k.ball(0.05, '#ffb52e', { x: X, y: y + h, z: z + 0.04, seg: 7 });
      }
    } else if (v < 0.75)
      for (let i = 0; i < 4; i++)
        k.ball(0.32 + r() * 0.2, i % 2 ? '#4fae36' : '#6bc94c', { x: x + (i - 1.5) * 0.34, y: y + 0.24, z: z - 0.2, seg: 10 });
    else
      k.ball(0.3, '#b9c2cc', { x, y: y + 0.1, z, sx: 1.4, sy: 0.7, seg: 8 }).ball(0.2, '#d4dbe2', {
        x: x + 0.35,
        y: y + 0.07,
        z: z + 0.2,
        sy: 0.7,
        seg: 8,
      });
  } else if (theme.body === 'panel') {
    if (v < 0.4) {
      const c = ['#f28b30', '#3a78d0', '#20a58f'][Math.floor(r() * 3)];
      k.box(0.85, 0.14, 0.75, c, { x, y: y + 0.62, z, r: 0.06 }).box(0.85, 0.85, 0.13, c, {
        x,
        y: y + 1.12,
        z: z - 0.38,
        r: 0.06,
      });
      for (const s of [-1, 1]) k.cyl(0.035, 0.035, 0.6, '#9fb0c0', { x: x + s * 0.34, y: y + 0.3, z: z + 0.25, seg: 6 });
    } else if (v < 0.65) {
      k.cyl(0.3, 0.22, 0.5, '#e8f1f4', { x, y: y + 0.25, z });
      for (let i = 0; i < 6; i++)
        k.ball(0.24, i % 2 ? '#46a84c' : '#6cc862', {
          x: x + (r() - 0.5) * 0.6,
          y: y + 0.7 + r() * 0.8,
          z: z + (r() - 0.5) * 0.4,
          sx: 0.5,
          sy: 1.4,
          rz: (r() - 0.5) * 1.3,
          seg: 8,
        });
    }
  } else if (theme.body === 'strata' && kind === 'wood') {
    if (v < 0.6)
      for (let i = 0; i < 2 + r() * 3; i++)
        k.box(0.95, 0.42, 0.75, ['#c99b62', '#b57f47', '#d9b47d'][i % 3], {
          x: x + (r() - 0.5) * 0.2,
          y: y + 0.21 + i * 0.42,
          z,
          ry: (r() - 0.5) * 0.3,
          r: 0.03,
        });
  } else if (kind === 'paper') {
    if (v < 0.7)
      for (let i = 0; i < 5 + r() * 8; i++)
        k.box(0.8, 0.08, 0.6, ['#ffffff', '#f1e2c4', '#ffd9a0', '#cfe4f2'][Math.floor(r() * 4)], {
          x,
          y: y + 0.04 + i * 0.08,
          z,
          ry: (r() - 0.5) * 0.5,
          r: 0.01,
        });
  } else if (kind === 'flesh') {
    if (v < 0.6)
      for (let i = 0; i < 3; i++) {
        const h = 0.5 + r() * 0.7;
        k.cap(0.09, h, '#ff9a8f', { x: x + (i - 1) * 0.3, y: y + h / 2, z, rz: (r() - 0.5) * 0.5 }).ball(0.16, '#ffd0a8', {
          x: x + (i - 1) * 0.3,
          y: y + h + 0.12,
          z,
          seg: 10,
        });
      }
  } else if (kind === 'snow') {
    if (v < 0.5) k.ball(0.5, '#ffffff', { x, y: y + 0.05, z, sx: 1.4, sy: 0.6, seg: 12 });
    else if (v < 0.7) {
      k.ball(0.42, '#ffffff', { x, y: y + 0.34, z })
        .ball(0.3, '#ffffff', { x, y: y + 0.92, z })
        .cone(0.05, 0.28, '#ff8a2a', { x, y: y + 0.92, z: z + 0.38, rx: Math.PI / 2 });
      for (const s of [-1, 1]) k.ball(0.04, '#1b2436', { x: x + s * 0.1, y: y + 1.02, z: z + 0.27, seg: 6 });
    }
  } else if (kind === 'slate') {
    if (v < 0.35)
      k.box(0.7, 1.3, 0.7, '#a4544a', { x, y: y + 0.65, z, r: 0.04 })
        .box(0.84, 0.16, 0.84, '#7e3f44', { x, y: y + 1.3, z, r: 0.04 })
        .cyl(0.16, 0.2, 0.4, '#d9774f', { x, y: y + 1.55, z });
    else if (v < 0.6) {
      k.box(1.1, 0.34, 0.5, '#8a5a34', { x, y: y + 0.17, z, r: 0.05 });
      for (let i = 0; i < 6; i++) k.ball(0.15, i % 2 ? '#ff7a9f' : '#59b55e', { x: x - 0.42 + i * 0.17, y: y + 0.45, z, seg: 8 });
    }
  } else if (kind === 'stone') {
    if (v < 0.4)
      k.box(0.7, 1.5, 0.7, '#5f5080', { x, y: y + 0.75, z, r: 0.06 })
        .box(0.44, 0.1, 0.1, '#b7a7dc', { x, y: y + 1.1, z: z + 0.36, r: 0.03 })
        .box(0.44, 0.1, 0.1, '#b7a7dc', { x, y: y + 0.55, z: z + 0.36, r: 0.03 })
        .box(0.55, 0.5, 0.4, '#f3e6c8', { x, y: y + 1.6, z, rz: 0.15, r: 0.02 });
  } else if (v < 0.4)
    k.cyl(0.32, 0.32, 0.7, ['#ff9a2e', '#ff5f7a', '#4a9fff'][Math.floor(r() * 3)], { x, y: y + 0.35, z }).cyl(
      0.36,
      0.36,
      0.22,
      '#ffffff',
      { x, y: y + 0.78, z },
    );
}
