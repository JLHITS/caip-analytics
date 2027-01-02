// Clears out what has expired. Runs after each scheduled health check.

const remove = (sql) => async (db) => (await db.query(sql)).rowCount;

/** Each task deletes what nobody needs any more and returns how many rows went. */
export const HOUSEKEEPING = [
  { name: 'used and expired sign-in codes', run: remove("DELETE FROM app.sign_in_codes WHERE expires_at < now() - interval '1 day'") },
  { name: 'expired sessions', run: remove('DELETE FROM app.sessions WHERE expires_at < now()') },
  { name: 'finished rate limits', run: remove('DELETE FROM app.rate_limits WHERE resets_at < now()') },
  {
    name: 'monthly analyses that were never confirmed',
    run: remove("DELETE FROM app.analysis_subscriptions WHERE confirmed_at IS NULL AND code_sent_at < now() - interval '7 days'"),
  },
  { name: 'expired shared dashboards', run: remove('DELETE FROM app.shared_dashboards WHERE expires_at < now()') },
  { name: 'expired comparisons', run: remove('DELETE FROM app.comparison_sets WHERE expires_at < now()') },
  { name: 'who was sent emails over a year ago', run: remove("DELETE FROM app.email_deliveries WHERE updated_at < now() - interval '1 year'") },
  { name: 'old health checks', run: remove("DELETE FROM app.health_checks WHERE checked_at < now() - interval '1 year'") },
  { name: 'unfinished uploads', run: remove("DELETE FROM national.upload_parts WHERE created_at < now() - interval '1 day'") },
  { name: 'abandoned inspector locks', run: remove('DELETE FROM app.inspector_locks WHERE expires_at < now()') },
  { name: 'inspection results after 30 days', run: remove("DELETE FROM app.inspector_reports WHERE inspected_at < now() - interval '30 days'") },
  { name: 'self-verifications after 180 days', run: remove("DELETE FROM app.inspector_self_verifications WHERE created_at < now() - interval '180 days'") },
  { name: 'inspector events after 400 days', run: remove("DELETE FROM app.inspector_events WHERE created_at < now() - interval '400 days'") },
  { name: 'inspector feedback after 730 days', run: remove("DELETE FROM app.inspector_feedback WHERE created_at < now() - interval '730 days'") },
];

/** Run every task. One that fails is reported and does not stop the others. */
export async function tidyUp(db) {
  const results = [];
  for (const { name, run } of HOUSEKEEPING) {
    try {
      results.push({ name, removed: await run(db) });
    } catch (error) {
      console.error(`Housekeeping failed for ${name}:`, error);
      results.push({ name, removed: 0, problem: error.message });
    }
  }
  return results;
}
