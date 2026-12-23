import * as THREE from 'three';
import { EDGES, NODES, REGIONS, edgeOpen, nodeById, unlocked } from '../engine/worldMap.js';
import { levelById } from '../engine/levels.js';
import { Kit, geo, mats, rng } from './kit.js';
import { Hero } from './hero.js';
import { makeFoe } from './foes.js';
import { KIND, Particles, makeWeather } from './particles.js';
import { gloomy, makeSky, environmentScene, makeLava, THEMES } from './themes.js';
import { makeHeartPiece, makeSurgery } from './props.js';
import { surfaceMaterial, textTexture } from './textures.js';

const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const TINT = ['#63c248', '#f0ddb0', '#ef6b72', '#a7bd7c', '#8d7fb4'].map((c) => new THREE.Color(c));
const SAND = new THREE.Color('#ffe2a4');

/** Height of the island at any point; the sea is at zero. */
export function heightAt(x, z) {
  let land = -10;
  for (const r of REGIONS) land = Math.max(land, r.r + 3 - Math.hypot((x - r.x) * 0.95, (z - r.z) * 1.15));
  const wobble = Math.sin(x * 0.31 + z * 0.17) * 1.1 + Math.sin(x * 0.13 - z * 0.37) * 1.4;
  const shore = land + wobble;
  let y = -2.4 + smooth(-3, 3.4, shore) * 3.2;
  y += smooth(3, 12, shore) * (Math.sin(x * 0.21) * Math.cos(z * 0.24) * 0.45 + 0.35);
  y += 1.3 * smooth(20, 6, Math.hypot(x - REGIONS[4].x - 3, z - REGIONS[4].z)); // the Keep stands on a plateau
  y += 0.9 * smooth(17, 5, Math.hypot(x - REGIONS[1].x, z - REGIONS[1].z));
  return y;
}

/** Nearest region wins; colour returns outwards from its middle. */
const heal = {
  uHeal: { value: [0, 0, 0, 0, 0] },
  uMid: { value: REGIONS.map((r) => new THREE.Vector2(r.x, r.z)) },
  uEdge: { value: 0.12 },
  uDull: { value: 0 },
};
function healing(material) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, heal);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMapPos;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n vec4 mapPos=vec4(transformed,1.);\n#ifdef USE_INSTANCING\n mapPos=instanceMatrix*mapPos;\n#endif\n vMapPos=(modelMatrix*mapPos).xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vMapPos; uniform float uHeal[5]; uniform vec2 uMid[5]; uniform float uEdge,uDull;',
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        { float d=1e4; float h=0.; for(int i=0;i<5;i++){ float w=float(i)*2.3; float q=distance(vMapPos.xz,uMid[i])+(sin(vMapPos.x*.55+w)+sin(vMapPos.z*.7-w)+sin((vMapPos.x-vMapPos.z)*1.3+w)*.4)*.8; if(q<d){ d=q; h=uHeal[i]; } }
          float edge=d+sin(vMapPos.x*1.7+vMapPos.z*1.1)*.5; float ok=smoothstep(h+1.2,h-1.2,edge)*(1.-uDull); float l=dot(gl_FragColor.rgb,vec3(.3,.59,.11));
          vec3 sick=mix(vec3(l)*vec3(.62,.68,.84),gl_FragColor.rgb,.2)*.82; gl_FragColor.rgb=mix(sick,gl_FragColor.rgb,ok); gl_FragColor.rgb+=vec3(1.,.8,.35)*smoothstep(.55,0.,abs(edge-h-.5))*step(.5,h)*step(h,23.)*uEdge; }`,
      );
  };
  return material;
}

const NODE_COLORS = { done: '#ffc62e', open: '#ff3f6c', locked: '#7a8496' };

export class MapView {
  constructor(stage, { hero, save, reduced = false, onThunder }) {
    this.stage = stage;
    this.reduced = reduced;
    this.time = 0;
    // Hard mode gets its own island: same place, no sunshine, no help.
    const hard = Boolean(save.hard);
    this.hard = hard;
    heal.uDull.value = hard ? 0.62 : 0;
    this.thunder = hard ? { next: 5, flash: 0, on: onThunder } : null;
    this.look = {
      exposure: hard ? 0.8 : 0.84,
      bloom: 0.26,
      threshold: 1.12,
      saturation: hard ? 0.95 : 1.12,
      tilt: 1,
      focus: 0.47,
      vignette: hard ? 0.44 : 0.24,
      gloom: hard ? 0.92 : 0,
    };
    const scene = new THREE.Scene();
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 400);
    scene.fog = new THREE.Fog(hard ? '#7d8790' : '#a9dcf7', hard ? 40 : 75, hard ? 150 : 230);
    this.sky = makeSky({
      top: hard ? '#3a434e' : '#2e8ae6',
      mid: hard ? '#626d78' : '#93d4ff',
      low: hard ? '#8b949c' : '#e9f6ff',
      sun: hard ? undefined : [-0.5, 0.5, -0.7],
      sunColor: '#fff3d0',
      clouds: hard ? 1 : 0.5,
      dark: hard ? 1 : 0,
    });
    scene.add(this.sky);
    const env = environmentScene(hard ? gloomy(THEMES.village) : THEMES.village);
    this.env = stage.environment(env);
    env.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    scene.environment = this.env;
    scene.environmentIntensity = 0.4;
    this.sun = new THREE.DirectionalLight(hard ? '#c3ccd6' : '#fff0cf', hard ? 1.5 : 3.3);
    this.sun.userData.sun = true;
    Object.assign(this.sun.shadow.camera, { left: -34, right: 34, top: 30, bottom: -30, near: 5, far: 110 });
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.06;
    this.sun.shadow.intensity = 0.8;
    this.hemi = new THREE.HemisphereLight(hard ? '#aeb9c4' : '#d5eeff', hard ? '#56604f' : '#7fae6a', hard ? 1.25 : 1.15);
    scene.add(this.sun, this.sun.target, this.hemi);
    if (hard) {
      // The rain hangs in front of the camera, wherever it goes.
      this.rain = makeWeather('rain');
      this.rain.points.position.z = -20;
      this.camera.add(this.rain.points);
      scene.add(this.camera);
    }
    this.toy = healing(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
    this.glow = healing(new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.5, 1.5, 1.5) }));
    this.updates = [];
    this.buildLand();
    this.buildSea();
    this.buildRegions();
    this.buildPaths();
    this.buildNodes();
    this.buildSkyLife();
    this.buildHeart();
    this.particles = new Particles(500);
    scene.add(this.particles.points);
    this.hero = new Hero(hero);
    scene.add(this.hero.group);
    this.at = 'start';
    this.walk = null;
    this.heading = 0.5;
    this.pos = new THREE.Vector3();
    this.focus = new THREE.Vector3();
    this.mode = 'title';
    this.zoom = 1;
    this.cinema = null;
    this.ray = new THREE.Raycaster();
    this.point = new THREE.Vector3();
    this.setSave(save);
    this.place(save.at || 'start');
  }

  ground(x, z) {
    return Math.max(0.1, heightAt(x, z));
  }

  buildLand() {
    const g = new THREE.PlaneGeometry(170, 96, 230, 130);
    g.rotateX(-Math.PI / 2);
    g.translate(5, 0, 2);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const y = heightAt(x, z);
      p.setY(i, y);
      let total = 0;
      c.setRGB(0, 0, 0);
      REGIONS.forEach((r, k) => {
        const w = Math.exp(-(Math.hypot(x - r.x, z - r.z) ** 2) / 95);
        total += w;
        c.r += TINT[k].r * w;
        c.g += TINT[k].g * w;
        c.b += TINT[k].b * w;
      });
      if (total > 0) c.multiplyScalar(1 / total);
      c.lerp(SAND, 1 - smooth(0.35, 0.95, y));
      const n = 0.94 + Math.sin(x * 1.9 + z * 0.8) * 0.03 + Math.sin(x * 0.6 - z * 1.4) * 0.05;
      col[i * 3] = c.r * n;
      col[i * 3 + 1] = c.g * n;
      col[i * 3 + 2] = c.b * n;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const u = g.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, p.getX(i) / 7, p.getZ(i) / 7);
    const m = new THREE.Mesh(g, healing(surfaceMaterial('fur', { vertexColors: true, roughness: 0.95, bumpScale: 1.2 })));
    m.receiveShadow = true;
    m.castShadow = true;
    this.scene.add(m);
  }

  buildSea() {
    const uniforms = {
      uTime: { value: 0 },
      uFog: { value: new THREE.Color(this.hard ? '#7d8790' : '#a9dcf7') },
      uCam: { value: new THREE.Vector3() },
      uGrim: { value: this.hard ? 1 : 0 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      vertexShader:
        'varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `varying vec3 vP; uniform float uTime,uGrim; uniform vec3 uFog,uCam; float h(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); } float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ vec2 p=vP.xz; float a=n(p*.5+uTime*.22)+n(p*.9-uTime*.27+9.)*.7; float b=n(p*2.2+uTime*.5)*.5; vec3 c=mix(vec3(.02,.33,.62),vec3(.05,.62,.78),smoothstep(.4,1.4,a+b*.4)); float line=smoothstep(.05,.0,abs(fract(a*1.6)-.5)-.02); c+=line*.13; float gl=pow(smoothstep(.72,1.,n(p*3.1+uTime*.9)*.6+n(p*5.3-uTime)*.5),3.); c+=vec3(1.,.95,.8)*gl*1.1*(1.-uGrim); c=mix(c,vec3(dot(c,vec3(.3,.59,.11)))*vec3(.62,.72,.8)*.62,uGrim);
        float d=distance(uCam,vP); c=mix(c,uFog,smoothstep(80.,230.,d)); gl_FragColor=vec4(c,.86);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(520, 420), material);
    sea.rotation.x = -Math.PI / 2;
    this.scene.add(sea);
    const bed = new THREE.Mesh(
      new THREE.PlaneGeometry(520, 420),
      new THREE.MeshBasicMaterial({ color: this.hard ? '#2c3a44' : '#0b6f9c' }),
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -2.5;
    this.scene.add(bed);
    this.updates.push((t) => {
      uniforms.uTime.value = t;
      uniforms.uCam.value.copy(this.camera.position);
    });
  }

  free(x, z, pad = 2.4) {
    // Keep scenery off the paths, the markers and the title camera's view.
    if (x < -41 && z > 17.6) return false;
    if (Math.hypot(x + 44, z - 4) < 4.6) return false;
    for (const n of NODES) if (Math.hypot(n.x - x, n.z - z) < pad + 0.8) return false;
    for (const [a, b] of EDGES) {
      const p = nodeById(a);
      const q = nodeById(b);
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const k = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(p.x + dx * k - x, p.z + dz * k - z) < pad) return false;
    }
    return true;
  }

  scatter(region, count, seed, fn, { pad = 2.2, inner = 0, outer = 1 } = {}) {
    const r = rng(seed);
    const c = REGIONS[region];
    let made = 0;
    for (let i = 0; i < count * 9 && made < count; i++) {
      const a = r() * 6.283;
      const d = (inner + (outer - inner) * Math.sqrt(r())) * c.r;
      const x = c.x + Math.cos(a) * d;
      const z = c.z + Math.sin(a) * d * 0.82;
      const y = heightAt(x, z);
      if (y < 0.75 || !this.free(x, z, pad)) continue;
      fn(x, y, z, r);
      made += 1;
    }
  }

  buildRegions() {
    const add = (k, cast = true) => {
      if (k.parts.length) this.scene.add(k.mesh(this.toy, { cast }));
    };
    const pick = (r, a) => a[Math.floor(r() * a.length)];
    const tree = (k, x, y, z, s, r, greens) => {
      k.cyl(0.09 * s, 0.13 * s, 0.7 * s, '#7a5230', { x, y: y + 0.3 * s, z, seg: 6 });
      k.ball(0.62 * s, pick(r, greens), { x, y: y + 1.05 * s, z, seg: 10 })
        .ball(0.42 * s, pick(r, greens), { x: x + 0.34 * s, y: y + 0.85 * s, z: z + 0.2 * s, seg: 9 })
        .ball(0.4 * s, pick(r, greens), { x: x - 0.33 * s, y: y + 0.95 * s, z: z + 0.1 * s, seg: 9 });
    };
    const pine = (k, x, y, z, s, c, tip) => {
      k.cyl(0.08 * s, 0.1 * s, 0.4 * s, '#6d4a2d', { x, y: y + 0.18 * s, z, seg: 6 });
      for (let i = 0; i < 3; i++) k.cone((0.62 - i * 0.15) * s, 0.8 * s, c, { x, y: y + (0.7 + i * 0.42) * s, z, seg: 9, tip });
    };
    const house = (k, lit, x, y, z, s, r) => {
      const wall = pick(r, ['#fff3dd', '#ffe0c4', '#e8f3f6', '#ffd9d0']);
      const roof = pick(r, ['#e0533a', '#d9803a', '#3f7fc0', '#c4405a']);
      const a = (r() - 0.5) * 0.6;
      const o = (dx, dy, dz) => ({
        x: x + (Math.cos(a) * dx + Math.sin(a) * dz) * s,
        y: y + dy * s,
        z: z + (-Math.sin(a) * dx + Math.cos(a) * dz) * s,
        ry: a,
      });
      k.add(geo.box(1.7, 1.1, 1.3, 0.05), wall, { ...o(0, 0.55, 0), s });
      k.add(geo.cyl(0, 1.35, 0.95, 4), roof, { ...o(0, 1.55, 0), ry: a + Math.PI / 4, s });
      k.add(geo.box(0.2, 0.6, 0.2, 0.03), '#a4604a', { ...o(0.45, 1.7, 0), s }).add(geo.box(0.34, 0.62, 0.06, 0.02), '#2f6fa8', {
        ...o(-0.4, 0.33, 0.66),
        s,
      });
      lit.add(geo.box(0.36, 0.36, 0.05, 0.02), '#ffd88a', { ...o(0.35, 0.62, 0.66), s });
    };
    const lit = new Kit();

    // Surgery Street
    let k = new Kit();
    this.scatter(0, 60, 11, (x, y, z, r) => tree(k, x, y, z, 0.9 + r() * 0.7, r, ['#4faf3a', '#6cc94c', '#3c9a3a']), {
      pad: 1.7,
      inner: 0.35,
    });
    this.scatter(0, 13, 12, (x, y, z, r) => house(k, lit, x, y, z, 1.15 + r() * 0.3, r), { pad: 2.9, outer: 0.82 });
    this.scatter(
      0,
      70,
      13,
      (x, y, z, r) => k.ball(0.12, pick(r, ['#ff6f9f', '#ffd34d', '#ffffff']), { x, y: y + 0.12, z, seg: 6 }),
      { pad: 1.2 },
    );
    add(k);
    const surgery = makeSurgery();
    surgery.scale.setScalar(0.52);
    surgery.position.set(-44, this.ground(-44, 5.4), 4.6);
    surgery.traverse((o) => {
      if (o.isMesh && o.material.isMeshStandardMaterial) o.material = this.toy;
    });
    this.scene.add(surgery);

    // Paperwork Peaks
    k = new Kit();
    const papers = ['#ffffff', '#f6e8c8', '#ffe2ad', '#f0a988', '#9cc7dd', '#ffffff'];
    const peak = (x, z, w, h, r) => {
      const y = heightAt(x, z) - 0.3;
      for (let i = 0; i < h; i++) {
        const q = w * (1 - (i / h) * 0.82);
        k.box(q * (0.92 + r() * 0.14), 0.36, q * 0.8 * (0.92 + r() * 0.14), pick(r, papers), {
          x: x + (r() - 0.5) * 0.25,
          y: y + 0.18 + i * 0.35,
          z: z + (r() - 0.5) * 0.25,
          ry: (r() - 0.5) * 0.5,
          r: 0.04,
        });
      }
    };
    const pr = rng(21);
    [
      [-24, -16, 6, 22],
      [-15, -19, 7.5, 29],
      [-6, -17, 5.5, 20],
      [-29, -10, 4.4, 14],
      [-10, -12.6, 3, 9],
      [-22, -2.8 - 9.4, 3, 9],
      [-2, -12, 3.6, 11],
    ].forEach(([x, z, w, h]) => peak(x, z, w, h, pr));
    this.scatter(
      1,
      16,
      23,
      (x, y, z, r) => {
        for (let i = 0; i < 2 + r() * 5; i++)
          k.box(1, 0.16, 0.75, pick(r, papers), { x, y: y + 0.08 + i * 0.16, z, ry: r() * 1.2, r: 0.02 });
      },
      { pad: 1.8 },
    );
    k.cyl(0.32, 0.32, 5, '#ffc62e', { x: -12.5, y: heightAt(-12.5, -2) + 2.4, z: -1.6, rz: 0.22, seg: 6 })
      .cone(0.32, 0.8, '#f3d3a4', { x: -13.15, y: heightAt(-12.5, -2) + 5.25, z: -1.6, rz: 0.22, seg: 6 })
      .cone(0.12, 0.3, '#2b2b2b', { x: -13.22, y: heightAt(-12.5, -2) + 5.55, z: -1.6, rz: 0.22, seg: 6 })
      .cyl(0.33, 0.33, 0.5, '#ff6f8f', { x: -11.95, y: heightAt(-12.5, -2) + 0.1, z: -1.6, rz: 0.22 });
    add(k);

    // The Bloodstream, with a beating heart in its lake
    k = new Kit();
    const lake = new THREE.Mesh(
      new THREE.CircleGeometry(5.6, 44),
      new THREE.MeshPhysicalMaterial({ color: '#e01c3a', roughness: 0.12, clearcoat: 1 }),
    );
    healing(lake.material);
    lake.rotation.x = -Math.PI / 2;
    lake.scale.y = 0.62;
    lake.position.set(9, 1.52, 6.4);
    this.scene.add(lake);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * 6.283;
      k.ball(0.55 + (i % 3) * 0.12, i % 2 ? '#ff8f8f' : '#ffb7a8', {
        x: 9 + Math.cos(a) * 5.8,
        y: 1.38,
        z: 6.4 + Math.sin(a) * 3.6,
        sy: 0.7,
        seg: 12,
      });
    }
    const tube = (pts, rad, c) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      k.add(new THREE.TubeGeometry(curve, 26, rad, 9), c);
    };
    tube(
      [
        [-5, 0.4, 20],
        [-2.5, 2.6, 18.6],
        [0, 1, 18],
        [3, 2.8, 19],
        [6, 0.7, 19.6],
      ],
      0.42,
      '#d42a45',
    );
    tube(
      [
        [13, 0.6, 22],
        [15, 3, 20.8],
        [17.4, 0.6, 21],
      ],
      0.4,
      '#3f6fd8',
    );
    tube(
      [
        [6.6, 2.6, 6],
        [3.4, 5.4, 4.4],
        [0.4, 3, 1.6],
        [-0.6, 0.8, -0.6],
      ],
      0.5,
      '#d42a45',
    );
    tube(
      [
        [11.4, 2.6, 6],
        [14.2, 5, 5],
        [16.4, 0.8, 7.2],
      ],
      0.45,
      '#3f6fd8',
    );
    this.scatter(
      2,
      18,
      31,
      (x, y, z, r) => {
        const h = 0.8 + r() * 1.2;
        k.cap(0.13, h, '#ff9a8f', { x, y: y + h / 2, z, rz: (r() - 0.5) * 0.4 }).ball(
          0.27,
          pick(r, ['#ffe0b8', '#ffd0d8', '#fff']),
          { x, y: y + h + 0.2, z, seg: 10 },
        );
      },
      { pad: 1.7 },
    );
    this.scatter(
      2,
      5,
      33,
      (x, y, z, r) => {
        const c = pick(r, ['#ff6f91', '#ffb52e', '#7aa8ff', '#6fe0a8']);
        k.cyl(0.55, 0.55, 1.3, c, { x, y: y + 0.7, z })
          .cyl(0.36, 0.36, 0.3, '#dfe7ee', { x, y: y + 1.5, z })
          .cyl(0.44, 0.44, 0.24, c, { x, y: y + 1.74, z })
          .box(0.7, 0.5, 0.06, '#ffffff', { x, y: y + 0.75, z: z + 0.55 });
      },
      { pad: 2.6 },
    );
    add(k);
    const heart = new THREE.Mesh(
      geo.heart(),
      healing(
        new THREE.MeshPhysicalMaterial({
          color: '#ff2f55',
          roughness: 0.2,
          clearcoat: 1,
          emissive: '#b00828',
          emissiveIntensity: 0.35,
        }),
      ),
    );
    heart.position.set(9, 3.9, 6.2);
    heart.castShadow = true;
    this.scene.add(heart);
    this.updates.push((t) => {
      const b = Math.pow(Math.abs(Math.sin(t * 2.6)), 8) * 0.14;
      heart.scale.setScalar(2 * (1 + b));
      heart.rotation.y = Math.sin(t * 0.5) * 0.4;
    });

    // Community Rooftops
    k = new Kit();
    this.scatter(3, 17, 41, (x, y, z, r) => house(k, lit, x, y, z, 1.15 + r() * 0.35, r), { pad: 2.6 });
    this.scatter(
      3,
      15,
      42,
      (x, y, z, r) => {
        const h = 2.6 + r() * 4;
        const c = pick(r, ['#5a6fb8', '#7a5ab0', '#4a86b8', '#b8657a']);
        k.box(1.7, h, 1.6, c, { x, y: y + h / 2, z, r: 0.08 }).box(1.9, 0.2, 1.8, '#f2f5fb', { x, y: y + h, z, r: 0.04 });
        for (let j = 0; j < h * 1.6 - 1; j++)
          for (let i = 0; i < 3; i++)
            if (r() > 0.25) lit.box(0.28, 0.3, 0.05, '#ffe09a', { x: x - 0.5 + i * 0.5, y: y + 0.5 + j * 0.6, z: z + 0.82 });
      },
      { pad: 2.7, inner: 0.45 },
    );
    this.scatter(3, 24, 43, (x, y, z, r) => tree(k, x, y, z, 0.8 + r() * 0.4, r, ['#5fae58', '#79c06a', '#4c9a5c']), {
      pad: 1.7,
    });
    const hx = 31;
    const hz = -15;
    const hy = heightAt(hx, hz);
    k.box(7, 4.4, 3, '#f4f8fc', { x: hx, y: hy + 2.2, z: hz, r: 0.14 })
      .box(4, 1.8, 2.6, '#e3ebf4', { x: hx, y: hy + 5.2, z: hz, r: 0.12 })
      .box(7.4, 0.3, 3.4, '#2f7fe8', { x: hx, y: hy + 4.45, z: hz, r: 0.08 });
    for (let i = 0; i < 18; i++)
      lit.box(0.7, 0.6, 0.06, '#a8e0ff', { x: hx - 2.8 + (i % 6) * 1.12, y: hy + 0.9 + Math.floor(i / 6) * 1.2, z: hz + 1.52 });
    lit
      .box(0.4, 1.3, 0.1, '#ff3f58', { x: hx, y: hy + 5.3, z: hz + 1.35 })
      .box(1.3, 0.4, 0.1, '#ff3f58', { x: hx, y: hy + 5.3, z: hz + 1.35 });
    add(k);

    // Backlog Keep
    k = new Kit();
    const kx = 61;
    const kz = 4;
    const ky = heightAt(kx, kz) - 0.2;
    const wall = ['#5b4a7c', '#4a3c66', '#6a588e'];
    for (const [tx, tz, h] of [
      [-4.2, 1.4, 8],
      [4.2, 1.4, 8],
      [-3.4, -3, 10],
      [3.4, -3, 10],
      [0, -1.6, 14],
    ]) {
      for (let y = 0; y < h; y += 1)
        k.box(tx ? 2.3 : 3.6, 0.94, tx ? 2.3 : 3.2, wall[(y + Math.abs(Math.round(tx))) % 3], {
          x: kx + tx,
          y: ky + y + 0.5,
          z: kz + tz,
          r: 0.08,
        }).box(0.7, 0.13, 0.12, '#b7a7dc', { x: kx + tx, y: ky + y + 0.62, z: kz + tz + (tx ? 1.18 : 1.63) });
      k.cone(tx ? 1.9 : 2.8, tx ? 2.6 : 4, '#a02a4a', {
        x: kx + tx,
        y: ky + h + (tx ? 1.3 : 2),
        z: kz + tz,
        seg: 8,
        tip: '#d8486a',
      });
      lit.box(0.5, 0.9, 0.06, '#ff8a2a', { x: kx + tx, y: ky + h - 1.4, z: kz + tz + (tx ? 1.18 : 1.63) });
    }
    k.box(8.4, 4.6, 1.4, '#54466f', { x: kx, y: ky + 2.3, z: kz + 1.4, r: 0.1 }).box(2.6, 3.2, 0.4, '#1c1030', {
      x: kx,
      y: ky + 1.6,
      z: kz + 2.1,
      r: 0.3,
    });
    for (let i = 0; i < 7; i++) {
      k.box(0.8, 0.8, 1.5, '#6a588e', { x: kx - 3.7 + i * 1.23, y: ky + 4.9, z: kz + 1.4, r: 0.06 });
      if (i < 5) k.cone(0.14, 0.6, '#efe4ff', { x: kx - 1 + i * 0.5, y: ky + 2.9, z: kz + 2.35, rx: Math.PI, seg: 4 });
    }
    this.scatter(4, 40, 51, (x, y, z, r) => pine(k, x, y, z, 1 + r() * 0.8, '#3f4f7c', '#e9f0ff'), { pad: 1.9, inner: 0.3 });
    this.scatter(
      4,
      12,
      52,
      (x, y, z, r) =>
        k.cone(0.5 + r() * 0.4, 1.6 + r() * 1.6, '#52406f', { x, y: y + 0.7, z, seg: 5, rz: (r() - 0.5) * 0.3, tip: '#8a74b4' }),
      { pad: 2 },
    );
    add(k);
    const moat = new THREE.Mesh(new THREE.RingGeometry(6.6, 8, 50), makeLava());
    moat.rotation.x = -Math.PI / 2;
    moat.scale.y = 0.72;
    moat.position.set(kx, ky + 0.42, kz - 0.4);
    this.scene.add(moat);
    this.updates.push((t) => {
      moat.material.uniforms.uTime.value = t;
    });
    this.scene.add(lit.mesh(this.glow, { cast: false, receive: false }));
  }

  buildPaths() {
    this.curves = new Map();
    const spots = [];
    EDGES.forEach((e, n) => {
      const a = nodeById(e[0]);
      const b = nodeById(e[1]);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const bend = (n % 2 ? 1 : -1) * 0.1;
      const pts = [0, 0.33, 0.67, 1].map((k) => {
        const s = Math.sin(k * Math.PI) * bend;
        const x = a.x + dx * k - dz * s;
        const z = a.z + dz * k + dx * s;
        return new THREE.Vector3(x, this.ground(x, z), z);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      this.curves.set(e.join('>'), curve);
      const len = curve.getLength();
      const count = Math.round(len / 1.05);
      for (let i = 1; i < count; i++) {
        const p = curve.getPointAt(i / count);
        spots.push({ e, x: p.x, z: p.z, y: this.ground(p.x, p.z) });
      }
    });
    this.stones = spots;
    this.stoneMesh = new THREE.InstancedMesh(
      geo.cyl(0.36, 0.42, 0.22, 14),
      new THREE.MeshStandardMaterial({ roughness: 0.7 }),
      spots.length,
    );
    const o = new THREE.Object3D();
    spots.forEach((s, i) => {
      o.position.set(s.x, s.y + 0.06, s.z);
      o.scale.set(1 + (i % 3) * 0.08, 1, 0.9);
      o.rotation.y = i;
      o.updateMatrix();
      this.stoneMesh.setMatrixAt(i, o.matrix);
      this.stoneMesh.setColorAt(i, new THREE.Color('#fff'));
    });
    this.stoneMesh.receiveShadow = this.stoneMesh.castShadow = true;
    this.scene.add(this.stoneMesh);
  }

  buildNodes() {
    this.nodes = new Map();
    NODES.forEach((n) => {
      const group = new THREE.Group();
      const y = this.ground(n.x, n.z);
      group.position.set(n.x, y, n.z);
      this.scene.add(group);
      const boss = n.kind === 'boss';
      const s = boss ? 1.35 : 1;
      const base = new Kit();
      base
        .cyl(1.12 * s, 1.3 * s, 0.34, '#ffffff', { y: 0.15, seg: 34 })
        .ring(1.08 * s, 0.09, '#dfe7ee', { y: 0.33, rx: Math.PI / 2, seg: 34 });
      group.add(base.mesh(mats.gloss()));
      const top = new THREE.Mesh(
        geo.cyl(0.92 * s, 0.92 * s, 0.14, 34),
        new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0.25, clearcoat: 0.8 }),
      );
      top.position.y = 0.36;
      top.userData.id = n.id;
      group.add(top);
      const v = { group, top, node: n, y };
      if (n.kind === 'level' || boss) {
        const label = new THREE.Mesh(
          new THREE.PlaneGeometry(1.35 * s, 0.68 * s),
          new THREE.MeshBasicMaterial({
            map: textTexture(n.id, { w: 256, h: 128, size: 104, stroke: '#17324f' }),
            transparent: true,
            depthWrite: false,
          }),
        );
        label.rotation.x = -Math.PI / 2 + 0.35;
        label.position.set(0, 0.56, 0.1);
        group.add(label);
      }
      if (n.kind === 'cafe') {
        const cup = new Kit();
        cup
          .add(
            geo.lathe(
              [
                [0, 0],
                [0.62, 0.03],
                [0.78, 0.3],
                [0.86, 1.3],
                [0.76, 1.3],
                [0.7, 1.05],
                [0, 1.05],
              ],
              30,
            ),
            '#ffffff',
          )
          .cyl(0.72, 0.72, 0.04, '#6b3a17', { y: 1.08, seg: 28 })
          .ring(0.36, 0.11, '#ffffff', { x: 0.95, y: 0.72 })
          .add(geo.heart(), '#19b8a6', { y: 0.66, z: 0.8, s: 0.26 })
          .cyl(1.25, 1.0, 0.12, '#19b8a6', { y: 0 });
        const m = cup.mesh(mats.gloss());
        m.position.set(0, 0.42, -2);
        group.add(m);
        v.steam = m;
      }
      if (boss) {
        const kind = levelById(n.id).boss;
        const f = makeFoe({ type: 'boss', kind });
        f.group.scale.setScalar(kind === 'backlog' ? 0.72 : 0.68);
        f.group.position.set(0.1, kind === 'superbug' ? 0.7 : 0.4, -2.5);
        f.group.traverse((o) => {
          if (o.isLight) o.visible = false;
        });
        group.add(f.group);
        v.boss = f;
        v.state = {
          type: 'boss',
          kind,
          t: 1,
          onGround: true,
          face: -1,
          x: 0,
          vx: 0,
          hp: 3,
          maxHp: 4,
          st: 'idle',
          inv: 0,
          guard: false,
        };
        const cage = new Kit();
        cage.box(3.4, 0.26, 2.3, '#cdd8e4', { x: 0.1, y: 0.13, z: -2.5, r: 0.08 });
        group.add(cage.mesh(this.toy));
        const cup = new Kit();
        cup.add(
          geo.lathe(
            [
              [0, 0],
              [0.62, 0],
              [0.62, 0.22],
              [0.2, 0.36],
              [0.16, 0.8],
              [0.62, 1.15],
              [0.86, 1.9],
              [0.74, 1.9],
              [0.5, 1.3],
              [0, 1.1],
            ],
            26,
          ),
          '#ffc62e',
        );
        for (const q of [-1, 1]) cup.ring(0.34, 0.08, '#ffc62e', { x: q * 0.86, y: 1.5 });
        cup.add(geo.heart(), '#ff3b62', { y: 1.5, z: 0.72, s: 0.26 });
        v.cup = cup.mesh(mats.gloss());
        v.cup.position.set(0.1, 0.24, -2.5);
        v.cup.scale.setScalar(1.15);
        group.add(v.cup);
      }
      const flag = new Kit();
      flag
        .cyl(0.05, 0.05, 1.7, '#ffffff', { y: 1.1, seg: 8 })
        .box(0.85, 0.54, 0.05, '#1fd07a', { x: 0.45, y: 1.68 })
        .box(0.09, 0.3, 0.07, '#ffffff', { x: 0.45, y: 1.68 })
        .box(0.3, 0.09, 0.07, '#ffffff', { x: 0.45, y: 1.68 });
      v.flag = flag.mesh(mats.toy());
      v.flag.position.set(-0.85 * s, 0.1, -0.7 * s);
      group.add(v.flag);
      this.nodes.set(n.id, v);
    });
  }

  buildSkyLife() {
    const puff = (seed, c) => {
      const k = new Kit();
      const r = rng(seed);
      for (let i = 0; i < 7; i++)
        k.ball(1.1 + r() * 1, c, { x: (i - 3) * 1.15, y: r() * 0.6, z: (r() - 0.5) * 1.6, sy: 0.72, seg: 14 });
      return k;
    };
    this.clouds = Array.from({ length: 9 }, (_, i) => {
      const m = puff(i + 3, this.hard ? '#8d959d' : '#ffffff').mesh(mats.matte(), { receive: false });
      m.position.set(-80 + i * 19, 13 + (i % 3) * 2, -20 - ((i * 7) % 16));
      m.scale.setScalar(0.7 + (i % 3) * 0.2);
      this.scene.add(m);
      return m;
    });
    // Gloom hangs over anywhere the Backlog still holds.
    this.gloom = REGIONS.map((r, w) => {
      const g = new THREE.Group();
      const dark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, transparent: true, opacity: 0.94 });
      for (let i = 0; i < 7; i++) {
        const m = puff(i + w * 9, i % 2 ? '#5b6480' : '#464e68').mesh(dark, { receive: false });
        const a = (i / 7) * 6.283;
        m.position.set(r.x + Math.cos(a) * 11, 9.4 + (i % 3), r.z - 3 + Math.sin(a) * 7);
        m.scale.setScalar(0.95);
        m.userData = { a, x: m.position.x };
        g.add(m);
      }
      g.userData.dark = dark;
      this.scene.add(g);
      return g;
    });
    const heli = new Kit();
    heli
      .ball(0.8, '#ffd21f', { sx: 1.5, seg: 20 })
      .ball(0.55, '#26425f', { x: 0.75, y: 0.12, sx: 1.1 })
      .cap(0.14, 1.8, '#ffd21f', { x: -1.7, y: 0.2, rz: Math.PI / 2 })
      .box(0.1, 0.7, 0.3, '#e2323c', { x: -2.6, y: 0.5 })
      .box(0.5, 0.16, 0.05, '#e2323c', { z: 0.8 })
      .box(0.16, 0.5, 0.05, '#e2323c', { z: 0.8 });
    for (const s of [-1, 1]) heli.cap(0.05, 1.5, '#dfe7ee', { y: -0.85, z: s * 0.5, rz: Math.PI / 2 });
    const h = heli.mesh(mats.gloss());
    const rotor = new Kit()
      .box(4.4, 0.05, 0.22, '#2b3650', { y: 0.86 })
      .box(0.22, 0.05, 4.4, '#2b3650', { y: 0.86 })
      .mesh(mats.toy());
    h.add(rotor);
    this.scene.add(h);
    const boats = [0, 1, 2].map((i) => {
      const k = new Kit();
      k.box(1.7, 0.4, 0.8, ['#e2474f', '#2f7fe8', '#ffb52e'][i], { y: 0.12, r: 0.16 })
        .cyl(0.05, 0.05, 2, '#8d5a2c', { y: 1.1, seg: 6 })
        .add(geo.cyl(0, 0.9, 1.6, 3), '#ffffff', { x: 0.1, y: 1.3, sx: 0.7, sz: 0.08 });
      const m = k.mesh(mats.toy());
      this.scene.add(m);
      return m;
    });
    this.updates.push((t, dt) => {
      this.clouds.forEach((c, i) => {
        c.position.x += dt * (0.5 + (i % 3) * 0.2);
        if (c.position.x > 95) c.position.x = -85;
      });
      this.gloom.forEach((g) =>
        g.children.forEach((m, i) => {
          m.position.x = m.userData.x + Math.sin(t * 0.4 + i) * 0.8;
        }),
      );
      const a = t * 0.16;
      h.position.set(12 + Math.cos(a) * 44, 11 + Math.sin(t) * 0.4, -2 + Math.sin(a) * 19);
      h.rotation.set(0, -a - Math.PI / 2, 0);
      h.rotateZ(-0.12);
      rotor.rotation.y = t * 26;
      boats.forEach((b, i) => {
        const q = t * 0.05 + i * 2.1;
        b.position.set(5 + Math.cos(q) * 78, 0.05 + Math.sin(t * 1.7 + i) * 0.08, 6 + Math.sin(q) * 38);
        b.rotation.set(Math.sin(t + i) * 0.06, -q - Math.PI / 2, Math.sin(t * 1.4 + i) * 0.06);
      });
    });
  }

  buildHeart() {
    // The Heart of Primary Care, whole above the island until the Backlog breaks it.
    this.heart = new THREE.Group();
    const m = new THREE.Mesh(
      geo.heart(),
      new THREE.MeshPhysicalMaterial({
        color: '#ff3158',
        roughness: 0.16,
        clearcoat: 1,
        emissive: '#ff1040',
        emissiveIntensity: 0.5,
      }),
    );
    m.scale.setScalar(6);
    m.castShadow = true;
    this.heart.add(m);
    const cross = new Kit()
      .box(0.9, 2.9, 0.5, '#ffffff', { r: 0.12 })
      .box(2.9, 0.9, 0.5, '#ffffff', { r: 0.12 })
      .mesh(mats.gloss());
    cross.position.z = 2.9;
    this.heart.add(cross);
    this.heart.position.set(5, 15, -2);
    this.scene.add(this.heart);
    this.shards = [];
  }

  /** The Backlog strikes: the Heart bursts and a piece flies to each boss. */
  shatter() {
    if (this.broken) return;
    this.broken = true;
    const at = this.heart.position;
    for (let i = 0; i < 5; i++)
      this.particles.burst(40, {
        x: at.x,
        y: at.y,
        z: at.z,
        color: ['#ff3f6f', '#ffffff', '#ffd34d'],
        speed: 15,
        size: 1.6,
        life: 1.7,
        kind: KIND.spark,
        boost: 2,
        spread: 3,
      });
    this.shards = NODES.filter((n) => n.kind === 'boss').map((n, i) => {
      const v = makeHeartPiece({});
      v.group.scale.setScalar(2.2);
      this.scene.add(v.group);
      return { v, n, t: -i * 0.16 };
    });
    this.stage.flash = this.reduced ? 0 : 0.8;
  }

  updateHeart(t, dt) {
    const whole = !this.broken && (this.mode !== 'map' || this.whole);
    this.beat = damp(this.beat ?? 1, whole ? 1 : 0, 6, dt);
    this.heart.visible = this.beat > 0.02 && this.mode !== 'title';
    this.heart.scale.setScalar(this.beat * (1 + Math.pow(Math.abs(Math.sin(t * 2.2)), 8) * 0.1));
    this.heart.rotation.y = Math.sin(t * 0.6) * 0.5;
    this.shards = this.shards.filter((s) => {
      s.t += dt * 0.62;
      const k = smooth(0, 1, s.t);
      s.v.group.position.set(5 + (s.n.x - 5) * k, 15 + (1.6 - 15) * k + Math.sin(k * Math.PI) * 6, -2 + (s.n.z - 0.5) * k);
      s.v.group.rotation.y = t * 5;
      if (Math.random() < dt * 30)
        this.particles.burst(1, {
          x: s.v.group.position.x,
          y: s.v.group.position.y,
          z: s.v.group.position.z,
          color: ['#ff7aa0', '#ffd34d'],
          speed: 1,
          size: 1.1,
          life: 0.8,
          kind: KIND.spark,
          boost: 1.6,
        });
      if (s.t < 1) return true;
      this.particles.burst(24, { x: s.n.x, y: 2, z: s.n.z, color: ['#5b6480', '#ff3f6f'], speed: 5, size: 1.2, life: 0.8 });
      this.scene.remove(s.v.group);
      return false;
    });
  }

  /** Sparkle along the paths that have just opened from a node. */
  reveal(id) {
    this.opening = { spots: this.stones.filter((s) => s.e[0] === id), n: 0, t: 0 };
  }

  // ----- Progress -----
  healFor(save, w) {
    const n = [1, 2, 3].filter((i) => save.done[`${w + 1}-${i}`]).length;
    const r = n === 3 ? 26 : w === 0 ? [10, 13, 16][n] : n ? 4 + n * 5 : 0;
    return save.hard ? Math.min(r, 14) * 0.75 : r;
  }

  setSave(save, { animate = false } = {}) {
    this.save = save;
    this.whole = [1, 2, 3, 4, 5].every((w) => save.done[`${w}-3`]);
    if (this.whole) this.broken = false;
    this.healTo = REGIONS.map((_, w) => this.healFor(save, w));
    if (!animate) heal.uHeal.value = [...this.healTo];
    NODES.forEach((n) => {
      const v = this.nodes.get(n.id);
      const done = Boolean(save.done[n.id]);
      const open = unlocked(n.id, save.done);
      v.open = open;
      v.top.material.color.set(
        n.kind === 'start'
          ? '#ffffff'
          : n.kind === 'cafe'
            ? open
              ? '#19b8a6'
              : NODE_COLORS.locked
            : done
              ? NODE_COLORS.done
              : open
                ? NODE_COLORS.open
                : NODE_COLORS.locked,
      );
      v.flag.visible = done;
      if (v.boss) {
        v.boss.group.visible = !done;
        v.cup.visible = done;
      }
    });
    const c = new THREE.Color();
    this.stones.forEach((s, i) => {
      c.set(edgeOpen(s.e, save.done) ? '#fff0c8' : '#667086');
      this.stoneMesh.setColorAt(i, c);
    });
    this.stoneMesh.instanceColor.needsUpdate = true;
    this.gloomTo = REGIONS.map((_, w) =>
      NODES.some((n) => n.world === w && n.kind !== 'cafe' && n.kind !== 'start' && unlocked(n.id, save.done)) ? 0 : 1,
    );
    if (!animate)
      this.gloom.forEach((g, w) => {
        g.userData.k = this.gloomTo[w];
      });
  }

  setHero(spec) {
    this.scene.remove(this.hero.group);
    this.hero.dispose();
    this.hero = new Hero(spec);
    this.scene.add(this.hero.group);
  }
  place(id) {
    this.at = id;
    const n = nodeById(id);
    this.pos.set(n.x, this.nodes.get(id).y + 0.42, n.z);
    this.focus.copy(this.pos);
    this.walk = null;
  }

  /** Walk a list of node ids; resolves on arrival. */
  go(path, { onArrive, speed = 11 } = {}) {
    const legs = [];
    for (let i = 0; i < path.length - 1; i++) {
      const f = `${path[i]}>${path[i + 1]}`;
      const b = `${path[i + 1]}>${path[i]}`;
      const c = this.curves.get(f) || this.curves.get(b);
      legs.push({ curve: c, back: !this.curves.has(f), len: c.getLength(), to: path[i + 1] });
    }
    if (!legs.length) {
      onArrive?.(this.at);
      return;
    }
    this.walk = { legs, i: 0, d: 0, speed: Math.max(speed, legs.reduce((s, l) => s + l.len, 0) / 3.2), onArrive };
  }

  /** Sweep the camera to a region while its colour floods back. */
  celebrate(world, onDone) {
    this.cinema = { world, t: 0, onDone };
  }

  pick(px, py) {
    this.ray.setFromCamera(new THREE.Vector2((px / this.width) * 2 - 1, 1 - (py / this.height) * 2), this.camera);
    let best = null;
    let bd = 2.4;
    this.nodes.forEach((v, id) => {
      this.point.copy(v.group.position);
      this.point.y += 0.6;
      const d = this.ray.ray.distanceToPoint(this.point);
      if (d < bd) {
        bd = d;
        best = id;
      }
    });
    return best;
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fit = Math.max(1, 1.25 / (w / h));
    // A narrow screen stands the camera further back, so the murk starts further off.
    if (this.hard) Object.assign(this.scene.fog, { near: 40 * this.fit, far: 150 * this.fit });
    this.pointScale = (h * this.stage.renderer.getPixelRatio()) / (2 * Math.tan(Math.PI / 12));
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    const p = {
      vx: 0,
      vy: 0,
      face: 1,
      onGround: true,
      state: 'play',
      suit: this.save.suit || 'none',
      inv: 0,
      powerHour: 0,
      magnet: 0,
      t: 0,
    };
    if (this.walk) {
      const w = this.walk;
      const leg = w.legs[w.i];
      w.d += w.speed * dt;
      const k = Math.min(1, w.d / leg.len);
      const q = leg.back ? 1 - k : k;
      const a = leg.curve.getPointAt(q);
      const tan = leg.curve.getTangentAt(q);
      if (leg.back) tan.negate();
      this.pos.x = a.x;
      this.pos.z = a.z;
      const node = this.nodes.get(leg.to);
      const near = Math.hypot(a.x - node.node.x, a.z - node.node.z);
      this.pos.y = damp(this.pos.y, this.ground(a.x, a.z) + (near < 1.3 ? 0.42 : 0.16), 18, dt);
      this.goal = Math.atan2(tan.x, tan.z);
      p.vx = 9;
      if (Math.floor(w.d * 1.4) !== Math.floor((w.d - w.speed * dt) * 1.4))
        this.particles.burst(2, {
          x: this.pos.x,
          y: this.pos.y + 0.1,
          z: this.pos.z,
          color: '#fff3d8',
          speed: 1,
          size: 0.6,
          life: 0.45,
          from: 0.5,
          to: 2.6,
        });
      if (k >= 1) {
        this.at = leg.to;
        w.d = 0;
        w.i += 1;
        if (w.i >= w.legs.length) {
          this.walk = null;
          this.goal = 0.35;
          w.onArrive?.(this.at);
        }
      }
    } else this.goal = this.mode === 'title' ? 0.25 + Math.sin(t * 0.5) * 0.2 : 0.3;
    let d = this.goal - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.heading += d * (1 - Math.exp(-12 * dt));
    this.hero.update(p, dt, { pose: this.cheer ? 'cheer' : null });
    this.hero.tilt.rotation.y = this.heading;
    this.hero.group.position.copy(this.pos);
    this.hero.group.scale.multiplyScalar(1.12);

    this.nodes.forEach((v, id) => {
      const on = v.open && !this.save.done[id] && v.node.kind !== 'start' && v.node.kind !== 'cafe';
      v.top.scale.setScalar(on ? 1 + Math.sin(t * 5) * 0.05 : 1);
      v.top.material.emissive.set(on ? '#ff1f55' : '#000');
      v.top.material.emissiveIntensity = on ? 0.4 + Math.sin(t * 5) * 0.3 : 0;
      if (v.boss?.group.visible) v.boss.update(v.state, t, dt);
      if (v.flag.visible) v.flag.rotation.y = Math.sin(t * 2 + v.node.x) * 0.14;
      if (v.steam && Math.random() < dt * 3)
        this.particles.burst(1, {
          x: v.node.x,
          y: v.y + 1.8,
          z: v.node.z - 2,
          color: '#ffffff',
          speed: 0.3,
          vy: 0.9,
          size: 0.9,
          life: 1.4,
          alpha: 0.5,
          spread: 0.6,
        });
    });
    const full = this.mode === 'title' || (this.mode === 'story' && !this.broken);
    // Nothing is ever quite mended in hard mode.
    const bright = this.hard ? 7 : 26;
    this.gloom.forEach((g, w) => {
      const u = g.userData;
      u.k = damp(u.k ?? 0, full ? 0 : this.gloomTo[w], 1.4, dt);
      g.visible = u.k > 0.02;
      u.dark.opacity = u.k * 0.94;
      g.scale.setScalar(1);
      g.children.forEach((m) => m.scale.setScalar(0.4 + u.k * 0.6));
    });
    this.updates.forEach((u) => u(t, dt));
    this.updateHeart(t, dt);
    if (this.opening) {
      const o = this.opening;
      o.t += dt;
      while (o.n < o.spots.length && o.t > o.n * 0.09) {
        const s = o.spots[o.n];
        o.n += 1;
        this.particles.burst(7, {
          x: s.x,
          y: s.y + 0.4,
          z: s.z,
          color: ['#ffd34d', '#ffffff'],
          speed: 2,
          vy: 1.5,
          size: 0.8,
          life: 0.7,
          kind: KIND.spark,
          boost: 1.8,
        });
      }
      if (o.n >= o.spots.length) this.opening = null;
    }
    heal.uEdge.value = damp(heal.uEdge.value, this.cinema ? 0.9 : 0.1, 3, dt);

    const story = this.mode === 'story';
    let zoom = this.mode === 'title' ? 0.42 : story ? 1.75 : 1;
    const look = this.focus;
    if (this.cinema) {
      const c = this.cinema;
      const r = REGIONS[c.world];
      c.t += dt;
      const back = c.t > 4.6;
      if (!back) {
        look.x = damp(look.x, r.x, 2.6, dt);
        look.z = damp(look.z, r.z - 1, 2.6, dt);
        look.y = damp(look.y, 1, 2.6, dt);
        zoom = 1.24;
      } else {
        look.lerp(this.pos, 1 - Math.exp(-3 * dt));
      }
      if (c.t > 1.2 && !back) {
        heal.uHeal.value[c.world] = damp(heal.uHeal.value[c.world], this.healTo[c.world], 1.5, dt);
        if (Math.random() < dt * 22) {
          const a = Math.random() * 6.283;
          const q = Math.min(r.r, heal.uHeal.value[c.world]);
          const x = r.x + Math.cos(a) * q;
          const z = r.z + Math.sin(a) * q;
          this.particles.burst(5, {
            x,
            y: this.ground(x, z) + 0.5,
            z,
            color: ['#ffd34d', '#ffffff', '#ff7aa0'],
            speed: 2.6,
            vy: 2,
            size: 0.9,
            life: 1,
            kind: KIND.spark,
            boost: 1.8,
          });
        }
      }
      if (c.t > 6) {
        this.cinema = null;
        heal.uHeal.value[c.world] = this.healTo[c.world];
        c.onDone?.();
      }
    } else if (story) {
      look.x = damp(look.x, 5, 1.8, dt);
      look.y = damp(look.y, 6, 1.8, dt);
      look.z = damp(look.z, 0, 1.8, dt);
      heal.uHeal.value = heal.uHeal.value.map((v, i) => damp(v, full ? bright : this.healTo[i], 1.1, dt));
    } else {
      heal.uHeal.value = heal.uHeal.value.map((v, i) => damp(v, full ? bright : this.healTo[i], full ? 3 : 1.1, dt));
      look.x = damp(
        look.x,
        this.pos.x +
          (this.mode === 'title' ? 2.6 * Math.min(1, this.camera.aspect / 1.6) - (this.camera.aspect < 1 ? 1.6 : 0) : 0),
        4.5,
        dt,
      );
      look.y = damp(look.y, this.pos.y + (this.mode === 'title' ? 0.9 : 0), 4.5, dt);
      look.z = damp(look.z, this.pos.z - (this.mode === 'title' ? 0 : 1.6), 4.5, dt);
    }
    this.zoom = damp(this.zoom, zoom, 2.2, dt);
    const dist = 34 * this.zoom * this.fit;
    const sway = this.reduced ? 0 : Math.sin(t * 0.16) * (this.mode === 'title' ? 0.42 : story ? 0.22 : 0.05);
    const pitch = this.mode === 'title' ? 0.36 : story ? 0.42 : 0.76;
    this.pitch = damp(this.pitch ?? pitch, pitch, 2.2, dt);
    this.camera.position.set(
      look.x + Math.sin(sway) * Math.cos(this.pitch) * dist,
      Math.max(2, look.y + Math.sin(this.pitch) * dist),
      look.z + Math.cos(sway) * Math.cos(this.pitch) * dist,
    );
    this.camera.lookAt(look);
    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.uTime.value = t;
    const sx = Math.round(look.x);
    const sz = Math.round(look.z);
    this.sun.position.set(sx - 22, 40, sz + 22);
    this.sun.target.position.set(sx, 0, sz);
    this.particles.update(dt, this.pointScale);
    if (this.rain) this.rain.update(t, { x: 0, y: 0 }, this.pointScale, 0, dt);
    if (this.thunder) this.storm(dt);
  }

  storm(dt) {
    const s = this.thunder;
    s.next -= dt;
    if (s.next < 0) {
      s.next = 10 + Math.random() * 12;
      s.flash = 1;
      s.on?.();
    }
    if (s.flash <= 0) return;
    s.flash = Math.max(0, s.flash - dt * 1.9);
    if (this.reduced) return;
    const v = s.flash * s.flash * (0.55 + 0.45 * Math.sin(this.time * 60)) * 0.6;
    this.sky.material.uniforms.uFlash.value = v;
    this.hemi.intensity = 1.25 + v * 2.4;
  }

  fireworks() {
    const c = ['#ff5f7a', '#ffd34d', '#5fdc8a', '#4aa8ff', '#c58bff'][Math.floor(Math.random() * 5)];
    this.particles.burst(70, {
      x: 5 + (Math.random() - 0.5) * 60,
      y: 16 + Math.random() * 10,
      z: -8 - Math.random() * 10,
      color: [c, '#ffffff'],
      speed: 13,
      size: 1.7,
      life: 1.6,
      kind: KIND.spark,
      g: 5,
      drag: 1,
      boost: 2.2,
      spread: 0,
    });
  }

  confetti() {
    for (let i = 0; i < 6; i++)
      this.particles.burst(40, {
        x: this.pos.x + (i - 3) * 2.5,
        y: this.pos.y + 6,
        z: this.pos.z + (i % 2) * 2,
        color: ['#ff5f7a', '#ffd34d', '#5fdc8a', '#4aa8ff', '#c58bff'],
        speed: 6,
        size: 0.5,
        life: 2.2,
        kind: KIND.confetti,
        g: 6,
        drag: 0.8,
      });
  }

  dispose() {
    this.hero.dispose();
    this.particles.dispose();
    this.rain?.dispose();
    this.stage.release(this.env);
    this.scene.traverse((o) => {
      if (o.isMesh || o.isPoints) {
        o.geometry?.dispose();
        if (o.isInstancedMesh) o.dispose();
      }
      if (o.isLight && o.shadow?.map) o.shadow.map.dispose();
    });
    this.scene.clear();
  }
}
