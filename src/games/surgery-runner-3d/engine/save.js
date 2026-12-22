import { COINS_PER_LIFE, MAX_LIVES, START_LIVES } from './constants.js';
import { HEROES } from './heroes.js';
import { LEVELS, WORLDS, levelById } from './levels.js';
import { nodeById, unlocked } from './worldMap.js';

/** Progress. Every function here is pure: it takes a save and returns a new one. */
export const SAVE_KEY = 'surgeryRunner3d';
const SUITS = ['none', 'coffee', 'pills', 'boots'];
const QUALITY = ['auto', 'high', 'medium', 'low'];
// No honest run gets near this; it only keeps a hand-edited save sensible.
export const MAX_LEVEL_SCORE = 250000;

export const freshSave = () => ({
  v: 1,
  hero: HEROES[0].id,
  lives: START_LIVES,
  coins: 0,
  suit: 'none',
  at: 'start',
  wins: 0,
  done: {},
  cafe: {},
  started: false,
  finished: false,
  name: '',
  settings: { quality: 'auto', music: true, sfx: true },
});

const int = (v, min, max, fallback) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : fallback);

/** Read whatever is in storage, dropping anything that does not make sense. */
export function readSave(raw) {
  const save = freshSave();
  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return save;
  }
  if (!data || typeof data !== 'object' || data.v !== 1) return save;
  if (HEROES.some((h) => h.id === data.hero)) save.hero = data.hero;
  if (SUITS.includes(data.suit)) save.suit = data.suit;
  save.lives = int(data.lives, 1, MAX_LIVES, START_LIVES);
  save.coins = int(data.coins, 0, COINS_PER_LIFE - 1, 0);
  save.wins = int(data.wins, 0, 1e6, 0);
  save.started = Boolean(data.started);
  save.finished = Boolean(data.finished);
  save.name = typeof data.name === 'string' ? data.name.replace(/[^A-Z0-9]/g, '').slice(0, 10) : '';
  if (QUALITY.includes(data.settings?.quality)) save.settings.quality = data.settings.quality;
  ['music', 'sfx'].forEach((k) => {
    if (typeof data.settings?.[k] === 'boolean') save.settings[k] = data.settings[k];
  });
  // Levels open in order, so a later one without the earlier ones is not real.
  for (const { id } of LEVELS) {
    const d = data.done?.[id];
    if (!d || typeof d !== 'object' || !unlocked(id, save.done)) break;
    save.done[id] = {
      score: int(d.score, 0, MAX_LEVEL_SCORE, 0),
      time: int(d.time, 0, 36000, 0),
      stars: int(d.stars, 1, 3, 1),
      cards: [0, 1, 2].map((n) => Boolean(d.cards?.[n])),
    };
  }
  ['cafe-1', 'cafe-2'].forEach((id) => {
    if (Number.isFinite(data.cafe?.[id])) save.cafe[id] = int(data.cafe[id], 0, save.wins, 0);
  });
  if (nodeById(data.at) && unlocked(data.at, save.done)) save.at = data.at;
  return save;
}

export const hasCards = (level) => level.mode !== 'boss';
export const CARD_TOTAL = LEVELS.filter(hasCards).length * 3;
export const cardCount = (save) => Object.values(save.done).reduce((n, d) => n + d.cards.filter(Boolean).length, 0);
export const careerScore = (save) => Object.values(save.done).reduce((n, d) => n + d.score, 0);
export const starCount = (save) => Object.values(save.done).reduce((n, d) => n + d.stars, 0);
/** Which of the five pieces of the Heart have been won back. */
export const pieces = (save) => WORLDS.map((_, w) => Boolean(save.done[`${w + 1}-3`]));

/** One star to finish, one for a clean run, one for every card (or a quick boss). */
export function starsFor(level, { time, cards, deaths }) {
  const second = deaths === 0;
  const third = hasCards(level) ? cards.every(Boolean) : time <= level.par;
  return 1 + (second ? 1 : 0) + (third ? 1 : 0);
}
export const RATINGS = ['', 'Good', 'Very good', 'Outstanding'];

export function recordClear(save, id, { score, time, cards, deaths = 0, suit = 'none' }) {
  const old = save.done[id];
  const stars = starsFor(levelById(id), { time, cards, deaths });
  const entry = {
    score: Math.max(old?.score || 0, score),
    time: Math.ceil(old ? Math.min(old.time, time) : time),
    stars: Math.max(old?.stars || 1, stars),
    cards: [0, 1, 2].map((n) => Boolean(old?.cards[n] || cards[n])),
  };
  const next = { ...save, at: id, suit, wins: save.wins + 1, done: { ...save.done, [id]: entry } };
  const level = levelById(id);
  const piece = !old && level.mode === 'boss' ? level.world : null;
  if (piece === WORLDS.length - 1) next.finished = true;
  return { save: next, first: !old, stars, best: score > (old?.score || 0), piece };
}

/** Bank QOF points; every hundred brings in another locum. */
export function addCoin(save) {
  const coins = save.coins + 1;
  if (coins < COINS_PER_LIFE) return { save: { ...save, coins }, life: false };
  return { save: { ...save, coins: 0, lives: Math.min(MAX_LIVES, save.lives + 1) }, life: true };
}
export const addLife = (save) => ({ ...save, lives: Math.min(MAX_LIVES, save.lives + 1) });
export const loseLife = (save) => ({ ...save, lives: save.lives - 1, suit: 'none' });
/** Burnout costs the run, never the map. */
export const afterBurnout = (save) => ({ ...save, lives: START_LIVES, coins: 0, suit: 'none' });

/** The kettle needs a level cleared between brews. */
export const cafeReady = (save, id) => save.cafe[id] === undefined || save.wins > save.cafe[id];
export function drink(save, id, prize) {
  const next = { ...save, cafe: { ...save.cafe, [id]: save.wins } };
  return prize === 'locum' ? addLife(next) : { ...next, suit: prize };
}
