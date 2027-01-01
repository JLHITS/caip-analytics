// A record of every change made in the admin portal and by scheduled work.

/** `actor` is the signed-in administrator, or null for the system itself. */
export async function recordAction(db, actor, action, target = null, detail = {}) {
  await db.query(
    'INSERT INTO app.audit_log (actor_id, actor_email, action, target, detail) VALUES ($1, $2, $3, $4, $5::jsonb)',
    [actor?.id ?? null, actor?.email ?? 'system', action, target, JSON.stringify(detail)],
  );
}

export async function listActions(db, { before = null, limit = 100 } = {}) {
  const { rows } = await db.query(
    `SELECT id, at, actor_email, action, target, detail FROM app.audit_log
     WHERE $1::bigint IS NULL OR id < $1 ORDER BY id DESC LIMIT $2`,
    [before, limit],
  );
  return rows.map((row) => ({
    id: row.id, at: row.at, by: row.actor_email, action: row.action, target: row.target, detail: row.detail,
  }));
}
