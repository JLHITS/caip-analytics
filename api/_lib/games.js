// Surgery Runner: the score boards everyone sees, and a record of every game
// played. The classic game and the 3D one are kept apart, because their scores do
// not compare.

import { summarisePlays } from '../../src/games/surgery-runner-3d/playStats.js';
import { keep, remember } from './sharedCache.js';

const BOARDS = 'surgery-runner-boards';
const HOUR = 60 * 60;

// The admin portal's figures cover this many of the latest plays.
const LATEST_CLASSIC = 1000;
const LATEST_3D = 2000;

/** The best scores of each game. In 3D a career score only goes up, so each name is shown once. */
async function loadBoards(db) {
  const { rows: [boards] } = await db.query(`
    SELECT
      (SELECT coalesce(json_agg(entry), '[]') FROM (
        SELECT id, name, score, days FROM app.surgery_runner_scores ORDER BY score DESC, created_at LIMIT 5
      ) AS entry) AS classic,
      (SELECT coalesce(json_agg(entry), '[]') FROM (
        SELECT id, name, score, levels FROM (
          SELECT DISTINCT ON (name) * FROM app.surgery_runner_3d_scores ORDER BY name, score DESC, created_at
        ) AS best ORDER BY score DESC, created_at LIMIT 10
      ) AS entry) AS "3d"
  `);
  return boards;
}

/** Both boards, `{ classic, 3d }`, from the shared cache. */
export const scoreBoards = (db) => remember(BOARDS, HOUR, () => loadBoards(db));

async function scoreAdded(db, { rows: [{ id }] }) {
  const boards = await loadBoards(db);
  await keep(BOARDS, boards);
  return { id, boards };
}

/** Put a name on the classic board. Returns `{ id, boards }`, with the new score in place. */
export const addClassicScore = async (db, { name, score, days }) => scoreAdded(db, await db.query(
  'INSERT INTO app.surgery_runner_scores (name, score, days) VALUES ($1, $2, $3) RETURNING id',
  [name, score, days],
));

/** The same for the 3D board. */
export const add3dScore = async (db, { name, score, levels }) => scoreAdded(db, await db.query(
  'INSERT INTO app.surgery_runner_3d_scores (name, score, levels) VALUES ($1, $2, $3) RETURNING id',
  [name, score, levels],
));

/** Record a finished classic game. */
export async function recordClassicPlay(db, { score, days, hitBy, maxCombo, powerHours }) {
  await db.query(`
    INSERT INTO app.surgery_runner_plays (score, days, hit_by, max_combo, power_hours)
    VALUES ($1, $2, nullif($3, ''), $4, $5)
  `, [score, days, hitBy, maxCombo, powerHours]);
}

/** Record a visit to a 3D level. */
export async function record3dPlay(db, { level, outcome, score, seconds, cards, deaths, lostTo, newVisit }) {
  await db.query(`
    INSERT INTO app.surgery_runner_3d_plays (level, outcome, score, seconds, cards, deaths, lost_to, new_visit)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  `, [level, outcome, score, seconds, cards, deaths, lostTo, newVisit]);
}

async function classicFigures(db) {
  const { rows: [figures] } = await db.query(`
    WITH latest AS (SELECT * FROM app.surgery_runner_plays ORDER BY created_at DESC LIMIT $1)
    SELECT
      count(*) AS plays,
      coalesce(max(score), 0) AS "bestScore",
      coalesce(round(avg(score)), 0) AS "averageScore",
      coalesce(round(avg(coalesce(nullif(patients, 0), score))), 0) AS "averagePatients",
      coalesce(sum(power_hours), 0) AS "powerHours",
      count(*) FILTER (WHERE max_combo > 0) AS "comboRuns",
      (SELECT coalesce(json_agg(cause), '[]') FROM (
        SELECT upper(coalesce(hit_by, 'unknown')) AS name, count(*) AS count FROM latest GROUP BY 1 ORDER BY 2 DESC, 1
      ) AS cause) AS causes
    FROM latest
  `, [LATEST_CLASSIC]);
  return { ...figures, limit: LATEST_CLASSIC };
}

async function figures3d(db) {
  const { rows } = await db.query(`
    SELECT level, outcome, score, seconds, deaths, lost_to AS "lostTo", new_visit AS "newVisit"
    FROM app.surgery_runner_3d_plays ORDER BY created_at DESC LIMIT $1
  `, [LATEST_3D]);
  return { ...summarisePlays(rows), limit: LATEST_3D };
}

/** Plays of both games on each of the last 14 days on which either was played. */
async function playsPerDay(db) {
  const { rows } = await db.query(`
    SELECT (created_at AT TIME ZONE 'Europe/London')::date AS day,
      count(*) FILTER (WHERE game = '3d') AS "3d", count(*) FILTER (WHERE game = 'classic') AS classic
    FROM (
      SELECT created_at, '3d' AS game FROM app.surgery_runner_3d_plays
      UNION ALL SELECT created_at, 'classic' FROM app.surgery_runner_plays
    ) AS play GROUP BY day ORDER BY day DESC LIMIT 14
  `);
  return rows.reverse();
}

/** Everything the admin portal shows about both games. */
export async function gameFigures(db) {
  const [daily, classic, threeD, boards] = await Promise.all([
    playsPerDay(db), classicFigures(db), figures3d(db), loadBoards(db),
  ]);
  return {
    daily,
    classic: { ...classic, board: boards.classic },
    '3d': { ...threeD, board: boards['3d'].slice(0, 5) },
  };
}
