import * as THREE from 'three';
import { rng } from './kit.js';

/** One pool of soft, coloured sprites for every spark, puff and confetti. */
const VERT = `
attribute float aSize; attribute vec4 aColor; attribute float aKind; attribute float aSpin;
varying vec4 vColor; varying float vKind; varying float vSpin; uniform float uScale;
void main(){ vColor=aColor; vKind=aKind; vSpin=aSpin; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=min(180.,aSize*uScale/-mv.z); }`;
const FRAG = `
varying vec4 vColor; varying float vKind; varying float vSpin;
void main(){
  vec2 p=gl_PointCoord*2.-1.; float c=cos(vSpin),s=sin(vSpin); p=mat2(c,-s,s,c)*p; float a;
  if(vKind<.5){ a=smoothstep(1.,.0,length(p)); a*=a; }
  else if(vKind<1.5){ a=step(abs(p.x),.62)*step(abs(p.y),abs(sin(vSpin*1.7))*.55+.12); }
  else if(vKind<2.5){ float r=length(p); float k=pow(max(0.,1.-abs(p.x)),7.)+pow(max(0.,1.-abs(p.y)),7.); a=clamp(k*(1.-r)+smoothstep(.35,.0,r),0.,1.); }
  else { a=smoothstep(1.,.78,length(p))*(.35+.65*smoothstep(.3,1.,length(p))); }
  if(a<.02) discard; gl_FragColor=vec4(vColor.rgb,vColor.a*a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
export const KIND = { soft: 0, confetti: 1, spark: 2, bubble: 3 };
const C = new THREE.Color();

export class Particles {
  constructor(max = 700) {
    this.max = max;
    this.next = 0;
    this.live = [];
    this.pool = Array.from({ length: max }, () => ({ life: 0 }));
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.col = new Float32Array(max * 4);
    this.kind = new Float32Array(max);
    this.spin = new Float32Array(max);
    const attr = (name, a, n) => g.setAttribute(name, new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage));
    attr('position', this.pos, 3);
    attr('aSize', this.size, 1);
    attr('aColor', this.col, 4);
    attr('aKind', this.kind, 1);
    attr('aSpin', this.spin, 1);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 600 } },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.random = rng(99);
  }

  emit(o) {
    const p = this.pool[this.next];
    this.next = (this.next + 1) % this.max;
    Object.assign(
      p,
      {
        x: 0,
        y: 0,
        z: 0.4,
        vx: 0,
        vy: 0,
        vz: 0,
        g: 0,
        drag: 0,
        size: 0.3,
        grow: 0,
        life: 0.6,
        color: '#ffffff',
        alpha: 1,
        kind: 0,
        spin: 0,
        vs: 0,
        boost: 1,
      },
      o,
    );
    p.max = p.life;
    C.set(p.color);
    p.r = C.r * p.boost;
    p.gn = C.g * p.boost;
    p.b = C.b * p.boost;
  }

  burst(n, o) {
    const r = this.random;
    for (let i = 0; i < n; i++) {
      const a = (o.from ?? 0) + r() * ((o.to ?? Math.PI * 2) - (o.from ?? 0));
      const s = (o.speed ?? 5) * (0.45 + r() * 0.75);
      this.emit({
        ...o,
        color: Array.isArray(o.color) ? o.color[Math.floor(r() * o.color.length)] : o.color,
        x: o.x + (r() - 0.5) * (o.spread ?? 0.2),
        y: o.y + (r() - 0.5) * (o.spread ?? 0.2),
        z: (o.z ?? 0.5) + (r() - 0.5) * (o.depth ?? 0.8),
        vx: Math.cos(a) * s + (o.vx || 0),
        vy: Math.sin(a) * s + (o.vy || 0),
        vz: (r() - 0.3) * s * 0.4,
        size: (o.size ?? 0.3) * (0.6 + r() * 0.8),
        life: (o.life ?? 0.7) * (0.7 + r() * 0.6),
        spin: r() * 6,
        vs: (r() - 0.5) * (o.vs ?? 12),
      });
    }
  }

  update(dt, scale) {
    this.material.uniforms.uScale.value = scale;
    for (let i = 0; i < this.max; i++) {
      const p = this.pool[i];
      if (p.life <= 0) {
        this.size[i] = 0;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      p.life -= dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vy = p.vy * d - p.g * dt;
      p.vz *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      p.spin += p.vs * dt;
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
      this.size[i] = Math.max(0, p.size);
      this.kind[i] = p.kind;
      this.spin[i] = p.spin;
      this.col[i * 4] = p.r;
      this.col[i * 4 + 1] = p.gn;
      this.col[i * 4 + 2] = p.b;
      this.col[i * 4 + 3] = p.alpha * Math.min(1, (p.life / p.max) * 2);
    }
    for (const a of Object.values(this.points.geometry.attributes)) a.needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

/** Weather that wraps around the camera and runs entirely on the GPU. */
export function makeWeather(kind) {
  const W = {
    pollen: { n: 90, size: 0.1, color: '#fff7c8', v: [0.5, 0.18], sway: 0.8, alpha: 0.75, add: true },
    dust: { n: 160, size: 0.08, color: '#ffe2ae', v: [0.2, -0.12], sway: 0.7, alpha: 0.6, add: true },
    snow: { n: 520, size: 0.17, color: '#ffffff', v: [-2.4, -3.4], sway: 0.9, alpha: 0.92 },
    blizzard: { n: 1100, size: 0.16, color: '#f0f6ff', v: [-9, -4.6], sway: 0.6, alpha: 0.9 },
    embers: { n: 230, size: 0.13, color: '#ff8a2a', v: [0.6, 1.8], sway: 1.2, alpha: 1, add: true, boost: 2.4 },
    paper: { n: 80, size: 0.32, color: '#fffaf0', v: [1.1, -0.7], sway: 1.6, alpha: 0.95, kind: 1 },
    cells: { n: 150, size: 0.26, color: '#ffc0c0', v: [2.4, 0.2], sway: 0.8, alpha: 0.4, kind: 3 },
    rain: { n: 760, size: 1.05, color: '#c9d8e6', v: [-4.2, -25], sway: 0, alpha: 0.5, kind: 4 },
    drizzle: { n: 420, size: 0.8, color: '#c9d8e6', v: [-1.6, -17], sway: 0, alpha: 0.36, kind: 4 },
    stars: { n: 60, size: 0.09, color: '#ffe9b0', v: [0.2, 0.3], sway: 0.6, alpha: 0.8, add: true },
  }[kind];
  if (!W) return null;
  const r = rng(5);
  const pos = new Float32Array(W.n * 3);
  const seed = new Float32Array(W.n);
  for (let i = 0; i < W.n; i++) {
    pos[i * 3] = r() * 44;
    pos[i * 3 + 1] = r() * 26;
    pos[i * 3 + 2] = r() * 16 - 11;
    seed[i] = r();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const color = new THREE.Color(W.color).multiplyScalar(W.boost || 1);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector2() },
      uScale: { value: 600 },
      uDrift: { value: 0 },
      uV: { value: new THREE.Vector2(...W.v) },
      uColor: { value: color },
      uAlpha: { value: W.alpha },
      uSize: { value: W.size },
      uSway: { value: W.sway },
      uKind: { value: W.kind || 0 },
      uLean: { value: Math.atan2(W.v[0], -W.v[1]) },
    },
    vertexShader: `attribute float aSeed; uniform float uTime,uScale,uSize,uSway,uDrift; uniform vec2 uCam,uV; varying float vSeed; varying float vT;
      void main(){ vec3 p=position; vSeed=aSeed; vT=uTime*(2.+aSeed*4.)+aSeed*40.; float k=.6+aSeed*.8;
      p.xy+=uV*uTime*k; p.x+=uDrift; p.x+=sin(uTime*(.6+aSeed)+aSeed*30.)*uSway; p.y+=cos(uTime*(.5+aSeed)+aSeed*50.)*uSway*.4;
      vec2 b=vec2(44.,26.); p.xy=mod(p.xy-uCam+b*.5,b)-b*.5+uCam; vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; gl_PointSize=min(90.,uSize*k*uScale/-mv.z); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha,uKind,uLean; varying float vSeed; varying float vT;
      void main(){ vec2 p=gl_PointCoord*2.-1.; float c=cos(vT),s=sin(vT); float r=length(p); float a;
      if(uKind<.5) a=pow(smoothstep(1.,0.,r),1.6); else if(uKind<1.5){ p=mat2(c,-s,s,c)*p; a=step(abs(p.x),.6)*step(abs(p.y),abs(sin(vT*.7))*.7+.05); } else if(uKind>3.5){ float q=cos(uLean),z=sin(uLean); p=mat2(q,-z,z,q)*p; a=smoothstep(.055,.0,abs(p.x))*smoothstep(1.,.3,abs(p.y)); } else a=smoothstep(1.,.85,r)*(.25+.75*smoothstep(.2,.95,r));
      if(a<.02) discard; gl_FragColor=vec4(uColor,a*uAlpha*(.55+.45*vSeed));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: W.add ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  points.renderOrder = 4;
  let drift = 0;
  return {
    points,
    update(t, cam, scale, wind = 0, dt = 0) {
      drift += wind * dt * 0.7;
      const u = material.uniforms;
      u.uTime.value = t;
      u.uDrift.value = drift;
      u.uCam.value.set(cam.x, cam.y);
      u.uScale.value = scale;
    },
    dispose() {
      g.dispose();
      material.dispose();
    },
  };
}
