// /api/admin/people  Who uses CAIP, and who may use the admin portal.
//   GET   ?search=…                                   everyone, administrators first
//   POST  { action: 'give-admin', email }             the owner only
//   POST  { action: 'remove-admin', id }              the owner only
//   POST  { action: 'block' | 'unblock' | 'delete', id }

import {
  AccountError, grantAdmin, listAccounts, removeAccount, revokeAdmin, setBlocked,
} from '../_lib/auth/accounts.js';
import { requireAdmin, requireOwner } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { NHS_NET_EMAIL_ERROR, isNhsNetEmail } from '../_lib/nhsEmail.js';

const ACTIONS = {
  'give-admin': {
    guard: requireOwner,
    run: (db, owner, { email }) => {
      if (!isNhsNetEmail(email)) throw new AccountError(NHS_NET_EMAIL_ERROR);
      return grantAdmin(db, owner, email.trim().toLowerCase());
    },
  },
  'remove-admin': { guard: requireOwner, run: (db, owner, { id }) => revokeAdmin(db, owner, id) },
  block: { guard: requireAdmin, run: (db, admin, { id }) => setBlocked(db, admin, id, true) },
  unblock: { guard: requireAdmin, run: (db, admin, { id }) => setBlocked(db, admin, id, false) },
  delete: { guard: requireAdmin, run: (db, admin, { id }) => removeAccount(db, admin, id) },
};

export default async function handler(req, res) {
  const { action, ...details } = req.body || {};
  const chosen = req.method === 'POST' && Object.hasOwn(ACTIONS, String(action)) ? ACTIONS[action] : null;
  const admin = await (chosen?.guard || requireAdmin)(req, res);
  if (!admin) return undefined;
  const db = getDb();
  try {
    if (req.method === 'GET') {
      return res.status(200).json(await listAccounts(db, { search: String(req.query.search || '').trim().slice(0, 200) }));
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'That request is not supported.' });
    }
    if (!chosen) return res.status(400).json({ error: 'That action is not supported.' });
    await chosen.run(db, admin, details);
    return res.status(200).json({ done: true });
  } catch (error) {
    if (error instanceof AccountError) return res.status(error.status).json({ error: error.message });
    console.error('People could not be read or changed:', error);
    return res.status(500).json({ error: 'That didn’t work. Please try again.' });
  }
}
