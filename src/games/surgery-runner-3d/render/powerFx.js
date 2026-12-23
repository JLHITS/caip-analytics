import * as THREE from 'three';
import { BAND_REACH, POWER_SECONDS } from '../engine/powers.js';
import { Kit, geo, mats, shared } from './kit.js';
import { KIND } from './particles.js';
import { painted } from './textures.js';

/**
 * What a hero's kit looks like when it goes off. Everything is built with the
 * level and only hidden, so nothing has to be compiled in the middle of play.
 */
const glow = (color, opacity = 1, boost = 1.6) =>
  new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(boost),
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

const heartOutline = () =>
  shared('heartOutline', () => {
    const line = (path, s) => {
      path.moveTo(0, -0.95 * s);
      path.bezierCurveTo(-0.35 * s, -0.6 * s, -1.05 * s, -0.2 * s, -1.05 * s, 0.35 * s);
      path.bezierCurveTo(-1.05 * s, 0.85 * s, -0.65 * s, s, -0.45 * s, s);
      path.bezierCurveTo(-0.2 * s, s, -0.05 * s, 0.85 * s, 0, 0.6 * s);
      path.bezierCurveTo(0.05 * s, 0.85 * s, 0.2 * s, s, 0.45 * s, s);
      path.bezierCurveTo(0.65 * s, s, 1.05 * s, 0.85 * s, 1.05 * s, 0.35 * s);
      path.bezierCurveTo(1.05 * s, -0.2 * s, 0.35 * s, -0.6 * s, 0, -0.95 * s);
      return path;
    };
    const shape = line(new THREE.Shape(), 1);
    shape.holes.push(line(new THREE.Path(), 0.86));
    return new THREE.ShapeGeometry(shape, 18);
  });

const MAKERS = {
  heartbeat({ add }) {
    const rings = [0, 1, 2].map(() => add(new THREE.Mesh(heartOutline(), glow('#ff4d6d', 0))));
    const live = rings.map(() => null);
    return {
      react(ev, p) {
        if (ev.type !== 'pulse') return;
        live[ev.n] = { t: 0, r: ev.r, x: ev.x, y: ev.y };
        p.burst(18 + ev.n * 10, {
          x: ev.x,
          y: ev.y,
          color: ['#ff4d6d', '#ffffff', '#ffb3c0'],
          speed: 7 + ev.n * 3,
          size: 0.45,
          life: 0.6,
          kind: KIND.spark,
          boost: 1.8,
        });
      },
      update({ dt }) {
        rings.forEach((m, i) => {
          const l = live[i];
          if (l) l.t += dt / 0.42;
          m.visible = Boolean(l && l.t < 1);
          if (!m.visible) return;
          const k = 1 - (1 - l.t) ** 3;
          m.position.set(l.x, l.y - 0.1, 0.6);
          m.scale.setScalar(0.3 + l.r * k);
          m.material.opacity = 0.85 * (1 - l.t);
        });
      },
    };
  },

  jab() {
    return {
      update({ on, x, y, p, particles }) {
        if (!on) return;
        particles.burst(3, {
          x: x - p.face * 0.5,
          y: y + 0.7,
          color: ['#35d0ff', '#ffffff', '#b8f2ff'],
          speed: 2,
          vx: -p.face * 9,
          size: 0.5,
          life: 0.45,
          kind: KIND.spark,
          boost: 1.8,
          spread: 0.9,
        });
      },
    };
  },

  storm({ add }) {
    const k = new Kit();
    const cols = ['#ff5f7a', '#ff9a2e', '#ffd34d', '#5fdc8a', '#35d0ff', '#4a7dff', '#c58bff'];
    cols.forEach((c, i) => {
      const a = (i / 7) * Math.PI * 2;
      const o = { x: Math.cos(a) * 1.15, z: Math.sin(a) * 1.15, rz: 0.7, ry: -a };
      k.cap(0.1, 0.16, c, o).cap(0.103, 0.02, '#ffffff', o);
    });
    const ring = add(k.mesh(mats.gloss(), { receive: false }));
    return {
      update({ on, x, y, t, grow }) {
        ring.visible = grow > 0.02;
        ring.position.set(x, y + 0.9 + Math.sin(t * 6) * 0.1, 0);
        ring.rotation.set(0.35, t * (on ? 9 : 4), 0.1);
        ring.scale.setScalar(grow);
      },
    };
  },

  shock({ add }) {
    const MAX = 12 * 7;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX * 12);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(Array.from({ length: MAX }, (_, i) => [0, 1, 2, 2, 1, 3].map((n) => n + i * 4)).flat());
    const bolt = add(new THREE.Mesh(g, glow('#fff3a0', 1, 2.4)));
    bolt.frustumCulled = false;
    let live = null;
    return {
      react(ev, p) {
        if (ev.type !== 'shock') return;
        live = { t: 0, points: ev.points.length > 2 ? ev.points : [ev.x, ev.y + 0.8, ev.x + 1.6, ev.y + 2.4] };
        for (let i = 2; i < live.points.length; i += 2)
          p.burst(12, {
            x: live.points[i],
            y: live.points[i + 1],
            color: ['#ffffff', '#ffe14a', '#8fd8ff'],
            speed: 7,
            size: 0.5,
            life: 0.45,
            kind: KIND.spark,
            boost: 2,
          });
      },
      update({ dt, reduced }) {
        if (live) live.t += dt / 0.5;
        bolt.visible = Boolean(live && live.t < 1);
        if (!bolt.visible) return;
        const pts = live.points;
        let n = 0;
        for (let i = 0; i + 3 < pts.length; i += 2) {
          const [x0, y0, x1, y1] = pts.slice(i, i + 4);
          const len = Math.hypot(x1 - x0, y1 - y0) || 1;
          const nx = -(y1 - y0) / len;
          const ny = (x1 - x0) / len;
          let px = x0;
          let py = y0;
          for (let s = 1; s <= 7 && n < MAX; s++) {
            const f = s / 7;
            const j = s === 7 ? 0 : (Math.random() - 0.5) * Math.min(1.1, len * 0.25);
            const qx = x0 + (x1 - x0) * f + nx * j;
            const qy = y0 + (y1 - y0) * f + ny * j;
            const w = 0.075 * (1 - live.t * 0.7);
            pos.set(
              [
                px + nx * w,
                py + ny * w,
                0.7,
                px - nx * w,
                py - ny * w,
                0.7,
                qx + nx * w,
                qy + ny * w,
                0.7,
                qx - nx * w,
                qy - ny * w,
                0.7,
              ],
              n * 12,
            );
            px = qx;
            py = qy;
            n += 1;
          }
        }
        g.setDrawRange(0, n * 6);
        g.attributes.position.needsUpdate = true;
        bolt.material.opacity = (1 - live.t) * (reduced ? 1 : 0.6 + Math.random() * 0.4);
      },
    };
  },

  hold({ add }) {
    const wave = add(new THREE.Mesh(geo.torus(1, 0.025, Math.PI * 2, 60), glow('#c58bff', 0)));
    const map = painted(
      'note',
      64,
      64,
      (g) => {
        g.fillStyle = '#ffffff';
        g.font = "56px 'Lilita One', sans-serif";
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('♫', 32, 34);
      },
      { repeat: false },
    );
    const notes = Array.from({ length: 8 }, (_, i) =>
      add(
        new THREE.Sprite(
          new THREE.SpriteMaterial({
            map,
            color: ['#ff8fd0', '#c58bff', '#8fd8ff'][i % 3],
            transparent: true,
            depthWrite: false,
            fog: false,
          }),
        ),
      ),
    );
    let since = 9;
    return {
      react(ev) {
        if (ev.type === 'powerUse') since = 0;
      },
      update({ on, x, y, t, dt }) {
        since += dt;
        const k = Math.min(1, since / 0.7);
        wave.visible = k < 1;
        wave.position.set(x, y + 0.8, 0.5);
        wave.scale.setScalar(0.5 + k * 20);
        wave.material.opacity = (1 - k) * 0.9;
        notes.forEach((n, i) => {
          const c = (t * 0.55 + i / 8) % 1;
          n.visible = on;
          n.position.set(x + Math.sin(i * 2.4 + t) * (0.5 + c * 1.5), y + 1.3 + c * 2.6, 0.6);
          n.scale.setScalar(0.5);
          n.material.opacity = Math.sin(c * Math.PI);
          n.material.rotation = Math.sin(t * 3 + i) * 0.3;
        });
      },
    };
  },

  stretch({ add }) {
    const k = new Kit();
    k.ring(BAND_REACH - 0.15, 0.07, '#7cf056', { seg: 60 }).ring(BAND_REACH - 0.5, 0.04, '#4cc42c', { seg: 50 });
    const band = add(k.mesh(mats.gloss(), { receive: false }));
    const blur = add(new THREE.Mesh(new THREE.RingGeometry(0.9, BAND_REACH, 48, 1, 0, 4.4), glow('#5fdc3a', 0.2, 1)));
    return {
      update({ x, y, t, grow }) {
        band.visible = blur.visible = grow > 0.02;
        band.position.set(x, y + 0.75, 0.1);
        band.rotation.set(1.05 + Math.sin(t * 15) * 0.18, Math.sin(t * 11) * 0.22, t * 20);
        band.scale.setScalar(grow * (1 + Math.sin(t * 24) * 0.05));
        blur.position.copy(band.position);
        blur.rotation.set(0, 0, -t * 17);
        blur.scale.setScalar(grow);
      },
    };
  },

  bubble({ add }) {
    const skin = add(
      new THREE.Mesh(
        geo.sphere(1.2, 34),
        new THREE.MeshPhysicalMaterial({
          color: '#6fb8ff',
          roughness: 0.12,
          clearcoat: 1,
          transparent: true,
          opacity: 0.3,
          depthWrite: false,
          emissive: '#2f7fff',
          emissiveIntensity: 0.25,
        }),
      ),
    );
    const k = new Kit();
    for (const s of [-0.45, 0, 0.45]) k.ring(Math.sqrt(1.21 ** 2 - s * s), 0.03, '#27549e', { y: s, rx: Math.PI / 2, seg: 44 });
    k.cap(0.05, 0.5, '#27549e', { x: 1.2, y: -0.75, rz: 0.7 }).ball(0.16, '#27549e', { x: 1.45, y: -1.0, sy: 1.3 });
    const seams = add(k.mesh(mats.gloss(), { receive: false }));
    let wobble = 0;
    return {
      react(ev, p) {
        if (ev.type === 'bubbleHit') wobble = 1;
        if (ev.type === 'bubblePop')
          p.burst(46, {
            x: ev.x,
            y: ev.y,
            color: ['#6fb8ff', '#ffffff', '#27549e'],
            speed: 11,
            size: 0.5,
            life: 0.6,
            kind: KIND.bubble,
            boost: 1.4,
          });
      },
      update({ x, y, t, dt, grow, p }) {
        wobble = Math.max(0, wobble - dt * 1.6);
        const low = p.powT < 2.5 && Math.floor(t * 8) % 2;
        skin.visible = seams.visible = grow > 0.02;
        const w = Math.sin(t * 26) * wobble * 0.22 + Math.sin(t * 5) * 0.03;
        // Fewer knocks left, less air in it.
        const size = grow * (1 + (p.powN || 0) * 0.07);
        for (const m of [skin, seams]) {
          m.position.set(x, y + 0.8, 0);
          m.scale.set(size * (1 + w), size * (1 - w), size * (1 + w * 0.5));
          m.rotation.z = Math.sin(t * 2) * 0.1;
        }
        skin.material.color.set(low || p.powN === 1 ? '#ff8a8a' : '#6fb8ff');
      },
    };
  },

  books({ add }) {
    const map = painted('ledger', 512, 512, (g) => {
      g.strokeStyle = '#ffffff';
      g.fillStyle = '#ffffff';
      g.lineWidth = 3;
      g.font = '26px monospace';
      for (let i = 0; i <= 8; i++) {
        g.strokeRect(0, i * 64, 512, 64);
        g.beginPath();
        g.moveTo(i * 128, 0);
        g.lineTo(i * 128, 512);
        g.stroke();
      }
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 4; x++)
          g.fillText(`£${((x * 7 + y * 13) % 9) + 1}.${((x * 31 + y * 17) % 90) + 10}`, x * 128 + 18, y * 64 + 42);
    });
    const m = glow('#5fdc8a', 0, 1.2);
    m.map = map.clone();
    m.map.repeat.set(4, 2.6);
    m.map.needsUpdate = true;
    const sheet = add(new THREE.Mesh(new THREE.PlaneGeometry(34, 20), m));
    return {
      react(ev, p) {
        if (ev.type === 'audit')
          p.burst(14, {
            x: ev.x,
            y: ev.y,
            color: ['#5fdc8a', '#ffd34d', '#ffffff'],
            speed: 6,
            size: 0.4,
            life: 0.5,
            kind: KIND.spark,
            boost: 1.8,
          });
      },
      update({ x, y, grow, t }) {
        sheet.visible = grow > 0.02;
        sheet.position.set(x, y + 3, -1.2);
        m.opacity = grow * 0.3;
        m.map.offset.y = t * 0.6;
      },
    };
  },
};

export class PowerFx {
  constructor(scene, spec, { particles, stage, reduced }) {
    this.spec = spec;
    this.particles = particles;
    this.stage = stage;
    this.reduced = reduced;
    this.grow = 0;
    this.meshes = [];
    this.kind = spec.power.id;
    this.fx = MAKERS[this.kind]({
      add: (m) => {
        m.visible = false;
        m.renderOrder = 5;
        scene.add(m);
        this.meshes.push(m);
        return m;
      },
    });
  }

  dispose() {
    this.meshes.forEach(({ material: m }) => {
      if (m.vertexColors) return; // shared with everything else
      if (m.map && m.map.offset.y) m.map.dispose(); // the ledger's own copy
      m.dispose();
    });
  }

  react(ev) {
    const { color } = this.spec.power;
    const at = { x: ev.x, y: ev.y + 0.8 };
    if (ev.type === 'charged' || ev.type === 'powerUse')
      this.particles.burst(ev.type === 'charged' ? 26 : 44, {
        ...at,
        color: [color, '#ffffff'],
        speed: ev.type === 'charged' ? 5 : 9,
        size: 0.45,
        life: 0.7,
        kind: KIND.spark,
        boost: 1.9,
      });
    if (ev.type === 'powerUse') this.stage.flash = this.reduced ? 0 : 0.35;
    this.fx.react?.(ev, this.particles);
  }

  update(p, x, y, t, dt) {
    const on = p.powT > 0 && p.power === this.kind && p.state === 'play';
    this.grow += ((on ? 1 : 0) - this.grow) * (1 - Math.exp(-(on ? 14 : 10) * dt));
    // Swell past full size as it goes off, then settle.
    const age = (POWER_SECONDS[this.kind] || 1) - p.powT;
    const grow = on ? this.grow * (1 + Math.max(0, 0.25 - age) * 0.8) : this.grow;
    this.fx.update({ on, p, x, y, t, dt, grow, particles: this.particles, reduced: this.reduced });
    // Fully charged kit fizzes, gently.
    if (p.power && p.charge >= p.cost && p.state === 'play' && Math.random() < dt * 7)
      this.particles.burst(1, {
        x,
        y: y + 0.8,
        color: this.spec.power.color,
        speed: 0.8,
        size: 0.34,
        life: 0.7,
        g: -2,
        kind: KIND.spark,
        boost: 1.7,
        spread: 1,
      });
    this.stage.hold = this.kind === 'hold' ? this.grow : 0;
  }
}
