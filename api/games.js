// Surgery Runner's score boards, and a count of the games played.
//
//   GET  /api/games               Both boards: { classic, 3d }.
//   POST /api/games { event, … }  `classic-score` and `3d-score` put a name on a
//                                 board and answer { id, boards }. `classic-play`
//                                 and `3d-play` record a game, anonymously.

import { z } from 'zod';
import { OUTCOMES } from '../src/games/surgery-runner-3d/playStats.js';
import { isFromThisSite } from './_lib/auth/guards.js';
import { getDb } from './_lib/db/client.js';
import { add3dScore, addClassicScore, record3dPlay, recordClassicPlay, scoreBoards } from './_lib/games.js';
import { countUse, tryAgainText, visitorKey } from './_lib/rateLimits.js';

const HOUR = 60 * 60;
const SCORES = { name: 'game-scores', limit: 30, seconds: HOUR };
const PLAYS = { name: 'game-plays', limit: 300, seconds: HOUR };

const upTo = (maximum) => z.number().int().min(0).max(maximum);
const anyCount = upTo(2_147_483_647);
const anyScore = upTo(Number.MAX_SAFE_INTEGER);
const name = z.string().regex(/^[A-Z0-9]{1,10}$/);

const EVENTS = {
  'classic-score': {
    record: addClassicScore,
    limit: SCORES,
    details: z.object({ name, score: anyScore, days: anyCount }),
  },
  '3d-score': {
    record: add3dScore,
    limit: SCORES,
    details: z.object({ name, score: upTo(3_750_000), levels: upTo(15) }),
  },
  'classic-play': {
    record: recordClassicPlay,
    limit: PLAYS,
    details: z.object({
      score: anyScore,
      days: anyCount,
      hitBy: z.string().max(24).default(''),
      maxCombo: anyCount.default(0),
      powerHours: anyCount.default(0),
    }),
  },
  '3d-play': {
    record: record3dPlay,
    limit: PLAYS,
    details: z.object({
      level: z.string().max(8),
      outcome: z.enum(Object.values(OUTCOMES)),
      score: upTo(250_000),
      seconds: upTo(36_000),
      cards: upTo(3),
      deaths: upTo(999),
      lostTo: z.string().max(200),
      newVisit: z.boolean(),
    }),
  },
};

async function post(req, res) {
  if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });
  const event = Object.hasOwn(EVENTS, req.body?.event) && EVENTS[req.body.event];
  const details = event && event.details.safeParse(req.body);
  if (!details?.success) return res.status(400).json({ error: 'That is not something the game can record.' });

  const db = getDb();
  const { name: use, ...rule } = event.limit;
  const { allowed, retryAfter } = await countUse(db, `${use}:${visitorKey(req)}`, rule);
  if (!allowed) return res.status(429).json({ error: `Too many have been sent. Please try again ${tryAgainText(retryAfter)}.` });
  return res.status(200).json(await event.record(db, details.data) ?? { recorded: true });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json(await scoreBoards(getDb()));
    if (req.method === 'POST') return await post(req, res);
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    console.error('Surgery Runner scores failed:', error);
    return res.status(503).json({ error: 'The score board did not answer. Please try again in a moment.' });
  }
}
