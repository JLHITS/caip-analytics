import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Models are sculpted in code: a Kit gathers simple shapes, bakes each one's
 * colour into its vertices and merges the lot into a single draw call.
 */
const cache = new Map();
export const shared = (key, make) => {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
};

export const geo = {
  box: (w, h, d, r = 0.08, seg = r >= 0.1 ? 2 : 1) => {
    // Tiny bevels cannot be seen, so do not pay for them.
    if (r <= 0.035) return shared(`q${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
    const radius = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
    return shared(`b${w},${h},${d},${radius},${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, radius));
  },
  sphere: (r = 0.5, seg = 20) =>
    shared(`s${r},${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(8, Math.round(seg * 0.7)))),
  dome: (r, theta = Math.PI / 2, seg = 20) =>
    shared(`d${r},${theta},${seg}`, () => new THREE.SphereGeometry(r, seg, 12, 0, Math.PI * 2, 0, theta)),
  cyl: (a, b, h, seg = 18) => shared(`c${a},${b},${h},${seg}`, () => new THREE.CylinderGeometry(a, b, h, seg)),
  cone: (r, h, seg = 14) => shared(`k${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg)),
  capsule: (r, len, seg = 12) => shared(`p${r},${len},${seg}`, () => new THREE.CapsuleGeometry(r, len, 5, seg)),
  torus: (r, tube, arc = Math.PI * 2, seg = 24) =>
    shared(`t${r},${tube},${arc},${seg}`, () => new THREE.TorusGeometry(r, tube, 8, seg, arc)),
  ico: (r, d = 1) => shared(`i${r},${d}`, () => new THREE.IcosahedronGeometry(r, d)),
  heart: () =>
    shared('heart', () => {
      const s = new THREE.Shape();
      s.moveTo(0, -0.95);
      s.bezierCurveTo(-0.35, -0.6, -1.05, -0.2, -1.05, 0.35);
      s.bezierCurveTo(-1.05, 0.85, -0.65, 1, -0.45, 1);
      s.bezierCurveTo(-0.2, 1, -0.05, 0.85, 0, 0.6);
      s.bezierCurveTo(0.05, 0.85, 0.2, 1, 0.45, 1);
      s.bezierCurveTo(0.65, 1, 1.05, 0.85, 1.05, 0.35);
      s.bezierCurveTo(1.05, -0.2, 0.35, -0.6, 0, -0.95);
      const g = new THREE.ExtrudeGeometry(s, {
        depth: 0.36,
        bevelEnabled: true,
        bevelThickness: 0.22,
        bevelSize: 0.16,
        bevelSegments: 5,
        curveSegments: 14,
      });
      g.translate(0, 0, -0.18);
      return g;
    }),
  lathe: (points, seg = 24, from = 0, len = Math.PI * 2) =>
    new THREE.LatheGeometry(
      points.map(([x, y]) => new THREE.Vector2(x, y)),
      seg,
      from,
      len,
    ),
};

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const V = new THREE.Vector3();
const S = new THREE.Vector3();
const C = new THREE.Color();

export class Kit {
  constructor() {
    this.parts = [];
  }

  /** o: x,y,z position; rx,ry,rz rotation; s or sx,sy,sz scale. */
  add(geometry, color, o = {}) {
    E.set(o.rx || 0, o.ry || 0, o.rz || 0);
    Q.setFromEuler(E);
    V.set(o.x || 0, o.y || 0, o.z || 0);
    const s = o.s ?? 1;
    S.set(o.sx ?? s, o.sy ?? s, o.sz ?? s);
    this.parts.push({ geometry, color, matrix: new THREE.Matrix4().compose(V, Q, S), tip: o.tip });
    return this;
  }

  box(w, h, d, color, o = {}) {
    return this.add(geo.box(w, h, d, o.r ?? 0.06), color, o);
  }
  ball(r, color, o = {}) {
    return this.add(geo.sphere(r, o.seg || 18), color, o);
  }
  cyl(a, b, h, color, o = {}) {
    return this.add(geo.cyl(a, b, h, o.seg || 18), color, o);
  }
  cone(r, h, color, o = {}) {
    return this.add(geo.cone(r, h, o.seg || 14), color, o);
  }
  cap(r, len, color, o = {}) {
    return this.add(geo.capsule(r, len, o.seg || 12), color, o);
  }
  ring(r, tube, color, o = {}) {
    return this.add(geo.torus(r, tube, o.arc || Math.PI * 2, o.seg || 24), color, o);
  }

  /** Merge into one geometry with vertex colours. */
  geometry() {
    let count = 0;
    const flat = this.parts.map((p) => {
      const g = p.geometry.index ? shared(`flat${p.geometry.uuid}`, () => p.geometry.toNonIndexed()) : p.geometry;
      count += g.attributes.position.count;
      return g;
    });
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const N = new THREE.Matrix3();
    let at = 0;
    this.parts.forEach((part, i) => {
      const { position: ps, normal: ns } = flat[i].attributes;
      N.getNormalMatrix(part.matrix);
      const flip = part.matrix.determinant() < 0;
      C.set(part.color);
      const { r, g, b } = C;
      let tr = r;
      let tg = g;
      let tb = b;
      let lo = 0;
      let hi = 1;
      if (part.tip) {
        C.set(part.tip);
        tr = C.r;
        tg = C.g;
        tb = C.b;
        flat[i].computeBoundingBox();
        lo = flat[i].boundingBox.min.y;
        hi = flat[i].boundingBox.max.y;
      }
      for (let v = 0; v < ps.count; v++) {
        // Mirrored parts need their winding reversed to stay the right way out.
        const src = flip ? v - (v % 3) + (2 - (v % 3)) : v;
        const k = part.tip ? (ps.getY(src) - lo) / (hi - lo) : 0;
        V.fromBufferAttribute(ps, src).applyMatrix4(part.matrix);
        position[at * 3] = V.x;
        position[at * 3 + 1] = V.y;
        position[at * 3 + 2] = V.z;
        V.fromBufferAttribute(ns, src).applyMatrix3(N).normalize();
        normal[at * 3] = V.x;
        normal[at * 3 + 1] = V.y;
        normal[at * 3 + 2] = V.z;
        color[at * 3] = r + (tr - r) * k;
        color[at * 3 + 1] = g + (tg - g) * k;
        color[at * 3 + 2] = b + (tb - b) * k;
        at += 1;
      }
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    out.setAttribute('color', new THREE.BufferAttribute(color, 3));
    return out;
  }

  mesh(material = mats.toy(), { cast = true, receive = true } = {}) {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }
}

/** Shared vertex-coloured materials. */
const matCache = new Map();
const mat = (key, make) => {
  if (!matCache.has(key)) matCache.set(key, make());
  return matCache.get(key);
};
export const mats = {
  toy: () => mat('toy', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0 })),
  matte: () => mat('matte', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 })),
  gloss: () =>
    mat(
      'gloss',
      () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.18 }),
    ),
  metal: () => mat('metal', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.92 })),
  glow: () => mat('glow', () => new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2) })),
  glass: () =>
    mat(
      'glass',
      () =>
        new THREE.MeshPhysicalMaterial({
          color: 0xbfeaff,
          roughness: 0.06,
          metalness: 0,
          transparent: true,
          opacity: 0.26,
          clearcoat: 1,
          depthWrite: false,
        }),
    ),
};

/** Reset between mounts so nothing points at a dead WebGL context. */
export function disposeKit() {
  cache.forEach((g) => g.dispose?.());
  cache.clear();
  matCache.forEach((m) => m.dispose());
  matCache.clear();
}

/** Cheerful cartoon eyes that sit on the +z side of a face. */
export function eyes(
  kit,
  { x = 0.14, y = 0, z = 0.3, r = 0.1, look = 0, angry = false, white = '#ffffff', brow = '#20304a', pupil = '#12203a' },
) {
  for (const s of [-1, 1]) {
    kit.ball(r, white, { x: s * x, y, z, sz: 0.5, sy: 1.2 });
    kit.ball(r * 0.56, pupil, { x: s * x + look * r * 0.3, y: y - r * 0.05, z: z + r * 0.36, sz: 0.45, sy: 1.2 });
    kit.ball(r * 0.2, '#ffffff', { x: s * x + r * 0.2 + look * r * 0.3, y: y + r * 0.35, z: z + r * 0.62, seg: 8 });
    if (angry) kit.cap(r * 0.2, r * 1.5, brow, { x: s * x, y: y + r * 1.28, z: z + r * 0.35, rz: Math.PI / 2 + s * 0.45 });
  }
  return kit;
}

export function rng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { M as scratchMatrix };
