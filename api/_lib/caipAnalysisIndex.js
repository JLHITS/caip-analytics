// What the public pages ask about analyses, answered from the shared cache.
//
// Opening any practice asks whether it has an analysis, and usually it does not.
// So the cache holds an index of every practice that has something to show, and
// the database is only asked for the words of an analysis, once.

import { previousMonthLabel } from '../../src/utils/caipAnalysisHistory.js';
import { archivedAnalysis, monthDate, monthLabel, savedAnalysis } from './caipAnalyses.js';
import { getDb } from './db/client.js';
import { clearCache, keep, remember } from './sharedCache.js';

const INDEX_KEY = 'analyses:index';
const HOUR = 60 * 60;
const MONTH = 30 * 24 * HOUR;

async function readIndex(db) {
  const { rows: [index] } = await db.query(`
    SELECT
      (SELECT coalesce(jsonb_object_agg(ods_code, extract(epoch FROM generated_at)), '{}') FROM app.analyses) AS saved,
      (SELECT coalesce(jsonb_object_agg(month, jsonb_build_object('changed', changed, 'codes', codes)), '{}') FROM (
        SELECT month, extract(epoch FROM max(archived_at)) AS changed, jsonb_agg(ods_code) AS codes
        FROM app.archived_analyses GROUP BY month
      ) AS months) AS archived,
      (SELECT coalesce(jsonb_agg(DISTINCT ods_code), '[]') FROM app.analysis_subscriptions WHERE status = 'active') AS scheduled,
      (SELECT jsonb_build_object('month', month, 'jobs', (
        SELECT coalesce(jsonb_object_agg(ods_code, status), '{}') FROM app.analysis_jobs WHERE run_id = newest.id
      )) FROM (
        SELECT id, month, status FROM app.analysis_runs ORDER BY started_at DESC LIMIT 1
      ) AS newest WHERE status IN ('running', 'completed')) AS run
  `);
  return index;
}

const currentIndex = () => remember(INDEX_KEY, HOUR, () => readIndex(getDb()));

/**
 * Call after changing an analysis, a subscription or a run, so visitors see it at
 * once. The change is made by then, so a problem here is no reason to report failure.
 */
export async function refreshAnalysisIndex(db) {
  try {
    await keep(INDEX_KEY, await readIndex(db));
  } catch (error) {
    console.error('The index of analyses was not refreshed:', error);
    await clearCache(INDEX_KEY);
  }
}

/** The parts of an analysis a page shows. */
export const publicAnalysis = (analysis) => (analysis ? {
  odsCode: analysis.odsCode,
  practiceName: analysis.practiceName,
  month: analysis.month,
  analysis: analysis.analysis,
  generatedAt: analysis.generatedAt,
  promptVersion: analysis.promptVersion,
} : null);

/**
 * The analysis a practice's page shows, and the one before it if that was kept.
 * `month` is the month on screen, which decides what "before" means when nothing
 * is saved.
 */
export async function analysesFor(odsCode, month) {
  const index = await currentIndex();

  // The keys name the exact copy, so a cached analysis can never be out of date.
  const savedAt = index.saved[odsCode];
  const saved = savedAt
    ? await remember(`analyses:saved:${odsCode}:${savedAt}`, MONTH, async () => (
      publicAnalysis(await savedAnalysis(getDb(), odsCode))
    ))
    : null;

  const previousMonth = previousMonthLabel(saved?.month || month);
  const archive = index.archived[monthDate(previousMonth)];
  const previous = archive?.codes.includes(odsCode)
    ? await remember(`analyses:archived:${odsCode}:${previousMonth}:${archive.changed}`, MONTH, async () => {
      const analysis = await archivedAnalysis(getDb(), odsCode, previousMonth);
      return analysis ? { ...publicAnalysis(analysis), evidence: analysis.evidence } : null;
    })
    : null;

  return { saved, previous };
}

const PUBLIC_JOB_STATUS = {
  queued: 'preparing',
  submitting: 'preparing',
  submitted: 'preparing',
  notifying: 'sending',
  completed: 'ready',
  failed: 'unavailable',
  skipped: 'unavailable',
  cancelled: 'unavailable',
};

/** Whether anyone receives this practice's analysis every month, and how this month's is coming on. */
export async function scheduleStatus(odsCode) {
  const { scheduled, run } = await currentIndex();
  return {
    odsCode,
    scheduled: scheduled.includes(odsCode),
    currentRun: run && {
      month: monthLabel(run.month),
      status: PUBLIC_JOB_STATUS[run.jobs[odsCode]] || 'not-included',
    },
  };
}
