// /api/admin/settings  Choices about how CAIP runs (see _lib/settings.js).
//   GET   every setting
//   POST  { name, value } changes one

import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { wakeScheduledCheck } from '../_lib/releases/watch.js';
import { readSettings, saveSetting } from '../_lib/settings.js';
import { refreshSite } from '../_lib/site.js';
import { refreshSurgeryScreen } from '../_lib/surgeryScreen/published.js';

// What has to notice at once that a setting has changed.
const AFTERWARDS = {
  signInRequired: refreshSite,
  surgeryScreenPractices: refreshSurgeryScreen,
  fetchAutomatically: wakeScheduledCheck,
  publishAutomatically: wakeScheduledCheck,
};

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const db = getDb();
  try {
    if (req.method === 'GET') return res.status(200).json({ settings: await readSettings(db) });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'That request is not supported.' });
    }
    const { name, value } = req.body || {};
    await saveSetting(db, admin, String(name), value);
    await AFTERWARDS[name]?.();
    return res.status(200).json({ settings: await readSettings(db) });
  } catch (error) {
    if (error instanceof TypeError) return res.status(400).json({ error: 'That setting cannot have that value.' });
    console.error('A setting could not be read or saved:', error);
    return res.status(500).json({ error: 'The settings could not be read or saved. Please try again.' });
  }
}
