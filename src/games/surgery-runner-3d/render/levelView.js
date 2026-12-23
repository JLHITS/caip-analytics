import * as THREE from 'three';
import { T } from '../engine/constants.js';
import { Hero } from './hero.js';
import { hasModel, makeFoe } from './foes.js';
import {
  coinGeometry,
  coinMaterial,
  makeBar,
  makeBike,
  makeCard,
  makeCheck,
  makeEmber,
  makeFaller,
  makeGoal,
  makeHeartPiece,
  makeItem,
  makeMover,
  makeRx,
  makeSpring,
  makeStamp,
  makeSurgery,
} from './props.js';
import { geo } from './kit.js';
import { KIND, Particles, makeWeather } from './particles.js';
import { buildTerrain } from './terrain.js';
import { PowerFx } from './powerFx.js';
import { THEMES, environmentScene, gloomy, makeBackdrop, makeSky } from './themes.js';
import { softDot, surfaceMaterial, textTexture } from './textures.js';
import { Kit, mats } from './kit.js';

const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FOV = 34;
const HALF = Math.tan((FOV * Math.PI) / 360);

/** Draws one running level. It reads the simulation and never changes it. */
export class LevelView {
  constructor(stage, level, { hero, signs = {}, reduced = false, hard = false, onThunder } = {}) {
    this.stage = stage;
    this.level = level;
    this.reduced = reduced;
    this.time = 0;
    this.foeTime = 0; // stops while the world is on hold
    this.thunder = hard ? { next: 7, flash: 0, on: onThunder } : null;
    const theme = hard ? gloomy(THEMES[level.theme]) : THEMES[level.theme];
    this.theme = theme;
    this.look = theme.look;
    const scene = new THREE.Scene();
    this.scene = scene;
    scene.fog = new THREE.Fog(theme.fog[0], theme.fog[1], theme.fog[2]);
    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.5, 320);
    this.sky = makeSky(theme.sky);
    scene.add(this.sky);
    const env = environmentScene(theme);
    this.env = stage.environment(env);
    scene.environment = this.env;
    scene.environmentIntensity = level.dark ? 0.16 : (theme.env ?? 0.42);
    env.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });

    const [sunColor, sunPower, sunAt] = theme.sun;
    this.sun = new THREE.DirectionalLight(sunColor, sunPower);
    this.sunAt = new THREE.Vector3(...sunAt);
    this.sun.userData.sun = true;
    Object.assign(this.sun.shadow.camera, { left: -19, right: 19, top: 14, bottom: -14, near: 2, far: 60 });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.intensity = 0.82;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(...theme.hemi);
    scene.add(this.hemi);
    const rim = new THREE.DirectionalLight(theme.sky.low, 0.8);
    rim.position.set(8, 6, -12);
    scene.add(rim);

    this.terrain = buildTerrain(level, theme, stage.settings.detail);
    scene.add(this.terrain.group);
    this.backdrop = new THREE.Group();
    scene.add(this.backdrop);
    this.updateBackdrop = makeBackdrop(level.theme, this.backdrop, level);
    this.particles = new Particles();
    scene.add(this.particles.points);
    this.weather = makeWeather(theme.weather);
    if (this.weather) scene.add(this.weather.points);

    this.buildBlocks();
    this.buildCoins();
    this.buildSigns(signs);
    this.buildLamps();
    if (level.goal) {
      this.goal = makeGoal();
      this.goal.group.position.set(level.goal.x, level.goal.y, 0);
      scene.add(this.goal.group);
      const door = makeSurgery(
        hard ? 'NO APPOINTMENTS' : level.theme === 'keep' ? 'STAFF EXIT' : level.theme === 'blood' ? 'IMMUNITY' : 'SURGERY',
      );
      door.position.set(level.goal.x + 7.2, level.goal.y, -3.4);
      scene.add(door);
    }
    this.hero = new Hero(hero);
    scene.add(this.hero.group);
    this.fx = new PowerFx(scene, hero, { particles: this.particles, stage, reduced });
    if (level.mode === 'ride') {
      this.bike = makeBike();
      scene.add(this.bike.group);
    }
    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({ map: softDot(), color: '#000814', transparent: true, opacity: 0.5, depthWrite: false }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    scene.add(this.blob);
    if (level.arena) {
      this.heartLight = new THREE.PointLight('#ff4a78', 0, 14, 1.6);
      scene.add(this.heartLight);
    }
    this.buildChaser();
    this.ents = new Map();
    this.cam = new THREE.Vector3(level.spawn.x, level.spawn.y + 3, 0);
    this.camY = level.spawn.y + 3;
    this.dolly = 1;
    this.lookX = 0;
    this.flying = [];
    this.point = new THREE.Vector3();
  }

  // ----- Construction -----
  buildBlocks() {
    const { level } = this;
    const lists = { [T.CRATE]: [], [T.STEEL]: [] };
    this.rx = new Map();
    this.crates = new Map();
    for (let y = 0; y < level.h; y++)
      for (let x = 0; x < level.w; x++) {
        const t = level.grid[y * level.w + x];
        if (lists[t]) lists[t].push([x, y]);
        if (t === T.RX) {
          const b = makeRx();
          b.group.position.set(x + 0.5, y + 0.5, 0);
          b.group.userData.y = y + 0.5;
          b.x = x;
          this.scene.add(b.group);
          this.rx.set(y * level.w + x, b);
        }
      }
    const o = new THREE.Object3D();
    const place = (list, material, depth) => {
      if (!list.length) return null;
      const m = new THREE.InstancedMesh(geo.box(0.98, 0.98, depth, 0.07), material, list.length);
      list.forEach(([x, y], i) => {
        o.position.set(x + 0.5, y + 0.5, 0);
        o.scale.setScalar(1);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
      });
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    this.crateMesh = place(lists[T.CRATE], surfaceMaterial('cardboard', { roughness: 0.9 }), 0.98);
    lists[T.CRATE].forEach(([x, y], i) => this.crates.set(y * level.w + x, i));
    const [kind, tint] = this.theme.block || ['steel', '#ffffff'];
    place(
      lists[T.STEEL],
      surfaceMaterial(kind, { color: tint, metalness: kind === 'steel' ? 0.45 : 0, roughness: kind === 'ice' ? 0.15 : 0.42 }),
      1.6,
    );
  }

  buildCoins() {
    const n = this.level.coins.length;
    if (!n) return;
    this.coins = new THREE.InstancedMesh(coinGeometry(), coinMaterial(), n);
    this.coins.castShadow = true;
    this.coins.frustumCulled = false;
    this.scene.add(this.coins);
    this.dummy = new THREE.Object3D();
  }

  buildSigns(text) {
    this.level.signs.forEach((s) => {
      const label = text[s.text];
      if (!label) return;
      const g = new THREE.Group();
      const k = new Kit();
      k.box(0.2, 1.9, 0.2, '#7a5230', { y: 0.95, r: 0.05 }).box(3.5, 1.5, 0.2, '#a97340', { y: 2.3, r: 0.12 });
      g.add(k.mesh(mats.toy()));
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(3.3, 1.3),
        new THREE.MeshStandardMaterial({
          map: textTexture(label, { w: 660, h: 260, bg: '#fff6e0', fg: '#5a3410', size: 84, radius: 30 }),
          transparent: true,
          roughness: 0.8,
        }),
      );
      face.position.set(0, 2.3, 0.11);
      g.add(face);
      g.position.set(s.x, s.y, -1.9);
      g.rotation.x = -0.04;
      this.scene.add(g);
    });
  }

  buildLamps() {
    if (!this.level.dark) return;
    this.lampAt = this.backdrop.userData.lamps || [];
    this.lamps = [0, 1, 2].map(() => {
      const l = new THREE.PointLight('#ffb866', 48, 15, 1.6);
      this.scene.add(l);
      return l;
    });
    this.torch = new THREE.SpotLight('#fff1cf', 42, 26, 0.52, 0.7, 1.15);
    this.scene.add(this.torch, this.torch.target);
    this.glow = new THREE.PointLight('#ffdca8', 5, 9, 1.2);
    this.scene.add(this.glow);
  }

  buildChaser() {
    const { mode } = this.level;
    if (mode === 'chase') {
      // The 8am rush: a rolling wall of ringing phones.
      this.chaser = new THREE.Group();
      this.phones = [];
      const cols = ['#e8353b', '#2f7fe8', '#ffb52e', '#22b89f', '#9a5cff'];
      for (let i = 0; i < 46; i++) {
        const k = new Kit();
        const c = cols[i % 5];
        k.box(1.5, 0.8, 1.2, c, { r: 0.24 })
          .cyl(0.36, 0.36, 0.1, '#fff4e4', { z: 0.6, rx: Math.PI / 2 })
          .cap(0.15, 1.2, c, { y: 0.66, rz: Math.PI / 2 });
        for (const s of [-1, 1]) k.cyl(0.25, 0.3, 0.3, c, { x: s * 0.72, y: 0.52 });
        const m = k.mesh(mats.gloss());
        m.userData = { a: i * 2.4, y: (i % 12) * 1.25 + 0.6, z: -2.2 + (i % 4) * 1.15, x: -((i * 0.37) % 1) * 4.5 };
        this.chaser.add(m);
        this.phones.push(m);
      }
      this.chaser.add((this.chaserLight = new THREE.PointLight('#ff4a3a', 26, 17, 1.6)));
      this.chaserLight.position.set(1, 6, 3);
      this.scene.add(this.chaser);
    } else if (mode === 'climb') {
      this.tide = new THREE.Group();
      const k = new Kit();
      const cols = ['#ffffff', '#f3e6cc', '#ffd9a0', '#cfe4f2', '#ffb7a8'];
      for (let i = 0; i < 260; i++) {
        const a = Math.sin(i * 91.7) * 0.5 + 0.5;
        const b = Math.sin(i * 47.3) * 0.5 + 0.5;
        k.box(1.5, 0.05, 1.05, cols[i % 5], {
          x: 1.5 + a * 25,
          y: -b * 0.9 - (i % 3) * 0.2,
          z: -3.4 + ((i * 0.618) % 1) * 5.4,
          rx: Math.sin(i) * 0.6,
          ry: i,
          rz: Math.cos(i * 1.7) * 0.6,
          r: 0.01,
        });
      }
      k.box(28, 40, 6, '#e9d8b4', { x: 14, y: -21.2, z: -0.9, r: 0.1 });
      this.tide.add(k.mesh(mats.matte()));
      this.scene.add(this.tide);
    }
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Always show a full jump's height, and enough of what is coming.
    this.distance = Math.max(12.4 / (2 * HALF), 17.5 / (2 * HALF * (w / h)));
    this.pointScale = (h * this.stage.renderer.getPixelRatio()) / (2 * HALF);
  }

  /** Put the level back together for another go, without rebuilding the scenery. */
  reset(spawn) {
    this.ents.forEach((v, id) => this.dropEntity(id, v));
    const o = new THREE.Object3D();
    this.crates.forEach((i, key) => {
      o.position.set((key % this.level.w) + 0.5, Math.floor(key / this.level.w) + 0.5, 0);
      o.updateMatrix();
      this.crateMesh.setMatrixAt(i, o.matrix);
    });
    if (this.crateMesh) this.crateMesh.instanceMatrix.needsUpdate = true;
    this.rx.forEach((b, key) => {
      this.scene.remove(b.group);
      const n = makeRx();
      n.group.position.set(b.x + 0.5, b.group.userData.y, 0);
      n.group.userData.y = b.group.userData.y;
      n.x = b.x;
      this.scene.add(n.group);
      this.rx.set(key, n);
    });
    this.cam.set(spawn.x, spawn.y + 3, 0);
    this.camY = spawn.y + 3;
    this.restY = spawn.y;
    this.lookX = 0;
    this.trauma = 0;
    this.dolly = 0;
    this.flying = [];
    this.bumping = null;
    this.fireworks = 0;
  }

  // ----- Entities -----
  make(e) {
    if (hasModel(e)) return makeFoe(e);
    switch (e.type) {
      case 'item':
        return makeItem(e.item);
      case 'card':
        return makeCard(e);
      case 'heart':
        return makeHeartPiece(e);
      case 'spring':
        return makeSpring(e);
      case 'mover':
        return makeMover(e, this.level.theme === 'village' || this.level.theme === 'tower' ? 'cloud' : 'trolley');
      case 'faller':
        return makeFaller(e);
      case 'bar':
        return makeBar(e);
      case 'stamp':
        return makeStamp(e);
      case 'ember':
        return makeEmber(e);
      case 'check':
        return makeCheck(e);
      default:
        return null;
    }
  }

  dropEntity(id, v) {
    this.scene.remove(v.group);
    this.ents.delete(id);
    if (v.own !== false)
      v.group.traverse((o) => {
        if (o.isMesh && !o.userData.keep) o.geometry.dispose();
      });
  }

  syncEntities(sim, k, dt) {
    const foeDt = sim.p.state === 'play' && sim.p.power === 'hold' && sim.p.powT > 0 ? 0 : dt;
    this.foeTime += foeDt;
    const seen = new Set();
    const cx = this.cam.x;
    const range = 24 * Math.max(1, this.distance / 22);
    for (const e of sim.ents) {
      if (e.gone) continue;
      if (Math.abs(e.x - cx) > range + 8) continue;
      seen.add(e.id);
      let v = this.ents.get(e.id);
      if (!v) {
        v = this.make(e);
        if (!v) continue;
        this.ents.set(e.id, v);
        this.scene.add(v.group);
      }
      const far = Math.abs(e.x - (e.lx ?? e.x)) > 3;
      const x = far || e.lx === undefined ? e.x : e.lx + (e.x - e.lx) * k;
      const y = far || e.ly === undefined ? e.y : e.ly + (e.y - e.ly) * k;
      v.group.position.set(x, y, v.depth || 0);
      if (e.face !== undefined && hasModel(e) && e.type !== 'pill' && e.type !== 'boss')
        v.group.rotation.y = damp(v.group.rotation.y, e.face * (e.type === 'rod' ? Math.PI / 2 : 0.72), 10, dt);
      if (e.type === 'boss') v.group.rotation.y = damp(v.group.rotation.y, clamp((sim.p.x - e.x) * 0.12, -0.75, 0.75), 6, dt);
      if (v.update) v.update(e, (hasModel(e) ? this.foeTime : this.time) + (e.id % 7) * 0.37, hasModel(e) ? foeDt : dt);
      if (e.dead && v.leave) v.leave(e);
      else if (e.dead) {
        if (e.how === 'stomp') {
          const s = Math.max(0.12, 1 - e.dead * 9);
          v.group.scale.set(1.25, s, 1.25);
          v.group.visible = e.dead < 0.55;
        } else {
          v.group.rotation.z += dt * 9;
          v.group.position.z = Math.min(3, e.dead * 5);
        }
      } else if (e.type === 'boss' && e.st === 'dying') {
        v.group.rotation.z = Math.sin(this.time * 40) * 0.08;
        v.group.scale.setScalar(Math.max(0.05, 1 - Math.max(0, e.t - 1.5) * 1.6));
      }
    }
    this.ents.forEach((v, id) => {
      if (!seen.has(id)) this.dropEntity(id, v);
    });
  }

  /** Remember where everything was, so drawing can blend between ticks. */
  static remember(sim) {
    const { p } = sim;
    p.lx = p.x;
    p.ly = p.y;
    for (const e of sim.ents)
      if (e.active || e.type === 'mover' || e.type === 'faller') {
        e.lx = e.x;
        e.ly = e.y;
      }
  }

  // ----- Events become sparks, shakes and pops -----
  react(ev) {
    const P = this.particles;
    this.fx.react(ev);
    const { spark, confetti, bubble } = KIND;
    const swim = this.level.mode === 'swim';
    switch (ev.type) {
      case 'coin':
        P.burst(ev.magnet ? 5 : 8, {
          x: ev.x,
          y: ev.y,
          color: ['#ffd34d', '#fff6c0'],
          speed: 3.2,
          size: 0.32,
          life: 0.45,
          kind: spark,
          boost: 1.7,
        });
        if (ev.i < 0) this.flying.push({ x: ev.x, y: ev.y, t: 0 });
        break;
      case 'jump':
        P.burst(5, { x: ev.x, y: ev.y + 0.1, color: '#ffffff', speed: 1.8, size: 0.45, life: 0.35, from: 0.2, to: 2.9 });
        this.hero.punch(3.2);
        break;
      case 'doubleJump':
        P.burst(14, {
          x: ev.x,
          y: ev.y,
          color: ['#ffb36b', '#ffffff'],
          speed: 4,
          size: 0.32,
          life: 0.45,
          kind: spark,
          boost: 1.6,
        });
        break;
      case 'wallJump':
        P.burst(6, { x: ev.x, y: ev.y, color: '#ffffff', speed: 2.4, size: 0.45, life: 0.35 });
        break;
      case 'land':
        P.burst(Math.min(9, 3 + ev.speed * 0.35), {
          x: ev.x,
          y: ev.y + 0.1,
          color: '#ffffff',
          speed: 2.2,
          size: 0.42,
          life: 0.38,
          from: 0,
          to: 3.14,
        });
        this.hero.punch(-Math.min(9, ev.speed * 0.42));
        break;
      case 'skid':
        P.burst(2, { x: ev.x, y: ev.y + 0.1, color: '#ffffff', speed: 1.4, size: 0.5, life: 0.35, from: 0.4, to: 2.7 });
        break;
      case 'swim':
        P.burst(6, { x: ev.x, y: ev.y + 0.5, color: '#ffd9d9', speed: 1.6, size: 0.3, life: 0.9, kind: bubble, g: -3 });
        this.hero.punch(3);
        break;
      case 'pound':
        P.burst(16, {
          x: ev.x,
          y: ev.y + 0.15,
          color: ['#ffffff', '#ffe6b0'],
          speed: 6,
          size: 0.55,
          life: 0.45,
          from: -0.1,
          to: 3.24,
          drag: 4,
        });
        this.shake(0.28);
        this.hero.punch(-9);
        break;
      case 'stomp':
        P.burst(12, {
          x: ev.x,
          y: ev.y,
          color: ['#ffffff', '#ffe27a'],
          speed: 5,
          size: 0.42,
          life: 0.4,
          kind: spark,
          boost: 1.8,
        });
        this.shake(0.12);
        this.hero.punch(5);
        break;
      case 'foe':
        if (ev.how !== 'stomp' && ev.how !== 'shell') {
          P.burst(14, {
            x: ev.x,
            y: ev.y + 0.4,
            color: ['#ffffff', '#ffb347', '#ff6a5a'],
            speed: 5.5,
            size: 0.4,
            life: 0.5,
            kind: spark,
            boost: 1.6,
          });
          this.shake(0.1);
        } else P.burst(6, { x: ev.x, y: ev.y + 0.3, color: '#ffffff', speed: 3, size: 0.5, life: 0.35 });
        break;
      case 'crate': {
        const i = this.crates.get(ev.cy * this.level.w + ev.cx);
        if (i !== undefined) {
          this.crateMesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
          this.crateMesh.instanceMatrix.needsUpdate = true;
        }
        P.burst(18, {
          x: ev.cx + 0.5,
          y: ev.cy + 0.5,
          color: ['#cd9a5b', '#e2bd86', '#a87438'],
          speed: 6,
          size: 0.34,
          life: 0.8,
          kind: confetti,
          g: 18,
          spread: 0.8,
        });
        this.shake(0.14);
        break;
      }
      case 'rx': {
        const b = this.rx.get(ev.cy * this.level.w + ev.cx);
        b?.use();
        P.burst(ev.what === 'empty' ? 4 : 10, {
          x: ev.cx + 0.5,
          y: ev.cy + 1.1,
          color: ev.what === 'empty' ? '#8d959d' : ['#4dffa6', '#ffffff'],
          speed: 3.5,
          size: 0.35,
          life: 0.5,
          kind: spark,
          boost: 1.8,
        });
        break;
      }
      case 'bump': {
        const i = this.crates.get(ev.cy * this.level.w + ev.cx);
        if (i !== undefined) this.bumping = { i, x: ev.cx, y: ev.cy, t: 0.2 };
        break;
      }
      case 'power':
        P.burst(26, {
          x: ev.x,
          y: ev.y + 0.8,
          color: ['#ffffff', '#7dffb6', '#ffd34d'],
          speed: 5,
          size: 0.4,
          life: 0.7,
          kind: spark,
          boost: 1.8,
        });
        this.stage.flash = 0.35;
        break;
      case 'powerHour':
        P.burst(40, {
          x: ev.x,
          y: ev.y + 0.8,
          color: ['#ff5f7a', '#ffd34d', '#5fdc8a', '#4aa8ff', '#c58bff'],
          speed: 8,
          size: 0.45,
          life: 0.9,
          kind: spark,
          boost: 2,
        });
        this.stage.flash = 0.7;
        this.shake(0.2);
        break;
      case 'life':
        P.burst(24, {
          x: ev.x,
          y: ev.y + 0.6,
          color: ['#8dffb0', '#ffffff'],
          speed: 5,
          size: 0.4,
          life: 0.8,
          kind: spark,
          boost: 1.8,
        });
        break;
      case 'card':
        P.burst(34, {
          x: ev.x,
          y: ev.y + 0.6,
          color: ['#ff5f92', '#ffffff', '#ffd34d'],
          speed: 6,
          size: 0.42,
          life: 1,
          kind: spark,
          boost: 1.8,
        });
        this.stage.flash = 0.3;
        break;
      case 'hurt':
        P.burst(18, { x: ev.x, y: ev.y + 0.8, color: ['#ff5a5a', '#ffffff'], speed: 6, size: 0.4, life: 0.5, kind: spark });
        this.shake(0.4);
        this.stage.split = 0.02;
        break;
      case 'death':
        P.burst(30, {
          x: ev.x,
          y: Math.max(ev.y, 0) + 0.8,
          color: ['#ff5a5a', '#ffffff', '#ffb347'],
          speed: 8,
          size: 0.5,
          life: 0.8,
          kind: spark,
        });
        this.shake(0.6);
        this.stage.split = 0.03;
        break;
      case 'spring':
        P.burst(10, {
          x: ev.x,
          y: ev.y + 1,
          color: ['#35d0ff', '#ffffff'],
          speed: 4,
          size: 0.36,
          life: 0.45,
          kind: spark,
          boost: 1.6,
        });
        this.hero.punch(8);
        break;
      case 'check':
        P.burst(40, {
          x: ev.x,
          y: ev.y + 2.5,
          color: ['#1fd07a', '#ffffff', '#ffd34d'],
          speed: 6,
          size: 0.3,
          life: 1.2,
          kind: confetti,
          g: 9,
        });
        break;
      case 'slam':
        P.burst(10 + ev.size * 8, {
          x: ev.x,
          y: ev.y + 0.1,
          color: '#ffffff',
          speed: 4 + ev.size * 2,
          size: 0.6,
          life: 0.55,
          from: -0.1,
          to: 3.24,
          drag: 3,
          spread: ev.size,
        });
        this.shake(0.16 + ev.size * 0.14);
        break;
      case 'puff':
        P.burst(7, { x: ev.x, y: ev.y, color: '#ffffff', speed: 2.4, size: 0.5, life: 0.4 });
        break;
      case 'pillPop':
        P.burst(7, {
          x: ev.x,
          y: ev.y,
          color: ['#ff6a7a', '#ffffff'],
          speed: 3.2,
          size: 0.28,
          life: 0.35,
          kind: spark,
          boost: 1.6,
        });
        break;
      case 'chip':
        P.burst(8, { x: ev.x, y: ev.y, color: '#ffe27a', speed: 5, size: 0.34, life: 0.3, kind: spark, boost: 1.8 });
        break;
      case 'bossHit':
        P.burst(44, {
          x: ev.x,
          y: ev.y,
          color: ['#ffffff', '#ffd34d', '#ff6a3a'],
          speed: 9,
          size: 0.55,
          life: 0.8,
          kind: spark,
          boost: 1.8,
        });
        this.shake(0.55);
        this.stage.flash = 0.5;
        this.stage.split = 0.025;
        break;
      case 'boom':
        P.burst(20, {
          x: ev.x,
          y: ev.y,
          color: ['#fff3c0', '#ff9a2e', '#ff4a2a'],
          speed: 6,
          size: 0.8,
          life: 0.55,
          boost: 2,
          z: 1.6,
        });
        this.shake(0.3);
        break;
      case 'bossGone':
        P.burst(120, {
          x: ev.x,
          y: ev.y,
          color: ['#ffffff', '#ffd34d', '#ff5f92', '#4dffa6', '#4aa8ff'],
          speed: 12,
          size: 0.5,
          life: 1.6,
          kind: confetti,
          g: 9,
          drag: 1,
        });
        this.shake(0.8);
        this.stage.flash = 1;
        break;
      case 'heart':
        P.burst(90, {
          x: ev.x,
          y: ev.y + 0.6,
          color: ['#ff3f6f', '#ffffff', '#ffd34d'],
          speed: 9,
          size: 0.5,
          life: 1.4,
          kind: spark,
          boost: 2,
        });
        this.stage.flash = 0.9;
        break;
      case 'goal':
        P.burst(50, {
          x: ev.x,
          y: ev.y + 1,
          color: ['#ff5f7a', '#ffd34d', '#5fdc8a', '#4aa8ff', '#c58bff'],
          speed: 8,
          size: 0.34,
          life: 1.6,
          kind: confetti,
          g: 8,
        });
        this.fireworks = 2.6;
        break;
      case 'burst':
        P.burst(22, { x: ev.x, y: ev.y, color: ['#ff5fc0', '#ffffff'], speed: 7, size: 0.45, life: 0.5 });
        break;
      case 'roar':
        this.shake(0.5);
        break;
      default:
        break;
    }
    if (swim && ev.type === 'coin')
      P.burst(3, { x: ev.x, y: ev.y, color: '#ffffff', speed: 1, size: 0.2, life: 0.8, kind: bubble, g: -3 });
  }

  shake(v) {
    if (!this.reduced) this.trauma = Math.min(1, (this.trauma || 0) + v);
  }

  // ----- Every frame -----
  sync(sim, k, dt) {
    this.time += dt;
    const t = this.time;
    const { p } = sim;
    const L = this.level;
    const jumpCut = p.lx === undefined || Math.abs(p.x - p.lx) > 3 || Math.abs(p.y - p.ly) > 3;
    const x = jumpCut ? p.x : p.lx + (p.x - p.lx) * k;
    const y = jumpCut ? p.y : p.ly + (p.y - p.ly) * k;
    this.heroAt = this.heroAt || new THREE.Vector3();
    this.heroAt.set(x, y, 0);
    const ride = L.mode === 'ride' && p.state !== 'goal' && p.state !== 'dead';
    this.hero.group.position.set(
      x,
      y + (ride ? 0.3 : 0),
      p.state === 'dead' ? Math.min(3.4, p.t * 6) : p.state === 'warp' ? 0 : 0,
    );
    this.hero.update(p, dt, { swim: L.mode === 'swim' && p.state === 'play', ride });
    if (this.bike) {
      this.bike.group.visible = ride;
      this.bike.group.position.set(x, y, 0);
      this.bike.update(p, dt);
    }
    if (this.goal)
      this.goal.slider.position.y =
        p.state === 'goal' && !p.walkT
          ? Math.max(0.6, y - L.goal.y + 1.3)
          : damp(this.goal.slider.position.y, p.state === 'goal' ? 0.6 : 7.8, 4, dt);
    if (this.fireworks > 0) {
      this.fireworks -= dt;
      if (Math.floor(this.fireworks * 4) !== Math.floor((this.fireworks + dt) * 4)) {
        const c = ['#ff5f7a', '#ffd34d', '#5fdc8a', '#4aa8ff', '#c58bff'][Math.floor(this.fireworks * 7) % 5];
        this.particles.burst(46, {
          x: L.goal.x + Math.sin(this.fireworks * 9) * 7,
          y: L.goal.y + 8 + Math.cos(this.fireworks * 13) * 2.5,
          z: -2,
          color: [c, '#ffffff'],
          speed: 7,
          size: 0.4,
          life: 1.1,
          kind: KIND.spark,
          g: 4,
          drag: 1.2,
          boost: 2.2,
          spread: 0,
        });
      }
    }
    if (p.powerHour > 0 && Math.random() < dt * 40)
      this.particles.burst(1, {
        x,
        y: y + 0.7,
        color: ['#ff5f7a', '#ffd34d', '#5fdc8a', '#4aa8ff'],
        speed: 1,
        size: 0.45,
        life: 0.6,
        kind: KIND.spark,
        boost: 1.8,
        spread: 0.8,
      });

    this.fx.update(p, x, y + (ride ? 0.3 : 0), t, dt);
    this.syncEntities(sim, k, dt);
    this.syncCoins(sim, dt);
    this.rx.forEach((b) => {
      if (Math.abs(b.x - this.cam.x) < 26) b.update(t, dt, b.x);
    });
    if (this.bumping) {
      const b = this.bumping;
      b.t -= dt;
      const o = this.dummy || new THREE.Object3D();
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(1);
      o.position.set(b.x + 0.5, b.y + 0.5 + Math.sin((Math.max(0, b.t) / 0.2) * Math.PI) * 0.25, 0);
      o.updateMatrix();
      this.crateMesh.setMatrixAt(b.i, o.matrix);
      this.crateMesh.instanceMatrix.needsUpdate = true;
      if (b.t <= 0) this.bumping = null;
    }
    this.syncBlob(sim, x, y);
    // Lights stay in the scene at zero: adding one mid-fight would recompile every shader.
    if (this.heartLight) {
      const h = sim.ents.find((e) => e.type === 'heart' && !e.gone);
      this.heartLight.intensity = h ? 16 : 0;
      if (h) this.heartLight.position.set(h.x, h.y + 1, 1.5);
    }
    if (this.chaser) {
      this.chaser.visible = sim.time > 0.3;
      const cx = sim.chaseX - 0.4;
      this.chaser.position.set(cx, 0, 0);
      this.phones.forEach((m) => {
        const u = m.userData;
        const w = Math.sin(t * 7 + u.a);
        m.position.set(u.x + w * 0.3 - 0.4, u.y + Math.sin(t * 9 + u.a * 2) * 0.35, u.z);
        m.rotation.set(Math.sin(t * 5 + u.a) * 0.5, u.a + t * 0.8, Math.sin(t * 40 + u.a) * 0.13);
      });
      this.chaserLight.intensity = 18 + Math.sin(t * 22) * 9;
    }
    if (this.tide) this.tide.position.y = sim.tideY - 0.25 + Math.sin(t * 2) * 0.08;
    this.terrain.update(t);
    this.moveCamera(sim, x, y, dt);
    const lightning = (v) => {
      this.sky.material.uniforms.uFlash.value = v;
      this.hemi.intensity = this.theme.hemi[2] + v * 3;
    };
    this.updateBackdrop(t, dt, { lightning });
    if (this.thunder) this.stormy(dt, lightning);
    if (this.theme.wet) this.splash(sim, dt);
    if (this.weather) this.weather.update(t, this.cam, this.pointScale, sim.wind, dt);
    this.particles.update(dt, this.pointScale);
    this.sky.material.uniforms.uTime.value = t;
    if (this.torch) this.syncLamps(p, x, y, dt);
  }

  /** Thunder now and then. The flash is left out for reduced motion. */
  stormy(dt, lightning) {
    const s = this.thunder;
    s.next -= dt;
    if (s.next < 0) {
      s.next = 9 + Math.random() * 11;
      s.flash = 1;
      s.on?.();
    }
    if (s.flash <= 0) return;
    s.flash = Math.max(0, s.flash - dt * 1.9);
    if (!this.reduced && this.level.theme !== 'storm')
      lightning(s.flash * s.flash * (0.55 + 0.45 * Math.sin(this.time * 60)) * 0.7);
  }

  /** Rain landing on whatever is there to land on. */
  splash(sim, dt) {
    this.drops = (this.drops || 0) + dt * 34;
    while (this.drops > 1) {
      this.drops -= 1;
      const x = this.cam.x + (Math.random() - 0.5) * 26;
      const tx = Math.floor(x);
      if (tx < 0 || tx >= this.level.w) continue;
      for (let ty = Math.min(this.level.h - 1, Math.floor(this.cam.y + 7)); ty >= 0; ty--) {
        const t = sim.grid[ty * this.level.w + tx];
        if (!t) continue;
        if (t !== T.LAVA && t !== T.SHARPS)
          this.particles.burst(2, {
            x,
            y: ty + 1.04,
            z: 0.3,
            depth: 1.8,
            color: '#c3d3e2',
            speed: 1.5,
            size: 0.13,
            life: 0.2,
            from: 0.5,
            to: 2.6,
            g: 9,
            spread: 0.1,
          });
        break;
      }
    }
  }

  syncCoins(sim, dt) {
    if (!this.coins) return;
    const o = this.dummy;
    const a = this.time * 3.2;
    this.flying = this.flying.filter((f) => {
      f.t += dt;
      return f.t < 0.42;
    });
    this.level.coins.forEach((c, i) => {
      if (sim.taken[i] || Math.abs(c.x - this.cam.x) > 30) o.scale.setScalar(0);
      else o.scale.setScalar(1);
      o.position.set(c.x, c.y + Math.sin(a + c.x * 0.6) * 0.05, 0);
      o.rotation.set(0, a + c.x * 0.28, 0);
      o.updateMatrix();
      this.coins.setMatrixAt(i, o.matrix);
    });
    this.coins.instanceMatrix.needsUpdate = true;
    if (!this.popCoin) {
      this.popCoin = new THREE.Mesh(this.coins.geometry, this.coins.material);
      this.scene.add(this.popCoin);
    }
    const f = this.flying[0];
    this.popCoin.visible = Boolean(f);
    if (f) {
      this.popCoin.position.set(f.x, f.y + Math.sin((f.t / 0.42) * Math.PI) * 1.5, 0);
      this.popCoin.rotation.y = f.t * 26;
    }
  }

  syncBlob(sim, x, y) {
    // Shows where the hero will land.
    const W = this.level.w;
    let ground = -1;
    for (let ty = Math.min(this.level.h - 1, Math.floor(y + 0.05)); ty >= 0 && ground < 0; ty--) {
      const t = sim.grid[ty * W + clamp(Math.floor(x), 0, W - 1)];
      if (t && t !== T.SHARPS && t !== T.LAVA && ty + 1 <= y + 0.1) ground = ty + 1;
    }
    for (const e of sim.ents)
      if ((e.type === 'mover' || e.type === 'faller') && Math.abs(e.x - x) < e.w / 2 && e.y + e.h <= y + 0.1)
        ground = Math.max(ground, e.y + e.h);
    const d = y - ground;
    this.blob.visible = ground >= 0 && d < 11 && sim.p.state === 'play' && this.level.mode !== 'swim';
    this.blob.position.set(x, ground + 0.03, 0);
    const s = 1 - d * 0.05;
    this.blob.scale.setScalar(Math.max(0.45, s));
    this.blob.material.opacity = 0.55 * Math.max(0.35, s);
  }

  syncLamps(p, x, y, dt) {
    const near = [...this.lampAt].sort((a, b) => Math.abs(a[0] - x) - Math.abs(b[0] - x));
    this.lamps.forEach((l, i) => {
      const a = near[i];
      l.visible = Boolean(a);
      if (a) l.position.set(a[0], a[1] - 0.3, a[2] + 1.4);
    });
    this.aim = damp(this.aim ?? 1, p.face, 9, dt);
    this.torch.position.set(x + this.aim * 0.2, y + 1.25, 0.9);
    this.torch.target.position.set(x + this.aim * 9, y + 0.3, -0.5);
    this.glow.position.set(x, y + 1.3, 1.6);
  }

  moveCamera(sim, x, y, dt) {
    const L = this.level;
    const { p } = sim;
    const halfH = this.distance * HALF;
    const halfW = halfH * this.camera.aspect;
    const zone = L.zones.find((z) => x >= z.x0 - 1 && x <= z.x1 + 1) || L.zones[0];
    this.lookX = damp(this.lookX, clamp(p.face * 1.7 + p.vx * 0.2, -3.6, 3.6), 2.4, dt);
    let tx = x + this.lookX;
    let rateX = 9;
    if (L.mode === 'ride' && p.state !== 'goal') {
      tx = sim.scrollX + 2.4;
      rateX = 14;
    }
    if (L.mode === 'chase') tx = x + 1.4;
    if (L.arena) tx = x * 0.4 + ((L.arena.x0 + L.arena.x1) / 2) * 0.6;
    if (p.state === 'goal') tx = L.goal.x + 2.6;
    tx = clamp(
      tx,
      zone.x0 + Math.min(halfW - 1.5, (zone.x1 - zone.x0) / 2),
      Math.max(zone.x0 + (zone.x1 - zone.x0) / 2, zone.x1 - halfW + 1.5),
    );
    // Follow the ground rather than every hop, unless the hero leaves the frame.
    if (p.onGround || p.state !== 'play' || L.mode === 'swim' || L.mode === 'climb' || p.wall) this.restY = y;
    const rest = this.restY ?? y;
    let goalY = rest + 2.9;
    if (y > rest + 4.2) goalY = y - 1.3;
    if (y < rest - 1.5) goalY = y + 2.2 + Math.max(-14, Math.min(0, p.vy)) * 0.2;
    if (L.arena) goalY = L.arena.floor + 4.2;
    if (p.state === 'goal') goalY = L.goal.y + 4.6;
    if (L.mode === 'climb') goalY = y + 2.4;
    this.camY = damp(this.camY, Math.max(halfH - 1.2, goalY), y < rest - 1.5 ? 9 : 4.2, dt);
    if (Math.abs(tx - this.cam.x) > 24) {
      this.cam.x = tx;
      this.camY = Math.max(halfH - 1.2, goalY);
    } else this.cam.x = damp(this.cam.x, tx, rateX, dt);
    this.cam.y = this.camY;
    this.dolly = damp(this.dolly, p.state === 'win' ? -0.42 : 0, p.state === 'win' ? 1.6 : 1.9, dt);
    if (p.state === 'win') {
      this.cam.x = damp(this.cam.x, x, 4, dt);
      this.cam.y = this.camY = damp(this.camY, y + 1.6, 4, dt);
    }
    this.trauma = Math.max(0, (this.trauma || 0) - dt * 1.7);
    const s = this.trauma ** 2 * 0.7;
    const n = this.time * 34;
    const sx = Math.sin(n * 1.1) * s;
    const sy = Math.sin(n * 1.7 + 2) * s;
    const d = this.distance * (1 + this.dolly * 0.6);
    this.camera.position.set(this.cam.x + sx + this.dolly * 5, this.cam.y + 1.9 + sy + this.dolly * 2.4, d);
    this.camera.lookAt(this.cam.x + sx, this.cam.y + 0.1 + sy, 0);
    this.camera.rotation.z += Math.sin(n) * s * 0.02;
    this.sky.position.copy(this.camera.position);
    // Snap the shadow camera to whole texels so shadow edges do not crawl.
    const step = (38 / 2048) * 8;
    const lx = Math.round(this.cam.x / step) * step;
    const ly = Math.round(this.cam.y / step) * step;
    this.sun.position.set(lx + this.sunAt.x, ly + this.sunAt.y, this.sunAt.z);
    this.sun.target.position.set(lx, ly, -1);
  }

  /** World position to CSS pixels, for score pop-ups and the iris wipe. */
  project(x, y) {
    this.point.set(x, y, 0).project(this.camera);
    return [((this.point.x + 1) / 2) * this.width, ((1 - this.point.y) / 2) * this.height];
  }

  dispose() {
    this.hero.dispose();
    this.fx.dispose();
    this.weather?.dispose();
    this.particles.dispose();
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
