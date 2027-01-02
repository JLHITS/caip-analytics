// Writes the analysis of one practice or PCN while someone waits for it.
//
// The visitor says which practice and month, and nothing else. The prompt is built
// here from the published data, so CAIP's OpenAI account cannot be used for
// anything else and nobody can save words of their own as an analysis.

import process from 'node:process';
import { PROMPT_VERSION } from '../../src/constants/caipAnalysisVersion.js';
import { analysisMonthId } from '../../src/utils/caipAnalysisHistory.js';
import { ANALYSIS_SCOPE, saveAnalysis, savedAnalysis } from './caipAnalyses.js';
import { alertTeam } from './caipAnalysisAlert.js';
import { refreshAnalysisIndex } from './caipAnalysisIndex.js';
import { buildEntityAnalysisRequest, loadCaipNationalContext } from './caipNationalData.js';
import { createResponse, extractResponseText, getCaipAiConfig } from './openaiBackground.js';
import { countUse, tryAgainText } from './rateLimits.js';
import { sendEmail } from './sendEmail.js';
import * as usageRecords from './usage.js';

const HOUR = 60 * 60;

// Whole NHS organisations can share one network address, and a PCN manager may
// work through every practice they have. These only stop a script.
export const VISITOR_LIMIT = { limit: 100, seconds: HOUR };
export const EVERYONE_LIMIT = { limit: 1000, seconds: 24 * HOUR };

// The function may run for five minutes. This leaves time to say what went wrong.
const LONGEST_WAIT_MS = 280_000;
const LOOK_AGAIN_MS = 3_000;

const GENERATION_ERROR = 'AI Generation Error. The CAIP.app team have been notified and are looking into it. '
  + 'Please try again later, or open a saved analysis in the meantime.';

/** A problem that can be explained to the visitor. */
export class AnalysisError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'AnalysisError';
    this.status = status;
  }
}

const sleep = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

/** Nobody needs to pay for an analysis of this month, or a later one, that is already here. */
const isUpToDate = (analysis, month) => (
  analysis?.promptVersion === PROMPT_VERSION && analysisMonthId(analysis.month) >= analysisMonthId(month)
);

// While one request writes a practice's analysis, others wait for it. The claim
// lapses by itself if that server stops.
const claimKey = (odsCode) => `analysis:writing:${odsCode}`;
const claim = async (db, odsCode) => (await countUse(db, claimKey(odsCode), { limit: 1, seconds: 300 })).allowed;
const release = (db, odsCode) => db.query('DELETE FROM app.rate_limits WHERE key = $1', [claimKey(odsCode)]);

async function checkLimit(db, key, rule) {
  const { allowed, retryAfter } = await countUse(db, key, rule);
  if (!allowed) throw new AnalysisError(`A lot of analyses have been requested. Please try again ${tryAgainText(retryAfter)}.`, 429);
}

/** What is being asked of OpenAI, or a reason that it cannot be. */
async function requestFor(odsCode, month, loadContext) {
  const context = await loadContext({ month }).catch((error) => {
    throw error.code === 'month-not-indexed' ? new AnalysisError(`There is no data for ${month}.`, 400) : error;
  });
  const request = buildEntityAnalysisRequest(context, odsCode);
  if (!request) throw new AnalysisError(`There is no data for ${odsCode} in ${month}.`, 400);
  // For a practice the usage records name the sub-ICB, as its page does.
  const practice = context.practiceByOds.get(odsCode);
  return { ...request, icbName: practice?.icbName || practice?.subICBName || request.icbName };
}

/** The text and the model that wrote it. Throws `{ stage, status, code, detail }` as the cause of any failure. */
async function generate(request, { env, fetchImpl }) {
  const { model, reasoningEffort, maxOutputTokens } = getCaipAiConfig(env).onDemand;
  const fail = (problem) => { throw new Error(problem.detail, { cause: { ...problem, model } }); };
  if (!env.OPENAI_KEY) {
    fail({ stage: 'config', detail: 'OPENAI_KEY is not set on the server, so no request was made to OpenAI.' });
  }
  const response = await createResponse({
    apiKey: env.OPENAI_KEY,
    model,
    instructions: request.systemPrompt,
    input: request.userPrompt,
    reasoningEffort,
    maxOutputTokens,
    timeoutMs: LONGEST_WAIT_MS,
    fetchImpl,
  }).catch((error) => fail({ stage: 'openai_request', status: error.status, code: error.code, detail: error.message }));

  if (response.status === 'incomplete') {
    const code = response.incomplete_details?.reason || 'unknown';
    fail({
      stage: 'incomplete_response',
      code,
      detail: code === 'max_output_tokens'
        ? `The response hit the ${maxOutputTokens} output-token ceiling before finishing. Raise OPENAI_MAX_OUTPUT_TOKENS or shorten the prompt.`
        : `OpenAI returned an incomplete response (reason: ${code}).`,
    });
  }
  if (response.status && response.status !== 'completed') {
    fail({ stage: 'unexpected_status', code: response.status, detail: `OpenAI returned status "${response.status}" instead of "completed".` });
  }
  const text = extractResponseText(response);
  if (!text) fail({ stage: 'empty_response', code: 'no_text', detail: 'OpenAI returned a completed response containing no output text.' });
  return { text, model: response.model || model };
}

/** `fetchImpl` is for OpenAI and `send` for email; tests replace these, the national data and the usage records. */
export function createAnalysisWriter({
  env = process.env,
  fetchImpl = fetch,
  send = sendEmail,
  loadContext = loadCaipNationalContext,
  usage = usageRecords,
  lookAgainMs = LOOK_AGAIN_MS,
} = {}) {
  async function write(db, { odsCode, month, visitor, requestId }) {
    await checkLimit(db, `analysis:visitor:${visitor}`, VISITOR_LIMIT);
    let practice = { odsCode, month };
    try {
      const request = await requestFor(odsCode, month, loadContext);
      practice = {
        odsCode, practiceName: request.practiceName, pcnName: request.pcnName, icbName: request.icbName, month,
      };
      await checkLimit(db, 'analysis:everyone', EVERYONE_LIMIT);
      const { text, model } = await generate(request, { env, fetchImpl });
      const saved = await saveAnalysis(db, {
        odsCode,
        practiceName: request.practiceName,
        month,
        analysis: text,
        evidence: request.evidence,
        promptVersion: PROMPT_VERSION,
        model,
        source: 'dashboard',
      });
      await refreshAnalysisIndex(db);
      await usage.recordAnalysis(db, { ...practice, scope: ANALYSIS_SCOPE, promptVersion: PROMPT_VERSION });
      return saved;
    } catch (error) {
      if (error instanceof AnalysisError) throw error;
      const problem = error.cause?.stage ? error.cause : { stage: 'exception', code: error.name, detail: error.stack };
      await alertTeam({ problem, practice, model: problem.model, requestId, send });
      throw new AnalysisError(GENERATION_ERROR, 502);
    }
  }

  /**
   * The analysis a practice's page should show for a month: the saved one if it is
   * up to date, or a new one. When two people ask at once it is written once.
   */
  return async function analysisFor(db, { odsCode, month, visitor, requestId }) {
    const giveUpAt = Date.now() + LONGEST_WAIT_MS;
    for (;;) {
      const claimed = await claim(db, odsCode);
      try {
        // Looked up after claiming, so one saved a moment ago cannot be missed.
        const saved = await savedAnalysis(db, odsCode);
        if (isUpToDate(saved, month)) return saved;
        if (claimed) return await write(db, { odsCode, month, visitor, requestId });
      } finally {
        if (claimed) await release(db, odsCode);
      }
      if (Date.now() > giveUpAt) throw new AnalysisError(GENERATION_ERROR, 504);
      await sleep(lookAgainMs);
    }
  };
}
