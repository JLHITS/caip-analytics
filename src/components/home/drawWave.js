// Unit coordinates are relative to the labelled area, not the viewport.
// Continue the fabric past both edges so it can bleed into the page margins.
const bell = x => Math.exp(-x * x);
const { sin, cos } = Math;

function thread(depth, time, pointer, back = false) {
  const phase = time * 0.54 + depth * 3.8;
  const first = 0.19 + 0.21 * depth + 0.032 * sin(phase);
  const second = 0.68 + 0.35 * depth + 0.028 * cos(phase * 1.3);
  const curl = 0.033 * sin(phase * 1.4);
  return x => {
    const bend = (pointer.y - 0.5) * pointer.strength * 0.08 * bell((x - pointer.x) * 7);
    const swell = 0.18 * bell((x + 0.24 - depth * 0.12) / 0.28);
    const base = 0.70 - 0.13 * x + swell + bend + 0.025 * sin(11 * x - phase);
    if (back) {
      return base - (0.30 + curl) * bell((x - 0.56 + depth * 0.50) / 0.19)
        - 0.24 * bell((x - 1.23 + depth * 0.38) / 0.22)
        + 0.065 * cos(10 * x + phase);
    }
    return base + depth * 0.135
      - (0.34 + curl) * bell((x - first) / (0.147 + depth * 0.05))
      - (0.342 - curl) * bell((x - second) / (0.16 + depth * 0.04))
      + 0.055 * sin(depth * 6) * sin(7 * x + phase);
  };
}

function spectrum(ctx, left, span, colors) {
  const gradient = ctx.createLinearGradient(left - span * 0.18, 0, left + span * 1.12, 0);
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
  return gradient;
}

// A fixed distribution lets individual lights travel on the same thread
// between frames and keeps the reduced-motion composition deterministic.
const sparks = Array.from({ length: 520 }, (_, i) => ({
  x: (i * 0.61803) % 1,
  y: (i * 0.41421) % 1,
  size: 0.45 + (i * 0.7213) % 1.35,
}));

// One bright pulse passes through all four markers on each trip.
function pulse(ctx, x, y, intensity) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, 46);
  glow.addColorStop(0, '#ffffff');
  glow.addColorStop(0.2, '#66deff9c');
  glow.addColorStop(1, '#0483ff00');
  ctx.globalAlpha = intensity;
  ctx.fillStyle = glow;
  ctx.fillRect(x - 46, y - 46, 92, 92);
}

export function drawWave(ctx, size, time, pointer, signals, placeMarker) {
  const { width, height, span, left } = size;
  const start = Math.max(0, left - span * 0.52);
  const step = span < 500 ? 4 : 6;
  const front = spectrum(ctx, left, span, ['#006fc8', '#13efc3', '#00bdec', '#3275ff', '#8d51ff', '#6144ed']);
  const back = spectrum(ctx, left, span, ['#087ddd', '#207be4', '#4343f2', '#6d39ef', '#493ded', '#b458ff']);
  const crest = thread(0, time, pointer);

  ctx.clearRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';

  // Vary the spacing and brightness along the depth axis. Where the
  // surface folds, overlapping filaments naturally produce a bright ridge.
  function fabric(count, rear, gradient) {
    ctx.strokeStyle = gradient;
    ctx.fillStyle = gradient;
    for (let row = count; row >= 0; row--) {
      const z = row / count;
      const curve = thread(z, time, pointer, rear);
      const edge = row === 0;
      const light = rear ? 0.12 : 0.24;
      const path = new Path2D();
      const drift = (time * 13 + row * 0.7) % step;
      ctx.globalAlpha = light * (1.4 + 0.75 * cos(8 * z + time));
      for (let px = start - step + drift; px < width + step; px += step) {
        const x = (px - left) / span;
        const py = curve(x) * height;
        path.lineTo(px, py);
        if (row % 2 === 0) ctx.fillRect(px - 0.65, py - 0.65, 1.3, 1.3);
      }
      ctx.globalAlpha = edge ? light * 3.8 : light * (0.7 + 0.28 * cos(z * 17 - time));
      ctx.lineWidth = edge ? 1.65 : 0.8;
      ctx.stroke(path);
      if (edge) {
        for (const weight of [6, 15, 32]) {
          ctx.globalAlpha = light * 3.4 / weight;
          ctx.lineWidth = weight;
          ctx.stroke(path);
        }
      }
    }
  }
  fabric(32, true, back);
  fabric(58, false, front);

  ctx.fillStyle = front;
  for (const spark of sparks) {
    const fraction = (spark.x + time * (0.003 + spark.size * 0.003)) % 1;
    const px = start + fraction * (width - start);
    const x = (px - left) / span;
    const py = height * (crest(x) + (spark.y - 0.47) * 0.94 + 0.035 * sin(time + x * 9));
    ctx.globalAlpha = 0.37 + 0.27 * sin(spark.x * 70 + time * 1.7);
    ctx.fillRect(px, py, spark.size, spark.size);
  }

  // Sparks travel in the same direction as the cape. Long trails are
  // drawn on the curve itself, so they don't cut across its peaks.
  ctx.strokeStyle = '#d1fffe';
  for (let i = 0; i < 12; i++) {
    const x = ((i * 0.431 + time * 0.068) % 1) * 1.65 - 0.35;
    const curve = thread((i * 0.37) % 1, time, pointer);
    ctx.lineWidth = i % 3 ? 1 : 1.8;
    for (let j = 0; j < 10; j++) {
      const u = x - j * 0.006;
      ctx.globalAlpha = (1 - j / 10) ** 2 * 0.85;
      ctx.beginPath();
      ctx.moveTo(left + span * u, height * curve(u));
      ctx.lineTo(left + span * (u - 0.006), height * curve(u - 0.006));
      ctx.stroke();
    }
  }
  const head = (time % 9) / 5 - 0.32;
  const px = left + head * span;
  const trail = ctx.createLinearGradient(px - span * 0.20, 0, px, 0);
  trail.addColorStop(0, '#66eaff00');
  trail.addColorStop(1, '#e5ffff');
  ctx.strokeStyle = trail;
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let j = 40; j >= 0; j--) {
    const u = head - j * 0.005;
    ctx.lineTo(left + span * u, height * crest(u));
  }
  ctx.stroke();
  pulse(ctx, px, height * crest(head), 0.85);
  signals.forEach(({ x }, i) => {
    const y = height * crest(x);
    const progress = (head - x) * 6;
    placeMarker(i, y);
    if (progress > 0 && progress < 1) {
      ctx.strokeStyle = signals[i].color;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = (1 - progress) ** 2;
      ctx.beginPath();
      ctx.arc(left + span * x, y, 8 + progress * 44, 0, Math.PI * 2);
      ctx.stroke();
      pulse(ctx, left + span * x, y, (1 - progress) * 0.8);
    }
  });
}
