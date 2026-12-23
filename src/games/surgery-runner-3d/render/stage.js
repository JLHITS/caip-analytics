import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/** Final grade: colour, vignette, hit flash and the map's miniature look. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.32 },
    uSat: { value: 1.12 },
    uTilt: { value: 0 },
    uFocus: { value: 0.46 },
    uTexel: { value: new THREE.Vector2() },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color('#ffffff') },
    uSplit: { value: 0 },
    uGloom: { value: 0 },
    uHold: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVignette,uSat,uTilt,uFocus,uFlash,uSplit,uGloom,uHold; uniform vec2 uTexel; uniform vec3 uFlashColor; varying vec2 vUv;
    void main(){
      vec3 c; float d=abs(vUv.y-uFocus); float b=uTilt*smoothstep(.13,.55,d);
      if(b>.02){ c=vec3(0.); float w=0.; for(int i=0;i<16;i++){ float a=float(i)*2.39996; float r=sqrt((float(i)+.5)/16.); vec2 o=vec2(cos(a),sin(a))*r*b*9.; vec3 s=texture2D(tDiffuse,vUv+o*uTexel).rgb; float k=.35+dot(s,vec3(.33)); c+=s*k; w+=k; } c/=w; }
      else c=texture2D(tDiffuse,vUv).rgb;
      if(uSplit>.001){ vec2 o=(vUv-.5)*uSplit; c.r=texture2D(tDiffuse,vUv+o).r; c.b=texture2D(tDiffuse,vUv-o).b; }
      float l=dot(c,vec3(.299,.587,.114)); c=mix(vec3(l),c,uSat); c=mix(c,c*c*(3.-2.*c),.18);
      // Hard mode drains the world, but spares skin, coins and the brightest colours.
      if(uGloom>0.){ float hi=max(c.r,max(c.g,c.b)); float s=(hi-min(c.r,min(c.g,c.b)))/max(hi,.001); float m=dot(c,vec3(.299,.587,.114)); c=mix(c,mix(vec3(m)*vec3(.9,.98,1.08),c,mix(.14,.66,max(smoothstep(.5,.95,s),smoothstep(.1,.34,c.r-c.b))))*.94,uGloom); }
      if(uHold>0.) c=mix(c,vec3(dot(c,vec3(.299,.587,.114)))*vec3(1.,.82,1.3),uHold*.55);
      vec2 q=vUv-.5; c*=1.-uVignette*smoothstep(.22,.86,dot(q,q)*2.4); c=mix(c,uFlashColor,uFlash); gl_FragColor=vec4(c,1.);
    }`,
};

export const TIERS = {
  high: { dpr: 2, post: true, samples: 4, shadow: 2048, detail: 1 },
  medium: { dpr: 1.35, post: true, samples: 2, shadow: 1024, detail: 0.7 },
  low: { dpr: 1, post: false, samples: 0, shadow: 0, detail: 0.35 },
};

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2'));
  } catch {
    return false;
  }
}

/** Guess a sensible starting point; the frame timer corrects it if wrong. */
export function guessTier() {
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  return touch || cores < 8 ? 'medium' : 'high';
}

export class Stage {
  constructor(canvas, { quality = 'auto', onTier } = {}) {
    this.canvas = canvas;
    this.auto = quality === 'auto';
    this.tier = this.auto ? guessTier() : quality;
    this.onTier = onTier;
    // Anti-aliasing here only matters on the low tier, which skips the composer.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.targets = new Map();
    this.samples = [];
    this.flash = 0;
    this.shake = 0;
    this.split = 0;
    this.hold = 0;
    this.w = 1;
    this.h = 1;
    this.applyTier();
  }

  get settings() {
    return TIERS[this.tier];
  }

  setQuality(quality) {
    this.auto = quality === 'auto';
    const tier = this.auto ? guessTier() : quality;
    if (tier !== this.tier) {
      this.tier = tier;
      this.applyTier();
    }
  }

  applyTier() {
    const s = this.settings;
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, s.dpr));
    r.shadowMap.enabled = s.shadow > 0;
    r.shadowMap.needsUpdate = true;
    this.composer?.dispose();
    this.bloom?.dispose();
    this.composer = null;
    if (s.post) {
      const target = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: s.samples });
      this.composer = new EffectComposer(r, target);
      this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
      this.bloom = new UnrealBloomPass(new THREE.Vector2(8, 8), 0.4, 0.6, 0.9);
      this.grade = new ShaderPass(GradeShader);
      [this.renderPass, this.bloom, new OutputPass(), this.grade].forEach((p) => this.composer.addPass(p));
    }
    this.resize(this.w, this.h);
    if (this.view) this.useView(this.view);
    this.onTier?.(this.tier);
  }

  resize(w, h) {
    this.w = Math.max(1, Math.round(w));
    this.h = Math.max(1, Math.round(h));
    this.renderer.setSize(this.w, this.h, false);
    if (this.composer) {
      const ratio = this.renderer.getPixelRatio();
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(this.w, this.h);
      this.grade.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    }
    this.view?.resize?.(this.w, this.h);
  }

  /** A view is { scene, camera, look, update(dt), resize(w,h) }. */
  useView(view) {
    this.view = view;
    const look = view.look || {};
    this.renderer.toneMappingExposure = look.exposure ?? 1;
    this.hold = 0;
    // With no grading pass on the low tier, the browser greys the picture instead.
    this.canvas.style.filter = look.gloom && !this.composer ? 'grayscale(.62) brightness(.86) contrast(1.06)' : '';
    if (this.composer) {
      this.renderPass.scene = view.scene;
      this.renderPass.camera = view.camera;
      this.bloom.strength = look.bloom ?? 0.35;
      this.bloom.threshold = look.threshold ?? 0.92;
      this.bloom.radius = 0.55;
      const u = this.grade.uniforms;
      u.uTilt.value = look.tilt ?? 0;
      u.uSat.value = look.saturation ?? 1.1;
      u.uVignette.value = look.vignette ?? 0.3;
      u.uFocus.value = look.focus ?? 0.46;
      u.uGloom.value = look.gloom ?? 0;
    }
    view.scene.traverse((o) => {
      if (o.isDirectionalLight && o.userData.sun) this.setupSun(o);
    });
    view.resize?.(this.w, this.h);
    this.samples.length = 0;
  }

  setupSun(sun) {
    const size = this.settings.shadow;
    sun.castShadow = size > 0;
    if (size && sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  }

  /** A blurred reflection map of a small scene. Hand it back to release(). */
  environment(scene) {
    const target = this.pmrem.fromScene(scene, 0.03);
    this.targets.set(target.texture, target);
    return target.texture;
  }

  release(texture) {
    this.targets.get(texture)?.dispose();
    this.targets.delete(texture);
  }

  render(dt) {
    if (!this.view) return;
    const u = this.grade?.uniforms;
    this.flash = Math.max(0, this.flash - dt * 2.6);
    this.split = Math.max(0, this.split - dt * 0.03);
    if (u) {
      u.uFlash.value = this.flash * 0.55;
      u.uSplit.value = this.split;
      u.uHold.value = this.hold;
    }
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.view.scene, this.view.camera);
  }

  /** Step the quality down when frames run long. Never steps up mid-game. */
  measure(ms) {
    if (!this.auto || ms > 250) return;
    this.samples.push(ms);
    if (this.samples.length < 100) return;
    const sorted = [...this.samples].sort((a, b) => a - b);
    this.samples.length = 0;
    if (sorted[50] > 23 && this.tier !== 'low') {
      this.tier = this.tier === 'high' ? 'medium' : 'low';
      this.applyTier();
    }
  }

  dispose() {
    this.composer?.dispose();
    this.bloom?.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    this.view = null;
  }
}
