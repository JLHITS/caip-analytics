import * as THREE from 'three';
import { rng } from './kit.js';

/** Every texture is painted at run time, so the game ships no image files. */
const cache = new Map();
const DISPLAY = "'Lilita One', 'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif";

export function disposeTextures() {
  cache.forEach((t) => (t.isTexture ? t.dispose() : Object.values(t).forEach((x) => x.dispose())));
  cache.clear();
}

function canvas(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d'), w, h);
  return c;
}

function texture(c, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Tileable value noise in 0..1. */
function noiseField(size, cells, seed) {
  const r = rng(seed);
  const grid = Array.from({ length: cells * cells }, r);
  const at = (x, y) => grid[((y + cells) % cells) * cells + ((x + cells) % cells)];
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
      const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
      out[y * size + x] = a + (b - a) * sy;
    }
  }
  return out;
}

function fbm(size, seed, base = 4, octaves = 4) {
  const out = new Float32Array(size * size);
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const f = noiseField(size, base << o, seed + o * 17);
    for (let i = 0; i < out.length; i++) out[i] += f[i] * amp;
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function speckle(g, size, field, strength) {
  const img = g.getImageData(0, 0, size, size);
  for (let i = 0; i < field.length; i++) {
    const k = 1 + (field[i] - 0.5) * strength;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
  }
  g.putImageData(img, 0, 0);
}

const SIZE = 256;

/** Paint a colour canvas and a matching height canvas together. */
function surface(paint, { seed = 1, grain = 0.35, bumpGrain = 0.5 } = {}) {
  const field = fbm(SIZE, seed);
  const color = canvas(SIZE, SIZE, (g) => {
    paint(g, SIZE, false);
    speckle(g, SIZE, field, grain);
  });
  const height = canvas(SIZE, SIZE, (g) => {
    paint(g, SIZE, true);
    speckle(g, SIZE, field, bumpGrain);
  });
  return { map: texture(color), bump: texture(height, { srgb: false }) };
}

const fill = (g, s, c) => {
  g.fillStyle = c;
  g.fillRect(0, 0, s, s);
};
const wrapDot = (g, s, x, y, r, c) => {
  g.fillStyle = c;
  for (const dx of [-s, 0, s])
    for (const dy of [-s, 0, s]) {
      g.beginPath();
      g.arc(x + dx, y + dy, r, 0, 7);
      g.fill();
    }
};

const SURFACES = {
  soil: () =>
    surface(
      (g, s, h) => {
        const r = rng(5);
        fill(g, s, h ? '#777' : '#a5683c');
        for (let i = 0; i < 4; i++) {
          g.fillStyle = h ? '#6a6a6a' : i % 2 ? '#96592f' : '#b3774a';
          g.fillRect(0, i * 64 + 40, s, 12);
        }
        for (let i = 0; i < 34; i++)
          wrapDot(g, s, r() * s, r() * s, 4 + r() * 10, h ? '#aaa' : ['#c48b5c', '#8a5029', '#d8a878'][i % 3]);
      },
      { seed: 3 },
    ),
  strata: () =>
    surface(
      (g, s, h) => {
        // The edges of thousands of sheets of paper and brown record envelopes.
        const r = rng(9);
        for (let y = 0; y < s;) {
          const t = 3 + Math.floor(r() * 9);
          const k = r();
          g.fillStyle = h
            ? `rgb(${[0, 0, 0].map(() => 90 + Math.floor(k * 130)).join()})`
            : k > 0.86
              ? '#6fa8c9'
              : k > 0.74
                ? '#e39a86'
                : k > 0.44
                  ? '#c99b62'
                  : k > 0.2
                    ? '#f0e4cc'
                    : '#dcc7a0';
          g.fillRect(0, y, s, t);
          g.fillStyle = h ? '#222' : 'rgba(80,50,30,.5)';
          g.fillRect(0, y + t - 1, s, 1);
          y += t;
        }
      },
      { seed: 12, grain: 0.22 },
    ),
  lino: () =>
    surface(
      (g, s, h) => {
        fill(g, s, h ? '#888' : '#d7e6ea');
        g.fillStyle = h ? '#888' : '#8fc7cc';
        g.fillRect(0, 0, s / 2, s / 2);
        g.fillRect(s / 2, s / 2, s / 2, s / 2);
        g.strokeStyle = h ? '#333' : '#b4ccd2';
        g.lineWidth = 3;
        for (const p of [0, s / 2, s]) {
          g.beginPath();
          g.moveTo(p, 0);
          g.lineTo(p, s);
          g.moveTo(0, p);
          g.lineTo(s, p);
          g.stroke();
        }
      },
      { seed: 7, grain: 0.08, bumpGrain: 0.05 },
    ),
  panel: () =>
    surface(
      (g, s, h) => {
        fill(g, s, h ? '#999' : '#3f7f93');
        g.fillStyle = h ? '#bbb' : '#4d95a9';
        g.fillRect(8, 8, s - 16, s / 2 - 14);
        g.fillRect(8, s / 2 + 6, s - 16, s / 2 - 14);
        g.fillStyle = h ? '#666' : '#f4d06f';
        g.fillRect(0, s / 2 - 4, s, 8);
      },
      { seed: 8, grain: 0.1, bumpGrain: 0.05 },
    ),
  flesh: () =>
    surface(
      (g, s, h) => {
        const r = rng(31);
        fill(g, s, h ? '#777' : '#b8323f');
        for (let i = 0; i < 26; i++)
          wrapDot(g, s, r() * s, r() * s, 10 + r() * 24, h ? '#8d8d8d' : ['#c9414c', '#a82738', '#d65a5e'][i % 3]);
        g.strokeStyle = h ? '#bbb' : '#7d1730';
        g.lineWidth = 3;
        for (let i = 0; i < 6; i++) {
          g.beginPath();
          const y = r() * s;
          g.moveTo(0, y);
          g.bezierCurveTo(s * 0.3, y + 40, s * 0.6, y - 40, s, y);
          g.stroke();
        }
      },
      { seed: 33, grain: 0.3 },
    ),
  ice: () =>
    surface(
      (g, s, h) => {
        const r = rng(14);
        fill(g, s, h ? '#888' : '#a9def5');
        for (let i = 0; i < 24; i++) {
          g.strokeStyle = h ? '#ccc' : 'rgba(255,255,255,.6)';
          g.lineWidth = 1 + r() * 2;
          const x = r() * s;
          const y = r() * s;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + (r() - 0.5) * 90, y + (r() - 0.5) * 90);
          g.stroke();
        }
        for (let i = 0; i < 18; i++) wrapDot(g, s, r() * s, r() * s, 5 + r() * 18, h ? '#999' : 'rgba(110,185,230,.4)');
      },
      { seed: 15, grain: 0.16, bumpGrain: 0.2 },
    ),
  brick: () =>
    surface(
      (g, s, h) => {
        const r = rng(21);
        fill(g, s, h ? '#333' : '#4a3b4a');
        for (let y = 0; y < 8; y++) {
          for (let x = -1; x < 4; x++) {
            g.fillStyle = h ? '#aaa' : ['#a4544a', '#8f463f', '#b4655a', '#7e3f44'][Math.floor(r() * 4)];
            g.fillRect(x * 64 + (y % 2) * 32 + 2, y * 32 + 2, 60, 28);
          }
        }
      },
      { seed: 22, grain: 0.3 },
    ),
  steel: () =>
    surface(
      (g, s, h) => {
        fill(g, s, h ? '#888' : '#9fb0c2');
        g.strokeStyle = h ? '#555' : '#74879c';
        g.lineWidth = 6;
        g.strokeRect(6, 6, s - 12, s - 12);
        for (const x of [26, s - 26])
          for (const y of [26, s - 26]) {
            wrapDot(g, s, x, y, 9, h ? '#ddd' : '#dbe5ee');
            wrapDot(g, s, x, y, 4, h ? '#777' : '#8799ab');
          }
        g.lineWidth = 10;
        g.strokeStyle = h ? '#aaa' : '#b8c6d4';
        g.beginPath();
        g.moveTo(52, 52);
        g.lineTo(s - 52, s - 52);
        g.moveTo(s - 52, 52);
        g.lineTo(52, s - 52);
        g.stroke();
      },
      { seed: 41, grain: 0.14, bumpGrain: 0.08 },
    ),
  cabinet: () =>
    surface(
      (g, s, h) => {
        // Backlog Keep is built from filing cabinets that no longer close.
        fill(g, s, h ? '#444' : '#2c2440');
        for (let y = 0; y < 2; y++) {
          g.fillStyle = h ? '#999' : y ? '#54466f' : '#4a3c66';
          g.fillRect(6, y * 128 + 6, s - 12, 116);
          g.fillStyle = h ? '#ddd' : '#8f7fb5';
          g.fillRect(88, y * 128 + 74, 80, 12);
          g.fillStyle = h ? '#aaa' : '#e8dcc0';
          g.fillRect(96, y * 128 + 30, 64, 24);
          g.fillStyle = h ? '#aaa' : '#a5342c';
          g.fillRect(104, y * 128 + 38, 40, 4);
        }
      },
      { seed: 44, grain: 0.3, bumpGrain: 0.15 },
    ),
  cardboard: () =>
    surface(
      (g, s, h) => {
        fill(g, s, h ? '#999' : '#cd9a5b');
        g.fillStyle = h ? '#aaa' : '#e2bd86';
        g.fillRect(0, s / 2 - 20, s, 40);
        g.strokeStyle = h ? '#666' : '#a87438';
        g.lineWidth = 8;
        g.strokeRect(4, 4, s - 8, s - 8);
        if (!h) {
          g.fillStyle = '#fff7e6';
          g.fillRect(40, 38, 176, 62);
          g.fillStyle = '#7b4c1d';
          g.font = `34px ${DISPLAY}`;
          g.textAlign = 'center';
          g.fillText('SUPPLIES', 128, 81);
          g.strokeStyle = '#8c5a28';
          g.lineWidth = 7;
          for (const x of [84, 172]) {
            g.beginPath();
            g.moveTo(x, 226);
            g.lineTo(x, 176);
            g.moveTo(x - 16, 194);
            g.lineTo(x, 174);
            g.lineTo(x + 16, 194);
            g.stroke();
          }
        }
      },
      { seed: 51, grain: 0.2, bumpGrain: 0.15 },
    ),
  fur: () =>
    surface(
      (g, s, h) => {
        fill(g, s, h ? '#777' : '#ffffff');
      },
      { seed: 61, grain: 0.35, bumpGrain: 1.6 },
    ),
  grass: () =>
    surface(
      (g, s, h) => {
        const r = rng(71);
        fill(g, s, h ? '#777' : '#62bd45');
        for (let i = 0; i < 420; i++) {
          g.strokeStyle = h ? '#aaa' : ['#7fd458', '#4fa638', '#8be065', '#57b03e'][i % 4];
          g.lineWidth = 2;
          const x = r() * s;
          const y = r() * s;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + (r() - 0.5) * 8, y - 6 - r() * 10);
          g.stroke();
        }
      },
      { seed: 72, grain: 0.3 },
    ),
  snow: () =>
    surface(
      (g, s, h) => {
        fill(g, s, h ? '#888' : '#f3f8ff');
      },
      { seed: 81, grain: 0.08, bumpGrain: 0.7 },
    ),
};

export function surfaceMaterial(name, options = {}) {
  const key = `surface:${name}`;
  if (!cache.has(key)) cache.set(key, SURFACES[name]());
  const { map, bump } = cache.get(key);
  const { bumpScale = 1.4, ...rest } = options;
  return new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale, roughness: 0.85, ...rest });
}

export function textTexture(
  text,
  { w = 512, h = 256, bg = null, fg = '#ffffff', size = 96, stroke = null, radius = 0, border = null, icon = null } = {},
) {
  const key = `text:${[text, w, h, bg, fg, size, stroke, border, icon].join('|')}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      texture(
        canvas(w, h, (g) => {
          if (bg) {
            g.fillStyle = bg;
            g.beginPath();
            g.roundRect(0, 0, w, h, radius);
            g.fill();
          }
          if (border) {
            g.strokeStyle = border;
            g.lineWidth = 14;
            g.beginPath();
            g.roundRect(12, 12, w - 24, h - 24, Math.max(0, radius - 8));
            g.stroke();
          }
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineJoin = 'round';
          const lines = text.split('\n');
          const lead = size * 1.05;
          lines.forEach((line, i) => {
            g.font = `${size}px ${DISPLAY}`;
            const fit = Math.min(1, (w - 50) / g.measureText(line).width);
            g.font = `${size * fit}px ${DISPLAY}`;
            const y = h / 2 + (i - (lines.length - 1) / 2) * lead;
            if (stroke) {
              g.strokeStyle = stroke;
              g.lineWidth = size * 0.2;
              g.strokeText(line, w / 2, y);
            }
            g.fillStyle = fg;
            g.fillText(line, w / 2, y);
          });
        }),
        { repeat: false },
      ),
    );
  }
  return cache.get(key);
}

export function painted(key, w, h, paint, options) {
  if (!cache.has(key)) cache.set(key, texture(canvas(w, h, paint), options));
  return cache.get(key);
}

export const softDot = () =>
  painted(
    'softDot',
    64,
    64,
    (g) => {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.35, 'rgba(255,255,255,.55)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
    },
    { repeat: false },
  );
