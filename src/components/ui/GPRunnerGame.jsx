import React, { useRef, useEffect, useState, useCallback } from 'react';

/**
 * GP Runner — a tongue-in-cheek "Chrome dino" style mini-game shown while the
 * National Demand & Capacity data loads.
 *
 * A pixelated black & white GP runs through a hospital corridor and has to jump
 * over the relentless workload (patients, test results, requests, injections...).
 * It gets progressively faster. Score goes up for every item cleared, with a
 * cheeky bonus each time the GP survives a "full day's work".
 *
 * Controls: SPACE or tap/click to start and to jump.
 *
 * Props:
 *   dataReady        - bool, true once the underlying data has finished loading
 *   onBlockingChange - (bool) => void, called true while the player is mid-game
 *                      (or on the game-over screen) so the parent waits before
 *                      revealing the data; called false when the player chooses
 *                      to continue.
 */

// ----- Pixel sprites ('X' = filled pixel) -------------------------------------

const DOCTOR_A = [
  '...XXXX...',
  '..X....X..',
  '..X.XX.X..',
  '..X....X..',
  '...XXXX...',
  '..XXXXXX..',
  '.X.XXXX.X.',
  'XX.XXXX.X.',
  '.X.XXXX.X.',
  '...XXXX...',
  '...XXXX...',
  '...X..X...',
  '..XX...X..',
  '.XX....XX.',
  'XX......X.',
];

const DOCTOR_B = [
  '...XXXX...',
  '..X....X..',
  '..X.XX.X..',
  '..X....X..',
  '...XXXX...',
  '..XXXXXX..',
  '.X.XXXX.X.',
  'XX.XXXX.XX',
  '.X.XXXX.X.',
  '...XXXX...',
  '...XXXX...',
  '...X..X...',
  '...X..X...',
  '..XX..XX..',
  '.XX....XX.',
];

const DOCTOR_JUMP = [
  '...XXXX...',
  '..X....X..',
  '..X.XX.X..',
  '..X....X..',
  '...XXXX...',
  '..XXXXXX..',
  'XX.XXXX.XX',
  '.X.XXXX.X.',
  '.X.XXXX.X.',
  '...XXXX...',
  '...XXXX...',
  '..XX..XX..',
  '.XX....XX.',
  '..........',
  '..........',
];

const PATIENT = [
  '..XXX..',
  '.X...X.',
  '.X...X.',
  '..XXX..',
  '...X...',
  '.XXXXX.',
  'X..X..X',
  'X..X..X',
  '...X...',
  '..X.X..',
  '.X...X.',
  '.X...X.',
];

const RESULTS = [
  '.XXXXX.',
  '.X...X.',
  '.X.X.X.',
  '.X...X.',
  '.X.X.X.',
  '.X...X.',
  '.X.X.X.',
  '.X...X.',
  '.XXXXX.',
];

const ENVELOPE = [
  'XXXXXXX',
  'XX...XX',
  'X.X.X.X',
  'X..X..X',
  'X.X.X.X',
  'XXXXXXX',
];

const SYRINGE = [
  '..XX..',
  '..XX..',
  '.XXXX.',
  '.X..X.',
  '.X..X.',
  '.X..X.',
  '.X..X.',
  '.XXXX.',
  '..XX..',
  '..X...',
  '..X...',
];

const PILLS = [
  '.XXXX.',
  '.X..X.',
  'XXXXXX',
  'X.XX.X',
  'X.XX.X',
  'X....X',
  'X.XX.X',
  'XXXXXX',
];

const PHONE = [
  'XX....XX',
  'XXX..XXX',
  '.XXXXXX.',
  '..X..X..',
  '..XXXX..',
];

const MONITOR = [
  'XXXXXXX',
  'X.....X',
  'X.XXX.X',
  'X.....X',
  'XXXXXXX',
  '...X...',
  '..XXX..',
];

const FOLDER = [
  'XXX.....',
  'XXXXXXX.',
  'X......X',
  'X......X',
  'X......X',
  'XXXXXXXX',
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
const DOCTOR_X = 48;
const BASE_SPEED = 4;
const MAX_SPEED = 12;
const ACCEL = 0.0016;       // speed gained per frame
const GRAVITY = 0.62;
const JUMP_V = -11.5;
const DAY_TARGET = 30;      // items cleared = "a full day's work"
const DAY_BONUS = 50;

const DAY_MESSAGES = [
  'FULL DAY DONE!  +50',
  'ANOTHER SHIFT SURVIVED  +50',
  'YOU SAVED THE DAY  +50',
  'WORK/LIFE BALANCE?  +50',
];

const FONT = "'Courier New', monospace";

function spriteSize(sprite) {
  const w = Math.max(...sprite.map((r) => r.length));
  return { w: w * PIXEL, h: sprite.length * PIXEL };
}

function drawSprite(ctx, sprite, x, y, color) {
  ctx.fillStyle = color;
  for (let r = 0; r < sprite.length; r++) {
    const row = sprite[r];
    for (let c = 0; c < row.length; c++) {
      if (row[c] === 'X') {
        ctx.fillRect(Math.round(x + c * PIXEL), Math.round(y + r * PIXEL), PIXEL, PIXEL);
      }
    }
  }
}

const DOCTOR_SIZE = spriteSize(DOCTOR_A);

export default function GPRunnerGame({ dataReady = false, onBlockingChange }) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const sRef = useRef(null);
  const [phase, setPhase] = useState('idle'); // idle | playing | over | done
  const [result, setResult] = useState({ score: 0, days: 0, hitBy: '' });

  // Keep the parent informed about whether it should keep waiting for the game.
  useEffect(() => {
    onBlockingChange?.(phase === 'playing' || phase === 'over');
  }, [phase, onBlockingChange]);

  // Lazily create the mutable game state object.
  const ensureState = useCallback((W, H) => {
    if (!sRef.current) sRef.current = {};
    const s = sRef.current;
    s.W = W;
    s.H = H;
    s.groundY = H - 22;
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

  // Unified "press" action used by space and pointer.
  const press = useCallback(() => {
    const s = sRef.current;
    const ph = s?.phase || phase;
    if (ph === 'playing') jump();
    else if (ph === 'over') startGame(); // play again
    else if (ph === 'idle') startGame();
  }, [phase, jump, startGame]);

  // Main setup: canvas sizing, input handlers, and the render/update loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    let raf = 0;

    const sizeCanvas = () => {
      const dpr = window.devicePixelRatio || 1;
      const cssW = Math.max(260, wrap.clientWidth);
      const cssH = 190;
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
        // keep the doctor grounded after a resize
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
      s.obstacles.push({
        x: s.W + 4,
        type,
        w: size.w,
        h: size.h,
        counted: false,
      });
    };

    const update = (s) => {
      s.frame++;
      if (s.speed < MAX_SPEED) s.speed += ACCEL;

      // doctor physics
      s.vy += GRAVITY;
      s.doctorY += s.vy;
      if (s.doctorY >= s.doctorBaseY) {
        s.doctorY = s.doctorBaseY;
        s.vy = 0;
        s.onGround = true;
      }

      // background corridor props (faint hospital crosses)
      s.bgTimer -= s.speed;
      if (s.bgTimer <= 0) {
        s.bgProps.push({ x: s.W + 10, y: 24 + Math.random() * 30 });
        s.bgTimer = 160 + Math.random() * 120;
      }
      s.bgProps.forEach((p) => { p.x -= s.speed * 0.5; });
      s.bgProps = s.bgProps.filter((p) => p.x > -20);

      // obstacles
      s.spawnTimer -= s.speed;
      if (s.spawnTimer <= 0) {
        spawnObstacle(s);
        const minGap = s.speed * 48;
        s.spawnTimer = minGap + Math.random() * (minGap * 0.9 + 90);
      }

      const docBox = {
        x: DOCTOR_X + PIXEL,
        y: s.doctorY + PIXEL,
        w: DOCTOR_SIZE.w - PIXEL * 2,
        h: DOCTOR_SIZE.h - PIXEL,
      };

      for (const o of s.obstacles) {
        o.x -= s.speed;
        const oy = s.groundY - o.h;
        // score when cleared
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
        // collision (slightly forgiving hitbox)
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

    const draw = (s) => {
      const { W, H, groundY } = s;
      // background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      // faint hospital crosses in the background
      ctx.fillStyle = '#e5e7eb';
      for (const p of s.bgProps) {
        ctx.fillRect(p.x - 1, p.y - 5, 4, 14);
        ctx.fillRect(p.x - 6, p.y, 14, 4);
      }

      // ground
      ctx.fillStyle = '#111111';
      ctx.fillRect(0, groundY, W, 2);
      // dashed floor texture, scrolling
      ctx.fillStyle = '#9ca3af';
      const off = (s.frame * s.speed) % 24;
      for (let x = -off; x < W; x += 24) {
        ctx.fillRect(x, groundY + 8, 10, 2);
      }

      // obstacles + labels
      for (const o of s.obstacles) {
        const oy = groundY - o.h;
        drawSprite(ctx, o.type.sprite, o.x, oy, '#111111');
        ctx.fillStyle = '#6b7280';
        ctx.font = `9px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(o.type.label, o.x + o.w / 2, groundY + 18);
      }

      // doctor
      let frame;
      if (!s.onGround) frame = DOCTOR_JUMP;
      else frame = (Math.floor(s.frame / 6) % 2 === 0) ? DOCTOR_A : DOCTOR_B;
      drawSprite(ctx, frame, DOCTOR_X, s.doctorY, '#111111');

      // score HUD
      ctx.fillStyle = '#111111';
      ctx.font = `bold 14px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(`PATIENTS SEEN ${String(s.score).padStart(4, '0')}`, W - 10, 22);
      if (s.days > 0) {
        ctx.fillStyle = '#6b7280';
        ctx.font = `10px ${FONT}`;
        ctx.fillText(`DAYS WORKED ${s.days}`, W - 10, 36);
      }

      // day-complete flash
      if (s.flash > 0 && s.flashMsg) {
        ctx.fillStyle = s.flash % 16 < 8 ? '#111111' : '#6b7280';
        ctx.font = `bold 16px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(s.flashMsg, W / 2, H / 2 - 24);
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
    <div
      ref={wrapRef}
      className="relative w-full select-none"
      style={{ touchAction: 'manipulation' }}
    >
      <canvas
        ref={canvasRef}
        className="block w-full rounded-lg border-2 border-slate-900 bg-white cursor-pointer"
        style={{ imageRendering: 'pixelated' }}
      />

      {/* Start prompt */}
      {phase === 'idle' && (
        <button
          type="button"
          onClick={startGame}
          className="absolute inset-0 flex flex-col items-center justify-center bg-white/85 text-center px-4"
          style={{ fontFamily: FONT }}
        >
          <div className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
            🏥 SURGERY RUNNER
          </div>
          <div className="mt-1 text-xs sm:text-sm text-slate-700 max-w-xs">
            Jump the workload while the national data loads.
          </div>
          <div className="mt-3 text-[11px] sm:text-xs font-bold text-slate-900 border-2 border-slate-900 rounded px-3 py-1.5 animate-pulse">
            CLICK THE GP or press SPACE to start
          </div>
          <div className="mt-2 text-[10px] text-slate-500">
            (or just wait — the data will load anyway)
          </div>
        </button>
      )}

      {/* Game over */}
      {phase === 'over' && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center bg-white/90 text-center px-4"
          style={{ fontFamily: FONT }}
        >
          <div className="text-lg sm:text-xl font-bold text-slate-900">BURNOUT! 🩺</div>
          <div className="mt-1 text-xs text-slate-600">
            Taken out by {`a `}{result.hitBy.toLowerCase()}.
          </div>
          <div className="mt-2 text-sm font-bold text-slate-900">
            {result.score} patients seen
            {result.days > 0 && ` · ${result.days} full day${result.days > 1 ? 's' : ''} worked`}
          </div>
          <div className="mt-4 flex flex-col sm:flex-row items-center gap-2">
            <button
              type="button"
              onClick={startGame}
              className="text-xs font-bold text-slate-900 border-2 border-slate-900 rounded px-3 py-1.5 hover:bg-slate-900 hover:text-white transition-colors"
            >
              PLAY AGAIN (SPACE)
            </button>
            <button
              type="button"
              disabled={!dataReady}
              onClick={() => { if (sRef.current) sRef.current.phase = 'done'; setPhase('done'); }}
              className={`text-xs font-bold rounded px-3 py-1.5 transition-colors ${
                dataReady
                  ? 'bg-blue-600 text-white border-2 border-blue-600 hover:bg-blue-700'
                  : 'text-slate-400 border-2 border-slate-300 cursor-not-allowed'
              }`}
            >
              {dataReady ? 'Continue to data →' : 'Loading data…'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
