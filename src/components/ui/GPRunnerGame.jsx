import React, { useRef, useEffect, useState, useCallback } from 'react';

/**
 * GP Runner — a tongue-in-cheek "Chrome dino" style mini-game.
 *
 * A pixel-art GP (white coat + stethoscope) runs through a hospital corridor and
 * has to jump the relentless workload (patients, test results, requests,
 * injections, scripts, calls, eConsults, admin). It speeds up progressively,
 * scores a point per item cleared, and gives a cheeky bonus each time the GP
 * survives a "full day's work".
 *
 * Controls: SPACE or tap/click to start and to jump.
 *
 * Launched on demand from the home-page header (no heavy data loading on the
 * main thread there, so it stays smooth).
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
  const [phase, setPhase] = useState('idle'); // idle | playing | over
  const [result, setResult] = useState({ score: 0, days: 0, hitBy: '' });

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
    s.score = 0;
    s.days = 0;
    s.spawnTimer = s.W * 0.55;
    s.frame = 0;
    s.flash = 0;
    s.flashMsg = '';
    s.bgProps = [];
    s.bgTimer = 0;
  }, []);

  const startGame = useCallback(() => {
    if (!sRef.current) return;
    resetGame();
    setPhase('playing');
    sRef.current.phase = 'playing';
  }, [resetGame]);

  const jump = useCallback(() => {
    const s = sRef.current;
    if (!s || !s.onGround) return;
    s.vy = JUMP_V;
    s.onGround = false;
  }, []);

  const press = useCallback(() => {
    const s = sRef.current;
    const ph = s?.phase || phase;
    if (ph === 'playing') jump();
    else startGame();
  }, [phase, jump, startGame]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    let raf = 0;

    const sizeCanvas = () => {
      const dpr = window.devicePixelRatio || 1;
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
      s.obstacles.push({ x: s.W + 4, type, w: size.w, h: size.h, counted: false });
    };

    const update = (s) => {
      s.frame++;
      if (s.speed < MAX_SPEED) s.speed += ACCEL;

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

      const docBox = {
        x: DOCTOR_X + PIXEL * 2,
        y: s.doctorY + PIXEL,
        w: DOCTOR_SIZE.w - PIXEL * 4,
        h: DOCTOR_SIZE.h - PIXEL,
      };

      for (const o of s.obstacles) {
        o.x -= s.speed;
        const oy = s.groundY - o.h;
        if (!o.counted && o.x + o.w < DOCTOR_X) {
          o.counted = true;
          s.score++;
          if (s.score > 0 && s.score % DAY_TARGET === 0) {
            s.days++;
            s.score += DAY_BONUS;
            s.flash = 110;
            s.flashMsg = DAY_MESSAGES[(s.days - 1) % DAY_MESSAGES.length];
          }
        }
        if (
          docBox.x < o.x + o.w - PIXEL &&
          docBox.x + docBox.w > o.x + PIXEL &&
          docBox.y + docBox.h > oy + PIXEL
        ) {
          s.phase = 'over';
          setResult({ score: s.score, days: s.days, hitBy: o.type.label });
          setPhase('over');
        }
      }
      s.obstacles = s.obstacles.filter((o) => o.x + o.w > -8);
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
      drawSprite(ctx, frame, DOCTOR_X, s.doctorY);

      // HUD
      ctx.fillStyle = '#0f172a';
      ctx.font = `bold 14px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(`PATIENTS SEEN ${String(s.score).padStart(4, '0')}`, 12, 22);
      if (s.days > 0) {
        ctx.fillStyle = '#0d9488';
        ctx.font = `bold 11px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.fillText(`DAYS WORKED ${s.days}`, W - 12, 22);
      }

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

  return (
    <div ref={wrapRef} className="relative w-full select-none" style={{ touchAction: 'manipulation' }}>
      <canvas
        ref={canvasRef}
        className="block w-full rounded-xl border-2 border-slate-900 cursor-pointer"
        style={{ imageRendering: 'pixelated' }}
      />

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
            Help the overworked GP jump the never-ending workload.
          </div>
          <div className="mt-3 text-[11px] sm:text-xs font-bold text-white bg-teal-600 rounded-lg px-3 py-1.5 shadow animate-pulse">
            CLICK THE GP or press SPACE to start
          </div>
        </button>
      )}

      {phase === 'over' && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center bg-white/85 backdrop-blur-[1px] text-center px-4 rounded-xl"
          style={{ fontFamily: FONT }}
        >
          <div className="text-lg sm:text-xl font-bold text-slate-900">BURNOUT! 🩺</div>
          <div className="mt-1 text-xs text-slate-600">
            Taken out by a {result.hitBy.toLowerCase()}.
          </div>
          <div className="mt-2 text-sm font-bold text-slate-900">
            {result.score} patients seen
            {result.days > 0 && ` · ${result.days} full day${result.days > 1 ? 's' : ''} worked`}
          </div>
          <button
            type="button"
            onClick={startGame}
            className="mt-4 text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 rounded-lg px-4 py-2 shadow transition-colors"
          >
            PLAY AGAIN (SPACE)
          </button>
        </div>
      )}
    </div>
  );
}
