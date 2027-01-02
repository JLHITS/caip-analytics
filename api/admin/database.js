// /api/admin/database  How the database is doing (see _lib/health).
//   GET   the newest check, what needs attention now and lately, the largest
//         tables, and who is emailed
//   POST  checks everything again, then answers like GET

import process from 'node:process';
import { openAlerts, pastAlerts } from '../_lib/alerts.js';
import { adminEmails } from '../_lib/auth/accounts.js';
import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { checkHealth } from '../_lib/health/monitor.js';
import { readSettings } from '../_lib/settings.js';

async function largestTables(db) {
  const { rows } = await db.query(`
    SELECT spaces.nspname || '.' || tables.relname AS name, obj_description(tables.oid, 'pg_class') AS about,
           tables.reltuples::bigint AS rows, pg_total_relation_size(tables.oid) AS bytes
    FROM pg_class tables JOIN pg_namespace spaces ON spaces.oid = tables.relnamespace
    WHERE tables.relkind = 'r' AND spaces.nspname IN ('app', 'national')
    ORDER BY bytes DESC LIMIT 12`);
  // Postgres counts rows from time to time, and says −1 until it has.
  return rows.map(({ rows: count, ...table }) => ({ ...table, rows: count < 0 ? null : count }));
}

async function describe(db) {
  const [{ rows: [latest = null] }, alerts, past, tables, emailed, { neonPlan }] = await Promise.all([
    db.query('SELECT checked_at AS at, trigger, status, results FROM app.health_checks ORDER BY checked_at DESC LIMIT 1'),
    openAlerts(db), pastAlerts(db), largestTables(db), adminEmails(db), readSettings(db),
  ]);
  return { latest, alerts, past, tables, emailed, neonPlan, hasNeonKey: Boolean(process.env.NEON_API_KEY) };
}

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'That request is not supported.' });
  }
  try {
    const db = getDb();
    if (req.method === 'POST') await checkHealth(db, { trigger: admin.email });
    return res.status(200).json(await describe(db));
  } catch (error) {
    console.error('The database’s health could not be read:', error);
    return res.status(503).json({ error: 'The database did not answer. Please try again in a moment.' });
  }
}
