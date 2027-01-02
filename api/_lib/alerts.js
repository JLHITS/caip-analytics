// Things administrators need to act on. Each is emailed when it starts or gets
// worse, and is listed in the portal until it is over.

/** Record a problem. True if administrators have yet to be told it is this bad. */
export async function raiseAlert(db, { key, level = 'warning', message }) {
  const { rows: [{ notified_level: told }] } = await db.query(
    `INSERT INTO app.alerts AS held (key, level, message) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET
       level = excluded.level, message = excluded.message, last_seen_at = now(), resolved_at = NULL,
       first_seen_at = CASE WHEN held.resolved_at IS NULL THEN held.first_seen_at ELSE now() END,
       notified_level = CASE WHEN held.resolved_at IS NULL THEN held.notified_level END,
       notified_at = CASE WHEN held.resolved_at IS NULL THEN held.notified_at END
     RETURNING notified_level`,
    [key, level, message],
  );
  return told === null || (told === 'warning' && level === 'critical');
}

/** Call once the email about these has gone. */
export const markNotified = (db, keys) => db.query(
  'UPDATE app.alerts SET notified_level = level, notified_at = now() WHERE key = ANY($1::text[])', [keys],
);

/** The problem is over. `key` may end in % to cover several. */
export const resolveAlert = (db, key) => db.query(
  'UPDATE app.alerts SET resolved_at = now() WHERE key LIKE $1 AND resolved_at IS NULL', [key],
);

/** What needs attention now, the most serious first. */
export async function openAlerts(db) {
  const { rows } = await db.query(`
    SELECT key, level, message, first_seen_at AS since FROM app.alerts
    WHERE resolved_at IS NULL ORDER BY level = 'critical' DESC, first_seen_at`);
  return rows;
}

/** What needed attention in the last three months and no longer does, the latest first. */
export async function pastAlerts(db) {
  const { rows } = await db.query(`
    SELECT key, level, message, first_seen_at AS since, resolved_at AS until FROM app.alerts
    WHERE resolved_at > now() - interval '3 months' ORDER BY resolved_at DESC LIMIT 20`);
  return rows;
}
