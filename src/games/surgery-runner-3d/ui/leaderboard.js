// Scores and plays of Surgery Runner 3D. They are kept apart from the classic
// game's: the two scores do not mean the same thing.

import { callApi } from '../../../utils/api';
import { cleanName } from '../../../utils/gameLeaderboard';
import { count } from '../../../utils/usage';

/** A player waiting to see the board should not wait for ever. */
function within(milliseconds) {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), milliseconds);
  return { signal: controller.signal };
}

/** The ten best careers, each name once. */
export const topScores = async () => (await callApi('/api/games', undefined, within(7000)))['3d'];

/** Put a career score on the board, and return the new board. */
export async function submitScore({ name, score, levels }) {
  const { boards } = await callApi('/api/games', {
    event: '3d-score',
    name: cleanName(name) || 'GP',
    score: Math.max(0, Math.floor(score)),
    levels: Math.max(0, Math.floor(levels)),
  }, within(9000));
  return boards['3d'];
}

/** Count a visit to a level, as described by playRecord() in playStats.js. */
export const recordPlay = (record) => count('/api/games', { event: '3d-play', ...record });
