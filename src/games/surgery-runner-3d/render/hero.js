import * as THREE from 'three';
import { Kit, geo, mats } from './kit.js';

const lerp = (a, b, k) => a + (b - a) * k;
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

/**
 * The hero, sculpted facing +z and turned to run. Every pose is worked out
 * from the simulation state, so there are no animation clips to load.
 */
export class Hero {
  constructor(spec) {
    this.spec = spec;
    this.group = new THREE.Group();
    this.tilt = new THREE.Group(); // leans and spins about the hips
    this.group.add(this.tilt);
    this.coatMat = new THREE.MeshStandardMaterial({ color: spec.coat, roughness: 0.78, side: THREE.DoubleSide });
    this.toy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    this.gloss = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.2 });
    this.materials = [this.coatMat, this.toy, this.gloss];
    this.turn = 1.1;
    this.stride = 0;
    this.squash = 1;
    this.squashV = 0;
    this.blink = 2;
    this.scale = 1;
    this.time = 0;
    this.build(spec);
    this.group.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  build(c) {
    // ----- Legs -----
    this.legs = [-1, 1].map((s) => {
      const hip = new THREE.Group();
      hip.position.set(s * 0.125, 0.5, 0);
      const leg = new Kit();
      leg.cap(0.1, 0.2, c.trousers, { y: -0.17 });
      hip.add(leg.mesh(this.toy));
      const foot = new THREE.Group();
      foot.position.set(0, -0.36, 0);
      const shoe = new Kit();
      shoe.ball(0.13, c.shoes, { z: 0.06, y: 0.0, sz: 1.45, sy: 0.85 });
      shoe.box(0.22, 0.06, 0.36, '#ffffff', { y: -0.09, z: 0.06, r: 0.03 });
      shoe.cyl(0.09, 0.1, 0.08, '#ffffff', { y: 0.09, z: -0.01 });
      foot.add(shoe.mesh(this.gloss));
      hip.add(foot);
      this.tilt.add(hip);
      return { hip, foot };
    });
    // Oversized trainers for the physio's boots.
    this.boots = this.legs.map(({ foot }) => {
      const k = new Kit();
      k.box(0.32, 0.17, 0.5, '#ff7a1a', { y: -0.02, z: 0.07, r: 0.08 }).box(0.34, 0.06, 0.52, '#fff2d8', {
        y: -0.12,
        z: 0.07,
        r: 0.03,
      });
      k.cyl(0.15, 0.16, 0.15, '#ff7a1a', { y: 0.12 })
        .ring(0.12, 0.022, '#fff2d8', { y: -0.17, rx: Math.PI / 2 })
        .ring(0.1, 0.02, '#b8c7d9', { y: -0.21, rx: Math.PI / 2 });
      const m = k.mesh(this.gloss);
      m.visible = false;
      foot.add(m);
      return m;
    });

    // ----- Body -----
    this.torso = new THREE.Group();
    this.torso.position.y = 0.48;
    this.tilt.add(this.torso);
    const body = new Kit();
    body.add(
      geo.lathe([
        [0, 0],
        [0.2, 0.01],
        [0.23, 0.1],
        [0.225, 0.25],
        [0.18, 0.4],
        [0.09, 0.46],
        [0, 0.47],
      ]),
      c.scrubs,
      {},
    );
    body.cyl(0.085, 0.1, 0.12, c.skin, { y: 0.48 });
    body.add(geo.torus(0.105, 0.024, Math.PI, 16), c.trim, { y: 0.45, z: 0.07, rx: -0.9, rz: Math.PI });
    this.torso.add(body.mesh(this.toy));
    const gap = 0.82;
    const coat = new THREE.Mesh(
      geo.lathe(
        [
          [0.315, -0.17],
          [0.29, 0],
          [0.27, 0.12],
          [0.255, 0.27],
          [0.205, 0.41],
          [0.115, 0.475],
        ],
        28,
        gap / 2,
        Math.PI * 2 - gap,
      ),
      this.coatMat,
    );
    coat.scale.z = 0.92;
    this.torso.add(coat);
    const extras = new Kit();
    for (const s of [-1, 1])
      extras.box(0.075, 0.27, 0.03, c.trim, { x: s * 0.125, y: 0.31, z: 0.2, rz: s * -0.24, rx: -0.2, r: 0.014 });
    extras.box(0.12, 0.13, 0.03, c.trim, { x: 0.2, y: 0.06, z: 0.2, ry: 0.7, r: 0.012 });
    extras.box(0.09, 0.07, 0.02, '#2f86ff', { x: -0.19, y: 0.24, z: 0.195, ry: -0.7, r: 0.01 });
    extras
      .cap(0.012, 0.08, '#ff5a5a', { x: 0.185, y: 0.15, z: 0.215 })
      .cap(0.012, 0.08, '#2f6fe0', { x: 0.225, y: 0.15, z: 0.19 });
    this.torso.add(extras.mesh(this.toy));
    // Stethoscope.
    const steth = new Kit();
    steth.ring(0.15, 0.022, '#17324f', { y: 0.45, z: 0.02, rx: Math.PI / 2 - 0.35 });
    steth
      .cap(0.019, 0.2, '#17324f', { x: -0.09, y: 0.33, z: 0.21, rz: 0.12, rx: -0.18 })
      .cap(0.019, 0.14, '#17324f', { x: 0.1, y: 0.35, z: 0.2, rz: -0.12, rx: -0.18 });
    this.torso.add(steth.mesh(this.gloss));
    const chest = new Kit();
    chest
      .cyl(0.055, 0.055, 0.03, '#e9f1f7', { x: -0.075, y: 0.2, z: 0.245, rx: Math.PI / 2 })
      .cyl(0.03, 0.04, 0.03, '#ffffff', { x: -0.075, y: 0.2, z: 0.262, rx: Math.PI / 2 });
    this.torso.add(chest.mesh(mats.metal()));
    // Coat tails that swing out behind.
    this.tail = new THREE.Group();
    this.tail.position.set(0, -0.12, -0.2);
    for (const s of [-1, 1]) {
      const flap = new THREE.Mesh(geo.box(0.22, 0.26, 0.035, 0.016), this.coatMat);
      flap.position.set(s * 0.115, -0.1, -0.02);
      flap.rotation.z = s * 0.1;
      this.tail.add(flap);
    }
    this.torso.add(this.tail);

    // ----- Arms -----
    this.arms = [-1, 1].map((s) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.25, 0.36, 0);
      const sleeve = new THREE.Mesh(geo.capsule(0.085, 0.17), this.coatMat);
      sleeve.position.y = -0.11;
      shoulder.add(sleeve);
      const hand = new Kit();
      hand
        .cyl(0.088, 0.09, 0.05, c.trim, { y: -0.225 })
        .ball(0.095, c.skin, { y: -0.31, sy: 1.05 })
        .ball(0.04, c.skin, { y: -0.29, z: 0.075, x: s * -0.03 });
      shoulder.add(hand.mesh(this.toy));
      this.torso.add(shoulder);
      return shoulder;
    });

    // ----- Head -----
    this.head = new THREE.Group();
    this.head.position.y = 0.53;
    this.torso.add(this.head);
    const face = new Kit();
    face.ball(0.335, c.skin, { y: 0.27, sy: 0.96, sz: 0.94, seg: 28 });
    face.ball(0.075, c.skin, { x: -0.33, y: 0.25, sx: 0.6 }).ball(0.075, c.skin, { x: 0.33, y: 0.25, sx: 0.6 });
    const nose = new THREE.Color(c.skin).offsetHSL(-0.01, 0.06, -0.05).getStyle();
    face.ball(0.062, nose, { y: 0.225, z: 0.33 });
    const blush = new THREE.Color(c.skin).lerp(new THREE.Color('#ff5a4d'), 0.35).getStyle();
    for (const s of [-1, 1]) face.ball(0.055, blush, { x: s * 0.2, y: 0.165, z: 0.262, sz: 0.3 });
    face.ring(0.075, 0.014, '#7a2c2c', { y: 0.155, z: 0.297, arc: Math.PI, rz: Math.PI, rx: 0.25 });
    this.head.add(face.mesh(this.toy));
    this.eyes = new THREE.Group();
    this.eyes.position.set(0, 0.3, 0);
    const e = new Kit();
    for (const s of [-1, 1]) {
      e.ball(0.075, '#ffffff', { x: s * 0.115, z: 0.272, sz: 0.5, sy: 1.25 });
      e.ball(0.046, '#1b2a3f', { x: s * 0.108, y: -0.004, z: 0.302, sz: 0.4, sy: 1.25 });
      e.ball(0.016, '#ffffff', { x: s * 0.108 + 0.016, y: 0.026, z: 0.32, seg: 8 });
    }
    this.eyes.add(e.mesh(this.gloss));
    this.head.add(this.eyes);
    const hair = new Kit();
    for (const s of [-1, 1])
      hair.cap(0.018, 0.075, c.hair, { x: s * 0.118, y: 0.425, z: 0.285, rz: Math.PI / 2 - s * 0.16, rx: 0.2 });
    hair.add(geo.dome(0.352, 1.45, 24), c.hair, { y: 0.29, rx: -0.5, sz: 0.97 });
    if (c.style === 'quiff') {
      hair
        .ball(0.15, c.hair, { y: 0.585, z: 0.17, x: -0.05, sx: 1.4, sy: 0.85, rz: 0.2 })
        .ball(0.12, c.hair, { y: 0.61, z: 0.13, x: 0.12, sx: 1.1 })
        .ball(0.13, c.hair, { y: 0.6, z: 0.0, x: -0.02, sx: 1.6, sy: 0.7 });
    } else if (c.style === 'bun') {
      hair.ball(0.15, c.hair, { y: 0.68, z: -0.1 }).ring(0.09, 0.03, '#ffd34d', { y: 0.59, z: -0.08, rx: Math.PI / 2 - 0.4 });
      hair
        .ball(0.13, c.hair, { x: -0.16, y: 0.5, z: 0.18, sx: 1.2, sy: 0.7, rz: 0.5 })
        .ball(0.12, c.hair, { x: 0.13, y: 0.52, z: 0.18, sx: 1.2, sy: 0.7, rz: -0.4 });
      for (const s of [-1, 1]) hair.cap(0.045, 0.12, c.hair, { x: s * 0.31, y: 0.2, z: 0.07 });
    } else {
      hair.ball(0.12, c.hair, { y: 0.57, z: 0.14, sx: 1.9, sy: 0.6 });
      hair.add(geo.dome(0.3, 1.25, 22), c.hair, { y: 0.2, z: 0.03, rx: Math.PI - 0.35, sz: 0.98, sy: 0.92 });
      hair
        .cap(0.034, 0.1, c.hair, { x: -0.05, y: 0.18, z: 0.325, rz: 1.35 })
        .cap(0.034, 0.1, c.hair, { x: 0.05, y: 0.18, z: 0.325, rz: -1.35 });
    }
    this.head.add(hair.mesh(this.toy));
    if (c.specs) {
      const specs = new Kit();
      for (const s of [-1, 1])
        specs
          .ring(0.1, 0.014, '#152033', { x: s * 0.118, y: 0.3, z: 0.325 })
          .cap(0.01, 0.24, '#152033', { x: s * 0.27, y: 0.31, z: 0.2, rx: Math.PI / 2, rz: s * 0.45 });
      specs.cap(0.012, 0.03, '#152033', { y: 0.31, z: 0.34, rz: Math.PI / 2 });
      this.head.add(specs.mesh(this.gloss));
    }

    // ----- Power-up dressing -----
    const blaster = new Kit();
    blaster
      .box(0.13, 0.15, 0.34, '#24c77a', { r: 0.05 })
      .cyl(0.055, 0.065, 0.16, '#ffffff', { z: 0.23, rx: Math.PI / 2 })
      .cap(0.055, 0.1, '#ff5a5a', { y: 0.12, z: -0.02, rx: Math.PI / 2 });
    this.blaster = blaster.mesh(this.gloss);
    this.blaster.position.set(0, -0.33, 0.12);
    this.blaster.visible = false;
    this.arms[1].add(this.blaster);
    this.aura = new THREE.PointLight('#ffd34d', 0, 7, 1.6);
    this.aura.position.set(0, 0.9, 0.8);
    this.group.add(this.aura);
  }

  setSuit(suit) {
    if (this.suit === suit) return;
    this.suit = suit;
    this.blaster.visible = suit === 'pills';
    this.boots.forEach((b) => {
      b.visible = suit === 'boots';
    });
    this.coatMat.color.set(suit === 'pills' ? '#7ff0b4' : suit === 'boots' ? '#ffd9a8' : this.spec.coat);
  }

  punch(amount) {
    this.squashV += amount;
  }

  /** `p` is the simulated player. Extra poses: 'map', 'cheer'. */
  update(p, dt, { pose = null, swim = false, ride = false } = {}) {
    this.time += dt;
    const t = this.time;
    this.setSuit(p.suit);
    const speed = Math.abs(p.vx || 0);
    const air = !p.onGround && p.state === 'play' && !swim;
    const cheering = pose === 'cheer' || p.state === 'win';

    // Turn to face the way we're going, or three-quarters to camera at rest.
    const facing = p.face >= 0 ? 1 : -1;
    const target = cheering || p.state === 'dead' ? 0 : facing * (speed > 0.6 || air || swim ? 1.02 : 0.66);
    this.turn = damp(this.turn, target, 16, dt);
    this.tilt.rotation.y = this.turn;

    // Springy squash and stretch.
    const stretch = air ? 1 + Math.min(0.16, Math.abs(p.vy) * 0.007) : 1;
    this.squashV += (stretch - this.squash) * 260 * dt;
    this.squashV *= Math.exp(-14 * dt);
    this.squash = Math.max(0.55, Math.min(1.35, this.squash + this.squashV * dt));
    this.scale = damp(this.scale, p.suit === 'none' ? 1 : 1.18, 10, dt);
    this.group.scale.set(this.scale / Math.sqrt(this.squash), this.scale * this.squash, this.scale / Math.sqrt(this.squash));

    // Blink now and then.
    this.blink -= dt;
    if (this.blink < 0) this.blink = 1.6 + ((t * 7.3) % 3);
    this.eyes.scale.y = damp(this.eyes.scale.y, this.blink < 0.11 ? 0.08 : 1, 40, dt);

    let legA = 0;
    let legB = 0;
    let armA = 0.1;
    let armB = 0.1;
    let spread = 0.18;
    let lean = 0;
    let bob = 0;
    let footA = 0;
    let footB = 0;
    let headX = 0;
    let spin = 0;
    if (cheering) {
      const hop = Math.abs(Math.sin(t * 7));
      bob = hop * 0.18;
      armA = armB = -2.9 + Math.sin(t * 14) * 0.15;
      spread = 0.35;
      legA = -hop * 0.4;
      legB = hop * 0.3;
      headX = -0.15;
    } else if (p.state === 'dead') {
      armA = armB = -2.6;
      spread = 0.6;
      legA = 0.5;
      legB = -0.5;
      spin = Math.min(1, Math.max(0, p.t - 0.45)) * 5;
    } else if (p.state === 'goal' && !p.walkT) {
      armA = armB = -1.9;
      spread = -0.1;
      legA = legB = -0.9;
      footA = footB = 0.6;
    } else if (swim) {
      this.stride += dt * (5 + speed * 0.9);
      const k = Math.sin(this.stride);
      lean = 0.95 - Math.max(-0.5, Math.min(0.5, p.vy * 0.07));
      legA = k * 0.6;
      legB = -k * 0.6;
      armA = -1.6 + Math.sin(this.stride * 0.6) * 1.1;
      armB = -1.6 - Math.sin(this.stride * 0.6) * 1.1;
      headX = -0.6;
      spread = 0.3;
    } else if (ride) {
      lean = 0.3;
      armA = armB = -1.2;
      legA = -0.8 + Math.sin(t * 12) * 0.45;
      legB = -0.8 - Math.sin(t * 12) * 0.45;
      bob = 0.25;
      headX = -0.25;
      spread = 0.02;
      if (air) {
        legA = legB = -1;
      }
    } else if (p.pound) {
      legA = legB = -1.5;
      armA = armB = -2.4;
      spread = 0.7;
      lean = 0.2;
    } else if (p.wall) {
      armA = armB = -1.7;
      legA = -0.9;
      legB = 0.4;
      lean = -0.12;
      spread = 0.05;
    } else if (air) {
      const up = p.vy > 0;
      armA = up ? -2.6 : -1.9;
      armB = up ? 0.7 : -0.6;
      legA = up ? -1.0 : -0.4;
      legB = up ? 0.6 : 0.45;
      footA = 0.3;
      footB = 0.5;
      lean = up ? 0.06 : -0.05;
      spread = up ? 0.15 : 0.55;
      headX = up ? -0.18 : 0.12;
      if (p.spin > 0) spin = (1 - p.spin / 0.45) * Math.PI * 2;
    } else if (speed > 0.6 || p.walkT) {
      this.stride += dt * (5 + speed * 1.75);
      const k = Math.sin(this.stride);
      const amp = Math.min(1.15, 0.45 + speed * 0.075);
      legA = -k * amp;
      legB = k * amp;
      armA = k * amp * 1.05;
      armB = -k * amp * 1.05;
      footA = Math.max(0, k) * 0.6;
      footB = Math.max(0, -k) * 0.6;
      bob = Math.abs(Math.cos(this.stride)) * 0.06 * amp;
      lean = speed * 0.022;
      headX = -lean * 0.6;
      spread = 0.22;
    } else {
      const breathe = Math.sin(t * 2.4);
      bob = breathe * 0.01;
      armA = 0.06 + breathe * 0.04;
      armB = 0.06 + breathe * 0.04;
      headX = Math.sin(t * 0.9) * 0.05;
    }
    if (p.fireT > 0.02) armB = -1.55;
    const q = 1 - Math.exp(-24 * dt);
    const set = (obj, x) => {
      obj.rotation.x = lerp(obj.rotation.x, x, q);
    };
    set(this.legs[0].hip, legA);
    set(this.legs[1].hip, legB);
    set(this.legs[0].foot, footA);
    set(this.legs[1].foot, footB);
    set(this.arms[0], armA);
    set(this.arms[1], armB);
    this.arms[0].rotation.z = lerp(this.arms[0].rotation.z, -spread, q);
    this.arms[1].rotation.z = lerp(this.arms[1].rotation.z, spread, q);
    set(this.head, headX);
    this.head.rotation.z = Math.sin(t * 1.3) * 0.025;
    this.torso.position.y = 0.48 + bob;
    this.tilt.rotation.x = spin ? 0 : lerp(this.tilt.rotation.x, lean, q);
    // Flips turn about the middle of the body rather than the feet.
    if (spin) {
      this.tilt.position.y = 0.75 - Math.cos(spin) * 0.75;
      this.tilt.rotation.x = spin;
    } else this.tilt.position.y = lerp(this.tilt.position.y, 0, q);
    set(
      this.tail,
      0.12 + Math.min(1, speed * 0.075) + (air ? Math.max(-0.2, -p.vy * 0.05) : 0) + Math.sin(t * 9) * 0.05 * Math.min(1, speed),
    );

    // Power Hour glow, and the flicker after a knock.
    const power = p.powerHour > 0;
    const flash = power && (p.powerHour > 2 || Math.floor(t * 10) % 2);
    for (const m of this.materials) {
      if (flash) {
        m.emissive.setHSL((t * 0.9) % 1, 1, 0.42);
        m.emissiveIntensity = 0.55;
      } else m.emissiveIntensity = 0;
    }
    this.aura.intensity = flash ? 12 : p.magnet > 0 ? 4 + Math.sin(t * 8) * 2 : 0;
    this.aura.color.set(power ? '#ffd34d' : '#ff5ab4');
    this.group.visible = !(p.inv > 0 && !power && p.state === 'play' && Math.floor(t * 16) % 2);
  }

  dispose() {
    this.materials.forEach((m) => m.dispose());
    this.group.traverse((o) => {
      if (o.isMesh) o.geometry.dispose();
    });
  }
}
