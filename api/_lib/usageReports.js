// The figures in the admin portal's Dashboard and Practice usage sections.
//
// They are added up here, so that only what a screen shows leaves the database,
// however many events there are. A day is a calendar day in the UK.

const IN_UK = "AT TIME ZONE 'Europe/London'";

// An event keeps the names it was recorded with. Where one is missing, the
// practice's latest name stands in for it.
const NAMED_EVENTS = `(
  SELECT event.kind, event.created_at, event.ods_code,
    coalesce(event.practice_name, practice.practice_name, event.ods_code, 'Unknown') AS practice_name,
    coalesce(event.pcn_name, practice.pcn_name) AS pcn_name,
    coalesce(event.icb_name, practice.icb_name) AS icb_name
  FROM app.usage_events AS event
  LEFT JOIN app.practice_usage AS practice USING (ods_code)
) AS named`;

// $1 and $2 are the first and last day. Without a first day, all of history.
const IN_PERIOD = `
  ($1::date IS NULL OR created_at >= $1::timestamp ${IN_UK}) AND created_at < ($2::date + 1)::timestamp ${IN_UK}`;

const matching = (icb, pcn, practice) => `
  (${icb}::text = '' OR icb_name = ${icb}) AND (${pcn}::text = '' OR pcn_name = ${pcn})
  AND strpos(lower(concat_ws(' ', practice_name, ods_code)), lower(${practice}::text)) > 0`;

const COUNTS = `
  count(*) FILTER (WHERE kind = 'look_up') AS checks,
  count(*) FILTER (WHERE kind = 'analysis') AS analyses`;

// A practice is known by its ODS code, and shown under the name on its latest
// look-up, or on its latest analysis if nobody has looked it up.
const ORGANISATION = {
  icb: "coalesce(icb_name, 'Unknown') AS name",
  pcn: "coalesce(pcn_name, 'Unknown') AS name",
  practice: `
    coalesce(ods_code, practice_name) AS key, max(ods_code) AS "odsCode",
    (array_agg(practice_name ORDER BY last_checked_at DESC NULLS LAST, last_used_at DESC))[1] AS name`,
};

export const DIMENSIONS = Object.keys(ORGANISATION);
export const GROUPINGS = ['day', 'week', 'month'];

const largestFirst = (size) => (a, b) => size(b) - size(a) || a.name.localeCompare(b.name);

/**
 * What the dashboard starts with: the lifetime counters, the first day there is
 * a record of each kind, and the PCNs in each ICB, to filter by.
 */
export async function usageOverview(db) {
  const { rows: [overview] } = await db.query(`
    SELECT
      json_build_object(
        'checks', look_ups, 'analyses', analyses, 'practices', (SELECT count(*) FROM app.practice_usage)
      ) AS lifetime,
      json_build_object(
        'check', (SELECT (min(created_at) ${IN_UK})::date FROM app.usage_events WHERE kind = 'look_up'),
        'analysis', (SELECT (min(created_at) ${IN_UK})::date FROM app.usage_events WHERE kind = 'analysis'),
        'tool', (SELECT (min(created_at) ${IN_UK})::date FROM app.tool_events)
      ) AS "firstDays",
      (SELECT coalesce(json_agg(network), '[]') FROM (
        SELECT icb_name AS icb, coalesce(json_agg(pcn_name) FILTER (WHERE pcn_name IS NOT NULL), '[]') AS pcns
        FROM (
          SELECT icb_name, pcn_name FROM ${NAMED_EVENTS}
          UNION SELECT icb_name, pcn_name FROM app.practice_usage
        ) AS pair GROUP BY icb_name
      ) AS network) AS networks
    FROM app.usage_totals
  `);
  return overview;
}

/**
 * National look-ups and analyses in a period: totals, a count for each day, week
 * or month that had any, and a row for each ICB, PCN or practice. One statement
 * gives all three, so they always agree.
 */
export async function usageActivity(db, { from, to, grouping, dimension, icb = '', pcn = '', practice = '' }) {
  const { rows: [{ totals, periods, organisations }] } = await db.query(`
    WITH activity AS (
      SELECT * FROM ${NAMED_EVENTS} WHERE ${IN_PERIOD} AND ${matching('$3', '$4', '$5')}
    ), used AS MATERIALIZED (
      SELECT ods_code, practice_name, pcn_name, icb_name, ${COUNTS},
        max(created_at) FILTER (WHERE kind = 'look_up') AS last_checked_at, max(created_at) AS last_used_at
      FROM activity GROUP BY ods_code, practice_name, pcn_name, icb_name
    )
    SELECT
      (SELECT json_build_object(
        'checks', coalesce(sum(checks), 0),
        'analyses', coalesce(sum(analyses), 0),
        'practices', count(DISTINCT ods_code),
        'pcns', count(DISTINCT pcn_name),
        'icbs', count(DISTINCT icb_name)
      ) FROM used) AS totals,
      (SELECT coalesce(json_agg(period), '[]') FROM (
        SELECT date_trunc($6, created_at ${IN_UK})::date AS start, ${COUNTS} FROM activity GROUP BY 1
      ) AS period) AS periods,
      (SELECT coalesce(json_agg(organisation), '[]') FROM (
        SELECT ${ORGANISATION[dimension]}, sum(checks) AS checks, sum(analyses) AS analyses,
          (max(last_used_at) ${IN_UK})::date AS "lastDay"
        FROM used GROUP BY 1
      ) AS organisation) AS organisations
  `, [from, to, icb, pcn, practice.trim(), grouping]);
  return {
    totals,
    periods,
    organisations: organisations.sort(largestFirst((row) => row.checks + row.analyses)),
  };
}

/** Every look-up ever counted, by ICB, PCN or practice. */
export async function lifetimeLookUps(db, { dimension, icb = '', pcn = '', practice = '' }) {
  const organisation = dimension === 'practice'
    ? 'ods_code AS "odsCode", coalesce(max(practice_name), ods_code) AS name'
    : ORGANISATION[dimension];
  const { rows } = await db.query(`
    SELECT ${organisation}, sum(look_ups) AS checks, (max(last_used_at) ${IN_UK})::date AS "lastDay"
    FROM app.practice_usage WHERE ${matching('$1', '$2', '$3')} GROUP BY 1
  `, [icb, pcn, practice.trim()]);
  return rows.sort(largestFirst((row) => row.checks));
}

/** What was done in the local tools in a period. */
export async function toolActivity(db, { from, to }) {
  const { rows } = await db.query(`
    SELECT tool, action, surface, count(*) AS count, (max(created_at) ${IN_UK})::date AS "lastDay"
    FROM app.tool_events WHERE ${IN_PERIOD} GROUP BY tool, action, surface
  `, [from, to]);
  return rows;
}

/** Every practice and PCN that has been looked up, latest first. */
export async function practicesUsed(db) {
  const { rows } = await db.query(`
    SELECT ods_code AS "odsCode", practice_name AS "practiceName", pcn_name AS "pcnName", icb_name AS "icbName",
      last_used_at AS "lastUsedAt"
    FROM app.practice_usage ORDER BY last_used_at DESC NULLS LAST, ods_code
  `);
  return rows;
}
