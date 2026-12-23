import { FOE_NAMES } from './engine/constants.js';
import { LEVELS } from './engine/levels.js';

/** How a visit to a level can end. */
export const OUTCOMES = Object.freeze({ CLEARED: 'cleared', BURNOUT: 'burnout', LEFT: 'left' });

// These match the limits in firestore.rules, so a record is never refused.
const MAX = { score: 250000, seconds: 36000, deaths: 999, lostTo: 200 };
const whole = (n, max) => Math.min(max, Math.max(0, Math.floor(Number(n) || 0)));
const LAST_LEVEL = LEVELS[LEVELS.length - 1].id;

/**
 * What is logged when a visit to a level ends. It describes the level and how
 * it went, and nothing about who was playing.
 */
export function playRecord({ level, outcome, score, seconds, cards = [], lostTo = [], newVisit }) {
  let causes = '';
  for (const cause of lostTo) {
    const next = causes ? `${causes},${cause}` : String(cause);
    if (next.length > MAX.lostTo) break;
    causes = next;
  }
  return {
    level,
    outcome,
    score: whole(score, MAX.score),
    seconds: whole(seconds, MAX.seconds),
    cards: cards.filter(Boolean).length,
    deaths: whole(lostTo.length, MAX.deaths),
    lostTo: causes,
    newVisit: Boolean(newVisit),
  };
}

const share = (part, total) => (total ? Math.round((part / total) * 100) : null);

/** Turns the log into the figures on the admin page. */
export function summarisePlays(plays) {
  const byLevel = new Map(LEVELS.map(({ id, name }) => [id, { id, name, plays: 0, cleared: 0, deaths: 0 }]));
  const causes = new Map();
  const total = { plays: plays.length, visits: 0, cleared: 0, seconds: 0, deaths: 0, bestScore: 0, finished: 0 };
  plays.forEach((p) => {
    const cleared = p.outcome === OUTCOMES.CLEARED ? 1 : 0;
    total.visits += p.newVisit ? 1 : 0;
    total.cleared += cleared;
    total.seconds += p.seconds || 0;
    total.deaths += p.deaths || 0;
    total.bestScore = Math.max(total.bestScore, p.score || 0);
    if (cleared && p.level === LAST_LEVEL) total.finished += 1;
    const row = byLevel.get(p.level);
    if (row) {
      row.plays += 1;
      row.cleared += cleared;
      row.deaths += p.deaths || 0;
    }
    String(p.lostTo || '')
      .split(',')
      .filter(Boolean)
      .forEach((key) => {
        const name = FOE_NAMES[key] || 'something else';
        causes.set(name, (causes.get(name) || 0) + 1);
      });
  });
  return {
    ...total,
    clearRate: share(total.cleared, total.plays),
    levels: [...byLevel.values()].map((row) => ({
      ...row,
      clearRate: share(row.cleared, row.plays),
      deathsPerPlay: row.plays ? row.deaths / row.plays : null,
    })),
    causes: [...causes.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  };
}
