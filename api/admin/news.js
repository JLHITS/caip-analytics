// /api/admin/news  The notices on the home page.
//   GET   every item, and how many subscribers an email would reach
//   POST  { action: 'save', item }            adds an item, or changes it if it has an id
//         { action: 'show' | 'hide', id }     whether visitors can see it
//         { action: 'delete', id }

import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { NewsError, deleteNews, listNews, saveNews, setNewsActive } from '../_lib/news.js';
import { refreshSite } from '../_lib/site.js';
import { subscriberTotals } from '../_lib/subscriptionStore.js';

const ACTIONS = {
  save: async (db, admin, { item }) => ({ item: await saveNews(db, admin, item || {}) }),
  show: async (db, admin, { id }) => ({ item: await setNewsActive(db, admin, id, true) }),
  hide: async (db, admin, { id }) => ({ item: await setNewsActive(db, admin, id, false) }),
  delete: async (db, admin, { id }) => { await deleteNews(db, admin, id); return { deleted: true }; },
};

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const db = getDb();
  try {
    if (req.method === 'GET') {
      const [news, totals] = await Promise.all([listNews(db), subscriberTotals(db)]);
      return res.status(200).json({ news, subscribers: totals.verified });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'That request is not supported.' });
    }
    const { action } = req.body || {};
    if (!Object.hasOwn(ACTIONS, action)) return res.status(400).json({ error: 'Unknown request.' });
    const answer = await ACTIONS[action](db, admin, req.body);
    await refreshSite();
    return res.status(200).json(answer);
  } catch (error) {
    if (error instanceof NewsError) return res.status(error.status).json({ error: error.message });
    console.error('News request failed:', error);
    return res.status(500).json({ error: 'The news could not be read or saved. Please try again.' });
  }
}
