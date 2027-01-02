// Brings a month of national data in. A month has one open run at a time, with a
// row for each file it needs. Its status is
//
//   fetching    files are being imported, or some have not arrived yet
//   ready       every file is in, and it can go on the dashboards
//   published   it is on the dashboards
//   cancelled   an administrator gave up on it
//
// Work is done one file at a time, so a run carries on wherever it left off,
// whoever moves it along: the portal while it is open, or the scheduled check.

import { isoMonthToLabel } from '../../../src/data/appointmentTrendSchema.js';
import { resolveAlert } from '../alerts.js';
import { recordAction } from '../auditLog.js';
import { dateToMonth, monthToDate } from '../national/records.js';
import { refreshCurrentRelease } from '../national/published.js';
import { publishRelease } from '../national/store.js';
import { readSettings } from '../settings.js';
import { refreshSite } from '../site.js';
import { refreshSurgeryScreen } from '../surgeryScreen/published.js';
import { checkMonth } from './checks.js';
import { RELEASE_DATASET_IDS, addMonths, datasetForFileName, datasetName } from './datasets.js';
import { FileProblem, readDataFile, saveDataFile } from './importFile.js';
import { NhsSiteError, downloadFile } from './nhsSite.js';

const ATTEMPTS = 3;
// A file still being worked on after this long belongs to a request that died.
const IS_ABANDONED = "status = 'working' AND updated_at < now() - interval '6 minutes'";

/** Something the administrator needs to know or change. Shown as it is. */
export class RunError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'RunError';
    this.status = status;
  }
}

const runFrom = (row) => ({
  id: row.id,
  month: dateToMonth(row.month),
  trigger: row.trigger,
  status: row.status,
  startedBy: row.started_by,
  startedAt: row.started_at,
  updatedAt: row.updated_at,
  finishedAt: row.finished_at,
  problem: row.problem,
  files: (row.files || []).sort((a, b) => RELEASE_DATASET_IDS.indexOf(a.dataset) - RELEASE_DATASET_IDS.indexOf(b.dataset)),
});

const SELECT_RUNS = `
  SELECT runs.*, (
    SELECT json_agg(json_build_object(
      'dataset', files.dataset, 'status', files.status, 'fileName', files.file_name, 'url', files.source_url,
      'bytes', files.bytes, 'practices', files.practices, 'checks', files.checks, 'problem', files.problem,
      'attempts', files.attempts, 'updatedAt', files.updated_at
    )) FROM national.import_files files WHERE files.run_id = runs.id
  ) AS files
  FROM national.import_runs runs`;

export async function readRun(db, id) {
  const { rows: [row] } = await db.query(`${SELECT_RUNS} WHERE runs.id = $1`, [id]);
  return row ? runFrom(row) : null;
}

/** Open runs first, then the latest finished ones. */
export async function listRuns(db, { limit = 10 } = {}) {
  const { rows } = await db.query(
    `${SELECT_RUNS} ORDER BY runs.status IN ('fetching', 'ready') DESC, runs.started_at DESC LIMIT $1`, [limit],
  );
  return rows.map(runFrom);
}

export const isOpen = (run) => run.status === 'fetching' || run.status === 'ready';
export const failedChecks = (run) => run.files.flatMap(({ dataset, checks }) => (
  checks.filter((check) => !check.ok).map((check) => ({ dataset, ...check }))
));

/** The latest month on the dashboards, or null before anything is published. */
export async function publishedMonth(db) {
  const { rows: [release] } = await db.query('SELECT latest_month FROM national.releases WHERE is_current');
  return release ? dateToMonth(release.latest_month) : null;
}

/** The open run for a month, started if there is none, with a row for each of `datasets`. */
export async function openRun(db, { month, trigger, startedBy, datasets = RELEASE_DATASET_IDS }) {
  await db.query(
    `INSERT INTO national.import_runs (month, trigger, status, started_by) VALUES ($1, $2, 'fetching', $3)
     ON CONFLICT (month) WHERE status IN ('fetching', 'ready') DO NOTHING`,
    [monthToDate(month), trigger, startedBy],
  );
  const { rows: [{ id }] } = await db.query(
    "SELECT id FROM national.import_runs WHERE month = $1 AND status IN ('fetching', 'ready')", [monthToDate(month)],
  );
  await db.query(
    `INSERT INTO national.import_files (run_id, dataset) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
    [id, datasets],
  );
  return id;
}

const finishFile = (db, runId, dataset, { source, practices, checks }) => db.query(
  `UPDATE national.import_files SET status = 'imported', file_name = $3, source_url = $4, bytes = $5, sha256 = $6,
     practices = $7, checks = $8, problem = NULL, updated_at = now()
   WHERE run_id = $1 AND dataset = $2`,
  [runId, dataset, source.fileName, source.url, source.bytes, source.sha256, practices, JSON.stringify(checks)],
);

// The checks compare a month with the one before, so they come after saving it.
async function importInto(db, runId, file, { importedBy }) {
  const practices = await saveDataFile(db, file, { importedBy });
  const checks = await checkMonth(db, file.dataset, file.month);
  await finishFile(db, runId, file.dataset, { source: file.source, practices, checks });
  if (file.dataset === 'population') await askForTelephonyAgain(db, runId, file.month);
  await db.query(
    "UPDATE national.import_runs SET status = 'fetching', problem = NULL, updated_at = now() WHERE id = $1 AND status = 'ready'",
    [runId],
  );
}

// Telephony keeps the list sizes it was imported with, so new ones put it out of date.
const askForTelephonyAgain = (db, runId, month) => db.query(
  `INSERT INTO national.import_files AS held (run_id, dataset, problem)
   SELECT $1, dataset, $3 FROM national.dataset_months WHERE dataset = 'telephony' AND month = $2
   ON CONFLICT (run_id, dataset) DO UPDATE
     SET status = 'waiting', attempts = 0, problem = excluded.problem, updated_at = now() WHERE held.status = 'imported'`,
  [runId, monthToDate(month), 'The patient list sizes have changed, so this file is needed again.'],
);

const heldFile = async (db, { dataset, month }) => (await db.query(
  'SELECT source_sha256 FROM national.dataset_months WHERE dataset = $1 AND month = $2', [dataset, monthToDate(month)],
)).rows[0] || null;

// An unchanged calls workbook produces new rates after a list-size correction.
// Accept it only while this month's run is asking for it again.
const needsTelephonyAgain = async (db, month) => (await db.query(`
  SELECT 1 FROM national.import_runs runs
  JOIN national.import_files lists ON lists.run_id = runs.id AND lists.dataset = 'population'
  JOIN national.import_files calls ON calls.run_id = runs.id AND calls.dataset = 'telephony'
  WHERE runs.month = $1 AND runs.status = 'fetching'
    AND lists.status = 'imported' AND calls.status IN ('waiting', 'failed')
`, [monthToDate(month)])).rows.length > 0;

/**
 * Import a file an administrator supplied. It may be for the next month, or a
 * corrected one for a month already on the dashboards, which has to be confirmed
 * with `replace`. Returns `{ runId, dataset, month }`.
 */
export async function addDataFile(db, { dataset: chosen, fileName, content, addedBy, replace = false }) {
  const dataset = chosen || datasetForFileName(fileName);
  if (!dataset) {
    throw new RunError(`CAIP does not recognise ${fileName}. Use the name NHS England gave it, or choose which dataset it is.`, 422);
  }
  let file;
  try {
    file = readDataFile({ dataset, fileName, content });
  } catch (error) {
    if (error instanceof FileProblem) throw new RunError(error.message);
    throw error;
  }
  const label = isoMonthToLabel(file.month);
  const latest = await publishedMonth(db);
  const next = latest && addMonths(latest, 1);
  if (next && file.month > next) {
    throw new RunError(`${fileName} is for ${label}. ${isoMonthToLabel(next)} has to come first.`);
  }
  const held = file.month === next ? null : await heldFile(db, file);
  if (held?.source_sha256 === file.source.sha256) {
    if (dataset !== 'telephony' || !await needsTelephonyAgain(db, file.month)) {
      throw new RunError(`CAIP already has this ${label} file.`);
    }
  } else if (held && !replace) {
    throw new RunError(`CAIP already has ${datasetName(file.dataset).toLowerCase()} for ${label}, from a different file.`, 409);
  }
  const runId = await openRun(db, {
    month: file.month, trigger: 'manual', startedBy: addedBy, datasets: file.month === next ? RELEASE_DATASET_IDS : [file.dataset],
  });
  try {
    await importInto(db, runId, file, { importedBy: addedBy });
  } catch (error) {
    await db.query(
      `UPDATE national.import_files SET status = 'failed', file_name = $3, problem = $4, updated_at = now()
       WHERE run_id = $1 AND dataset = $2`,
      [runId, file.dataset, fileName, error.message],
    );
    throw new RunError(`${fileName} could not be imported. ${error.message}`);
  }
  return { runId, dataset: file.dataset, month: file.month };
}

// Nothing is fetched until every file still needed can be. Patient list sizes go
// first, because telephony needs them.
async function claimFile(db, runId) {
  await db.query(
    `UPDATE national.import_files SET status = 'failed', problem = $3, updated_at = now()
     WHERE run_id = $1 AND attempts >= $2 AND ${IS_ABANDONED}`,
    [runId, ATTEMPTS, 'The import stopped part-way each time it was tried.'],
  );
  const { rows: [file] } = await db.query(
    `UPDATE national.import_files files SET
       status = 'working', attempts = files.attempts + 1, problem = NULL, updated_at = now(),
       source_url = publications.file_url, file_name = publications.file_name
     FROM national.publications publications, national.import_runs runs
     WHERE files.run_id = $1 AND runs.id = files.run_id
       AND publications.dataset = files.dataset AND publications.month = runs.month
       AND files.dataset = (
         SELECT waiting.dataset
         FROM national.import_files waiting
         JOIN national.publications known ON known.dataset = waiting.dataset AND known.file_url IS NOT NULL
         JOIN national.import_runs run ON run.id = waiting.run_id AND run.month = known.month AND run.status = 'fetching'
         WHERE waiting.run_id = $1
           AND waiting.dataset IN (
             SELECT dataset FROM national.import_files
             WHERE run_id = $1 AND (status = 'waiting' OR (${IS_ABANDONED}))
           )
           AND (waiting.dataset <> 'telephony' OR NOT EXISTS (
             SELECT 1 FROM national.import_files lists
             WHERE lists.run_id = $1 AND lists.dataset = 'population' AND lists.status <> 'imported'
           ))
           AND NOT EXISTS (
             SELECT 1 FROM national.import_files needed
             LEFT JOIN national.publications found ON found.dataset = needed.dataset AND found.month = run.month
             WHERE needed.run_id = $1 AND needed.status <> 'imported' AND found.file_url IS NULL
           )
         ORDER BY array_position($2::text[], waiting.dataset) LIMIT 1
         FOR UPDATE OF waiting SKIP LOCKED
       )
     RETURNING files.dataset, files.source_url, files.file_name, files.attempts, runs.month`,
    [runId, RELEASE_DATASET_IDS],
  );
  return file ? { ...file, month: dateToMonth(file.month) } : null;
}

async function importClaimed(db, runId, claimed, { importedBy, fetchImpl }) {
  const { dataset, month, source_url: url } = claimed;
  try {
    const { content, fileName } = await downloadFile(url, { fetchImpl });
    const file = readDataFile({ dataset, fileName, content, url });
    if (file.month !== month) {
      throw new FileProblem(`The file is for ${isoMonthToLabel(file.month)}, not ${isoMonthToLabel(month)}.`);
    }
    await importInto(db, runId, file, { importedBy });
    return { did: 'imported', dataset };
  } catch (error) {
    const final = error instanceof FileProblem || error.refused || claimed.attempts >= ATTEMPTS;
    if (!(error instanceof FileProblem) && !(error instanceof NhsSiteError)) console.error(`Importing ${dataset} failed:`, error);
    await db.query(
      'UPDATE national.import_files SET status = $3, problem = $4, updated_at = now() WHERE run_id = $1 AND dataset = $2',
      [runId, dataset, final ? 'failed' : 'waiting', error.message],
    );
    return { did: final ? 'failed' : 'postponed', dataset, problem: error.message };
  }
}

/** Put a finished run on the dashboards. `admin` is null when CAIP does it by itself. */
export async function publishRun(db, runId, { admin = null, publishedBy = admin?.email }) {
  const { rows: [claimed] } = await db.query(
    `UPDATE national.import_runs SET status = 'published', problem = NULL, finished_at = now(), updated_at = now()
     WHERE id = $1 AND status = 'ready' RETURNING month`,
    [runId],
  );
  if (!claimed) throw new RunError('This month is not ready to publish. Look at its files again.', 409);
  const month = dateToMonth(claimed.month);
  const latest = await publishedMonth(db);
  try {
    const release = await publishRelease(db, {
      throughMonth: latest && latest > month ? latest : month,
      publishedBy,
      note: latest && month <= latest ? `${isoMonthToLabel(month)} brought up to date` : '',
    });
    await showCurrentRelease();
    await resolveAlert(db, `data-release:${month}:%`);
    await recordAction(db, admin, 'Published national data', isoMonthToLabel(month));
    return release;
  } catch (error) {
    await db.query(
      `UPDATE national.import_runs SET status = 'ready', finished_at = NULL, problem = $2, updated_at = now()
       WHERE id = $1`,
      [runId, error.message],
    );
    throw error;
  }
}

/** Everything that shows national data picks up a newly chosen release. */
export async function showCurrentRelease() {
  await refreshCurrentRelease();
  // These are made from the release, so they follow it.
  await Promise.all([refreshSurgeryScreen(), refreshSite()]);
}

async function canPublishItself(db, run) {
  const [{ publishAutomatically }, latest] = await Promise.all([readSettings(db), publishedMonth(db)]);
  return publishAutomatically && run.month > latest && failedChecks(run).length === 0;
}

/**
 * Do the next piece of work on a run: import one file, or finish up. `did` says
 * what happened, and is null when there is nothing to do but wait.
 */
export async function advanceRun(db, runId, { by, fetchImpl = fetch }) {
  const claimed = await claimFile(db, runId);
  if (claimed) return importClaimed(db, runId, claimed, { importedBy: by, fetchImpl });

  const run = await readRun(db, runId);
  if (!run || !isOpen(run) || !run.files.every(({ status }) => status === 'imported')) return { did: null };
  if (run.status === 'fetching') {
    await db.query("UPDATE national.import_runs SET status = 'ready', updated_at = now() WHERE id = $1 AND status = 'fetching'", [runId]);
    return { did: 'finished' };
  }
  if (run.problem || !await canPublishItself(db, run)) return { did: null };
  await publishRun(db, runId, { publishedBy: by });
  return { did: 'published' };
}

/** Let a file that failed be tried again, or wait for a different one. */
export async function retryFile(db, runId, dataset) {
  const { rowCount } = await db.query(
    `UPDATE national.import_files files SET status = 'waiting', attempts = 0, problem = NULL, updated_at = now()
     FROM national.import_runs runs
     WHERE files.run_id = $1 AND files.dataset = $2 AND files.status = 'failed'
       AND runs.id = files.run_id AND runs.status = 'fetching'`,
    [runId, dataset],
  );
  if (rowCount === 0) throw new RunError(`${datasetName(dataset)} is not waiting to be tried again.`, 409);
}

/** Give up on a month that is not on the dashboards yet. */
export async function cancelRun(db, runId) {
  const run = await readRun(db, runId);
  if (!run || !isOpen(run)) throw new RunError('That import has already finished.', 409);
  if (run.month <= await publishedMonth(db)) {
    throw new RunError('This month’s figures have already been replaced. Publish them, or add the right file.', 409);
  }
  await db.query(
    `UPDATE national.import_runs SET status = 'cancelled', finished_at = now(), updated_at = now()
     WHERE id = $1 AND status IN ('fetching', 'ready')`,
    [runId],
  );
  await resolveAlert(db, `data-release:${run.month}:%`);
  return run;
}
