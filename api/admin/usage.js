// GET /api/admin/usage?show=…  How much CAIP is used.
//
//   overview                              lifetime counters, what there is to filter by, and open alerts
//   activity   from to + organisations    national look-ups and analyses in a period
//   lifetime   organisations              every look-up ever counted
//   tools      from to                    what was done in the local tools in a period
//   practices                             every practice looked up, latest first
//
// `from` and `to` are days, and no `from` means all of history. The organisations
// are `dimension` (icb, pcn or practice), filtered by `icb`, `pcn` and `practice`.

import { isCalendarDay } from '../../src/utils/adminDashboardAnalytics.js';
import { openAlerts } from '../_lib/alerts.js';
import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import {
  DIMENSIONS, lifetimeLookUps, practicesUsed, toolActivity, usageActivity, usageOverview,
} from '../_lib/usageReports.js';

class UnknownChoiceError extends Error {}

const oneOf = (choices, value) => {
  if (!choices.includes(value)) throw new UnknownChoiceError('Choose what to show.');
  return value;
};

function period({ from = null, to }) {
  if ((from !== null && !isCalendarDay(from)) || !isCalendarDay(to)) {
    throw new UnknownChoiceError('Choose a valid reporting period.');
  }
  return { from, to };
}

const organisations = (query) => ({
  dimension: oneOf(DIMENSIONS, query.dimension),
  icb: String(query.icb ?? ''),
  pcn: String(query.pcn ?? ''),
  practice: String(query.practice ?? ''),
});

const SHOW = {
  overview: async (db) => {
    const [overview, alerts] = await Promise.all([usageOverview(db), openAlerts(db)]);
    return { ...overview, alerts, loadedAt: new Date() };
  },
  activity: (db, query) => usageActivity(db, { ...period(query), ...organisations(query) }),
  lifetime: async (db, query) => ({ organisations: await lifetimeLookUps(db, organisations(query)) }),
  tools: async (db, query) => ({ actions: await toolActivity(db, period(query)) }),
  practices: async (db) => ({ practices: await practicesUsed(db) }),
};

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    const show = SHOW[oneOf(Object.keys(SHOW), req.query.show)];
    return res.status(200).json(await show(getDb(), req.query));
  } catch (error) {
    if (error instanceof UnknownChoiceError) return res.status(400).json({ error: error.message });
    console.error('Usage figures failed:', error);
    return res.status(503).json({ error: 'The figures could not be loaded. Please try again in a moment.' });
  }
}
