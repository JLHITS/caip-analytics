// Looks out for the next month of national data, and brings it in once every
// dataset is out. Runs every few minutes from api/data-release-tick.js.
//
// Between releases there is nothing to do, and looking would keep the database
// awake. So each look ends by noting when the next is worth having, in a cache
// outside the database.

import { emailAdministrators } from '../adminEmails.js';
import { markNotified, raiseAlert } from '../alerts.js';
import { monthToDate } from '../national/records.js';
import { readSettings } from '../settings.js';
import { clearCache, readCache, writeCache } from '../sharedCache.js';
import { refreshCalendar } from './calendar.js';
import { RELEASE_DATASETS, addMonths, publicationPage } from './datasets.js';
import { failedEmail, filesNeededEmail, publishedEmail, readyToFetchEmail, reviewEmail } from './emails.js';
import { NhsSiteError, REFUSED, readPublicationPage } from './nhsSite.js';
import { advanceRun, failedChecks, isOpen, listRuns, openRun, publishedMonth, readRun } from './runs.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const QUIET_KEY = 'releases:quiet-until';
// NHS England's pages are often a little later than the announced time.
const PATIENCE = 3 * HOUR;
export const SCHEDULE = 'scheduled check';

/** The month that goes on the dashboards next. */
export async function nextMonth(db) {
  const latest = await publishedMonth(db);
  return latest && addMonths(latest, 1);
}

/** What is known about each dataset's publication for a month. */
export async function readPublications(db, month, now = Date.now()) {
  const { rows } = await db.query(
    `SELECT dataset, title, release_at, date_confirmed, is_published, gov_uk_url, page_url, file_url, file_name,
            file_problem, file_checked_at, checked_at
     FROM national.publications WHERE month = $1`,
    [monthToDate(month)],
  );
  return RELEASE_DATASETS.map(({ id }) => {
    const row = rows.find(({ dataset }) => dataset === id);
    const releaseAt = row?.release_at ? new Date(row.release_at).getTime() : null;
    return {
      dataset: id,
      title: row?.title || null,
      releaseAt,
      isConfirmed: Boolean(row?.date_confirmed),
      isOut: Boolean(row?.is_published || row?.file_url || (releaseAt && releaseAt <= now)),
      govUkUrl: row?.gov_uk_url || null,
      pageUrl: row?.page_url || publicationPage(id, month),
      fileUrl: row?.file_url || null,
      fileName: row?.file_name || null,
      fileProblem: row?.file_problem || null,
      fileRefused: row?.file_problem === REFUSED,
      fileCheckedAt: row?.file_checked_at ? new Date(row.file_checked_at).getTime() : null,
      checkedAt: row?.checked_at || null,
    };
  });
}

/** Save where a dataset's file is. */
export const saveFileLink = (db, { dataset, month, url, fileName }) => db.query(
  `INSERT INTO national.publications AS held (dataset, month, title, page_url, file_url, file_name, file_checked_at)
   VALUES ($1, $2, $3, $4, $5, $6, now())
   ON CONFLICT (dataset, month) DO UPDATE SET
     file_url = excluded.file_url, file_name = excluded.file_name, file_problem = NULL, file_checked_at = now()`,
  [dataset, monthToDate(month), RELEASE_DATASETS.find(({ id }) => id === dataset).publication, publicationPage(dataset, month), url, fileName],
);

/** When to look at a dataset's page again: often at first, then less and less. */
function lookAgainAt({ fileCheckedAt, fileRefused, releaseAt }) {
  if (!fileCheckedAt) return 0;
  if (fileRefused) return fileCheckedAt + DAY;
  return fileCheckedAt + (fileCheckedAt - releaseAt < PATIENCE ? 9 * MINUTE : 3 * HOUR);
}

/** Find the file of every dataset that is out and has none yet. */
export async function lookForFiles(db, month, { now = Date.now(), fetchImpl = fetch, force = false } = {}) {
  const wanted = (await readPublications(db, month, now))
    .filter((item) => item.isOut && !item.fileUrl && (force || lookAgainAt(item) <= now));
  await Promise.all(wanted.map(async ({ dataset, pageUrl }) => {
    try {
      const { url, fileName } = await readPublicationPage(dataset, month, pageUrl, { fetchImpl });
      await saveFileLink(db, { dataset, month, url, fileName });
    } catch (error) {
      if (!(error instanceof NhsSiteError)) throw error;
      await db.query(
        'UPDATE national.publications SET file_problem = $3, file_checked_at = $4 WHERE dataset = $1 AND month = $2',
        [dataset, monthToDate(month), error.message, new Date(now).toISOString()],
      );
    }
  }));
}

/** Bring the calendar and the files up to date for a month. GOV.UK being down is not a reason to stop. */
export async function lookForData(db, month, options = {}) {
  await refreshCalendar(db, { fromMonth: month, ...options })
    .catch((error) => console.error('The release calendar could not be refreshed:', error));
  await lookForFiles(db, month, options);
}

/** The next check does its work, however recent the last one was. */
export const wakeScheduledCheck = () => clearCache(QUIET_KEY);

async function tellOnce(db, { key, level = 'warning', message }, email) {
  if (!await raiseAlert(db, { key, level, message })) return;
  await emailAdministrators(db, email);
  await markNotified(db, [key]);
}

/** Tell administrators how a run stands. Returns when to come back to it, if it is too soon to say. */
async function report(db, run) {
  const about = `data-release:${run.month}`;
  if (run.status === 'published') {
    await emailAdministrators(db, publishedEmail(run));
    return null;
  }
  const hasFailed = run.files.some(({ status }) => status === 'failed');
  if (run.status !== 'ready' && !hasFailed) return null;
  // Whoever started it by hand is probably still looking at it.
  const leaveUntil = run.updatedAt.getTime() + HOUR;
  if (run.trigger === 'manual' && Date.now() < leaveUntil) return leaveUntil;
  const email = hasFailed ? failedEmail(run) : reviewEmail(run, failedChecks(run));
  await tellOnce(db, { key: `${about}:${hasFailed ? 'failed' : 'review'}`, message: `${email.subject}.` }, email);
  return null;
}

/** Work on a run until it is done, stuck or out of time. Returns when to come back to it, if at all. */
async function moveAlong(db, id, { deadline, fetchImpl, done }) {
  let did;
  do {
    const step = await advanceRun(db, id, { by: SCHEDULE, fetchImpl });
    did = step.did;
    if (did) done.push([did, step.dataset].filter(Boolean).join(' '));
  } while (did && did !== 'postponed' && did !== 'published' && Date.now() < deadline);
  const run = await readRun(db, id);
  const comeBackAt = await report(db, run);
  const isUnfinished = did || run.files.some(({ status }) => status === 'working');
  return isUnfinished ? 0 : comeBackAt;
}

/** Start on a month whose files have all been found, unless an administrator has other ideas. */
async function begin(db, month, runs) {
  if (runs.some((run) => run.month === month && (isOpen(run) || run.status === 'cancelled'))) return;
  if ((await readSettings(db)).fetchAutomatically) {
    await openRun(db, { month, trigger: 'automatic', startedBy: SCHEDULE });
    return;
  }
  const email = readyToFetchEmail(month);
  await tellOnce(db, { key: `data-release:${month}:ready`, message: `${email.subject}.` }, email);
}

/** Ask for the files CAIP cannot pick up by itself, once every dataset is out. */
async function askForFiles(db, month, missing, now) {
  if (!missing.every((item) => item.fileRefused || now - item.releaseAt > PATIENCE)) return;
  const email = filesNeededEmail(month, missing);
  await tellOnce(db, { key: `data-release:${month}:files`, message: `${email.subject}.` }, email);
}

/**
 * Do whatever is due. No file is started after `budgetMs`, half the time the
 * function is allowed, so that the last one can finish. Returns what was done,
 * or `{ idle: true }` if it was too soon to look again, in which case the
 * database was not touched.
 */
export async function runScheduledCheck(db, { now = Date.now(), budgetMs = 150_000, fetchImpl = fetch } = {}) {
  const deadline = Date.now() + budgetMs;
  const quietUntil = await readCache(QUIET_KEY);
  if (quietUntil && now < quietUntil) return { idle: true };
  const month = await nextMonth(db);
  if (!month) return { idle: true };

  await lookForData(db, month, { now, fetchImpl });
  const [publications, runs] = await Promise.all([readPublications(db, month, now), listRuns(db)]);
  const held = new Set(runs.filter((run) => run.month === month && isOpen(run))
    .flatMap(({ files }) => files.filter(({ status }) => status === 'imported').map(({ dataset }) => dataset)));
  const missing = publications.filter(({ dataset, fileUrl }) => !fileUrl && !held.has(dataset));
  if (missing.length === 0) await begin(db, month, runs);
  else if (publications.every(({ isOut }) => isOut)) await askForFiles(db, month, missing, now);

  const done = [];
  const comeBack = [];
  for (const { id } of (await listRuns(db)).filter(isOpen)) comeBack.push(await moveAlong(db, id, { deadline, fetchImpl, done }));

  const looks = publications.filter(({ fileUrl }) => !fileUrl)
    .map((item) => (item.isOut ? lookAgainAt(item) : (item.releaseAt ?? now + DAY) + MINUTE));
  const next = Math.min(now + DAY, ...looks, ...comeBack.filter((time) => time !== null));
  if (next > now) await writeCache(QUIET_KEY, next);
  return { month, missing: missing.map(({ dataset }) => dataset), done, next: new Date(Math.max(now, next)).toISOString() };
}
