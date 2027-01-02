// GET /api/admin/games  How much Surgery Runner is played, and how it goes.

import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { gameFigures } from '../_lib/games.js';

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    return res.status(200).json(await gameFigures(getDb()));
  } catch (error) {
    console.error('Game figures failed:', error);
    return res.status(503).json({ error: 'The figures could not be loaded. Please try again in a moment.' });
  }
}
