// GET /api/subscriptions-list  Everyone who has signed up for emails, and the latest
// emails sent to them. Administrators only.

import { requireAdmin } from './_lib/auth/guards.js';
import { getDb } from './_lib/db/client.js';
import { listDispatches } from './_lib/mailings.js';
import { listSubscribers, subscriberTotals } from './_lib/subscriptionStore.js';

export default async function handler(req, res) {
  if (!await requireAdmin(req, res)) return undefined;
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    const db = getDb();
    const [totals, subscribers, dispatches] = await Promise.all([subscriberTotals(db), listSubscribers(db), listDispatches(db)]);
    return res.status(200).json({ totals, subscribers, dispatches });
  } catch (error) {
    console.error('Subscribers could not be listed:', error);
    return res.status(503).json({ error: 'The subscribers could not be loaded. Please try again in a moment.' });
  }
}
