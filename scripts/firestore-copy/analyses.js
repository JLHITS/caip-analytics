// CAIP Analyses, the people who are emailed one every month, and the monthly runs.
//
// The order matters: jobs belong to runs, and a job's record of who has been
// emailed belongs to the subscriptions.

import process from 'node:process';
import { ANALYSIS_SCOPE, ENTITY_CODE_PATTERN, monthDate } from '../../api/_lib/caipAnalyses.js';
import { getCaipAiConfig } from '../../api/_lib/openaiBackground.js';
import { retired } from './retired.js';

/** The first of these that is a date. */
const firstDate = (...values) => values.find((value) => value instanceof Date) ?? null;
const hasText = (value) => typeof value === 'string' && value.trim() !== '';
const count = (value) => Number(value) || 0;

const typed = (columns) => Object.entries(columns).map(([name, type]) => `${name} ${type}`).join(', ');

/**
 * Insert rows, given as objects keyed by column. One that is held already is
 * replaced only if `isOlder`, a condition on `held` and `excluded`, is true of it.
 */
async function upsert(db, table, { columns, key, isOlder }, rows) {
  const names = Object.keys(columns);
  await db.query(`
    INSERT INTO ${table} AS held (${names.join(', ')})
    SELECT ${names.join(', ')} FROM jsonb_to_recordset($1::jsonb) AS input (${typed(columns)})
    ON CONFLICT (${key}) DO UPDATE SET ${names.map((name) => `${name} = excluded.${name}`).join(', ')}
    WHERE ${isOlder}
  `, [JSON.stringify(rows)]);
}

// Subscriptions ------------------------------------------------------------------

const lastChange = (row) => `greatest(${row}.created_at, ${row}.confirmed_at, ${row}.cancelled_at, ${row}.code_sent_at)`;
const SUBSCRIPTIONS = {
  columns: {
    email: 'text',
    ods_code: 'text',
    practice_name: 'text',
    status: 'text',
    unsubscribe_token: 'text',
    created_at: 'timestamptz',
    confirmed_at: 'timestamptz',
    cancelled_at: 'timestamptz',
    code_sent_at: 'timestamptz',
  },
  key: 'email, ods_code',
  isOlder: `${lastChange('held')} < ${lastChange('excluded')}`,
};

// What has reached somebody counts as sent, whatever else is known about it.
const SENT_WINS = `
  ON CONFLICT (subscription_id, edition) DO UPDATE SET
    status = 'sent', run_id = excluded.run_id, updated_at = excluded.updated_at, error = NULL
  WHERE excluded.status = 'sent' AND held.status <> 'sent'
`;

/** Codes waiting to be entered are left behind: they only last 15 minutes. */
async function saveSubscriptions(db, documents) {
  const people = documents.map(({ data }) => {
    const created = firstDate(data.createdAt, data.codeSentAt, data.updatedAt);
    return {
      email: String(data.email ?? '').trim().toLowerCase(),
      ods_code: String(data.odsCode ?? '').toUpperCase(),
      practice_name: data.practiceName || data.odsCode,
      status: data.status,
      unsubscribe_token: data.unsubscribeToken,
      created_at: created,
      confirmed_at: firstDate(data.confirmedAt, data.status === 'active' && created),
      cancelled_at: firstDate(data.cancelledAt),
      code_sent_at: firstDate(data.codeSentAt, created),
      last_emailed: monthDate(data.lastEmailedMonth)?.slice(0, 7),
      last_emailed_at: firstDate(data.updatedAt, created),
    };
  }).filter((person) => (
    person.email && person.ods_code && person.unsubscribe_token && person.created_at
    && ['pending', 'active', 'cancelled'].includes(person.status)
  ));
  await upsert(db, 'app.analysis_subscriptions', SUBSCRIPTIONS, people);

  // Those who signed up when a month's analysis was already saved had it at once, outside any run.
  await db.query(`
    INSERT INTO app.analysis_emails AS held (subscription_id, edition, status, updated_at)
    SELECT person.id, input.last_emailed, 'sent', input.last_emailed_at
    FROM jsonb_to_recordset($1::jsonb) AS input (email text, ods_code text, last_emailed text, last_emailed_at timestamptz)
    JOIN app.analysis_subscriptions AS person USING (email, ods_code)
    WHERE input.last_emailed IS NOT NULL
    ${SENT_WINS}
  `, [JSON.stringify(people)]);
  return documents.length - people.length;
}

// Analyses -------------------------------------------------------------------------

const ANALYSIS_COLUMNS = {
  ods_code: 'text',
  practice_name: 'text',
  month: 'date',
  analysis: 'text',
  evidence: 'jsonb',
  prompt_version: 'text',
  model: 'text',
  source: 'text',
  generated_at: 'timestamptz',
};
const ANALYSES = { columns: ANALYSIS_COLUMNS, key: 'ods_code', isOlder: 'held.generated_at < excluded.generated_at' };
const ARCHIVE = {
  columns: { ...ANALYSIS_COLUMNS, archived_at: 'timestamptz' },
  key: 'ods_code, month',
  isOlder: 'held.archived_at < excluded.archived_at',
};

const toAnalysis = (data) => ({
  ods_code: data.odsCode,
  practice_name: data.practiceName || data.odsCode,
  month: monthDate(data.month),
  analysis: data.analysis,
  evidence: Array.isArray(data.evidence) ? data.evidence : [],
  prompt_version: data.promptVersion ?? null,
  model: data.model ?? null,
  source: data.source === 'scheduled' ? 'scheduled' : 'dashboard',
  generated_at: firstDate(data.generatedAt),
});

/**
 * An analysis is either on its page or in the archive, so take away any that was
 * archived after it was written. Either side could have archived it since the last
 * copy. Returns how many that was.
 */
async function clearArchived(db) {
  const { rowCount } = await db.query(`
    DELETE FROM app.analyses AS shown USING app.archived_analyses AS kept
    WHERE kept.ods_code = shown.ods_code AND kept.month = shown.month AND kept.archived_at >= shown.generated_at
  `);
  return rowCount;
}

// A page shows the one document named after its practice. Any other, such as one
// that an early version saved for a single month, is kept as it was.
const notOnAnyPage = retired('caip-analyses');
const isOnAPage = ({ id, data }) => (
  id === `${data.odsCode}_${ANALYSIS_SCOPE}` && ENTITY_CODE_PATTERN.test(data.odsCode)
  && hasText(data.analysis) && data.generatedAt instanceof Date
);

async function saveAnalyses(db, documents) {
  await notOnAnyPage.save(db, documents.filter((document) => !isOnAPage(document)));
  await upsert(db, 'app.analyses', ANALYSES, documents.filter(isOnAPage).map(({ data }) => toAnalysis(data)));
  return clearArchived(db);
}

async function saveArchive(db, documents) {
  const rows = documents
    .map(({ data }) => ({ ...toAnalysis(data), archived_at: firstDate(data.archivedAt, data.generatedAt) }))
    .filter((row) => ENTITY_CODE_PATTERN.test(row.ods_code) && row.month && hasText(row.analysis) && row.archived_at);
  await upsert(db, 'app.archived_analyses', ARCHIVE, rows);
  await clearArchived(db);
  return documents.length - rows.length;
}

// Monthly runs -----------------------------------------------------------------------

const RUN_COLUMNS = {
  id: 'text',
  month: 'date',
  status: 'text',
  forced: 'boolean',
  started_at: 'timestamptz',
  started_by: 'text',
  ended_at: 'timestamptz',
  ended_by: 'text',
  popular_requested: 'integer',
  archived_analyses: 'integer',
  model: 'text',
  reasoning_effort: 'text',
  max_output_tokens: 'integer',
  completion_window: 'text',
  summary_emailed_at: 'timestamptz',
  last_error: 'text',
};
const isLive = (run) => run.status === 'running' || run.status === 'completed';

function toRun({ id, data }) {
  const settings = getCaipAiConfig(process.env).scheduled;
  // One with a state that means nothing must not start again.
  const status = ['running', 'cancelled', 'superseded'].includes(data.status) ? data.status : 'completed';
  const ends = [data.completedAt, data.cancelledAt].filter((value) => value instanceof Date);
  return {
    id,
    month: monthDate(data.month),
    status,
    forced: data.force === true,
    started_at: firstDate(data.createdAt, data.updatedAt),
    started_by: data.triggeredBy ?? null,
    ended_at: status === 'running' ? null : ends.sort((a, b) => b - a)[0] ?? firstDate(data.updatedAt, data.createdAt),
    ended_by: data.cancelledBy ?? null,
    popular_requested: count(data.popularRequested ?? data.popularPracticeCount),
    // The first version deleted earlier analyses instead of archiving them.
    archived_analyses: count(data.archivedAnalyses ?? data.deletedAnalyses),
    model: data.model || settings.model,
    reasoning_effort: data.reasoningEffort || settings.reasoningEffort,
    max_output_tokens: count(data.maxOutputTokens) || settings.maxOutputTokens,
    completion_window: data.completionWindow || settings.completionWindow,
    summary_emailed_at: firstDate(data.summaryEmailedAt),
    last_error: data.lastError ?? null,
  };
}

async function saveRuns(db, documents) {
  const runs = documents.map(toRun).filter((run) => run.month && run.started_at);
  // A month can only have one run that is going or finished, so those that were
  // stopped make way first, and then the newest has the place.
  runs.sort((a, b) => isLive(a) - isLive(b) || b.started_at - a.started_at);
  for (const run of runs) {
    // Finished runs change if they are replaced, or if a practice joins them, which
    // sets them going again: the time of the last job shows when that happened here.
    await db.query(`
      INSERT INTO app.analysis_runs AS held (${Object.keys(RUN_COLUMNS).join(', ')})
      SELECT id, month, CASE WHEN status IN ('running', 'completed') AND EXISTS (
          SELECT 1 FROM app.analysis_runs AS other
          WHERE other.month = input.month AND other.id <> input.id AND other.status IN ('running', 'completed')
        ) THEN 'superseded' ELSE status END,
        forced, started_at, (SELECT person.id FROM app.users AS person WHERE person.email = lower(input.started_by)),
        ended_at, (SELECT person.id FROM app.users AS person WHERE person.email = lower(input.ended_by)),
        popular_requested, archived_analyses, model, reasoning_effort, max_output_tokens, completion_window,
        summary_emailed_at, last_error
      FROM jsonb_to_record($1::jsonb) AS input (${typed(RUN_COLUMNS)})
      ON CONFLICT (id) DO UPDATE SET status = excluded.status, ended_at = excluded.ended_at, ended_by = excluded.ended_by,
        summary_emailed_at = excluded.summary_emailed_at, last_error = excluded.last_error
      WHERE excluded.ended_at > coalesce(
        held.ended_at, (SELECT max(updated_at) FROM app.analysis_jobs WHERE run_id = held.id), held.started_at
      )
    `, [JSON.stringify(run)]);
  }
  return documents.length - runs.length;
}

const JOB_STATUSES = ['queued', 'submitting', 'submitted', 'notifying', 'completed', 'failed', 'skipped', 'cancelled'];
const JOBS = {
  columns: {
    run_id: 'text',
    ods_code: 'text',
    practice_name: 'text',
    pcn_name: 'text',
    icb_name: 'text',
    reason: 'text',
    status: 'text',
    updated_at: 'timestamptz',
    reused: 'boolean',
    submit_attempts: 'smallint',
    failed_generations: 'smallint',
    response_id: 'text',
    submitted_at: 'timestamptz',
    completed_at: 'timestamptz',
    window_error: 'text',
    evidence: 'jsonb',
    usage: 'jsonb',
    error: 'text',
  },
  key: 'run_id, ods_code',
  isOlder: 'held.updated_at < excluded.updated_at',
};

const toJob = (run, { id, data }) => ({
  run_id: run.id,
  ods_code: id,
  practice_name: data.practiceName || id,
  pcn_name: data.pcnName || null,
  icb_name: data.icbName || null,
  reason: data.reason === 'popular' ? 'popular' : 'scheduled',
  status: JOB_STATUSES.includes(data.status) ? data.status : 'failed',
  updated_at: firstDate(data.updatedAt, data.completedAt, data.createdAt, run.started_at),
  reused: data.reused === true,
  submit_attempts: count(data.attempts),
  failed_generations: count(data.generationAttempts),
  response_id: data.responseId ?? null,
  submitted_at: firstDate(data.submittedAt),
  completed_at: firstDate(data.completedAt),
  window_error: data.windowError || (data.windowFallback ? 'no reason was recorded.' : null),
  // Only needed until the analysis is saved with them.
  evidence: ['submitting', 'submitted'].includes(data.status) ? data.evidence ?? null : null,
  usage: data.usage ?? null,
  error: data.error ?? null,
});

/** Who a job has emailed, and who it failed to, as records of the emails themselves. */
function emailsOf({ data }) {
  const sent = [...new Set(data.notifiedSubscriptionIds)];
  const details = { attempts: count(data.notifyAttempts) || 1, updated_at: firstDate(data.notifiedAt, data.updatedAt, data.completedAt) };
  return [
    ...sent.map((subscription) => ({ ...details, subscription, status: 'sent' })),
    ...(data.emailFailures ?? [])
      .filter(({ subscriptionId }) => !sent.includes(subscriptionId))
      .map(({ subscriptionId, error }) => ({ ...details, subscription: subscriptionId, status: 'failed', error })),
  ];
}

/**
 * Firestore named a subscription after its address and practice, so that name can
 * be worked out again here.
 *
 * Everyone emailed by a run has had its month, which is what stops another run from
 * emailing them again. If two runs emailed the same person the same month, the
 * second is recorded under the run's own name, as if it had been told to send again.
 */
const saveEmails = (db, run, emails) => db.query(`
  INSERT INTO app.analysis_emails AS held (subscription_id, edition, run_id, status, attempts, updated_at, error)
  SELECT person.id, CASE WHEN $3 OR (input.status = 'sent' AND EXISTS (
      SELECT 1 FROM app.analysis_emails AS other
      WHERE other.subscription_id = person.id AND other.edition = $4 AND other.status = 'sent' AND other.run_id IS DISTINCT FROM $2
    )) THEN $2 ELSE $4 END,
    $2, input.status, input.attempts, coalesce(input.updated_at, $5), input.error
  FROM jsonb_to_recordset($1::jsonb) AS input (
    subscription text, status text, attempts smallint, updated_at timestamptz, error text
  )
  JOIN app.analysis_subscriptions AS person
    ON left(encode(sha256(convert_to(person.email || '|' || person.ods_code, 'UTF8')), 'hex'), 40) = input.subscription
  ${SENT_WINS}
`, [JSON.stringify(emails), run.id, run.forced, run.month.slice(0, 7), run.started_at]);

async function saveJobs(db, documents) {
  const { rows: runs } = await db.query('SELECT id, month, forced, started_at FROM app.analysis_runs ORDER BY started_at');
  let saved = 0;
  for (const run of runs) {
    const jobs = documents.filter(({ path }) => path.startsWith(`caipScheduleRuns/${run.id}/`));
    if (jobs.length === 0) continue;
    await upsert(db, 'app.analysis_jobs', JOBS, jobs.map((job) => toJob(run, job)));
    await saveEmails(db, run, jobs.flatMap(emailsOf));
    saved += jobs.length;
  }
  return documents.length - saved;
}

export const ANALYSIS_COLLECTIONS = [
  { collection: 'caipScheduleSubscriptions', held: 'app.analysis_subscriptions', save: saveSubscriptions },
  {
    collection: 'caip-analyses',
    held: `(SELECT ods_code FROM app.analyses UNION ALL SELECT id FROM ${notOnAnyPage.held}) AS kept`,
    save: saveAnalyses,
  },
  { collection: 'caip-analysis-history', held: 'app.archived_analyses', save: saveArchive },
  { collection: 'caipScheduleRuns', held: 'app.analysis_runs', save: saveRuns },
  { group: 'jobs', held: 'app.analysis_jobs', save: saveJobs },
  // Totals for each practice, and the name of the newest run. Both are now worked out from the above.
  retired('caipSchedules'),
  retired('caipScheduleState'),
];
