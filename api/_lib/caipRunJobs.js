// The writing in a monthly run: hands each analysis to OpenAI's background queue
// and saves it when it is ready.

import { PROMPT_VERSION } from '../../src/constants/caipAnalysisVersion.js';
import { ANALYSIS_SCOPE, addEvidence, saveAnalysis, savedAnalysis } from './caipAnalyses.js';
import { buildEntityAnalysisRequest, isPcnEntityCode, loadCaipNationalContext } from './caipNationalData.js';
import { jobsWithStatus, moveJob, setRunError } from './caipRunStore.js';
import {
  cancelResponse,
  createBackgroundResponse,
  extractResponseText,
  isPendingStatus,
  retrieveResponse,
  summariseUsage,
} from './openaiBackground.js';
import { recordAnalysis } from './usage.js';

const SUBMIT_ATTEMPTS = 3;
const GENERATION_ATTEMPTS = 2;
// The 8 hour window is a target, not a promise, so allow plenty more.
const GIVE_UP_AFTER_MS = 30 * 60 * 60_000;

const SUBMIT_AT_ONCE = 4;
const COLLECT_AT_ONCE = 6;

const describe = (error) => String(error.message).slice(0, 500);

/**
 * Work through `items`, `lanes` at a time, for as long as `mayContinue` says so.
 * One that goes wrong is logged, and does not cut the others off partway.
 */
async function inLanes(items, lanes, work, mayContinue = () => true) {
  const waiting = [...items];
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (waiting.length && mayContinue()) {
      const item = waiting.shift();
      await work(item).catch((error) => console.error(`A monthly analysis (${item.odsCode}) went wrong:`, error));
    }
  }));
}

export function createJobRunner({ env, fetchImpl, loadContext = loadCaipNationalContext }) {
  const openai = { apiKey: env.OPENAI_KEY, fetchImpl };

  /** Ask OpenAI to stop writing these jobs. Any that it finishes anyway are simply not used. */
  const stopWriting = (jobs) => inLanes(jobs, COLLECT_AT_ONCE, ({ responseId }) => cancelResponse({ ...openai, id: responseId }));

  /**
   * An analysis the practice has already generated from this month's data is sent
   * as it is, not paid for twice. When a run is forced, only one written since it
   * started will do.
   */
  const isReusable = (analysis, run) => (
    analysis?.month === run.month && analysis.promptVersion === PROMPT_VERSION
    && (!run.forced || analysis.generatedAt >= run.startedAt)
  );

  async function submit(db, run, job, context, progress) {
    const request = buildEntityAnalysisRequest(context, job.odsCode);
    if (!request) {
      const skipped = await moveJob(db, job, {
        status: 'skipped',
        completed_at: new Date(),
        error: isPcnEntityCode(job.odsCode)
          ? `${job.odsCode} has no member practices in the ${run.month} appointment data.`
          : `${job.odsCode} is not in the ${run.month} appointment data (it may have closed or merged).`,
      });
      if (skipped) progress.skipped += 1;
      return;
    }
    const details = { practice_name: request.practiceName, pcn_name: request.pcnName, icb_name: request.icbName };

    if (isReusable(await savedAnalysis(db, job.odsCode), run)) {
      await addEvidence(db, run.month, { [job.odsCode]: request.evidence });
      const reused = await moveJob(db, job, {
        ...details, status: 'notifying', reused: true, completed_at: new Date(), error: null,
      });
      if (reused) progress.reused += 1;
      return;
    }

    const claimed = await moveJob(db, job, {
      ...details, status: 'submitting', submit_attempts: job.submitAttempts + 1, evidence: JSON.stringify(request.evidence),
    });
    if (!claimed) return;

    let response;
    try {
      response = await createBackgroundResponse({
        ...openai,
        model: run.model,
        instructions: request.systemPrompt,
        input: request.userPrompt,
        reasoningEffort: run.reasoningEffort,
        maxOutputTokens: run.maxOutputTokens,
        completionWindow: run.completionWindow,
        metadata: { caip_run: run.id, ods_code: job.odsCode },
      });
    } catch (error) {
      // A full queue, a refused key and an unreachable service are not this
      // practice's fault. It keeps its place, and the rest wait for the next check.
      const nobodysFault = error.status ? [401, 403, 429].includes(error.status) : error.retryable;
      if (nobodysFault || !error.status) progress.openaiProblem = describe(error);
      const tryAgain = nobodysFault || (error.retryable && claimed.submitAttempts < SUBMIT_ATTEMPTS);
      await moveJob(db, claimed, {
        status: tryAgain ? 'queued' : 'failed',
        submit_attempts: nobodysFault ? job.submitAttempts : claimed.submitAttempts,
        completed_at: tryAgain ? null : new Date(),
        error: describe(error),
      });
      if (!tryAgain) progress.failed += 1;
      console.error(`The monthly analysis of ${job.odsCode} was not accepted by OpenAI:`, describe(error));
      return;
    }

    const submitted = await moveJob(db, claimed, {
      status: 'submitted', response_id: response.id, submitted_at: new Date(), window_error: response.windowError ?? null, error: null,
    });
    if (submitted) progress.submitted += 1;
    // The run was cancelled in the last second or two.
    else await stopWriting([{ odsCode: job.odsCode, responseId: response.id }]);
  }

  /** Send the queued jobs of a run to OpenAI. */
  async function submitQueued(db, run, { deadline, progress }) {
    const jobs = await jobsWithStatus(db, run.id, 'queued');
    if (jobs.length === 0) return;
    if (!env.OPENAI_KEY) {
      await setRunError(db, run.id, 'OPENAI_KEY is not set on the server.');
      return;
    }
    let context;
    try {
      context = await loadContext({ month: run.month });
    } catch (error) {
      console.error(`The ${run.month} data could not be loaded for a monthly run:`, error);
      await setRunError(db, run.id, `The ${run.month} data could not be loaded: ${describe(error)}`);
      return;
    }
    progress.openaiProblem = null;
    await inLanes(
      jobs,
      SUBMIT_AT_ONCE,
      (job) => submit(db, run, job, context, progress),
      () => !progress.openaiProblem && deadline - Date.now() > 30_000,
    );
    await setRunError(db, run.id, progress.openaiProblem);
  }

  /** OpenAI could not write this one. It gets a second chance if that might help. */
  async function generationFailed(db, job, error, progress, { usage = null, mayHelp = true } = {}) {
    const failures = job.failedGenerations + 1;
    const tryAgain = mayHelp && failures < GENERATION_ATTEMPTS;
    const moved = await moveJob(db, job, {
      status: tryAgain ? 'queued' : 'failed',
      response_id: tryAgain ? null : job.responseId,
      submit_attempts: 0,
      failed_generations: failures,
      completed_at: tryAgain ? null : new Date(),
      usage: usage && JSON.stringify(usage),
      error,
    });
    if (moved && !tryAgain) progress.failed += 1;
  }

  async function collect(db, run, job, progress) {
    let response;
    let timedOut = false;
    try {
      response = await retrieveResponse({ ...openai, id: job.responseId });
      if (isPendingStatus(response.status)) {
        if (Date.now() - job.submittedAt < GIVE_UP_AFTER_MS) return;
        // The reply to this says how it ended, in case it has only just finished.
        response = await cancelResponse({ ...openai, id: job.responseId });
        if (isPendingStatus(response.status)) return;
        timedOut = true;
      }
    } catch (error) {
      if (error.status === 404) await generationFailed(db, job, 'OpenAI no longer has this response.', progress);
      else console.error(`The analysis of ${job.odsCode} could not be fetched; the next check will try again:`, describe(error));
      return;
    }

    const usage = summariseUsage(response);
    if (response.status !== 'completed') {
      const reason = response.incomplete_details?.reason;
      const detail = reason || response.error?.message;
      await generationFailed(db, job, timedOut
        ? 'OpenAI did not finish within 30 hours.'
        : `OpenAI response ${response.status}${detail ? `: ${detail}` : ''}`.slice(0, 500), progress, {
        usage,
        // Someone stopped it, or it ran out of room. It would only happen again.
        mayHelp: timedOut || (response.status !== 'cancelled' && reason !== 'max_output_tokens'),
      });
      return;
    }
    const text = extractResponseText(response);
    if (!text) {
      await generationFailed(db, job, 'OpenAI returned a completed response with no text.', progress, { usage });
      return;
    }

    const analysis = {
      odsCode: job.odsCode,
      practiceName: job.practiceName,
      month: run.month,
      promptVersion: PROMPT_VERSION,
      source: 'scheduled',
    };
    const saved = await db.transaction(async (tx) => {
      const moved = await moveJob(tx, job, {
        status: 'notifying', completed_at: new Date(), usage: JSON.stringify(usage), evidence: null, error: null,
      });
      if (!moved) return false;
      await saveAnalysis(tx, { ...analysis, analysis: text, evidence: job.evidence, model: response.model || run.model });
      return true;
    });
    if (!saved) return;
    progress.completed += 1;
    await recordAnalysis(db, { ...analysis, pcnName: job.pcnName, icbName: job.icbName, scope: ANALYSIS_SCOPE });
  }

  /** Save every analysis in a run that OpenAI has finished. */
  async function collectFinished(db, run, { deadline, progress }) {
    await inLanes(
      await jobsWithStatus(db, run.id, 'submitted'),
      COLLECT_AT_ONCE,
      (job) => collect(db, run, job, progress),
      () => deadline - Date.now() > 15_000,
    );
  }

  return { collectFinished, stopWriting, submitQueued };
}
