// GET /api/admin/activity?before=<id>  What administrators, and CAIP itself, have
// changed. The newest come first, a page at a time.

import { listActions } from '../_lib/auditLog.js';
import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';

const PAGE = 100;

export default async function handler(req, res) {
  if (!await requireAdmin(req, res)) return undefined;
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'That request is not supported.' });
  }
  const before = /^\d{1,18}$/.test(req.query.before) ? req.query.before : null;
  try {
    const actions = await listActions(getDb(), { before, limit: PAGE + 1 });
    return res.status(200).json({ actions: actions.slice(0, PAGE), more: actions.length > PAGE });
  } catch (error) {
    console.error('The activity log could not be read:', error);
    return res.status(500).json({ error: 'The activity log could not be read. Please try again.' });
  }
}
