import * as THREE from 'three';
import { Kit, geo, mats, rng } from './kit.js';
import { textTexture, painted } from './textures.js';

/** Look and backdrop for each region. */
export const THEMES = {
  village: {
    sky: { top: '#1f7fe0', mid: '#86cdff', low: '#fff0cf', sun: [-0.42, 0.34, -0.84], sunColor: '#fff4d0', clouds: 0.62 },
    fog: ['#bfe3fb', 40, 185],
    sun: ['#fff0cf', 3.5, [-9, 17, 13]],
    hemi: ['#cfeaff', '#7fbf63', 1.25],
    body: 'soil',
    cap: { kind: 'grass', color: '#5fc043', drip: '#4fae36' },
    weather: 'pollen',
    shelf: ['#c98d50', '#8d5a2c'],
    look: { exposure: 0.8, bloom: 0.26, threshold: 1.15, saturation: 1.08, vignette: 0.14 },
  },
  clinic: {
    sky: { top: '#8fc4d8', mid: '#bfe3ea', low: '#eef7f7', clouds: 0 },
    fog: ['#9fd0d8', 34, 150],
    sun: ['#fff1d8', 1.9, [-5, 18, 14]],
    hemi: ['#e6f6ff', '#5f9aa0', 0.72],
    env: 0.24,
    body: 'panel',
    cap: { kind: 'lino', color: '#cfe3e6', drip: '#12a08f' },
    weather: 'dust',
    shelf: ['#f0c27a', '#19a898'],
    look: { exposure: 1.12, bloom: 0.26, threshold: 1.12, saturation: 1.08, vignette: 0.2 },
  },
  archive: {
    sky: { top: '#0b0a14', mid: '#1a1420', low: '#2e1f1c', clouds: 0 },
    fog: ['#1b1418', 16, 58],
    sun: ['#ffd9a0', 0.75, [-4, 16, 12]],
    hemi: ['#6a6590', '#3b2a1e', 0.55],
    body: 'strata',
    cap: { kind: 'wood', color: '#8a5a30', drip: '#5f3c1e' },
    weather: 'dust',
    shelf: ['#a06c3a', '#6b431f'],
    lamps: true,
    look: { exposure: 1.25, bloom: 0.55, threshold: 0.85, saturation: 1.0, vignette: 0.55 },
  },
  tower: {
    sky: { top: '#3b2a7a', mid: '#f0719a', low: '#ffd28a', sun: [-0.3, 0.12, -0.95], sunColor: '#ffe6a8', clouds: 0.7 },
    fog: ['#f2a48f', 36, 150],
    sun: ['#ffd7a0', 3.2, [-10, 13, 12]],
    hemi: ['#ffc9d8', '#a77cc0', 1.15],
    body: 'strata',
    cap: { kind: 'paper', color: '#fff8ea', drip: '#e8d8b8' },
    weather: 'paper',
    shelf: ['#fff6e2', '#d8604f'],
    look: { exposure: 0.84, bloom: 0.3, threshold: 1.1, saturation: 1.0, vignette: 0.22 },
  },
  blood: {
    sky: { top: '#3a0614', mid: '#8a1428', low: '#a3202e', clouds: 0 },
    fog: ['#7a1022', 14, 62],
    sun: ['#ffc2a8', 2.3, [-5, 15, 13]],
    hemi: ['#ff9d8f', '#7a1230', 1.05],
    body: 'flesh',
    cap: { kind: 'flesh', color: '#f0747a', drip: '#d84c58' },
    block: ['fur', '#ffcf6b'],
    weather: 'cells',
    shelf: ['#ffd9b8', '#f07a6a'],
    look: { exposure: 1.02, bloom: 0.42, threshold: 0.9, saturation: 1.0, vignette: 0.45 },
  },
  coldchain: {
    sky: { top: '#0e3f7d', mid: '#4aa8e0', low: '#d8f4ff', clouds: 0 },
    fog: ['#5fb0e0', 28, 120],
    sun: ['#f2fbff', 2.0, [-7, 17, 12]],
    hemi: ['#bfe6ff', '#2f78b8', 0.8],
    env: 0.26,
    body: 'ice',
    cap: { kind: 'snow', color: '#f0f7fc', drip: '#cfe9f8', icicles: true },
    block: ['ice', '#d5f1ff'],
    weather: 'snow',
    shelf: ['#dff2fb', '#7fb6d6'],
    look: { exposure: 1.06, bloom: 0.3, threshold: 1.12, saturation: 1.06, vignette: 0.18 },
  },
  rooftops: {
    sky: { top: '#0d1240', mid: '#4a3a9a', low: '#ff9a6a', stars: 1, moon: [0.32, 0.42, -0.85], clouds: 0.35 },
    fog: ['#6a4f9a', 34, 140],
    sun: ['#ffc7a0', 1.9, [-9, 14, 12]],
    hemi: ['#a9a4ff', '#6b4a6e', 1.05],
    body: 'brick',
    cap: { kind: 'slate', color: '#5a6a92', drip: '#46547a' },
    weather: 'stars',
    shelf: ['#c96a4a', '#7a3f35'],
    look: { exposure: 1.08, bloom: 0.55, threshold: 0.86, saturation: 1.06 },
  },
  pharmacy: {
    sky: { top: '#0c3a3f', mid: '#1c7f78', low: '#a8f0cf', clouds: 0 },
    fog: ['#2f8f86', 26, 92],
    sun: ['#fff4dc', 2.0, [-6, 17, 13]],
    hemi: ['#c8fff0', '#2c6f70', 0.8],
    env: 0.28,
    body: 'steel',
    cap: { kind: 'lino', color: '#cfe6dd', drip: '#1fbf7a' },
    weather: 'dust',
    shelf: ['#d2e8df', '#1fbf7a'],
    look: { exposure: 0.92, bloom: 0.22, threshold: 1.25, saturation: 1.06, vignette: 0.26 },
  },
  storm: {
    sky: { top: '#141c38', mid: '#3d5380', low: '#a9bcd6', clouds: 0.95, dark: 1 },
    fog: ['#8398b8', 22, 92],
    sun: ['#dbe8ff', 1.9, [-8, 16, 11]],
    hemi: ['#c2d5f5', '#5d7093', 1.15],
    body: 'soil',
    bodyTint: '#8ea0c0',
    cap: { kind: 'snow', color: '#f3f8ff', drip: '#e2edfa', icicles: true },
    weather: 'blizzard',
    shelf: ['#8a6a50', '#5a4334'],
    look: { exposure: 0.9, bloom: 0.36, threshold: 1.08, saturation: 1.04, vignette: 0.36 },
  },
  keep: {
    sky: { top: '#10051c', mid: '#471238', low: '#ff5a24', clouds: 0.8, dark: 1 },
    fog: ['#4d1430', 20, 86],
    sun: ['#ffb48a', 1.9, [-7, 15, 12]],
    hemi: ['#b08be0', '#8a2a1a', 0.95],
    body: 'cabinet',
    block: ['steel', '#a898cc'],
    cap: { kind: 'stone', color: '#8877a8', drip: '#5f5080' },
    weather: 'embers',
    shelf: ['#7a6a9c', '#4a3c66'],
    look: { exposure: 1.16, bloom: 0.62, threshold: 0.84, saturation: 1.04, vignette: 0.48 },
  },
};

const GREY = new THREE.Color();
/** Wash a colour out: `keep` is how much of it survives, `light` how bright. */
const wash = (hex, keep = 0.3, light = 0.8) => {
  GREY.set(hex);
  const l = GREY.r * 0.3 + GREY.g * 0.59 + GREY.b * 0.11;
  GREY.setRGB(
    (l * 0.93 + (GREY.r - l * 0.93) * keep) * light,
    (l + (GREY.g - l) * keep) * light,
    (l * 1.1 + (GREY.b - l * 1.1) * keep) * light,
  );
  return `#${GREY.getHexString()}`;
};

/** Hard mode's version of a theme: the same place, on a wet Monday in February. */
export function gloomy(theme) {
  const outdoors = theme.sky.clouds > 0;
  const night = theme.look.threshold < 0.9;
  const day = outdoors && !night;
  const sky = outdoors
    ? {
        top: night ? '#1c232c' : '#39434f',
        mid: night ? '#343d48' : '#5d6874',
        low: night ? '#59636d' : '#8b949c',
        clouds: 1,
        dark: 1,
      }
    : {
        ...theme.sky,
        top: wash(theme.sky.top, 0.25, 0.9),
        mid: wash(theme.sky.mid, 0.25, 0.9),
        low: wash(theme.sky.low, 0.25, 0.9),
      };
  const [sunColor, sunPower, sunAt] = theme.sun;
  const [up, down, fill] = theme.hemi;
  return {
    ...theme,
    sky,
    fog: [wash(outdoors ? sky.low : theme.fog[0], 0.2, 0.78), theme.fog[1] * 0.8, theme.fog[2] * 0.72],
    sun: [wash(sunColor, 0.25, 0.95), sunPower * (day ? 0.42 : 0.72), sunAt],
    hemi: [wash(up, 0.25, 0.92), wash(down, 0.25, 0.8), fill * (day ? 1.05 : 1.35)],
    bodyTint: wash(theme.bodyTint || '#ffffff', 0.35, 0.74),
    cap: { ...theme.cap, color: wash(theme.cap.color, 0.42, 0.66), drip: wash(theme.cap.drip, 0.42, 0.6) },
    block: [theme.block?.[0] || 'steel', wash(theme.block?.[1] || '#ffffff', 0.35, 0.78)],
    shelf: theme.shelf.map((c) => wash(c, 0.4, 0.72)),
    weather: theme.weather === 'cells' ? 'drizzle' : 'rain',
    wet: true,
    look: {
      ...theme.look,
      gloom: 1,
      saturation: 0.95,
      vignette: Math.min(0.6, (theme.look.vignette ?? 0.3) + 0.16),
    },
  };
}

export function makeSky(s) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(s.top) },
      uMid: { value: new THREE.Color(s.mid) },
      uLow: { value: new THREE.Color(s.low) },
      uSun: { value: new THREE.Vector3(...(s.sun || s.moon || [0, 1, 0])).normalize() },
      uSunColor: { value: new THREE.Color(s.sunColor || '#ffffff') },
      uSunOn: { value: s.sun ? 1 : 0 },
      uMoon: { value: s.moon ? 1 : 0 },
      uStars: { value: s.stars || 0 },
      uClouds: { value: s.clouds || 0 },
      uDark: { value: s.dark || 0 },
      uTime: { value: 0 },
      uFlash: { value: 0 },
    },
    vertexShader:
      'varying vec3 vDir; void main(){ vDir=normalize(position); vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
    fragmentShader: `uniform vec3 uTop,uMid,uLow,uSun,uSunColor; uniform float uSunOn,uMoon,uStars,uClouds,uDark,uTime,uFlash; varying vec3 vDir;
      float h(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+7.1; a*=.5; } return s; }
      void main(){ vec3 d=normalize(vDir); float y=d.y; vec3 c=mix(uLow,uMid,smoothstep(-.04,.2,y)); c=mix(c,uTop,smoothstep(.12,.62,y));
        float sd=max(dot(d,uSun),0.); c+=uSunOn*uSunColor*(pow(sd,900.)*5.+pow(sd,60.)*.3+pow(sd,8.)*.09);
        if(uStars>0.){ vec2 g=d.xy/max(.2,abs(d.z))*70.; float s=h(floor(g)); vec2 f=fract(g)-.5; c+=step(.965,s)*smoothstep(.22,0.,length(f))*(.6+.6*sin(uTime*2.+s*90.))*smoothstep(.02,.3,y)*1.6; }
        if(uMoon>0.){ float m=smoothstep(.9965,.9972,sd); vec2 q=d.xy*26.; c=mix(c,vec3(1.7,1.62,1.45)*(.82+.25*n(q)),m); c+=vec3(.6,.55,.8)*pow(sd,40.)*.45; }
        if(uClouds>0.&&y>-.02){ vec2 p=d.xz/(y+.16)*.9; p.x+=uTime*.012; float f=fbm(p*1.3); float k=smoothstep(1.02-uClouds*.7,1.25-uClouds*.45,f+.28)*smoothstep(-.02,.12,y); float lit=fbm(p*1.3+uSun.xz*.18); vec3 cc=mix(mix(vec3(1.),uMid,.22),mix(uTop,uMid,.6),smoothstep(.3,.8,lit)); cc=mix(cc,mix(uTop,uMid,.35)*1.2,uDark); c=mix(c,cc+uSunOn*uSunColor*pow(sd,6.)*.25,k*.92); }
        c+=uFlash*vec3(.7,.8,1.); gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(200, 40, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

// ----- Building blocks shared by the backdrops ---------------------------------

const pick = (r, a) => a[Math.floor(r() * a.length)];

function chunked(group, from, to, size, fill, material = mats.matte(), shadows = false) {
  for (let x = from; x < to; x += size) {
    const kit = new Kit();
    fill(kit, x, Math.min(to, x + size), rng(Math.round(x * 13 + size * 7)));
    if (!kit.parts.length) continue;
    group.add(kit.mesh(material, { cast: shadows, receive: shadows }));
  }
}

const tree = (k, x, y, z, s, r, greens = ['#4ea83a', '#69c24a', '#3d9440']) => {
  k.cyl(0.16 * s, 0.26 * s, 1.8 * s, '#7a5230', { x, y: y + 0.9 * s, z, seg: 8 });
  const c = pick(r, greens);
  k.ball(1.15 * s, c, { x, y: y + 2.5 * s, z, seg: 14 });
  for (let i = 0; i < 4; i++)
    k.ball((0.62 + r() * 0.3) * s, pick(r, greens), {
      x: x + (r() - 0.5) * 1.9 * s,
      y: y + (2.2 + r() * 1.3) * s,
      z: z + (r() - 0.3) * 1.1 * s,
      seg: 12,
    });
};
const pine = (k, x, y, z, s, c = '#2f7f5a', tip = '#5fb886') => {
  k.cyl(0.13 * s, 0.2 * s, 1 * s, '#6d4a2d', { x, y: y + 0.5 * s, z, seg: 8 });
  for (let i = 0; i < 4; i++) k.cone((1.25 - i * 0.25) * s, 1.35 * s, c, { x, y: y + (1.35 + i * 0.75) * s, z, seg: 12, tip });
};
const cottage = (k, x, y, z, s, r, glow) => {
  const wall = pick(r, ['#fff3dd', '#ffe0c4', '#e8f3f6', '#ffd9d0', '#f6eac0']);
  const roof = pick(r, ['#d9583f', '#c9743c', '#4a7fae', '#b8475a']);
  k.box(4 * s, 2.7 * s, 3 * s, wall, { x, y: y + 1.35 * s, z, r: 0.08 });
  for (const q of [-1, 1])
    k.box(2.75 * s, 0.24 * s, 3.6 * s, roof, { x: x + q * 1.1 * s, y: y + 3.45 * s, z, rz: q * -0.62, r: 0.06 });
  k.add(geo.cyl(1.95, 1.95, 2.9, 3), wall, { x, y: y + 3.0 * s, z, rx: Math.PI / 2, ry: 0, sx: s, sy: s, sz: s * 0.62 });
  k.box(0.55 * s, 1.3 * s, 0.6 * s, '#a4604a', { x: x + 1.1 * s, y: y + 4.1 * s, z, r: 0.04 });
  k.box(0.85 * s, 1.5 * s, 0.12, pick(r, ['#2f6fa8', '#c23b4b', '#2f8f6a']), {
    x: x - 0.9 * s,
    y: y + 0.8 * s,
    z: z + 1.52 * s,
    r: 0.04,
  });
  (glow || k).box(1.0 * s, 0.95 * s, 0.1, glow ? '#ffcf7a' : '#8fd0ee', {
    x: x + 0.8 * s,
    y: y + 1.5 * s,
    z: z + 1.52 * s,
    r: 0.04,
  });
  k.box(1.16 * s, 0.14 * s, 0.24, '#ffffff', { x: x + 0.8 * s, y: y + 0.98 * s, z: z + 1.56 * s, r: 0.03 });
};

/** Rolling land that climbs away into the distance. */
function land(w, { near, far, y0 = -2.2, rise = 10, z0 = -4.5, z1 = -96, seed = 1, rough = 1 }) {
  const nx = Math.min(170, Math.round((w + 130) / 2.6));
  const nz = 34;
  const g = new THREE.PlaneGeometry(w + 130, 1, nx, nz);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const a = new THREE.Color(near);
  const b = new THREE.Color(far);
  const c = new THREE.Color();
  const r = rng(seed);
  const o = [r() * 9, r() * 9, r() * 9];
  for (let i = 0; i < pos.count; i++) {
    const k = 0.5 + pos.getY(i);
    const z = z0 + (z1 - z0) * k * k ** 0.4;
    const x = pos.getX(i) + w / 2;
    const d = Math.min(1, -(z - z0) / 60);
    const hill =
      Math.sin(x * 0.07 + o[0] + z * 0.05) * 1.7 +
      Math.sin(x * 0.031 + o[1] - z * 0.03) * 3.2 +
      Math.sin(x * 0.16 + z * 0.11 + o[2]) * 0.6;
    pos.setXYZ(i, x, y0 + d * rise + hill * rough * (0.15 + d), z);
    c.copy(a).lerp(b, Math.min(1, d * 1.1));
    const n = 0.93 + Math.sin(x * 0.9 + z * 1.3) * 0.045 + Math.sin(x * 0.21 - z * 0.37) * 0.06;
    col[i * 3] = c.r * n;
    col[i * 3 + 1] = c.g * n;
    col[i * 3 + 2] = c.b * n;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  m.receiveShadow = false;
  m.userData.height = (x, z) => {
    const k = -(z - z0);
    const d = Math.min(1, k / 60);
    const hill =
      Math.sin(x * 0.07 + o[0] + z * 0.05) * 1.7 +
      Math.sin(x * 0.031 + o[1] - z * 0.03) * 3.2 +
      Math.sin(x * 0.16 + z * 0.11 + o[2]) * 0.6;
    return y0 + d * rise + hill * rough * (0.15 + d);
  };
  return m;
}

const basic = (color, opts = {}) => new THREE.MeshBasicMaterial({ color, ...opts });
const crossSign = (k, x, y, z, s = 1, c = '#2dff9a') => {
  k.box(0.6 * s, 1.9 * s, 0.22, c, { x, y, z, r: 0.05 }).box(1.9 * s, 0.6 * s, 0.22, c, { x, y, z, r: 0.05 });
};

function posters(group, spots) {
  const art = [
    ['WASH\nYOUR HANDS', '#1fa89a'],
    ['FLU JAB?\nASK US', '#e8476a'],
    ['CANCEL IF YOU\nCAN’T COME', '#3a63d8'],
    ['BE KIND', '#ef8a2c'],
    ['5 A DAY', '#4aa83c'],
    ['CHECK YOUR\nPRESSURE', '#7a4fd0'],
  ];
  spots.forEach(([x, y, z, s = 1], i) => {
    const [t, bg] = art[i % art.length];
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7 * s, 2.3 * s),
      new THREE.MeshStandardMaterial({
        map: textTexture(t, { w: 384, h: 512, bg, size: 74, border: '#ffffff' }),
        roughness: 0.6,
      }),
    );
    m.position.set(x, y, z);
    group.add(m);
  });
}

// ----- The ten backdrops --------------------------------------------------------

const BACKDROPS = {
  village(g, L) {
    const hill = land(L.w, { near: '#79c653', far: '#8fcfa0', rise: 11, seed: 4 });
    g.add(hill);
    const at = hill.userData.height;
    chunked(g, -30, L.w + 30, 34, (k, a, b, r) => {
      for (let i = 0; i < 9; i++) {
        const x = a + r() * (b - a);
        const z = -9 - r() * 20;
        (r() > 0.35 ? tree : pine)(k, x, at(x, z) - 0.2, z, 0.9 + r() * 0.8, r);
      }
      for (let i = 0; i < 10; i++) {
        const x = a + r() * (b - a);
        const z = -32 - r() * 46;
        pine(k, x, at(x, z) - 0.4, z, 1.2 + r() * 1.3, '#4b9a72', '#8fd0a8');
      }
      for (let i = 0; i < 2; i++) {
        const x = a + 6 + i * 17 + r() * 5;
        const z = -13 - r() * 6;
        cottage(k, x, at(x, z) - 0.3, z, 1 + r() * 0.35, r);
      }
      for (let x = a; x < b; x += 1.1) k.box(0.2, 1.05, 0.12, '#ffffff', { x, y: at(x, -5.4) + 0.5, z: -5.4, r: 0.03 });
      k.box(b - a, 0.14, 0.08, '#f4f0e6', { x: (a + b) / 2, y: at((a + b) / 2, -5.4) + 0.7, z: -5.5 });
      for (let i = 0; i < 14; i++) {
        const x = a + r() * (b - a);
        const z = -6 - r() * 2;
        k.ball(0.5 + r() * 0.5, pick(r, ['#58b53e', '#47a035', '#74cc55']), { x, y: at(x, z) + 0.2, z, sy: 0.8, seg: 10 });
      }
    });
    const balloons = [
      [22, 15, -34, '#ff5f7a'],
      [92, 18, -42, '#2ec4b6'],
      [165, 16, -36, '#ffb52e'],
    ].map(([x, y, z, c]) => {
      const k = new Kit();
      k.ball(3, c, { y: 4, sy: 1.12, seg: 26 });
      for (let i = 0; i < 8; i++)
        k.add(geo.torus(3.02, 0.11, Math.PI, 26), '#ffffff', { y: 4, ry: (i / 8) * Math.PI, rz: Math.PI / 2, sx: 1.12 });
      k.box(1.3, 0.95, 1.3, '#9a6230', { y: -1, r: 0.12 });
      for (const s of [-1, 1]) k.cyl(0.03, 0.03, 2, '#6b4524', { x: s * 0.55, y: 0.3 });
      k.add(geo.heart(), '#ffffff', { y: 4.2, z: 2.7, s: 1.05 });
      const m = k.mesh(mats.toy(), { cast: false });
      m.position.set(x, y, z);
      m.scale.setScalar(0.8);
      g.add(m);
      return [m, y];
    });
    return (t) =>
      balloons.forEach(([m, y], i) => {
        m.position.y = y + Math.sin(t * 0.4 + i * 2) * 1.2;
        m.rotation.y = t * 0.12 + i;
      });
  },

  clinic(g, L) {
    const lit = new Kit();
    chunked(
      g,
      -28,
      L.w + 28,
      28,
      (k, a, b, r) => {
        const w = b - a;
        const mid = (a + b) / 2;
        k.box(w, 34, 0.5, '#a8dbd8', { x: mid, y: 4, z: -8, r: 0.01 })
          .box(w, 2.6, 0.3, '#2aa99c', { x: mid, y: 3.6, z: -7.7, r: 0.02 })
          .box(w, 0.25, 0.42, '#ffffff', { x: mid, y: 5, z: -7.7 });
        k.box(w, 0.7, 7, '#7fb9bf', { x: mid, y: 16.4, z: -5, r: 0.05 }).box(w, 0.7, 5.6, '#e2b77d', {
          x: mid,
          y: 1.9,
          z: -5.2,
          r: 0.03,
        });
        for (let x = a; x < b; x += 14) {
          const v = Math.floor(r() * 3);
          k.box(5.6, 5, 0.4, '#ffffff', { x: x + 4, y: 9.2, z: -7.72, r: 0.1 });
          lit.box(5, 4.4, 0.2, '#7fc8f4', { x: x + 4, y: 9.2, z: -7.55, r: 0.05 });
          k.box(0.2, 4.4, 0.16, '#ffffff', { x: x + 4, y: 9.2, z: -7.4 }).box(5, 0.2, 0.16, '#ffffff', {
            x: x + 4,
            y: 9.2,
            z: -7.4,
          });
          for (let i = 0; i < 4; i++) k.box(5.1, 0.12, 0.12, '#f4f9fb', { x: x + 4, y: 11.2 - i * 0.28, z: -7.3 });
          lit.box(3.6, 0.16, 1.1, '#fff6e0', { x: x + 4, y: 15.95, z: -4, r: 0.03 });
          if (v < 2) {
            for (let i = 0; i < 4; i++) {
              const cx = x + 1.6 + i * 1.35;
              const c = pick(r, ['#f28b30', '#3a78d0', '#20a58f']);
              k.box(1.1, 0.18, 1, c, { x: cx, y: 3.25, z: -5.8, r: 0.07 })
                .box(1.1, 1.25, 0.18, c, { x: cx, y: 3.95, z: -6.3, rx: -0.12, r: 0.07 })
                .cyl(0.05, 0.05, 1, '#8fa2b3', { x: cx - 0.4, y: 2.7, z: -5.5, seg: 6 })
                .cyl(0.05, 0.05, 1, '#8fa2b3', { x: cx + 0.4, y: 2.7, z: -5.5, seg: 6 });
            }
          } else {
            k.box(6, 1.9, 1.7, '#f8fbfc', { x: x + 4, y: 3.1, z: -5.6, r: 0.12 })
              .box(6.4, 0.22, 2, '#19a898', { x: x + 4, y: 4.1, z: -5.6, r: 0.06 })
              .box(1.5, 1, 0.12, '#1f2d40', { x: x + 2.8, y: 4.9, z: -5.5, r: 0.05 })
              .cyl(0.06, 0.1, 0.5, '#8fa2b3', { x: x + 2.8, y: 4.4, z: -5.5 })
              .ball(0.24, '#ffd34d', { x: x + 5.6, y: 4.25, z: -5, sy: 0.7 });
          }
          k.cyl(0.42, 0.3, 0.8, '#c8623c', { x: x + 9.4, y: 2.65, z: -5.7 });
          for (let i = 0; i < 9; i++)
            k.ball(0.38, pick(r, ['#3f9c46', '#5bb85a', '#2f8540']), {
              x: x + 9.4 + (r() - 0.5) * 1.1,
              y: 3.6 + r() * 1.6,
              z: -5.7 + (r() - 0.5) * 0.8,
              sx: 0.5,
              sy: 1.3,
              rz: (r() - 0.5) * 1.4,
              seg: 8,
            });
          k.box(2.5, 4.7, 0.3, '#ffffff', { x: x + 12, y: 4.4, z: -7.65, r: 0.05 })
            .box(2.1, 4.3, 0.3, pick(r, ['#ef8a5a', '#5a9fe0', '#58b89a']), { x: x + 12, y: 4.3, z: -7.5, r: 0.05 })
            .ball(0.13, '#ffd34d', { x: x + 12.75, y: 4.2, z: -7.3 });
          lit.box(0.8, 1.2, 0.1, '#d8f4ff', { x: x + 12, y: 5.4, z: -7.33, r: 0.04 });
        }
      },
      mats.toy(),
    );
    g.add(lit.mesh(basic('#ffffff', { vertexColors: true }), { cast: false, receive: false }));
    const spots = [];
    for (let x = -20; x < L.w + 14; x += 14) spots.push([x + 1.4 + 8, 9.4, -7.6]);
    posters(g, spots);
    const hands = [];
    for (let x = 10; x < L.w; x += 56) {
      const c = new Kit();
      c.cyl(1.15, 1.15, 0.2, '#22344e', { rx: Math.PI / 2, seg: 34 }).cyl(1, 1, 0.22, '#ffffff', { rx: Math.PI / 2, seg: 34 });
      for (let i = 0; i < 12; i++)
        c.box(0.07, 0.2, 0.05, '#22344e', {
          x: Math.sin((i / 12) * 6.283) * 0.82,
          y: Math.cos((i / 12) * 6.283) * 0.82,
          z: 0.12,
          rz: -(i / 12) * 6.283,
        });
      const m = c.mesh(mats.toy());
      m.position.set(x + 11.4, 13.4, -7.4);
      g.add(m);
      const h = new Kit();
      h.box(0.09, 0.72, 0.05, '#e2323c', { y: 0.3, z: 0.16 });
      const hm = h.mesh(mats.toy());
      m.add(hm);
      hands.push(hm);
      const hr = new Kit();
      hr.box(0.12, 0.5, 0.05, '#22344e', { y: 0.2, z: 0.14 });
      const o = hr.mesh(mats.toy());
      o.rotation.z = -Math.PI * 2 * (8 / 12);
      m.add(o);
    }
    return (t) =>
      hands.forEach((h) => {
        h.rotation.z = -t * 0.8;
      });
  },

  archive(g, L) {
    const cols = ['#c99b62', '#b57f47', '#d9b47d', '#a4553f', '#5f86a0', '#8b9a5f', '#e6d3ab', '#7a4a6b'];
    const rows = (z, y0, y1, dim) =>
      chunked(g, -26, L.w + 26, 26, (k, a, b, r) => {
        const shade = (c) => new THREE.Color(c).multiplyScalar(dim).getStyle();
        const w = b - a;
        const mid = (a + b) / 2;
        k.box(w, y1 - y0 + 2, 0.4, shade('#3a2415'), { x: mid, y: (y0 + y1) / 2, z: z - 1.2 });
        for (let y = y0; y < y1; y += 2.5) {
          k.box(w, 0.24, 2, shade('#8a5a30'), { x: mid, y, z, r: 0.03 });
          for (let x = a + 0.3; x < b - 0.4;) {
            const t = 0.18 + r() * 0.34;
            const h = 1.25 + r() * 0.8;
            if (r() > 0.09)
              k.box(t, h, 1.3, shade(pick(r, cols)), {
                x: x + t / 2,
                y: y + 0.12 + h / 2,
                z: z + r() * 0.24,
                rz: r() > 0.93 ? 0.16 : 0,
                r: 0.02,
              });
            x += t + 0.02;
          }
        }
        for (let x = a; x < b; x += 8.6) k.box(0.4, y1 - y0 + 2, 2.2, shade('#6b431f'), { x, y: (y0 + y1) / 2, z, r: 0.05 });
      });
    rows(-6.5, -3, 15, 1);
    rows(-15, -4, 24, 0.55);
    const glow = new Kit();
    const frame = new Kit();
    const r = rng(8);
    const lamps = [];
    for (let x = 4; x < L.w; x += 13) {
      const y = 10.6 + r() * 1.5;
      frame.cyl(0.03, 0.03, 9, '#1c130c', { x, y: y + 5, z: -2.6, seg: 5 }).add(
        geo.lathe([
          [0.16, 0.62],
          [0.24, 0.42],
          [0.78, 0],
          [0.7, 0.02],
        ]),
        '#1f6f66',
        { x, y, z: -2.6 },
      );
      glow.ball(0.27, '#ffd48a', { x, y: y + 0.05, z: -2.6 });
      lamps.push([x, y - 0.5, -2]);
    }
    frame.box(0, 0, 0, '#000000');
    frame.parts.pop();
    g.add(frame.mesh(mats.gloss(), { cast: false }));
    g.add(glow.mesh(mats.glow(), { cast: false }));
    const cone = new THREE.InstancedMesh(
      new THREE.ConeGeometry(3.4, 9, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#ffb861',
        transparent: true,
        opacity: 0.05,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      lamps.length,
    );
    const m = new THREE.Matrix4();
    lamps.forEach(([x, y], i) => cone.setMatrixAt(i, m.makeTranslation(x, y - 4.2, -2.6)));
    g.add(cone);
    g.userData.lamps = lamps;
    return null;
  },

  tower(g, L) {
    const cols = ['#fff6e2', '#f1e2c4', '#ffffff', '#e8b56a', '#7fb2cf', '#e08a78'];
    const stack = (k, x, y, z, w, h, r) => {
      for (let i = 0; i < h; i++)
        k.box(w * (0.8 + r() * 0.25), 0.62, w * 0.7 * (0.8 + r() * 0.25), pick(r, cols), {
          x: x + (r() - 0.5) * 0.5,
          y: y + i * 0.62,
          z,
          ry: (r() - 0.5) * 0.35,
          r: 0.06,
        });
    };
    const top = L.h;
    chunked(g, -40, L.w + 44, 21, (k, a, b, r) => {
      for (let i = 0; i < 4; i++) {
        const z = -12 - r() * 40;
        const h = (0.35 + r() * 0.75) * (top > 40 ? 150 : 34);
        stack(k, a + r() * (b - a), -8, z, 4 + r() * 5, h, r);
      }
    });
    if (top > 40)
      chunked(g, 0, 28, 28, (k) => {
        const r = rng(6);
        for (let y = 2; y < top; y += 3) {
          k.box(26, 0.3, 1.9, '#d3ab78', { x: 14, y, z: -4.4, r: 0.05 });
          for (let x = 1; x < 27; x += 3.7) {
            k.box(0.24, 3, 1.9, '#c0935c', { x, y: y + 1.5, z: -4.4, r: 0.03 });
            const n = Math.floor(r() * 5);
            for (let i = 0; i < n; i++)
              k.box(2.6, 0.13, 1.4, pick(r, cols), {
                x: x + 1.85,
                y: y + 0.24 + i * 0.15,
                z: -4.2,
                ry: (r() - 0.5) * 0.12,
                r: 0.01,
              });
          }
        }
        k.box(26, top + 6, 0.3, '#9b7ba8', { x: 14, y: top / 2, z: -5.5 });
      });
    const birds = Array.from({ length: 12 }, (_, i) => {
      const w = new Kit();
      w.add(geo.cone(0.5, 1.4, 3), '#ffffff', { rx: Math.PI / 2, sy: 1, sz: 0.25 });
      const m = w.mesh(mats.matte(), { cast: false });
      g.add(m);
      return [m, i * 0.7, 4 + ((i * 7) % (top > 40 ? top : 14))];
    });
    return (t) =>
      birds.forEach(([m, o, y]) => {
        const a = t * 0.35 + o * 3;
        m.position.set(L.w / 2 + Math.cos(a) * 24, y + Math.sin(a * 2) * 2, -16 + Math.sin(a) * 9);
        m.rotation.y = -a;
        m.rotation.z = Math.sin(t * 8 + o) * 0.4;
      });
  },

  blood(g, L) {
    const wall = land(L.w, { near: '#8d1a30', far: '#5a0d22', y0: -4, rise: 9, z0: -5, z1: -60, seed: 12, rough: 0.8 });
    g.add(wall);
    const roof = land(L.w, { near: '#7a1430', far: '#4a0a1c', y0: -20, rise: 8, z0: -5, z1: -60, seed: 19, rough: 0.9 });
    roof.scale.y = -1;
    g.add(roof);
    roof.material.side = THREE.DoubleSide;
    chunked(
      g,
      -26,
      L.w + 26,
      26,
      (k, a, b, r) => {
        for (let i = 0; i < 4; i++) {
          const x = a + r() * (b - a);
          const z = -9 - r() * 14;
          const h = 26;
          k.cyl(0.35 + r() * 0.5, 0.7 + r() * 0.6, h, pick(r, ['#a31d38', '#c23448', '#7c1230']), {
            x,
            y: 8,
            z,
            rz: (r() - 0.5) * 0.5,
            seg: 12,
          });
        }
        for (let i = 0; i < 9; i++)
          k.ball(0.6 + r() * 1.1, pick(r, ['#d9505a', '#b92c44', '#ffb27a']), {
            x: a + r() * (b - a),
            y: r() > 0.5 ? -0.5 + r() * 2 : 15 + r() * 2,
            z: -6 - r() * 5,
            seg: 16,
          });
      },
      mats.gloss(),
    );
    const disc = geo.lathe(
      [
        [0, 0.12],
        [0.22, 0.14],
        [0.46, 0.27],
        [0.62, 0.24],
        [0.7, 0.05],
        [0.7, -0.05],
        [0.62, -0.24],
        [0.46, -0.27],
        [0.22, -0.14],
        [0, -0.12],
      ],
      22,
    );
    const n = 130;
    const cells = new THREE.InstancedMesh(
      disc,
      new THREE.MeshPhysicalMaterial({
        color: '#ff3b46',
        roughness: 0.3,
        clearcoat: 0.5,
        emissive: '#7a0a14',
        emissiveIntensity: 0.5,
      }),
      n,
    );
    cells.frustumCulled = false;
    g.add(cells);
    const r = rng(77);
    const seeds = Array.from({ length: n }, () => [
      r() * (L.w + 60) - 30,
      2 + r() * 14,
      -4 - r() * 18,
      0.6 + r() * 0.9,
      r() * 6,
      1.2 + r() * 1.8,
    ]);
    const o = new THREE.Object3D();
    const span = L.w + 60;
    return (t) => {
      seeds.forEach(([x, y, z, s, a, v], i) => {
        o.position.set(((x + 30 + t * v) % span) - 30, y + Math.sin(t * 0.5 + a) * 0.7, z);
        o.rotation.set(a + t * 0.4, a * 2 + t * 0.3, t * 0.2);
        o.scale.setScalar(s);
        o.updateMatrix();
        cells.setMatrixAt(i, o.matrix);
      });
      cells.instanceMatrix.needsUpdate = true;
    };
  },

  coldchain(g, L) {
    chunked(
      g,
      -28,
      L.w + 28,
      28,
      (k, a, b, r) => {
        const w = b - a;
        const mid = (a + b) / 2;
        k.box(w, 36, 0.4, '#5d8fb4', { x: mid, y: 6, z: -17 });
        for (const [y, z] of [
          [1.2, -8],
          [9.2, -8],
          [-6, -8],
        ]) {
          k.box(w, 0.3, 5, '#e8f6fd', { x: mid, y, z, r: 0.04 });
          for (let x = a; x < b; x += 1.4) k.cyl(0.06, 0.06, 5, '#c3e2f0', { x, y: y + 0.2, z, rx: Math.PI / 2, seg: 5 });
        }
        for (let x = a; x < b; x += 14) k.cyl(0.24, 0.24, 36, '#dff1f9', { x, y: 6, z: -6, seg: 10 });
        for (let i = 0; i < 8; i++) {
          const x = a + r() * w;
          k.ball(0.9 + r() * 1.2, '#f5fbff', { x, y: 1.3, z: -6.4 - r() * 3, sy: 0.4, seg: 12 });
        }
      },
      mats.toy(),
    );
    const glass = new Kit();
    const liquid = new Kit();
    const r = rng(23);
    for (let x = -22; x < L.w + 22; x += 4.6 + r() * 2)
      for (const y of [1.4, 9.4]) {
        if (r() < 0.25) continue;
        const s = 0.85 + r() * 0.5;
        const c = pick(r, ['#ff6f91', '#ffb52e', '#6fe0a8', '#7aa8ff', '#c58bff']);
        const z = -8 - r() * 2;
        glass.cyl(1.25 * s, 1.25 * s, 3.6 * s, '#dff6ff', { x, y: y + 1.8 * s, z, seg: 26 });
        liquid
          .cyl(1.1 * s, 1.1 * s, 2.3 * s, c, { x, y: y + 1.25 * s, z, seg: 24 })
          .cyl(0.72 * s, 0.72 * s, 0.6 * s, '#cfd8e2', { x, y: y + 4.1 * s, z })
          .cyl(0.85 * s, 0.85 * s, 0.42 * s, c, { x, y: y + 4.5 * s, z })
          .box(1.6 * s, 1.1 * s, 0.1, '#ffffff', { x, y: y + 1.7 * s, z: z + 1.24 * s, r: 0.04 })
          .box(0.16 * s, 0.6 * s, 0.08, '#22b866', { x, y: y + 1.7 * s, z: z + 1.31 * s })
          .box(0.6 * s, 0.16 * s, 0.08, '#22b866', { x, y: y + 1.7 * s, z: z + 1.31 * s });
      }
    g.add(liquid.mesh(mats.gloss(), { cast: false }));
    g.add(glass.mesh(mats.glass(), { cast: false, receive: false }));
    return null;
  },

  rooftops(g, L) {
    const windows = painted('windows', 128, 256, (c) => {
      const r = rng(4);
      c.fillStyle = '#000';
      c.fillRect(0, 0, 128, 256);
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 8; x++)
          if (r() > 0.52) {
            c.fillStyle = pick(r, ['#ffcf7a', '#ffe3a8', '#ff9f5a', '#a8d8ff']);
            c.fillRect(x * 16 + 4, y * 16 + 4, 8, 9);
          }
    });
    const tower = (z, hue, count, min, max, seed) => {
      const r = rng(seed);
      const box = new THREE.BoxGeometry(1, 1, 1);
      box.translate(0, 0.5, 0);
      const mesh = new THREE.InstancedMesh(
        box,
        new THREE.MeshStandardMaterial({
          color: hue,
          roughness: 0.9,
          emissive: '#ffffff',
          emissiveMap: windows,
          emissiveIntensity: 1.1,
        }),
        count,
      );
      const o = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        o.position.set(-40 + ((L.w + 80) * i) / count + r() * 2, -12, z - r() * 8);
        o.scale.set(3 + r() * 4, min + r() * (max - min), 3 + r() * 2);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      }
      mesh.frustumCulled = false;
      g.add(mesh);
    };
    tower(-52, '#3b3273', Math.round(L.w / 4.4), 20, 40, 3);
    tower(-32, '#2f2a66', Math.round(L.w / 5.6), 14, 27, 5);
    const lit = new Kit();
    chunked(g, -28, L.w + 28, 28, (k, a, b, r) => {
      for (let x = a; x < b; x += 7 + r() * 2) {
        cottage(k, x + 3, -4 + r() * 2.4, -10 - r() * 3, 1.5, r, lit);
      }
      for (let i = 0; i < 5; i++) {
        const x = a + r() * (b - a);
        const y = -1 + r() * 2;
        k.box(0.9, 2.4, 0.9, '#8f463f', { x, y, z: -6.2, r: 0.05 })
          .cyl(0.18, 0.22, 0.6, '#c96a4a', { x: x - 0.2, y: y + 1.4, z: -6.2 })
          .cyl(0.18, 0.22, 0.6, '#c96a4a', { x: x + 0.22, y: y + 1.4, z: -6.2 });
      }
      for (let i = 0; i < 2; i++) {
        const x = a + r() * (b - a);
        k.cyl(0.05, 0.05, 3.2, '#22284a', { x, y: 2.4, z: -5.6, seg: 5 });
        for (let j = 0; j < 4; j++) k.box(1.3 - j * 0.22, 0.06, 0.06, '#22284a', { x, y: 3.9 - j * 0.32, z: -5.6 });
      }
    });
    lit.box(9, 13, 5, '#26305e', { x: L.w * 0.62, y: 5, z: -26 });
    lit.parts.pop();
    const hosp = new Kit();
    hosp
      .box(16, 15, 6, '#e9eef8', { x: L.w * 0.55, y: 2, z: -27, r: 0.2 })
      .box(9, 5, 6, '#d6deee', { x: L.w * 0.55, y: 11, z: -27, r: 0.2 });
    g.add(hosp.mesh(mats.matte(), { cast: false }));
    for (let i = 0; i < 24; i++)
      lit.box(1.2, 1.2, 0.1, i % 5 ? '#ffe3a8' : '#a8d8ff', {
        x: L.w * 0.55 - 6.5 + (i % 8) * 1.85,
        y: 1 + Math.floor(i / 8) * 2.6,
        z: -23.9,
      });
    crossSign(lit, L.w * 0.55, 11.6, -23.9, 1.3, '#ff4d5e');
    g.add(lit.mesh(basic(new THREE.Color(1.5, 1.4, 1.3), { vertexColors: true }), { cast: false, receive: false }));
    return null;
  },

  pharmacy(g, L) {
    const lit = new Kit();
    const gears = [];
    chunked(
      g,
      -28,
      L.w + 28,
      28,
      (k, a, b, r) => {
        const w = b - a;
        const mid = (a + b) / 2;
        k.box(w, 40, 0.5, '#1f6d6a', { x: mid, y: 6, z: -19 });
        for (let i = 0; i < 3; i++) {
          const y = 0 + i * 6.4;
          k.box(w, 0.35, 3.4, '#a9cfc2', { x: mid, y, z: -13, r: 0.05 }).box(w, 0.3, 3.5, '#17a56c', {
            x: mid,
            y: y - 0.3,
            z: -13,
            r: 0.05,
          });
        }
        for (let i = 0; i < 9; i++) {
          const x = a + r() * w;
          const y = 0.2 + Math.floor(r() * 3) * 6.4;
          const s = 0.9 + r() * 0.7;
          const c = pick(r, ['#ff9a2e', '#ff5f7a', '#4a9fff', '#ffd23d', '#9a6bff']);
          k.cyl(1.2 * s, 1.2 * s, 2.6 * s, c, { x, y: y + 1.3 * s, z: -13, seg: 24 })
            .cyl(1.35 * s, 1.35 * s, 0.7 * s, '#ffffff', { x, y: y + 2.9 * s, z: -13, seg: 24 })
            .cyl(1.22 * s, 1.22 * s, 1.2 * s, '#fffdf5', { x, y: y + 1.2 * s, z: -13, seg: 24 });
        }
        for (let i = 0; i < 4; i++) {
          const y = -2 + r() * 16;
          k.cyl(0.34, 0.34, w, pick(r, ['#9fd8c8', '#e7a03c', '#57b8a6']), {
            x: mid,
            y,
            z: -9.4 - r(),
            rz: Math.PI / 2,
            seg: 12,
          });
          k.cyl(0.46, 0.46, 0.4, '#e8fff6', { x: a + r() * w, y, z: -9.6, rz: Math.PI / 2 });
        }
        for (let i = 0; i < 2; i++) crossSign(lit, a + 5 + i * 14 + r() * 3, 12.6 + r() * 2, -9, 1.1);
        for (let i = 0; i < 3; i++) {
          const x = a + 4 + i * 9;
          k.cyl(1.15, 0.7, 1.5, '#cfe9e0', { x, y: 15.6, z: -7.5 }).cyl(0.34, 0.34, 6, '#9fd8c8', { x, y: 19, z: -7.5 });
        }
      },
      mats.gloss(),
    );
    for (let x = 6; x < L.w; x += 21) {
      const k = new Kit();
      k.cyl(1.9, 1.9, 0.5, '#e7a03c', { rx: Math.PI / 2, seg: 34 }).cyl(0.6, 0.6, 0.7, '#7a4a12', { rx: Math.PI / 2 });
      for (let i = 0; i < 12; i++)
        k.box(0.55, 0.6, 0.5, '#e7a03c', {
          x: Math.cos((i / 12) * 6.283) * 2.05,
          y: Math.sin((i / 12) * 6.283) * 2.05,
          rz: (i / 12) * 6.283,
          r: 0.06,
        });
      const m = k.mesh(mats.metal(), { cast: false });
      m.position.set(x, 8 + (x % 3), -10.6);
      g.add(m);
      gears.push(m);
    }
    g.add(lit.mesh(mats.glow(), { cast: false, receive: false }));
    return (t) =>
      gears.forEach((m, i) => {
        m.rotation.z = t * (i % 2 ? 0.7 : -0.7);
      });
  },

  storm(g, L) {
    const hill = land(L.w, { near: '#c9d8ec', far: '#7d92b4', rise: 12, seed: 9 });
    g.add(hill);
    const at = hill.userData.height;
    chunked(g, -30, L.w + 30, 34, (k, a, b, r) => {
      for (let i = 0; i < 17; i++) {
        const x = a + r() * (b - a);
        const z = -8 - r() * 46;
        pine(k, x, at(x, z) - 0.3, z, 1 + r() * 1.1, '#39557a', '#f0f6ff');
      }
      for (let i = 0; i < 12; i++) {
        const x = a + r() * (b - a);
        const z = -5.6 - r() * 3;
        k.ball(0.7 + r() * 0.8, '#eef4fc', { x, y: at(x, z), z, sy: 0.6, seg: 12 });
      }
    });
    const blues = [];
    for (let x = 14; x < L.w; x += 44) {
      const k = new Kit();
      const z = -8.5;
      const y = at(x, z) + 0.2;
      k.box(5, 2.6, 2.3, '#fff9d8', { x: 0, y: 1.9, r: 0.25 }).box(1.8, 1.7, 2.2, '#fff9d8', { x: 3, y: 1.45, r: 0.3 });
      for (let i = 0; i < 6; i++) k.box(0.8, 0.5, 2.36, i % 2 ? '#1fae5a' : '#ffe14a', { x: -2.1 + i * 0.85, y: 1.4, r: 0.02 });
      k.box(1, 0.8, 2.24, '#28405e', { x: 3.25, y: 1.85, r: 0.12 });
      for (const q of [-1.5, 2.6]) k.cyl(0.52, 0.52, 2.4, '#1a2233', { x: q, y: 0.55, rx: Math.PI / 2 });
      k.box(0.3, 1, 0.1, '#1fae5a', { x: -0.9, y: 2.5, z: 1.17 })
        .box(1, 0.3, 0.1, '#1fae5a', { x: -0.9, y: 2.5, z: 1.17 })
        .box(5, 0.3, 2.3, '#f5f9ff', { y: 3.25, r: 0.12 });
      const m = k.mesh(mats.gloss(), { cast: false });
      m.position.set(x, y, z);
      g.add(m);
      const l = new Kit();
      l.box(0.7, 0.32, 0.6, '#3b8cff', { x: 1.7, y: 3.5 }).box(0.7, 0.32, 0.6, '#3b8cff', { x: 0.7, y: 3.5 });
      const lm = l.mesh(new THREE.MeshBasicMaterial({ vertexColors: true }), { cast: false });
      m.add(lm);
      blues.push(lm);
    }
    let next = 3;
    let flash = 0;
    return (t, dt, ctx) => {
      blues.forEach((b, i) => {
        b.material.color.setScalar(Math.sin(t * 14 + i) > 0 ? 6 : 0.4);
      });
      if (t > next) {
        next = t + 4 + ((t * 7.7) % 6);
        flash = 1;
      }
      flash = Math.max(0, flash - dt * 2.2);
      ctx.lightning(flash > 0 ? flash * (0.5 + 0.5 * Math.sin(t * 70)) : 0);
    };
  },

  keep(g, L) {
    const lit = new Kit();
    chunked(
      g,
      -28,
      L.w + 28,
      28,
      (k, a, b, r) => {
        const w = b - a;
        const mid = (a + b) / 2;
        k.box(w, 40, 1, '#2c1f42', { x: mid, y: 6, z: -20 });
        for (let x = a; x < b; x += 14) {
          for (let y = -4; y < 15; y += 2.1)
            for (const s of [-1, 1]) {
              k.box(2.5, 1.95, 2.2, pick(r, ['#54466f', '#4a3c66', '#605080']), { x: x + 7 + s * 5.4, y, z: -10, r: 0.08 }).box(
                1,
                0.2,
                0.2,
                '#a898cc',
                { x: x + 7 + s * 5.4, y: y + 0.35, z: -8.8, r: 0.04 },
              );
              if (r() > 0.78)
                k.box(2.3, 1.5, 1.3, '#6d5c90', { x: x + 7 + s * 5.4, y, z: -8.6, r: 0.06 }).box(1.9, 0.9, 0.9, '#f3e6c8', {
                  x: x + 7 + s * 5.4,
                  y: y + 0.7,
                  z: -8.6,
                  rz: (r() - 0.5) * 0.3,
                  r: 0.02,
                });
            }
          k.add(geo.torus(4.2, 0.75, Math.PI, 26), '#6d5c90', { x: x + 7, y: 9.6, z: -10 }).box(14, 1.4, 2.6, '#54466f', {
            x: x + 7,
            y: 15.6,
            z: -10,
            r: 0.1,
          });
          for (let i = 0; i < 4; i++) k.box(1.6, 1.4, 2.6, '#605080', { x: x + 1.8 + i * 3.5, y: 16.9, z: -10, r: 0.08 });
          lit
            .box(2.6, 4.6, 0.2, '#ff6a24', { x: x + 7, y: 7.6, z: -18.9, r: 0.3 })
            .add(geo.dome(1.3), '#ff6a24', { x: x + 7, y: 9.8, z: -18.9, sz: 0.1 })
            .box(0.2, 4.6, 0.3, '#3a1030', { x: x + 7, y: 7.6, z: -18.7 });
          for (const s of [-1, 1]) {
            k.cyl(0.13, 0.08, 1.2, '#7a4a1c', { x: x + 7 + s * 3.7, y: 6, z: -8.4, rx: 0.25 });
            lit.cone(0.3, 0.95, '#ffb52e', { x: x + 7 + s * 3.7, y: 7, z: -8.2, tip: '#ff4a12' });
          }
        }
        for (let i = 0; i < 3; i++) {
          const x = a + r() * w;
          for (let j = 0; j < 9; j++)
            k.ring(0.28, 0.075, '#7d7196', { x, y: 17 - j * 0.45, z: -6.6, ry: j % 2 ? Math.PI / 2 : 0, seg: 10 });
        }
      },
      mats.toy(),
    );
    g.add(lit.mesh(mats.glow(), { cast: false, receive: false }));
    const molten = new THREE.Mesh(new THREE.PlaneGeometry(L.w + 90, 22), makeLava());
    molten.rotation.x = -Math.PI / 2;
    molten.position.set(L.w / 2, -2.4, -15);
    g.add(molten);
    return (t) => {
      molten.material.uniforms.uTime.value = t;
    };
  },
};

export function makeLava() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader:
      'varying vec3 vW; uniform float uTime; void main(){ vec4 w=modelMatrix*vec4(position,1.); w.y+=sin(w.x*1.3+uTime*2.)*.06+sin(w.z*1.9-uTime*1.6)*.05; vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 vW; uniform float uTime; float h(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec2 p=vec2(vW.x,vW.z+vW.y*1.2)*.8; float a=n(p+vec2(uTime*.35,uTime*.12))*.6+n(p*2.3-vec2(uTime*.4,0.))*.4; float crust=smoothstep(.42,.62,a); vec3 c=mix(vec3(2.1,.72,.09),vec3(.42,.05,.03),crust); c+=vec3(1.2,.75,.2)*smoothstep(.34,.2,a); gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
}

/** Adds the backdrop to `group` and returns its per-frame update. */
export function makeBackdrop(theme, group, level) {
  const update = BACKDROPS[theme](group, level);
  return update || (() => {});
}

/** A small, bright scene used only to light shiny things. */
export function environmentScene(theme) {
  const s = new THREE.Scene();
  const sky = makeSky({ ...theme.sky, clouds: 0, stars: 0 });
  sky.material.toneMapped = false;
  s.add(sky);
  const panel = (c, i, x, y, z, w, h) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(theme.sun[0], 9, -8, 12, 10, 9, 5);
  panel(theme.hemi[0], 4, 12, 7, 8, 5, 9);
  panel('#ffffff', 5, 0, 16, 0, 12, 4);
  panel(theme.hemi[1], 1.4, 0, -12, 0, 30, 30);
  return s;
}
