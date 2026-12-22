import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Clock,
  Coffee,
  Footprints,
  Gamepad2,
  Lock,
  Magnet,
  Map as MapIcon,
  Maximize,
  Pause,
  Pill,
  Play,
  RotateCcw,
  Settings,
  Star,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { WORLDS, levelById } from '../engine/levels.js';
import { HEROES, heroById } from '../engine/heroes.js';
import { BOSS_NAMES } from '../engine/bosses.js';
import { nodeById, unlocked } from '../engine/worldMap.js';
import { CARD_TOTAL, RATINGS, cafeReady, cardCount, careerScore, hasCards, pieces } from '../engine/save.js';
import { cleanName, NAME_MAX_LEN } from '../../../utils/gameLeaderboard';
import { ENDING, POWERS, STORY } from './text.js';
import { Game } from './game.js';
import './surgery-runner-3d.css';

const num = (n) => Math.round(n).toLocaleString('en-GB');
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const SUIT_ICON = { coffee: Coffee, pills: Pill, boots: Footprints, magnet: Magnet, locum: Users };
const HEART = 'M50 88 C20 66 6 50 6 31 C6 16 17 8 28 8 C38 8 46 14 50 22 C54 14 62 8 72 8 C83 8 94 16 94 31 C94 50 80 66 50 88 Z';
const CUTS = [
  '0,0 50,0 50,34 0,48',
  '50,0 100,0 100,48 50,34',
  '0,48 50,34 38,100 0,100',
  '100,48 50,34 62,100 100,100',
  '50,34 62,100 38,100',
];

function HeartMeter({ won }) {
  return (
    <svg
      viewBox="0 0 100 94"
      className="sr3-heart"
      role="img"
      aria-label={`Heart of Primary Care: ${won.filter(Boolean).length} of 5 pieces`}
    >
      <defs>
        <clipPath id="sr3-heart-clip">
          <path d={HEART} />
        </clipPath>
      </defs>
      <path d={HEART} className="sr3-heart-base" />
      <g clipPath="url(#sr3-heart-clip)">
        {CUTS.map((c, i) => (
          <polygon key={c} points={c} className={won[i] ? 'won' : 'lost'} />
        ))}
      </g>
      <path d={HEART} className="sr3-heart-line" />
    </svg>
  );
}

const CardIcon = ({ className = '' }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`sr3-cardicon ${className}`}>
    <rect x="4" y="2.5" width="16" height="19" rx="2.6" />
    <path d="M12 17 C7.6 13.8 6.9 11.9 6.9 10.4 C6.9 8.7 8.2 7.8 9.5 7.8 C10.6 7.8 11.5 8.4 12 9.4 C12.5 8.4 13.4 7.8 14.5 7.8 C15.8 7.8 17.1 8.7 17.1 10.4 C17.1 11.9 16.4 13.8 12 17 Z" />
  </svg>
);

function Face({ hero }) {
  return (
    <svg viewBox="0 0 80 80" aria-hidden="true" className="sr3-face">
      <path d="M10 80 C10 60 24 56 40 56 C56 56 70 60 70 80 Z" fill={hero.coat} />
      <path d="M30 56 L40 72 L50 56 Z" fill={hero.scrubs} />
      <circle cx="40" cy="34" r="22" fill={hero.skin} />
      {hero.style === 'bun' && <circle cx="40" cy="7" r="7" fill={hero.hair} />}
      <path
        d={
          hero.style === 'beard'
            ? 'M18 32 C16 10 64 10 62 32 C60 24 50 20 40 20 C30 20 20 24 18 32 Z'
            : 'M17 32 C12 6 66 2 63 32 C58 20 46 18 36 20 C28 21 20 24 17 32 Z'
        }
        fill={hero.hair}
      />
      {hero.style === 'beard' && <path d="M19 38 C20 62 60 62 61 38 C56 48 48 46 40 46 C32 46 24 48 19 38 Z" fill={hero.hair} />}
      <circle cx="32" cy="35" r="5.4" fill="#fff" />
      <circle cx="48" cy="35" r="5.4" fill="#fff" />
      <circle cx="33" cy="35.5" r="2.7" fill="#1b2233" />
      <circle cx="47" cy="35.5" r="2.7" fill="#1b2233" />
      {hero.specs && (
        <g fill="none" stroke="#1b2233" strokeWidth="2">
          <circle cx="32" cy="35" r="7" />
          <circle cx="48" cy="35" r="7" />
          <path d="M39 35h2" />
        </g>
      )}
      <path d="M33 46 Q40 51 47 46" stroke="#5a2a1c" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </svg>
  );
}

const Logo = () => (
  <h2 className="sr3-logo" id="sr3-title">
    <span>Surgery</span> <span>Runner</span> <b>3D</b>
  </h2>
);

function Stars({ n, big }) {
  return (
    <span className={`sr3-stars ${big ? 'big' : ''}`} role="img" aria-label={`${n} of 3 stars`}>
      {[1, 2, 3].map((i) => (
        <Star key={i} className={i <= n ? 'on' : ''} style={{ animationDelay: `${0.5 + i * 0.22}s` }} />
      ))}
    </span>
  );
}

/** A menu. It takes keyboard focus so arrows, Enter and a gamepad all work. */
function Panel({ label, className = '', children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    ref.current.querySelector('[data-primary]')?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={ref} className={`sr3-panel ${className}`} role="group" aria-label={label}>
      {children}
    </div>
  );
}

const Big = ({ children, primary, tone = '', ...rest }) => (
  <button type="button" className={`sr3-btn ${primary ? 'primary' : ''} ${tone}`} data-primary={primary || undefined} {...rest}>
    {children}
  </button>
);

function Title({ game, save, onClassic }) {
  return (
    <Panel label="Main menu" className="sr3-title">
      <Logo />
      <p className="sr3-tag">Five worlds. Fifteen levels. One very large inbox.</p>
      <div className="sr3-menu">
        <Big primary onClick={() => game.start()}>
          <Play fill="currentColor" /> {save.started ? 'Continue' : 'Play'}
        </Big>
        {save.started && (
          <Big onClick={() => game.patch({ screen: 'heroes' })}>
            <Users /> Change hero
          </Big>
        )}
        <Big onClick={() => game.openPanel('scores')}>
          <Trophy /> High scores
        </Big>
        <Big onClick={() => game.openPanel('settings')}>
          <Settings /> Settings
        </Big>
        <Big tone="classic" onClick={onClassic} aria-label="Play the classic game">
          <Gamepad2 /> {save.started ? 'Classic game' : 'Play the classic game'}
        </Big>
      </div>
    </Panel>
  );
}

function Heroes({ game, save }) {
  return (
    <Panel label="Choose your hero" className="sr3-heroes">
      <h3>Who is on shift?</h3>
      <div className="sr3-hero-row" role="radiogroup" aria-label="Hero">
        {HEROES.map((h) => (
          <button
            type="button"
            key={h.id}
            role="radio"
            aria-checked={save.hero === h.id}
            className="sr3-hero"
            onClick={() => game.chooseHero(h.id)}
          >
            <Face hero={h} />
            <strong>{h.name}</strong>
            <span>{h.role}</span>
          </button>
        ))}
      </div>
      <Big primary onClick={() => game.heroDone()}>
        {save.started ? 'Done' : 'Start the shift'} <ArrowRight />
      </Big>
    </Panel>
  );
}

function StoryCard({ game, page }) {
  const s = STORY[page];
  return (
    <Panel key={page} label="Story" className="sr3-story">
      <h3>{s.title}</h3>
      <p>{s.text}</p>
      <div className="sr3-row">
        <Big onClick={() => game.endStory()}>Skip</Big>
        <Big primary onClick={() => game.nextStory()}>
          {page === STORY.length - 1 ? 'To the map' : 'Next'} <ArrowRight />
        </Big>
      </div>
    </Panel>
  );
}

function MapHud({ game, state }) {
  const { save, node, piece } = state;
  const n = node && nodeById(node);
  const level = n && (n.kind === 'level' || n.kind === 'boss') ? levelById(n.id) : null;
  const done = level && save.done[level.id];
  const open = level && unlocked(level.id, save.done);
  return (
    <>
      <div className="sr3-map-top">
        <div className="sr3-chip sr3-quest">
          <HeartMeter won={pieces(save)} />
          <div>
            <small>Heart of Primary Care</small>
            <strong>{pieces(save).filter(Boolean).length} of 5 pieces</strong>
          </div>
        </div>
        <div className="sr3-chip" title="Lives">
          <Users /> <strong>{save.lives}</strong>
        </div>
        <div className="sr3-chip" title="QOF points">
          <i className="sr3-coin" /> <strong>{save.coins}</strong>
        </div>
        <div className="sr3-chip" title="Thank-you cards">
          <CardIcon className="on" />{' '}
          <strong>
            {cardCount(save)}/{CARD_TOTAL}
          </strong>
        </div>
        <div className="sr3-chip" title="Career score">
          <Trophy /> <strong>{num(careerScore(save))}</strong>
        </div>
      </div>
      {piece ? (
        <div className="sr3-piece" role="status">
          <small>Piece of the Heart restored</small>
          <strong>{piece.piece}</strong>
          <p>{piece.line}</p>
        </div>
      ) : (
        <div className="sr3-map-foot">
          {level && (
            <div className="sr3-node" key={node}>
              <div>
                <small>
                  {WORLDS[level.world].name} · {level.id}
                </small>
                <strong>{level.name}</strong>
                <p>{level.blurb}</p>
              </div>
              <div className="sr3-node-side">
                {done ? (
                  <>
                    <Stars n={done.stars} />
                    <span className="sr3-best">Best {num(done.score)}</span>
                    {hasCards(level) && (
                      <span className="sr3-cards">
                        {done.cards.map((c, i) => (
                          <CardIcon key={i} className={c ? 'on' : ''} />
                        ))}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="sr3-best">{level.mode === 'boss' ? 'Boss' : 'Not yet cleared'}</span>
                )}
                <Big primary onClick={() => game.enterNode()} disabled={!open}>
                  {open ? (
                    <>
                      <Play fill="currentColor" /> {done ? 'Play again' : 'Go in'}
                    </>
                  ) : (
                    <>
                      <Lock /> Locked
                    </>
                  )}
                </Big>
              </div>
            </div>
          )}
          {n?.kind === 'cafe' && (
            <div className="sr3-node">
              <div>
                <small>Rest stop</small>
                <strong>{n.name}</strong>
                <p>
                  {cafeReady(save, n.id)
                    ? 'Three mugs, one pick. Something good is in all of them.'
                    : 'The kettle is on. Clear a level and come back.'}
                </p>
              </div>
              <div className="sr3-node-side">
                <Big primary disabled={!cafeReady(save, n.id)} onClick={() => game.enterNode()}>
                  <Coffee /> Pick a mug
                </Big>
              </div>
            </div>
          )}
          {n?.kind === 'start' && (
            <div className="sr3-node">
              <div>
                <small>Isle of Wellbeing</small>
                <strong>The ferry landing</strong>
                <p>{state.touch ? 'Tap a level to walk there.' : 'Use the arrow keys, or click a level to walk there.'}</p>
              </div>
              <div className="sr3-node-side">
                <Big primary onClick={() => game.enterNode()}>
                  Set off <ArrowRight />
                </Big>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Hud({ hud, level, best }) {
  const [hp, max, kind] = hud.boss ? hud.boss.split('/') : [];
  const cards = hud.cards.split(',');
  const Suit = SUIT_ICON[hud.suit];
  return (
    <div className="sr3-hud">
      <div className="sr3-hud-left">
        <span className="sr3-stat" title="Lives">
          <Users />
          <b>{hud.lives}</b>
        </span>
        <span className="sr3-stat" title="QOF points">
          <i className="sr3-coin" />
          <b>{String(hud.coins).padStart(2, '0')}</b>
        </span>
        {hasCards(level) && (
          <span
            className="sr3-stat sr3-cards"
            role="img"
            aria-label={`${cards.filter((c) => c === 'true').length} of 3 thank-you cards`}
          >
            {cards.map((c, i) => (
              <CardIcon key={i} className={c === 'true' ? 'on' : best?.cards[i] ? 'had' : ''} />
            ))}
          </span>
        )}
        {Suit && (
          <span className="sr3-stat sr3-suit" title={POWERS[hud.suit].name}>
            <Suit />
          </span>
        )}
        {hud.magnet > 0 && (
          <span className="sr3-stat sr3-suit" title="QOF Magnet">
            <Magnet />
            <b>{hud.magnet}</b>
          </span>
        )}
        {hud.hour > 0 && (
          <span className="sr3-stat sr3-hour">
            <Zap fill="currentColor" />
            <b>{hud.hour}</b>
          </span>
        )}
      </div>
      <div className="sr3-hud-right">
        <span className="sr3-score">{num(hud.score)}</span>
        <span className={`sr3-stat ${hud.time > 0 && hud.time <= 15 ? 'low' : ''}`} title="Seconds left for a time bonus">
          <Clock />
          <b>{hud.time}</b>
        </span>
      </div>
      {kind && (
        <div className="sr3-boss" role="img" aria-label={`${BOSS_NAMES[kind]}: ${hp} of ${max} health`}>
          <strong>{BOSS_NAMES[kind]}</strong>
          <div>
            {Array.from({ length: Number(max) }, (_, i) => (
              <i key={i} className={i < Number(hp) ? 'on' : ''} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Count({ to }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf;
    const t0 = performance.now();
    const go = (t) => {
      const k = Math.min(1, (t - t0) / 900);
      setV(to * (1 - (1 - k) ** 3));
      if (k < 1) raf = requestAnimationFrame(go);
    };
    raf = requestAnimationFrame(go);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return num(v);
}

function Results({ game, r, level }) {
  return (
    <Panel label="Level complete" className="sr3-results">
      <small>
        {level.id} · {level.name}
      </small>
      <h3>{r.boss ? 'Boss beaten!' : 'Surgery complete!'}</h3>
      <Stars n={r.stars} big />
      <p className="sr3-rating">
        Inspection rating: <strong>{RATINGS[r.stars]}</strong>
      </p>
      <dl>
        <div>
          <dt>Score</dt>
          <dd>
            <Count to={r.score} />
            {r.best && <em>New best</em>}
          </dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>
            {clock(r.time)} <span>+{num(r.timeBonus)}</span>
          </dd>
        </div>
        <div>
          <dt>QOF points</dt>
          <dd>{r.coins}</dd>
        </div>
        {!r.boss && (
          <div>
            <dt>Thank-you cards</dt>
            <dd className="sr3-cards">
              {r.cards.map((c, i) => (
                <CardIcon key={i} className={c ? 'on' : ''} />
              ))}
            </dd>
          </div>
        )}
      </dl>
      {r.stars < 3 && (
        <p className="sr3-hint">
          {r.deaths > 0
            ? 'Finish without losing a life for another star.'
            : r.boss
              ? 'Beat the clock for another star.'
              : 'Find all three cards for another star.'}
        </p>
      )}
      <Big primary onClick={() => game.leaveResults()}>
        <MapIcon /> Back to the map
      </Big>
    </Panel>
  );
}

function Cafe({ game, cafe }) {
  return (
    <Panel label="Pick a mug" className="sr3-cafe">
      <h3>{cafe.pick === null ? 'Pick a mug' : POWERS[cafe.prizes[cafe.pick]].name}</h3>
      <p>{cafe.pick === null ? 'One has your name on it. Nobody washed the others.' : POWERS[cafe.prizes[cafe.pick]].text}</p>
      <div className="sr3-mugs">
        {cafe.prizes.map((prize, i) => {
          const Icon = SUIT_ICON[prize];
          const shown = cafe.pick !== null;
          return (
            <button
              type="button"
              key={prize}
              data-primary={i === 0 || undefined}
              disabled={shown}
              className={`${shown ? 'shown' : ''} ${cafe.pick === i ? 'mine' : ''}`}
              aria-label={shown ? POWERS[prize].name : `Mug ${i + 1}`}
              onClick={() => game.pickMug(i)}
            >
              {shown ? <Icon /> : <Coffee />}
            </button>
          );
        })}
      </div>
      {cafe.pick === null ? (
        <Big onClick={() => game.leaveCafe()}>Not now</Big>
      ) : (
        <Big key="done" primary autoFocus onClick={() => game.leaveCafe()}>
          Back to work <ArrowRight />
        </Big>
      )}
    </Panel>
  );
}

function Scores({ game, save }) {
  const [rows, setRows] = useState(null);
  const [name, setName] = useState(save.name);
  const [status, setStatus] = useState('');
  const score = careerScore(save);
  const levels = Object.keys(save.done).length;
  const load = useCallback(async () => {
    try {
      const { topScores } = await import('./leaderboard.js');
      setRows(await topScores());
    } catch {
      setRows('offline');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const send = async (e) => {
    e.preventDefault();
    const clean = cleanName(name);
    if (!clean) return;
    setStatus('sending');
    game.setName(clean);
    try {
      const { submitScore } = await import('./leaderboard.js');
      await submitScore({ name: clean, score, levels });
      setStatus('sent');
      load();
    } catch {
      setStatus('failed');
    }
  };
  return (
    <Panel label="High scores" className="sr3-scores">
      <h3>High scores</h3>
      <p>
        Your career score is <strong>{num(score)}</strong>: your best run of every level, added up.
      </p>
      {rows === null && <p role="status">Loading scores…</p>}
      {rows === 'offline' && (
        <p role="status">The shared board cannot be reached right now. Your own scores are saved on this device.</p>
      )}
      {Array.isArray(rows) &&
        (rows.length ? (
          <ol>
            {rows.map((r, i) => (
              <li key={r.id} className={r.name === save.name ? 'me' : ''}>
                <b>{i + 1}</b>
                <span>{r.name}</span>
                <small>{r.levels}/15</small>
                <strong>{num(r.score)}</strong>
              </li>
            ))}
          </ol>
        ) : (
          <p>Nobody has posted a score yet. Be the first.</p>
        ))}
      {score > 0 && status !== 'sent' && rows !== 'offline' && (
        <form onSubmit={send}>
          <label htmlFor="sr3-name">One-word name</label>
          <input
            id="sr3-name"
            value={name}
            maxLength={NAME_MAX_LEN}
            autoComplete="off"
            onChange={(e) => setName(cleanName(e.target.value))}
          />
          <button type="submit" className="sr3-btn" disabled={!name || status === 'sending'}>
            {status === 'sending' ? 'Posting…' : 'Post score'}
          </button>
        </form>
      )}
      <p role="status" className="sr3-hint">
        {status === 'sent' ? 'Posted.' : status === 'failed' ? 'The score board did not answer. Please try again later.' : ''}
      </p>
      <Big primary onClick={() => game.closePanel()}>
        <ArrowLeft /> Back
      </Big>
    </Panel>
  );
}

function Options({ game, save, tier, touch }) {
  const [sure, setSure] = useState(false);
  const s = save.settings;
  return (
    <Panel label="Settings" className="sr3-options">
      <h3>Settings</h3>
      <label>
        <span>Music</span>
        <input type="checkbox" role="switch" checked={s.music} onChange={(e) => game.setSetting('music', e.target.checked)} />
      </label>
      <label>
        <span>Sound effects</span>
        <input type="checkbox" role="switch" checked={s.sfx} onChange={(e) => game.setSetting('sfx', e.target.checked)} />
      </label>
      <label>
        <span>Graphics</span>
        <select value={s.quality} onChange={(e) => game.setSetting('quality', e.target.value)}>
          <option value="auto">Automatic{s.quality === 'auto' && tier ? ` (${tier})` : ''}</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </label>
      {!touch && <Controls />}
      {save.started &&
        game.state.back === 'title' &&
        (sure ? (
          <div className="sr3-row">
            <span>Clear all progress?</span>
            <Big tone="danger" onClick={() => game.newGame()}>
              Yes, start again
            </Big>
            <Big onClick={() => setSure(false)}>No</Big>
          </div>
        ) : (
          <Big onClick={() => setSure(true)}>
            <RotateCcw /> Start a new game
          </Big>
        ))}
      <Big primary onClick={() => game.closePanel()}>
        <ArrowLeft /> Back
      </Big>
    </Panel>
  );
}

const Controls = () => (
  <ul className="sr3-keys">
    <li>
      <kbd>←</kbd>
      <kbd>→</kbd> Move
    </li>
    <li>
      <kbd>Space</kbd> Jump
    </li>
    <li>
      <kbd>Shift</kbd> Run
    </li>
    <li>
      <kbd>↓</kbd> Pound, or enter a tube
    </li>
    <li>
      <kbd>X</kbd> Throw pills
    </li>
    <li>
      <kbd>Esc</kbd> Pause
    </li>
    <li>
      <kbd>M</kbd> Sound
    </li>
  </ul>
);

function Touch({ game, pills }) {
  const bind = (action) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      game.input.setTouch(action, true);
    },
    onPointerUp: () => game.input.setTouch(action, false),
    onPointerCancel: () => game.input.setTouch(action, false),
    onLostPointerCapture: () => game.input.setTouch(action, false),
    onContextMenu: (e) => e.preventDefault(),
  });
  return (
    <div className="sr3-touch">
      <div>
        <button type="button" aria-label="Left" {...bind('left')}>
          <ArrowLeft />
        </button>
        <button type="button" aria-label="Down" className="small" {...bind('down')}>
          <ArrowDown />
        </button>
        <button type="button" aria-label="Right" {...bind('right')}>
          <ArrowRight />
        </button>
      </div>
      <div>
        {pills && (
          <button type="button" aria-label="Throw pills" className="fire" {...bind('fire')}>
            <Pill />
          </button>
        )}
        <button type="button" aria-label="Jump" className="jump" {...bind('jump')}>
          <ArrowUp />
        </button>
      </div>
    </div>
  );
}

export default function SurgeryRunner3D({ onClose, onClassic }) {
  const root = useRef(null);
  const host = useRef(null);
  const iris = useRef(null);
  const pops = useRef(null);
  const quit = useRef(onClose);
  const [state, setState] = useState(null);
  const [game, setGame] = useState(null);
  useEffect(() => {
    quit.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const g = new Game({
      host: host.current,
      iris: iris.current,
      pops: pops.current,
      onChange: setState,
      onQuit: () => quit.current(),
    });
    g.onMenu = (dir) => {
      const all = [...root.current.querySelectorAll('.sr3-panel button:not(:disabled), .sr3-panel input, .sr3-panel select')];
      if (!all.length) return;
      const i = all.indexOf(document.activeElement);
      const by = dir === 'left' || dir === 'up' ? -1 : 1;
      all[i < 0 ? 0 : (i + by + all.length) % all.length].focus();
      g.sound.sfx('move');
    };
    setGame(g);
    setState(g.state);
    g.boot();
    return () => {
      g.dispose();
    };
  }, []);
  // Keep focus inside the game when a panel closes, so keys keep working.
  const screen = state?.screen;
  useEffect(() => {
    if (screen === 'play' || screen === 'map') root.current?.focus({ preventScroll: true });
  }, [screen]);

  const s = state;
  const muted = s && !s.save.settings.music && !s.save.settings.sfx;
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else root.current.requestFullscreen?.().catch(() => {});
  };
  return (
    <div className="sr3" ref={root} tabIndex={-1} data-screen={screen || 'loading'}>
      <div className="sr3-host" ref={host} />
      {s?.hud && s.level && ['play', 'paused', 'results'].includes(screen) && (
        <Hud hud={s.hud} level={s.level} best={s.save.done[s.level.id]} />
      )}
      <div className="sr3-pops" ref={pops} aria-hidden="true" />
      {screen === 'play' && s.touch && <Touch game={game} pills={s.hud?.suit === 'pills'} />}
      <div className="sr3-iris" ref={iris} aria-hidden="true" />
      {(!s || screen === 'loading') && (
        <div className="sr3-panel sr3-loading" role="status">
          <HeartMeter won={[1, 1, 1, 1, 1]} />
          <p>Opening the surgery…</p>
        </div>
      )}
      {screen === 'unsupported' && (
        <Panel label="3D is not available" className="sr3-unsupported">
          <h3>This browser cannot draw the 3D game</h3>
          <p>It needs WebGL 2, which may be switched off here. The classic game works everywhere.</p>
          <Big primary onClick={onClassic}>
            <Gamepad2 /> Play the classic game
          </Big>
        </Panel>
      )}
      {screen === 'title' && <Title game={game} save={s.save} onClassic={onClassic} />}
      {screen === 'heroes' && <Heroes game={game} save={s.save} />}
      {screen === 'story' && <StoryCard key={s.storyPage} game={game} page={s.storyPage} />}
      {screen === 'map' && <MapHud game={game} state={s} />}
      {screen === 'card' && s.level && (
        <div className="sr3-card" role="status" data-world={s.level.world + 1}>
          <div>
            <small>
              {WORLDS[s.level.world].name} · {s.level.id}
            </small>
            <h3>{s.level.name}</h3>
            <p>{s.level.blurb}</p>
            <div className="sr3-lives">
              <Face hero={heroById(s.save.hero)} /> × {s.save.lives}
            </div>
            <p className="sr3-hint">{s.tip}</p>
          </div>
        </div>
      )}
      {screen === 'paused' && (
        <Panel label="Paused" className="sr3-paused">
          <h3>Tea break</h3>
          <p>
            {s.level.id} · {s.level.name}
          </p>
          <div className="sr3-menu">
            <Big primary onClick={() => game.resume()}>
              <Play fill="currentColor" /> Resume
            </Big>
            <Big onClick={() => game.restart()}>
              <RotateCcw /> Restart level
            </Big>
            <Big onClick={() => game.openPanel('settings')}>
              <Settings /> Settings and controls
            </Big>
            <Big onClick={() => game.quitLevel()}>
              <MapIcon /> Leave for the map
            </Big>
          </div>
        </Panel>
      )}
      {screen === 'results' && <Results game={game} r={s.results} level={s.level} />}
      {screen === 'gameover' && (
        <Panel label="Out of lives" className="sr3-over">
          <h3>Burnout!</h3>
          <p>
            You were finished off by {s.cause}. Occupational Health has signed you off with five fresh lives. Your map progress is
            safe.
          </p>
          <Big primary onClick={() => game.quitLevel()}>
            <MapIcon /> Back to the map
          </Big>
        </Panel>
      )}
      {screen === 'cafe' && <Cafe game={game} cafe={s.cafe} />}
      {screen === 'ending' && (
        <Panel label="The end" className="sr3-ending">
          <HeartMeter won={[1, 1, 1, 1, 1]} />
          <h3>{ENDING.title}</h3>
          <p>{ENDING.text}</p>
          <p className="sr3-rating">
            Career score <strong>{num(careerScore(s.save))}</strong> · Cards{' '}
            <strong>
              {cardCount(s.save)}/{CARD_TOTAL}
            </strong>
          </p>
          <div className="sr3-row">
            <Big onClick={() => game.openPanel('scores')}>
              <Trophy /> High scores
            </Big>
            <Big primary onClick={() => game.leaveEnding()}>
              Keep exploring <ArrowRight />
            </Big>
          </div>
        </Panel>
      )}
      {screen === 'scores' && <Scores game={game} save={s.save} />}
      {screen === 'settings' && <Options game={game} save={s.save} tier={s.tier} touch={s.touch} />}
      {s?.banner && ['play', 'map'].includes(screen) && (
        <div key={s.banner.id} className={`sr3-banner ${s.banner.tone}`} role="status" style={{ '--stay': `${s.banner.time}s` }}>
          <strong>{s.banner.title}</strong>
          {s.banner.text && <span>{s.banner.text}</span>}
        </div>
      )}
      <div className="sr3-corner">
        {screen === 'play' && (
          <button type="button" onClick={() => game.pause()} aria-label="Pause">
            <Pause fill="currentColor" />
          </button>
        )}
        {screen === 'map' && !s.piece && (
          <button type="button" onClick={() => game.openPanel('scores')} aria-label="High scores">
            <Trophy />
          </button>
        )}
        {screen === 'map' && !s.piece && (
          <button type="button" onClick={() => game.openPanel('settings')} aria-label="Settings">
            <Settings />
          </button>
        )}
        {game && s && screen !== 'unsupported' && (
          <button type="button" onClick={() => game.press('mute')} aria-label={muted ? 'Turn sound on' : 'Turn sound off'}>
            {muted ? <VolumeX /> : <Volume2 />}
          </button>
        )}
        {typeof document !== 'undefined' && document.fullscreenEnabled && (
          <button type="button" onClick={full} aria-label="Full screen">
            <Maximize />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close Surgery Runner 3D">
          <X />
        </button>
      </div>
    </div>
  );
}
