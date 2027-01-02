// What administrators see about the Practice Website Inspector. The database adds
// everything up, because there are always more events.

const PRACTICES_SHOWN = 100;
const FEEDBACK_SHOWN = 300;
const SELF_VERIFICATIONS_SHOWN = 200;
const EVENTS_SHOWN = 150;

// From the start of day $1 to the end of day $2 in London. Either may be missing.
const DURING = `created_at >= coalesce($1::date::timestamp AT TIME ZONE 'Europe/London', '-infinity')
  AND created_at < coalesce(($2::date + 1)::timestamp AT TIME ZONE 'Europe/London', 'infinity')`;
const STOPPED = "type IN ('inspection_failed', 'validation_failed')";

const TOTALS = `
  SELECT
    count(DISTINCT visitor_id) AS visitors,
    count(DISTINCT session_id) AS sessions,
    count(*) FILTER (WHERE type = 'inspection_started') AS started,
    count(*) FILTER (WHERE type = 'inspection_completed') AS completed,
    count(*) FILTER (WHERE ${STOPPED}) AS stopped,
    count(*) FILTER (WHERE type = 'report_engaged') AS engaged,
    coalesce(round(avg(duration_seconds) FILTER (WHERE type = 'report_engaged')), 0) AS average_seconds,
    count(*) FILTER (WHERE type = 'export_used') AS exports,
    count(*) FILTER (WHERE type = 'feedback_dismissed') AS dismissed
  FROM app.inspector_events WHERE ${DURING}`;

// Each event counts once in every list that it has something to say about. What was
// seen most is first, except that scrolling is listed by depth.
const LISTS = ['events', 'sections', 'scrolls', 'exports', 'stops', 'outcomes', 'sources'];
const BREAKDOWNS = `
  SELECT list, key, count(*) AS count
  FROM app.inspector_events, LATERAL (VALUES
    ('events', type),
    ('sections', CASE WHEN type = 'section_viewed' THEN coalesce(section, 'unknown') END),
    ('scrolls', CASE WHEN type = 'scroll_depth' THEN scroll_depth::text END),
    ('exports', CASE WHEN type = 'export_used' THEN coalesce(export_format, 'unknown') END),
    ('stops', CASE WHEN ${STOPPED} THEN coalesce(error_code, type) END),
    ('outcomes', CASE WHEN type IN ('inspection_completed', 'validation_failed') THEN coalesce(status, type) END),
    ('sources', CASE WHEN type IN ('inspection_completed', 'validation_failed') AND cached IS NOT NULL
      THEN CASE WHEN cached THEN 'cached' ELSE 'live' END END)
  ) AS counted (list, key)
  WHERE ${DURING} AND key IS NOT NULL
  GROUP BY list, key ORDER BY CASE list WHEN 'scrolls' THEN key::smallint END, count DESC, key LIMIT 500`;

const newest = (column) => (
  `(array_agg(${column} ORDER BY created_at DESC) FILTER (WHERE ${column} IS NOT NULL))[1] AS ${column}`
);

// A website is the same with or without www. Scores under different major versions
// of the rules cannot be compared, so the average is of the latest version only.
const PRACTICES = `
  WITH uses AS (
    SELECT *,
      coalesce(
        'domain:' || regexp_replace(domain, '^www\\.', ''), 'ods:' || ods_code, 'name:' || lower(practice_name)
      ) AS key,
      CASE WHEN type = 'inspection_completed' AND overall_score IS NOT NULL
        THEN coalesce(substring(rule_set_version FROM '^\\d+')::numeric, 0) END AS scored_under
    FROM app.inspector_events WHERE ${DURING}
  ), compared AS (
    SELECT *, max(scored_under) OVER (PARTITION BY key) AS latest_rules FROM uses WHERE key IS NOT NULL
  )
  SELECT key, ${['practice_name', 'ods_code', 'domain'].map(newest).join(', ')},
    count(DISTINCT visitor_id) AS visitors,
    count(*) FILTER (WHERE type = 'inspection_completed') AS completed,
    count(*) FILTER (WHERE ${STOPPED}) AS stopped,
    round(avg(overall_score) FILTER (WHERE scored_under = latest_rules)) AS average_score,
    max(created_at) AS last_at,
    count(*) OVER () AS total
  FROM compared GROUP BY key ORDER BY completed DESC, last_at DESC LIMIT ${PRACTICES_SHOWN}`;

const ANSWERS = `
  SELECT count(*) FILTER (WHERE usefulness = 'useful') AS useful, count(*) FILTER (WHERE usefulness = 'not_useful') AS not_useful
  FROM app.inspector_feedback WHERE ${DURING}`;
const FEEDBACK = `
  SELECT id, created_at, usefulness, comment, practice_name, domain, ods_code, visitor_id, email_status,
    count(*) OVER () AS total
  FROM app.inspector_feedback WHERE ${DURING} ORDER BY created_at DESC LIMIT ${FEEDBACK_SHOWN}`;

// Many from one address looks nothing like a practice checking its own website.
const SELF_VERIFICATIONS = `
  SELECT id, created_at, declared_practice_name, declared_ods_code, domain, website, automated_state, automated_reason,
    ip_address, outcome, overall_score, count(*) OVER (PARTITION BY ip_address) AS from_address, count(*) OVER () AS total
  FROM app.inspector_self_verifications WHERE ${DURING} ORDER BY created_at DESC LIMIT ${SELF_VERIFICATIONS_SHOWN}`;

const EVENTS = `
  SELECT id, type, created_at, practice_name, domain, ods_code, visitor_id, session_id,
    source, status, section, export_format, scroll_depth, duration_seconds
  FROM app.inspector_events WHERE ${DURING} ORDER BY created_at DESC LIMIT ${EVENTS_SHOWN}`;

/** A row under the names the browser uses: ods_code is odsCode. */
const named = (row) => Object.fromEntries(Object.entries(row).map(
  ([column, value]) => [column.replace(/_(\w)/g, (_, letter) => letter.toUpperCase()), value],
));

/**
 * Everything about the days `from` to `to`, such as '2026-12-31'. Without one
 * there is no limit. The longest lists are cut short: `total` in each row is how
 * many there are.
 */
export async function inspectorFigures(db, { from = null, to = null } = {}) {
  const ask = async (sql) => (await db.query(sql, [from, to])).rows.map(named);
  const [[totals], counted, practices, [answers], feedback, selfVerifications, events] = await Promise.all(
    [TOTALS, BREAKDOWNS, PRACTICES, ANSWERS, FEEDBACK, SELF_VERIFICATIONS, EVENTS].map(ask),
  );
  const breakdowns = Object.fromEntries(LISTS.map((list) => [
    list, counted.filter((item) => item.list === list).map(({ key, count }) => ({ key, count })),
  ]));
  return { totals: { ...totals, ...answers }, breakdowns, practices, feedback, selfVerifications, events };
}
