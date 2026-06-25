import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  cleanName,
  submitScore,
  listTopScores,
  isHighScore,
  recordPlay,
  NAME_MAX_LEN,
} from '../../utils/gameLeaderboard';

/**
 * GP Runner — a tongue-in-cheek "Chrome dino" style mini-game.
 *
 * A pixel-art GP (white coat + stethoscope) runs through a hospital corridor and
 * has to jump the relentless workload (patients, test results, requests,
 * injections, scripts, calls, eConsults, admin). It speeds up progressively and
 * scores points per item cleared.
 *
 * Addictive layer (kept lightweight so the game stays smooth):
 *   - NEAR-MISS COMBOS: clearing workload at the last pixel builds a score
 *     multiplier (xN). Keep chaining before the combo timer runs out.
 *   - COFFEE + POWER HOUR: grab floating coffees to fill the caffeine meter.
 *     Fill it and the GP enters "POWER HOUR" — briefly invincible, double
 *     points, smashing straight through the workload.
 *   - GLOBAL LEADERBOARD: beat the top 5 and stamp your name on it.
 *
 * Controls: SPACE or tap/click to start and to jump.
 */

// ----- Colour palette (modern pixel art) --------------------------------------
// Each sprite cell is a single character mapped to a colour. '.' = transparent.

const PALETTE = {
  K: '#1f2937', // dark outline / shoes
  W: '#ffffff', // coat white
  L: '#dbe4f0', // coat shadow
  G: '#cbd5e1', // metal / silver (stethoscope)
  g: '#94a3b8', // grey
  S: '#f6c79b', // skin
  d: '#e0a576', // skin shadow
  H: '#3f2d20', // hair
  U: '#14b8a6', // teal scrubs
  T: '#2563eb', // stethoscope tube / blue
  b: '#1e3a8a', // dark blue
  R: '#ef4444', // red
  O: '#f97316', // orange
  Y: '#facc15', // yellow
  N: '#22c55e', // green
  M: '#e2e8f0', // light (coffee cup)
};

// ----- GP sprites (14 wide). Shared upper body, three leg frames. -------------

const GP_HEAD = [
  '....HHHHHH....',
  '...HHHHHHHH...',
  '..HHSSSSSSHH..',
  '..HSSKSSKSSH..',
  '..HSSSSSSSSH..',
  '....SSddSS....',
  '....TSSST.....',
  '..WWTWWWWTWW..',
  '..WWWTGGTWWW..',
  '.SWWWWWWWWWLS.',
  '..WWUUUUUUWL..',
];

const GP_LEGS_A = [
  '....UU..UU....',
  '...UU....UU...',
  '..KKK....KKK..',
];

const GP_LEGS_B = [
  '....UU..UU....',
  '.....UUUU.....',
  '.....KKKK.....',
];

const GP_LEGS_JUMP = [
  '....UUUUUU....',
  '...UU....UU...',
  '..KKK....KKK..',
];

const GP_RUN_A = [...GP_HEAD, ...GP_LEGS_A];
const GP_RUN_B = [...GP_HEAD, ...GP_LEGS_B];
const GP_JUMP = [...GP_HEAD, ...GP_LEGS_JUMP];

// ----- Obstacle sprites (in colour) -------------------------------------------

const PATIENT = [
  '..SSSS..',
  '.SSSSSS.',
  '.SKSSKS.',
  '.SSSSSS.',
  '..NNNN..',
  '.NNNNNN.',
  'NNNNNNNN',
  '.NNNNNN.',
  '.NNNNNN.',
  '.NN..NN.',
  '.KK..KK.',
];

const RESULTS = [
  '..gGGg..',
  '.WWWWWW.',
  '.WRRRRW.',
  '.WWWWWW.',
  '.WKKKKW.',
  '.WWWWWW.',
  '.WKKKKW.',
  '.WWWWWW.',
  '.WKKKKW.',
  '.WWWWWW.',
  '.WWWWWW.',
];

const ENVELOPE = [
  'WWWWWWWW',
  'WbWWWWbW',
  'WWbWWbWW',
  'WWWbbWWW',
  'WWWWWWWW',
  'WWWWWWWW',
  'KKKKKKKK',
];

const SYRINGE = [
  '..bb..',
  '..bb..',
  '.GGGG.',
  '.GTTG.',
  '.GTTG.',
  '.GTTG.',
  '.GTTG.',
  '.GGGG.',
  '..GG..',
  '..g...',
  '..g...',
];

const PILLS = [
  '.bbbb.',
  '.bbbb.',
  'OOOOOO',
  'OWWWWO',
  'OWKKWO',
  'OWKKWO',
  'OWWWWO',
  'OOOOOO',
  'OOOOOO',
  '.OOOO.',
];

const PHONE = [
  'KKKKKK',
  'KWWWWK',
  'KWNNWK',
  'KWNNWK',
  'KWWWWK',
  'KKKKKK',
];

const MONITOR = [
  'KKKKKKKK',
  'KTTTTTTK',
  'KTWWWWTK',
  'KTWNNWTK',
  'KTTTTTTK',
  'KKKKKKKK',
  '...KK...',
  '..KKKK..',
];

const FOLDER = [
  'YYY.....',
  'YYYYYYYY',
  'YWWWWWWY',
  'YWWWWWWY',
  'YYYYYYYY',
  'YYYYYYYY',
  'YYYYYYYY',
];

// Collectible coffee cup (floats; grab it to fill the caffeine meter).
const COFFEE = [
  '.MMMMMM.',
  '.WWWWWW.',
  '.WMMMMW.',
  'RRRRRRRR',
  'RWMMMMWR',
  'RRRRRRRR',
  '.WWWWWW.',
  '..KWWK..',
  '...KK...',
];

const OBSTACLE_TYPES = [
  { key: 'patient', label: 'PATIENT', sprite: PATIENT },
  { key: 'results', label: 'RESULTS', sprite: RESULTS },
  { key: 'request', label: 'REQUEST', sprite: ENVELOPE },
  { key: 'injection', label: 'INJECTION', sprite: SYRINGE },
  { key: 'script', label: 'SCRIPT', sprite: PILLS },
  { key: 'call', label: 'PHONE CALL', sprite: PHONE },
  { key: 'econsult', label: 'eCONSULT', sprite: MONITOR },
  { key: 'admin', label: 'ADMIN', sprite: FOLDER },
];

// ----- Tuning -----------------------------------------------------------------

const PIXEL = 4;
const DOCTOR_X = 44;
const BASE_SPEED = 4;
const MAX_SPEED = 12;
const ACCEL = 0.0016;
const GRAVITY = 0.62;
const JUMP_V = -11.5;
const DAY_TARGET = 30;
const DAY_BONUS = 50;

// Addictive layer
const NEAR_MISS_PX = 18;       // vertical clearance under which a jump "counts"
const COMBO_WINDOW = 95;       // frames a combo stays alive between near-misses
const COMBO_MULT_CAP = 8;      // x8 maximum multiplier
const COFFEE_FILL = 0.34;      // ~3 coffees fill the meter
const CAFFEINE_DRAIN = 0.00035; // gentle drain so you keep grabbing
const POWER_HOUR_FRAMES = 360; // ~6s of invincible double-points frenzy

const DAY_MESSAGES = [
  'FULL DAY DONE!  +50',
  'ANOTHER SHIFT SURVIVED  +50',
  'YOU SAVED THE DAY  +50',
  'WORK / LIFE BALANCE?  +50',
];

const FONT = "'Courier New', monospace";

function spriteSize(sprite) {
  const w = Math.max(...sprite.map((r) => r.length));
  return { w: w * PIXEL, h: sprite.length * PIXEL };
}

function drawSprite(ctx, sprite, x, y, scale = PIXEL) {
  for (let r = 0; r < sprite.length; r++) {
    const row = sprite[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.' || ch === ' ') continue;
      const col = PALETTE[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(x + c * scale), Math.round(y + r * scale), scale, scale);
    }
  }
}

const DOCTOR_SIZE = spriteSize(GP_RUN_A);
const COFFEE_SIZE = spriteSize(COFFEE);

// ----- Tiny chiptune sound engine (Web Audio, no asset files) -----------------

function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;

  const ensure = () => {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };

  const tone = (freq, dur, { type = 'square', vol = 0.18, slideTo = null, when = 0 } = {}) => {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    const t0 = ac.currentTime + when;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  };

  const arp = (freqs, step, opts) => freqs.forEach((f, i) => tone(f, step * 1.4, { ...opts, when: i * step }));

  return {
    resume: () => ensure(),
    isMuted: () => muted,
    setMuted: (m) => { muted = m; },
    point: (combo = 0) => tone(420 + Math.min(combo, 8) * 55, 0.07, { type: 'square', vol: 0.14 }),
    nearMiss: (combo = 1) => tone(700 + Math.min(combo, 8) * 60, 0.06, { type: 'triangle', vol: 0.16 }),
    jump: () => tone(300, 0.12, { type: 'square', vol: 0.12, slideTo: 620 }),
    coffee: () => arp([660, 880], 0.06, { type: 'triangle', vol: 0.18 }),
    bonus: () => arp([523, 659, 784, 1047], 0.08, { type: 'square', vol: 0.16 }),
    powerHour: () => arp([523, 659, 784, 1047, 1319], 0.075, { type: 'sawtooth', vol: 0.14 }),
    smash: () => tone(900, 0.05, { type: 'square', vol: 0.12, slideTo: 1500 }),
    over: () => arp([523, 392, 311, 196], 0.13, { type: 'sawtooth', vol: 0.16 }),
  };
}

// ----- A small SVG GP for the header button -----------------------------------

export function GPManIcon({ size = 20, className = '' }) {
  const cols = Math.max(...GP_RUN_A.map((r) => r.length));
  const rows = GP_RUN_A.length;
  const rects = [];
  for (let r = 0; r < rows; r++) {
    const row = GP_RUN_A[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.' || ch === ' ' || !PALETTE[ch]) continue;
      rects.push(<rect key={`${r}-${c}`} x={c} y={r} width={1.02} height={1.02} fill={PALETTE[ch]} />);
    }
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${cols} ${rows}`}
      className={className}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {rects}
    </svg>
  );
}

// ----- The game ---------------------------------------------------------------

export default function GPRunnerGame() {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const sRef = useRef(null);
  const audioRef = useRef(null);
  const awaitingRef = useRef(false);

  const [phase, setPhase] = useState('idle'); // idle | playing | over
  const [result, setResult] = useState({ score: 0, patients: 0, days: 0, hitBy: '', maxCombo: 0, powerHours: 0 });
  const [muted, setMuted] = useState(() => {
    try { return localStorage.getItem('surgeryRunnerMuted') === '1'; } catch { return false; }
  });

  // Leaderboard state
  const [topScores, setTopScores] = useState([]);
  const [boardLoading, setBoardLoading] = useState(false);
  const [qualifies, setQualifies] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [myId, setMyId] = useState(null);

  if (!audioRef.current) audioRef.current = createAudio();
  useEffect(() => { audioRef.current.setMuted(muted); }, [muted]);

  // Reigning champion shown on the start screen (extra motivation to play).
  useEffect(() => {
    let cancelled = false;
    listTopScores(5).then((b) => { if (!cancelled) setTopScores(b); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      try { localStorage.setItem('surgeryRunnerMuted', next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const ensureState = useCallback((W, H) => {
    if (!sRef.current) sRef.current = {};
    const s = sRef.current;
    s.W = W;
    s.H = H;
    s.groundY = H - 24;
    return s;
  }, []);

  const resetGame = useCallback(() => {
    const s = sRef.current;
    if (!s) return;
    const docTop = s.groundY - DOCTOR_SIZE.h;
    s.doctorBaseY = docTop;
    s.doctorY = docTop;
    s.vy = 0;
    s.onGround = true;
    s.speed = BASE_SPEED;
    s.obstacles = [];
    s.coffees = [];
    s.popups = [];
    s.score = 0;
    s.patients = 0;
    s.days = 0;
    s.combo = 0;
    s.comboTimer = 0;
    s.maxCombo = 0;
    s.caffeine = 0;
    s.powerHour = 0;
    s.powerHours = 0;
    s.spawnTimer = s.W * 0.55;
    s.coffeeTimer = s.W * 0.9;
    s.frame = 0;
    s.flash = 0;
    s.flashMsg = '';
    s.bgProps = [];
    s.bgTimer = 0;
  }, []);

  const startGame = useCallback(() => {
    if (!sRef.current) return;
    audioRef.current.resume();
    resetGame();
    setPhase('playing');
    setSubmitted(false);
    setQualifies(false);
    setMyId(null);
    setNameInput('');
    sRef.current.phase = 'playing';
  }, [resetGame]);

  const jump = useCallback(() => {
    const s = sRef.current;
    if (!s || !s.onGround) return;
    s.vy = JUMP_V;
    s.onGround = false;
    audioRef.current.jump();
  }, []);

  const press = useCallback(() => {
    const s = sRef.current;
    const ph = s?.phase || phase;
    if (ph === 'playing') jump();
    else if (ph === 'over') { if (!awaitingRef.current) startGame(); }
    else startGame();
  }, [phase, jump, startGame]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    const audio = audioRef.current;
    let raf = 0;

    const sizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(280, wrap.clientWidth);
      const cssH = 200;
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const s = ensureState(cssW, cssH);
      if (!s.obstacles) {
        resetGame();
      } else {
        const docTop = s.groundY - DOCTOR_SIZE.h;
        s.doctorBaseY = docTop;
        if (s.onGround) s.doctorY = docTop;
      }
      s.phase = s.phase || 'idle';
    };

    sizeCanvas();
    const ro = new ResizeObserver(sizeCanvas);
    ro.observe(wrap);

    const spawnObstacle = (s) => {
      const type = OBSTACLE_TYPES[(Math.random() * OBSTACLE_TYPES.length) | 0];
      const size = spriteSize(type.sprite);
      s.obstacles.push({ x: s.W + 4, type, w: size.w, h: size.h, counted: false, nearMiss: false });
    };

    const spawnCoffee = (s) => {
      const y = s.doctorBaseY - 18 - Math.random() * 46;
      s.coffees.push({ x: s.W + 8, y, w: COFFEE_SIZE.w, h: COFFEE_SIZE.h, taken: false, bob: Math.random() * Math.PI * 2 });
    };

    const popup = (s, x, y, text, color) => {
      s.popups.push({ x, y, text, color, life: 50 });
    };

    const triggerPowerHour = (s) => {
      s.powerHour = POWER_HOUR_FRAMES;
      s.powerHours++;
      s.caffeine = 0;
      s.flash = 120;
      s.flashMsg = 'POWER HOUR!  x2';
      audio.powerHour();
    };

    const update = (s) => {
      s.frame++;
      if (s.speed < MAX_SPEED) s.speed += ACCEL;
      if (s.powerHour > 0) s.powerHour--;

      if (s.comboTimer > 0) {
        s.comboTimer--;
        if (s.comboTimer === 0) s.combo = 0;
      }
      if (s.powerHour === 0 && s.caffeine > 0) s.caffeine = Math.max(0, s.caffeine - CAFFEINE_DRAIN);

      s.vy += GRAVITY;
      s.doctorY += s.vy;
      if (s.doctorY >= s.doctorBaseY) {
        s.doctorY = s.doctorBaseY;
        s.vy = 0;
        s.onGround = true;
      }

      s.bgTimer -= s.speed;
      if (s.bgTimer <= 0) {
        s.bgProps.push({ x: s.W + 14, y: 26 + Math.random() * 26 });
        s.bgTimer = 220 + Math.random() * 160;
      }
      s.bgProps.forEach((p) => { p.x -= s.speed * 0.4; });
      s.bgProps = s.bgProps.filter((p) => p.x > -24);

      s.spawnTimer -= s.speed;
      if (s.spawnTimer <= 0) {
        spawnObstacle(s);
        const minGap = s.speed * 48;
        s.spawnTimer = minGap + Math.random() * (minGap * 0.9 + 90);
      }

      s.coffeeTimer -= s.speed;
      if (s.coffeeTimer <= 0) {
        spawnCoffee(s);
        s.coffeeTimer = s.speed * 150 + Math.random() * 600;
      }

      const docBox = {
        x: DOCTOR_X + PIXEL * 2,
        y: s.doctorY + PIXEL,
        w: DOCTOR_SIZE.w - PIXEL * 4,
        h: DOCTOR_SIZE.h - PIXEL,
      };

      const mult = Math.min(1 + s.combo, COMBO_MULT_CAP);
      const powerMult = s.powerHour > 0 ? 2 : 1;

      for (const o of s.obstacles) {
        o.x -= s.speed;
        const oy = s.groundY - o.h;

        const xOverlap = docBox.x < o.x + o.w && docBox.x + docBox.w > o.x;
        if (xOverlap && !s.onGround) {
          const clearance = oy - (docBox.y + docBox.h);
          if (clearance >= -PIXEL && clearance < NEAR_MISS_PX) o.nearMiss = true;
        }

        if (!o.counted && o.x + o.w < DOCTOR_X) {
          o.counted = true;
          s.patients++;
          if (o.nearMiss && s.powerHour === 0) {
            s.combo = Math.min(s.combo + 1, COMBO_MULT_CAP - 1);
            s.comboTimer = COMBO_WINDOW;
            s.maxCombo = Math.max(s.maxCombo, s.combo);
            audio.nearMiss(s.combo);
            popup(s, DOCTOR_X + 30, s.doctorBaseY - 30, `NEAR MISS x${1 + s.combo}`, '#f97316');
          }
          s.score += mult * powerMult;
          audio.point(s.combo);
          if (s.patients > 0 && s.patients % DAY_TARGET === 0) {
            s.days++;
            s.score += DAY_BONUS;
            s.flash = 110;
            s.flashMsg = DAY_MESSAGES[(s.days - 1) % DAY_MESSAGES.length];
            audio.bonus();
          }
        }

        const hit = docBox.x < o.x + o.w - PIXEL &&
          docBox.x + docBox.w > o.x + PIXEL &&
          docBox.y + docBox.h > oy + PIXEL;
        if (hit && !o.smashed) {
          if (s.powerHour > 0) {
            o.smashed = true;
            o.counted = true;
            s.patients++;
            s.score += 2 * powerMult;
            audio.smash();
          } else {
            s.phase = 'over';
            audio.over();
            setResult({
              score: Math.floor(s.score), patients: s.patients, days: s.days,
              hitBy: o.type.label, maxCombo: s.maxCombo, powerHours: s.powerHours,
            });
            setPhase('over');
          }
        }
      }
      s.obstacles = s.obstacles.filter((o) => o.x + o.w > -8 && !o.smashed);

      for (const cup of s.coffees) {
        cup.x -= s.speed;
        cup.bob += 0.12;
        if (!cup.taken) {
          const cy = cup.y + Math.sin(cup.bob) * 4;
          const grab = docBox.x < cup.x + cup.w && docBox.x + docBox.w > cup.x &&
            docBox.y < cy + cup.h && docBox.y + docBox.h > cy;
          if (grab) {
            cup.taken = true;
            s.caffeine = Math.min(1, s.caffeine + COFFEE_FILL);
            audio.coffee();
            popup(s, cup.x + cup.w / 2, cy - 6, '+CAFFEINE', '#b45309');
            if (s.caffeine >= 1 && s.powerHour === 0) triggerPowerHour(s);
          }
        }
      }
      s.coffees = s.coffees.filter((c) => c.x + c.w > -8 && !c.taken);

      s.popups.forEach((p) => { p.y -= 0.8; p.x -= s.speed * 0.4; p.life--; });
      s.popups = s.popups.filter((p) => p.life > 0);

      if (s.flash > 0) s.flash--;
    };

    const groundShadow = (cx, w, groundY) => {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
      ctx.beginPath();
      ctx.ellipse(cx, groundY + 3, Math.max(8, w * 0.5), 3, 0, 0, Math.PI * 2);
      ctx.fill();
    };

    const draw = (s) => {
      const { W, H, groundY } = s;

      // wall gradient
      const wall = ctx.createLinearGradient(0, 0, 0, groundY);
      wall.addColorStop(0, '#eaf4ff');
      wall.addColorStop(1, '#dbeafe');
      ctx.fillStyle = wall;
      ctx.fillRect(0, 0, W, groundY);

      // background medical cross signs, scrolling
      for (const p of s.bgProps) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(p.x - 9, p.y - 9, 18, 18);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(p.x - 9, p.y - 9, 18, 1);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(p.x - 2, p.y - 6, 4, 12);
        ctx.fillRect(p.x - 6, p.y - 2, 12, 4);
      }

      // corridor trim
      ctx.fillStyle = 'rgba(45, 212, 191, 0.18)';
      ctx.fillRect(0, groundY - 24, W, 24);
      ctx.fillStyle = '#5eead4';
      ctx.fillRect(0, groundY - 26, W, 3);

      // floor
      const floor = ctx.createLinearGradient(0, groundY, 0, H);
      floor.addColorStop(0, '#f1f5f9');
      floor.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = floor;
      ctx.fillRect(0, groundY, W, H - groundY);
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, groundY, W, 2);
      ctx.fillStyle = '#94a3b8';
      const off = (s.frame * s.speed) % 26;
      for (let x = -off; x < W; x += 26) {
        ctx.fillRect(x, groundY + 10, 12, 2);
      }

      // Power Hour: simple golden floor tint (no per-frame gradients/auras)
      if (s.powerHour > 0 && s.frame % 8 < 4) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.12)';
        ctx.fillRect(0, 0, W, groundY);
      }

      // coffees
      for (const cup of s.coffees) {
        if (cup.taken) continue;
        const cy = cup.y + Math.sin(cup.bob) * 4;
        drawSprite(ctx, COFFEE, cup.x, cy);
      }

      // obstacles + labels
      for (const o of s.obstacles) {
        const oy = groundY - o.h;
        groundShadow(o.x + o.w / 2, o.w, groundY);
        drawSprite(ctx, o.type.sprite, o.x, oy);
        ctx.fillStyle = '#475569';
        ctx.font = `bold 9px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(o.type.label, o.x + o.w / 2, groundY + 20);
      }

      // doctor
      groundShadow(DOCTOR_X + DOCTOR_SIZE.w / 2, DOCTOR_SIZE.w * 0.7, groundY);
      let frame;
      if (!s.onGround) frame = GP_JUMP;
      else frame = Math.floor(s.frame / 6) % 2 === 0 ? GP_RUN_A : GP_RUN_B;
      if (!(s.powerHour > 0 && s.frame % 8 < 2)) drawSprite(ctx, frame, DOCTOR_X, s.doctorY);

      // popups
      for (const p of s.popups) {
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 28));
        ctx.fillStyle = p.color;
        ctx.font = `bold 11px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(p.text, p.x, p.y);
      }
      ctx.globalAlpha = 1;

      // HUD — score + patients
      ctx.fillStyle = '#0f172a';
      ctx.font = `bold 15px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(`SCORE ${String(Math.floor(s.score)).padStart(5, '0')}`, 12, 22);
      ctx.fillStyle = '#475569';
      ctx.font = `bold 9px ${FONT}`;
      ctx.fillText(`PATIENTS SEEN ${s.patients}`, 12, 35);

      // caffeine meter
      const barX = 12, barY = 41, barW = 96, barH = 7;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = s.powerHour > 0 ? '#facc15' : '#b45309';
      ctx.fillRect(barX, barY, Math.round(barW * (s.powerHour > 0 ? 1 : s.caffeine)), barH);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX + 0.5, barY + 0.5, barW, barH);
      ctx.fillStyle = '#b45309';
      ctx.font = `bold 8px ${FONT}`;
      ctx.fillText(s.powerHour > 0 ? 'POWER HOUR' : 'CAFFEINE', barX + barW + 6, barY + barH);

      // combo indicator (top centre)
      if (s.combo > 0) {
        ctx.fillStyle = s.comboTimer % 10 < 5 ? '#f97316' : '#ef4444';
        ctx.font = `bold 16px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(`COMBO x${Math.min(1 + s.combo, COMBO_MULT_CAP)}`, W / 2, 22);
        ctx.fillStyle = 'rgba(249, 115, 22, 0.3)';
        ctx.fillRect(W / 2 - 40, 26, 80, 3);
        ctx.fillStyle = '#f97316';
        ctx.fillRect(W / 2 - 40, 26, 80 * (s.comboTimer / COMBO_WINDOW), 3);
      }

      // days worked (top-right)
      if (s.days > 0) {
        ctx.fillStyle = '#0d9488';
        ctx.font = `bold 11px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.fillText(`DAYS WORKED ${s.days}`, W - 12, 22);
      }

      // big flash messages
      if (s.flash > 0 && s.flashMsg) {
        ctx.fillStyle = s.flash % 16 < 8 ? '#0d9488' : '#f97316';
        ctx.font = `bold 16px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(s.flashMsg, W / 2, H / 2 - 26);
      }
      ctx.textAlign = 'left';
    };

    const loop = () => {
      const s = sRef.current;
      if (s && s.W) {
        if (s.phase === 'playing') update(s);
        draw(s);
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);

    const onKey = (e) => {
      const el = document.activeElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        press();
      }
    };
    const onPointer = (e) => {
      e.preventDefault();
      press();
    };

    window.addEventListener('keydown', onKey);
    canvas.addEventListener('pointerdown', onPointer);

    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('pointerdown', onPointer);
    };
  }, [ensureState, resetGame, press]);

  // On game over: log the play and load the leaderboard.
  useEffect(() => {
    if (phase !== 'over') return;
    let cancelled = false;
    setSubmitted(false);
    setMyId(null);
    setNameInput('');
    setBoardLoading(true);
    recordPlay(result);
    listTopScores(5)
      .then((board) => {
        if (cancelled) return;
        setTopScores(board);
        setQualifies(isHighScore(result.score, board, 5));
        setBoardLoading(false);
      })
      .catch(() => { if (!cancelled) setBoardLoading(false); });
    return () => { cancelled = true; };
  }, [phase, result]);

  useEffect(() => {
    awaitingRef.current = phase === 'over' && qualifies && !submitted;
  }, [phase, qualifies, submitted]);

  const submitName = useCallback(async () => {
    const cleaned = cleanName(nameInput);
    if (!cleaned || submitting) return;
    setSubmitting(true);
    try {
      const rec = await submitScore({ name: cleaned, score: result.score, days: result.days });
      const board = await listTopScores(5);
      setTopScores(board);
      setMyId(rec.id);
      setSubmitted(true);
    } catch {
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  }, [nameInput, submitting, result]);

  const showNameEntry = phase === 'over' && qualifies && !submitted;

  return (
    <div ref={wrapRef} className="relative w-full select-none" style={{ touchAction: 'manipulation' }}>
      <canvas
        ref={canvasRef}
        className="block w-full rounded-xl border-2 border-slate-900 cursor-pointer"
        style={{ imageRendering: 'pixelated' }}
      />

      {/* Mute toggle */}
      <button
        type="button"
        onClick={toggleMute}
        aria-label={muted ? 'Unmute game' : 'Mute game'}
        className="absolute top-1.5 right-1.5 z-10 p-1.5 rounded-lg bg-white/70 hover:bg-white text-slate-700 border border-slate-300 shadow-sm"
      >
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>

      {phase === 'idle' && (
        <button
          type="button"
          onClick={startGame}
          className="absolute inset-0 flex flex-col items-center justify-center bg-white/70 backdrop-blur-[1px] text-center px-4 rounded-xl"
          style={{ fontFamily: FONT }}
        >
          <div className="mb-1">
            <GPManIcon size={44} />
          </div>
          <div className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
            🏥 SURGERY RUNNER
          </div>
          <div className="mt-1 text-xs sm:text-sm text-slate-700 max-w-xs">
            Jump the workload. Chain near-misses for combos. Grab ☕ for POWER HOUR.
          </div>
          {topScores[0] && (
            <div className="mt-1.5 text-[11px] font-bold text-amber-700">
              👑 BEAT {topScores[0].name} · {topScores[0].score}
            </div>
          )}
          <div className="mt-2.5 text-[11px] sm:text-xs font-bold text-white bg-teal-600 rounded-lg px-3 py-1.5 shadow animate-pulse">
            CLICK THE GP or press SPACE to start
          </div>
        </button>
      )}

      {phase === 'over' && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center bg-white/90 backdrop-blur-[1px] text-center px-4 rounded-xl overflow-y-auto py-3"
          style={{ fontFamily: FONT }}
        >
          <div className="text-base sm:text-lg font-bold text-slate-900">BURNOUT! 🩺</div>
          <div className="text-[11px] text-slate-600">
            Taken out by a {result.hitBy.toLowerCase()}.
          </div>
          <div className="mt-1 text-sm font-bold text-slate-900">
            {result.score} pts · {result.patients} patients
            {result.maxCombo > 0 && ` · best combo x${result.maxCombo + 1}`}
          </div>

          {/* Leaderboard */}
          <div className="mt-2 w-full max-w-[260px] text-left">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide text-center mb-1">
              🏆 Top 5 — Surgery Legends
            </div>
            {boardLoading ? (
              <div className="text-center text-[11px] text-slate-400 py-2">loading…</div>
            ) : (
              <ol className="space-y-0.5">
                {topScores.length === 0 && !showNameEntry && (
                  <li className="text-center text-[11px] text-slate-400 py-1">Be the first on the board!</li>
                )}
                {topScores.map((row, i) => (
                  <li
                    key={row.id || i}
                    className={`flex items-center justify-between text-xs px-2 py-0.5 rounded ${
                      row.id && row.id === myId ? 'bg-amber-100 text-amber-800 font-bold' : 'text-slate-700'
                    }`}
                  >
                    <span className="tabular-nums">
                      {i + 1}. {row.name}
                    </span>
                    <span className="tabular-nums font-bold">{row.score}</span>
                  </li>
                ))}
              </ol>
            )}

            {showNameEntry && (
              <form
                onSubmit={(e) => { e.preventDefault(); submitName(); }}
                className="mt-2 flex items-stretch gap-1.5"
              >
                <input
                  autoFocus
                  value={nameInput}
                  onChange={(e) => setNameInput(cleanName(e.target.value))}
                  maxLength={NAME_MAX_LEN}
                  placeholder="YOURNAME"
                  className="flex-1 min-w-0 px-2 py-1 text-xs font-bold uppercase tracking-wider border-2 border-amber-400 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-500 bg-amber-50 text-amber-900 placeholder:text-amber-300"
                  style={{ fontFamily: FONT }}
                />
                <button
                  type="submit"
                  disabled={!cleanName(nameInput) || submitting}
                  className="text-[11px] font-bold text-white bg-amber-500 hover:bg-amber-600 disabled:opacity-50 rounded-lg px-3 shadow"
                >
                  {submitting ? '…' : 'SAVE'}
                </button>
              </form>
            )}
            {showNameEntry && (
              <div className="mt-1 text-center text-[10px] text-amber-700 font-bold animate-pulse">
                NEW HIGH SCORE! One word, max {NAME_MAX_LEN} chars.
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={startGame}
            className="mt-2.5 text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 rounded-lg px-4 py-1.5 shadow transition-colors"
          >
            PLAY AGAIN {showNameEntry ? '' : '(SPACE)'}
          </button>
        </div>
      )}
    </div>
  );
}
