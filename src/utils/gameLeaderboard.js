// Scores and plays of the classic Surgery Runner. The 3D game has its own, in
// src/games/surgery-runner-3d/ui/leaderboard.js.

import { callApi } from './api';
import { count } from './usage';

// Old-school arcade style: short, one-word names only.
export const NAME_MAX_LEN = 10;

/**
 * Sanitise a player name into a single uppercase word (arcade style).
 * Strips whitespace/symbols and clamps to NAME_MAX_LEN characters.
 */
export function cleanName(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, NAME_MAX_LEN);
}

const whole = (value) => Math.max(0, Math.floor(Number(value) || 0));

/** The five best scores, highest first. */
export const listTopScores = async () => (await callApi('/api/games')).classic;

/** Put a score on the board. Returns its `id` and the new `board`. */
export async function submitScore({ name, score, days = 0 }) {
  const { id, boards } = await callApi('/api/games', {
    event: 'classic-score', name: cleanName(name) || 'GP', score: whole(score), days: whole(days),
  });
  return { id, board: boards.classic };
}

/**
 * Would the given score make it onto the top-N board?
 * Used to decide whether to prompt the player for their name.
 */
export function isHighScore(score, topScores, max = 5) {
  if (score <= 0) return false;
  if (topScores.length < max) return true;
  return score > (topScores[topScores.length - 1]?.score ?? 0);
}

/** Count a finished game, whatever the score. It is anonymous. */
export const recordPlay = ({ score, days = 0, hitBy = '', maxCombo = 0, powerHours = 0 }) => (
  count('/api/games', {
    event: 'classic-play',
    score: whole(score),
    days: whole(days),
    hitBy: String(hitBy || '').slice(0, 24),
    maxCombo: whole(maxCombo),
    powerHours: whole(powerHours),
  })
);
