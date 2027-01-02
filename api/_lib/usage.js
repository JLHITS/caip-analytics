// How much CAIP is used: the lifetime counters, and a row for every look-up, AI
// analysis and local tool action. What the admin portal makes of them is in
// usageReports.js.

import { refreshSiteTotals } from './site.js';

const TOTALS = 'look_ups AS "totalChecks", analyses AS "totalAnalyses"';

/** Text as it is kept: on one line, not too long, and null rather than blank. */
const line = (value, maximum = 300) => (
  String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maximum) || null
);

/** The lifetime counters: `{ totalChecks, totalAnalyses }`. */
export async function usageTotals(db) {
  const { rows: [totals] } = await db.query(`SELECT ${TOTALS} FROM app.usage_totals`);
  return totals;
}

/** Count a practice or PCN being looked up in the national dashboards. */
export async function recordLookUp(db, { odsCode, practiceName, pcnName, icbName }) {
  const { rows: [totals] } = await db.query(`
    WITH event AS (
      INSERT INTO app.usage_events (kind, ods_code, practice_name, pcn_name, icb_name)
      VALUES ('look_up', $1, $2, $3, $4)
    ), practice AS (
      INSERT INTO app.practice_usage AS held (ods_code, practice_name, pcn_name, icb_name, look_ups, last_used_at)
      VALUES ($1, $2, $3, $4, 1, now())
      ON CONFLICT (ods_code) DO UPDATE SET
        practice_name = coalesce(excluded.practice_name, held.practice_name),
        pcn_name = coalesce(excluded.pcn_name, held.pcn_name),
        icb_name = coalesce(excluded.icb_name, held.icb_name),
        look_ups = held.look_ups + 1,
        last_used_at = excluded.last_used_at
    )
    UPDATE app.usage_totals SET look_ups = look_ups + 1 RETURNING ${TOTALS}
  `, [line(odsCode, 20), line(practiceName), line(pcnName), line(icbName)]);
  await refreshSiteTotals(totals);
}

/**
 * Count an AI analysis that has just been written. The details are `odsCode`,
 * `practiceName`, `pcnName`, `icbName`, `month`, `scope` and `promptVersion`,
 * with `source: 'scheduled'` for a monthly run.
 *
 * It never throws: the analysis matters more than the count.
 */
export async function recordAnalysis(db, details) {
  try {
    const { rows: [totals] } = await db.query(`
      WITH event AS (
        INSERT INTO app.usage_events (kind, ods_code, practice_name, pcn_name, icb_name, month, scope, prompt_version, source)
        VALUES ('analysis', $1, $2, $3, $4, $5, $6, $7, $8)
      )
      UPDATE app.usage_totals SET analyses = analyses + 1 RETURNING ${TOTALS}
    `, [
      line(details.odsCode, 20), line(details.practiceName), line(details.pcnName), line(details.icbName),
      line(details.month, 40), line(details.scope, 40), line(details.promptVersion, 20), line(details.source, 40),
    ]);
    await refreshSiteTotals(totals);
  } catch (error) {
    console.error('An analysis was not counted:', error);
  }
}

/** Count something done in a local tool. */
export async function recordToolUse(db, { tool, action, surface, source, system }) {
  await db.query(
    'INSERT INTO app.tool_events (tool, action, surface, source, system) VALUES ($1, $2, $3, $4, $5)',
    [tool, action, line(surface, 40), line(source, 40), line(system, 40)],
  );
}

/**
 * The practices and PCNs looked up most often, of those looked up since a given
 * time: `[{ odsCode, practiceName, views, lastUsed }]`.
 */
export async function popularPractices(db, { since, limit }) {
  const { rows } = await db.query(`
    SELECT ods_code AS "odsCode", coalesce(practice_name, ods_code) AS "practiceName",
      look_ups AS views, last_used_at AS "lastUsed"
    FROM app.practice_usage
    WHERE last_used_at >= $1 AND ods_code ~ '^([A-Z][0-9]{5}|PCN-U[0-9]{5})$'
    ORDER BY look_ups DESC, last_used_at DESC
    LIMIT $2
  `, [since, limit]);
  return rows;
}
