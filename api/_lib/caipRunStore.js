// The monthly runs: which analyses are being written, and who has been emailed.
// caipScheduler.js decides what happens; this is how it is recorded.
//
// A job goes queued → submitting → submitted → notifying → completed, unless it
// ends failed, skipped or cancelled. Two checks of a run can overlap, and either
// can be cut off at any point, so each step says what it expects to find and does
// nothing if that has changed.

import { monthDate, monthLabel } from './caipAnalyses.js';
import { insertRows } from './db/bulkInsert.js';

const UNFINISHED = "('queued', 'submitting', 'submitted', 'notifying')";

/** How often an email that a provider refused for the time being is tried. */
export const EMAIL_ATTEMPTS = 3;

// Functions are stopped after five minutes, so whatever has been in hand for
// longer than this was cut off.
const CUT_OFF_MINUTES = 10;

// Runs -------------------------------------------------------------------------

const RUN = `
  run.id, run.month, run.status, run.forced, run.started_at AS "startedAt", starter.email AS "startedBy",
  run.ended_at AS "endedAt", run.popular_requested AS "popularRequested", run.archived_analyses AS "archivedAnalyses",
  run.model, run.reasoning_effort AS "reasoningEffort", run.max_output_tokens AS "maxOutputTokens",
  run.completion_window AS "completionWindow", run.last_error AS "lastError"
`;
const RUNS = 'app.analysis_runs AS run LEFT JOIN app.users AS starter ON starter.id = run.started_by';

// The first emails of a month all carry its name, so a second run that month
// leaves out whoever has already had theirs, unless it was asked to send again.
const toRun = (row) => row && {
  ...row,
  month: monthLabel(row.month),
  edition: row.forced ? row.id : row.month.slice(0, 7),
};

/** The newest run, whatever became of it, or undefined. */
export async function currentRun(db) {
  const { rows } = await db.query(`SELECT ${RUN} FROM ${RUNS} ORDER BY run.started_at DESC LIMIT 1`);
  return toRun(rows[0]);
}

export async function runningRuns(db) {
  const { rows } = await db.query(`SELECT ${RUN} FROM ${RUNS} WHERE run.status = 'running' ORDER BY run.started_at`);
  return rows.map(toRun);
}

/** The run that has prepared, or is preparing, a month's analyses. */
export async function runForMonth(db, month) {
  const { rows } = await db.query(
    `SELECT ${RUN} FROM ${RUNS} WHERE run.month = $1 AND run.status IN ('running', 'completed')`,
    [monthDate(month)],
  );
  return toRun(rows[0]);
}

/** Runs with their totals, newest first: the latest few, or the one with this id. */
export async function runsInFull(db, { id = null, limit = 1 } = {}) {
  const { rows } = await db.query(`
    SELECT ${RUN}, jobs.*, emails.*, (
      SELECT coalesce(jsonb_object_agg(status, count), '{}')
      FROM (SELECT status, count(*) AS count FROM app.analysis_jobs WHERE run_id = run.id GROUP BY status) AS statuses
    ) AS counts
    FROM ${RUNS}
    CROSS JOIN LATERAL (
      SELECT count(*) AS "practiceCount", count(*) FILTER (WHERE reason = 'popular') AS "popularCount",
        coalesce(sum((usage ->> 'inputTokens')::bigint), 0) AS "inputTokens",
        coalesce(sum((usage ->> 'outputTokens')::bigint), 0) AS "outputTokens"
      FROM app.analysis_jobs WHERE run_id = run.id
    ) AS jobs
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE status = 'sent') AS "emailsSent", count(*) FILTER (WHERE status = 'failed') AS "emailsFailed"
      FROM app.analysis_emails WHERE run_id = run.id
    ) AS emails
    WHERE $1::text IS NULL OR run.id = $1
    ORDER BY run.started_at DESC LIMIT $2
  `, [id, limit]);
  return rows.map(toRun);
}

export async function insertRun(db, { id, month, forced, startedBy, popularRequested, archivedAnalyses, settings }) {
  await db.query(`
    INSERT INTO app.analysis_runs (id, month, forced, started_by, popular_requested, archived_analyses,
      model, reasoning_effort, max_output_tokens, completion_window)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
  `, [
    id, monthDate(month), forced, startedBy, popularRequested, archivedAnalyses,
    settings.model, settings.reasoningEffort, settings.maxOutputTokens, settings.completionWindow,
  ]);
}

/** The runs a new one takes over from: any still going, and, if it is forced, this month's. */
export async function runsToReplace(tx, month, forced) {
  const { rows } = await tx.query(`
    SELECT id FROM app.analysis_runs
    WHERE (status = 'running' AND month <> $1) OR (status IN ('running', 'completed') AND month = $1 AND $2)
    FOR UPDATE
  `, [monthDate(month), forced]);
  return rows.map((row) => row.id);
}

/**
 * Stop runs, and every job in them that is not finished. Returns the runs it
 * stopped and those jobs as they were. A run already stopped is left alone.
 */
export async function endRuns(tx, ids, { status, by, reason }) {
  const { rows: ended } = await tx.query(`
    UPDATE app.analysis_runs SET status = $2, ended_at = coalesce(ended_at, now()), ended_by = $3
    WHERE id = ANY($1::text[]) AND status IN ('running', 'completed') RETURNING id, month
  `, [ids, status, by]);
  const { rows: jobs } = await tx.query(`
    UPDATE app.analysis_jobs AS job SET status = 'cancelled', error = $2, completed_at = now(), updated_at = now()
    FROM (
      SELECT run_id, ods_code, status FROM app.analysis_jobs
      WHERE run_id = ANY($1::text[]) AND status IN ${UNFINISHED} FOR UPDATE
    ) AS before
    WHERE job.run_id = before.run_id AND job.ods_code = before.ods_code
    RETURNING before.status, job.ods_code AS "odsCode", job.response_id AS "responseId"
  `, [ended.map((row) => row.id), reason]);
  return { ended: ended.map((row) => ({ id: row.id, month: monthLabel(row.month) })), jobs };
}

export async function setRunError(db, id, message) {
  await db.query('UPDATE app.analysis_runs SET last_error = $2 WHERE id = $1 AND last_error IS DISTINCT FROM $2', [id, message]);
}

/**
 * Put a practice into a run that is going or has finished, which sets a finished
 * run going again. False if the run has been stopped.
 *
 * The run is locked first, here and in `completeRun`, so that a run cannot be
 * called finished while a practice is joining it.
 */
export const joinRun = (db, id, { odsCode, practiceName }) => db.transaction(async (tx) => {
  const { rowCount } = await tx.query(
    `UPDATE app.analysis_runs SET status = 'running', ended_at = NULL WHERE id = $1 AND status IN ('running', 'completed')`,
    [id],
  );
  if (!rowCount) return false;
  // A job that failed or was skipped is tried again from the beginning.
  await tx.query(`
    INSERT INTO app.analysis_jobs AS held (run_id, ods_code, practice_name, reason) VALUES ($1, $2, $3, 'scheduled')
    ON CONFLICT (run_id, ods_code) DO UPDATE SET
      status = 'queued', error = NULL, response_id = NULL, submitted_at = NULL, completed_at = NULL, window_error = NULL,
      submit_attempts = 0, failed_generations = 0, updated_at = now()
    WHERE held.status IN ('failed', 'skipped', 'cancelled')
  `, [id, odsCode, practiceName]);
  return true;
});

/** Close a run once nothing in it is unfinished. True if this call closed it. */
export const completeRun = (db, id) => db.transaction(async (tx) => {
  await tx.query('SELECT 1 FROM app.analysis_runs WHERE id = $1 FOR UPDATE', [id]);
  const { rowCount } = await tx.query(`
    UPDATE app.analysis_runs SET status = 'completed', ended_at = now(), last_error = NULL
    WHERE id = $1 AND status = 'running'
      AND NOT EXISTS (SELECT 1 FROM app.analysis_jobs WHERE run_id = $1 AND status IN ${UNFINISHED})
  `, [id]);
  return rowCount === 1;
});

/** Claim the sending of a run's summary, which happens once. */
export async function claimSummary(db, id) {
  const { rowCount } = await db.query(
    'UPDATE app.analysis_runs SET summary_emailed_at = now() WHERE id = $1 AND summary_emailed_at IS NULL',
    [id],
  );
  return rowCount === 1;
}

export const summaryNotSent = (db, id) => (
  db.query('UPDATE app.analysis_runs SET summary_emailed_at = NULL WHERE id = $1', [id])
);

// Jobs -------------------------------------------------------------------------

const SUMMARY = `
  run_id AS "runId", ods_code AS "odsCode", practice_name AS "practiceName", reason, status, reused,
  submitted_at AS "submittedAt", completed_at AS "completedAt", window_error AS "windowError", error
`;
const JOB = `
  ${SUMMARY}, pcn_name AS "pcnName", icb_name AS "icbName", submit_attempts AS "submitAttempts",
  failed_generations AS "failedGenerations", response_id AS "responseId", evidence
`;

/** Queue one job for each practice. `reason` is scheduled or popular. */
export const insertJobs = (db, runId, practices, reason) => insertRows(db, 'app.analysis_jobs', [
  { name: 'run_id', type: 'text' },
  { name: 'ods_code', type: 'text' },
  { name: 'practice_name', type: 'text' },
  { name: 'reason', type: 'text' },
], practices.map(({ odsCode, practiceName }) => [runId, odsCode, practiceName, reason]));

export async function jobsWithStatus(db, runId, status) {
  // Practices that people are waiting for go first.
  const { rows } = await db.query(
    `SELECT ${JOB} FROM app.analysis_jobs WHERE run_id = $1 AND status = $2 ORDER BY reason = 'popular', ods_code`,
    [runId, status],
  );
  return rows;
}

export async function findJob(db, runId, odsCode) {
  const { rows } = await db.query(
    `SELECT ${JOB} FROM app.analysis_jobs WHERE run_id = $1 AND ods_code = $2`,
    [runId, odsCode],
  );
  return rows[0];
}

/**
 * Change a job, as long as it is still as it was read. Returns the job as it is
 * now, or undefined if another check or a cancellation got there first.
 * `changes` is keyed by column.
 */
export async function moveJob(db, job, changes) {
  const assignments = Object.keys(changes).map((column, index) => `${column} = $${index + 5}`);
  const { rows } = await db.query(`
    UPDATE app.analysis_jobs SET ${assignments.join(', ')}, updated_at = now()
    WHERE run_id = $1 AND ods_code = $2 AND status = $3 AND response_id IS NOT DISTINCT FROM $4
    RETURNING ${JOB}
  `, [job.runId, job.odsCode, job.status, job.responseId, ...Object.values(changes)]);
  return rows[0];
}

/** Every job in a run for the admin portal, with how many emails each led to. Those that failed come first. */
export async function jobsInFull(db, runId) {
  const { rows } = await db.query(`
    SELECT ${SUMMARY}, coalesce(emails.sent, 0) AS "emailsSent", coalesce(emails.failed, 0) AS "emailsFailed"
    FROM app.analysis_jobs LEFT JOIN (
      SELECT ods_code AS practice, count(*) FILTER (WHERE email.status = 'sent') AS sent,
        count(*) FILTER (WHERE email.status = 'failed') AS failed
      FROM app.analysis_emails AS email JOIN app.analysis_subscriptions ON id = subscription_id
      WHERE email.run_id = $1 GROUP BY ods_code
    ) AS emails ON practice = ods_code
    WHERE run_id = $1 ORDER BY status <> 'failed', practice_name, ods_code
  `, [runId]);
  return rows;
}

/** The last month a run prepared each practice's analysis: `{ A81002: { month, at } }`. */
export async function lastPrepared(db) {
  const { rows } = await db.query(`
    SELECT DISTINCT ON (ods_code) ods_code, month, completed_at
    FROM app.analysis_jobs JOIN app.analysis_runs AS run ON run.id = run_id
    WHERE analysis_jobs.status IN ('notifying', 'completed')
    ORDER BY ods_code, month DESC, completed_at DESC
  `);
  return Object.fromEntries(rows.map((row) => [row.ods_code, { month: monthLabel(row.month), at: row.completed_at }]));
}

/**
 * Close what a check had in hand when it was cut off. Whether OpenAI or the email
 * provider received it cannot be known, so it is never sent again by itself.
 */
export async function closeCutOffWork(db) {
  const { rowCount: jobs } = await db.query(`
    UPDATE app.analysis_jobs SET status = 'failed', completed_at = now(), updated_at = now(),
      error = 'The server stopped while this was being sent to OpenAI, so it may or may not have arrived.'
    WHERE status = 'submitting' AND updated_at < now() - make_interval(mins => $1)
  `, [CUT_OFF_MINUTES]);
  const { rowCount: emails } = await db.query(`
    UPDATE app.analysis_emails SET status = 'failed', attempts = $2, updated_at = now(),
      error = 'The server stopped while this was being sent, so it may or may not have arrived.'
    WHERE status = 'sending' AND updated_at < now() - make_interval(mins => $1)
  `, [CUT_OFF_MINUTES, EMAIL_ATTEMPTS]);
  return { jobs, emails };
}

// Emails -----------------------------------------------------------------------

const followersOf = (job, edition) => `
  app.analysis_subscriptions AS follower LEFT JOIN app.analysis_emails AS email
    ON email.subscription_id = follower.id AND email.edition = ${edition}
  WHERE follower.ods_code = ${job} AND follower.status = 'active'
`;

/** The subscribers still to be sent this edition of a practice's analysis. */
export async function subscribersWaiting(db, odsCode, edition) {
  const { rows } = await db.query(`
    SELECT follower.id, follower.email, follower.unsubscribe_token AS "unsubscribeToken"
    FROM ${followersOf('$1', '$2')}
      AND (email.status IS NULL OR (email.status = 'failed' AND email.attempts < $3))
    ORDER BY follower.confirmed_at
  `, [odsCode, edition, EMAIL_ATTEMPTS]);
  return rows;
}

/** Take on the sending of one email. False if it has been sent, or someone else has it. */
export async function claimEmail(db, { subscriptionId, edition, runId = null }) {
  const { rowCount } = await db.query(`
    INSERT INTO app.analysis_emails AS held (subscription_id, edition, run_id) VALUES ($1, $2, $3)
    ON CONFLICT (subscription_id, edition) DO UPDATE SET
      status = 'sending', attempts = held.attempts + 1, run_id = excluded.run_id, error = NULL, updated_at = now()
    WHERE held.status = 'failed' AND held.attempts < $4
  `, [subscriptionId, edition, runId, EMAIL_ATTEMPTS]);
  return rowCount === 1;
}

export const emailSent = (db, { subscriptionId, edition }) => db.query(
  "UPDATE app.analysis_emails SET status = 'sent', updated_at = now() WHERE subscription_id = $1 AND edition = $2",
  [subscriptionId, edition],
);

/** `final` means that it must not be tried again. */
export const emailFailed = (db, { subscriptionId, edition }, { error, final }) => db.query(`
  UPDATE app.analysis_emails SET status = 'failed', error = $3, updated_at = now(),
    attempts = CASE WHEN $4 THEN $5 ELSE attempts END
  WHERE subscription_id = $1 AND edition = $2
`, [subscriptionId, edition, error, final, EMAIL_ATTEMPTS]);

/** Finish a job once everyone who follows the practice has been dealt with. */
export async function completeJob(db, job, edition) {
  await db.query(`
    UPDATE app.analysis_jobs SET status = 'completed', updated_at = now()
    WHERE run_id = $1 AND ods_code = $2 AND status = 'notifying' AND NOT EXISTS (
      SELECT 1 FROM ${followersOf('$2', '$3')}
        AND (email.status IS NULL OR email.status = 'sending' OR (email.status = 'failed' AND email.attempts < $4))
    )
  `, [job.runId, job.odsCode, edition, EMAIL_ATTEMPTS]);
}
