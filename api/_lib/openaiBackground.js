// OpenAI's Responses API, for CAIP Analyses. The Generate button waits for its
// answer; the monthly runs use background mode.
//
// Background requests return straight away with status `queued`; the result is
// collected later with GET /v1/responses/{id}. A `2h` or `8h` completion window
// is a cheaper, slower lane (30% and 40% below Standard token rates). OpenAI
// treats the window as a target, not a guarantee, and only some models support
// it in the public beta.
//
// Docs: https://developers.openai.com/api/docs/guides/background

import process from 'node:process';

const RESPONSES_ENDPOINT = 'https://api.openai.com/v1/responses';
const QUICK_REQUEST_MS = 60_000;

export const DEFAULT_OPENAI_MODEL = 'gpt-5.4';
export const DEFAULT_REASONING_EFFORT = 'high';
export const DEFAULT_MAX_OUTPUT_TOKENS = 25000;
export const DEFAULT_COMPLETION_WINDOW = '8h';
export const COMPLETION_WINDOWS = Object.freeze(['soonest', '2h', '8h']);

// Models OpenAI lists for discounted completion windows (public beta, Nov 2026).
// Dated snapshots of these models (e.g. gpt-6.2-astra-2026-11-01) also match.
export const DISCOUNTED_WINDOW_MODELS = Object.freeze([
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  'gpt-6.1-terra',
  'gpt-6-luna',
]);

export const WINDOW_DISCOUNTS = Object.freeze({ soonest: 0, '2h': 30, '8h': 40 });

// OpenAI lists these as non-terminal; anything else is final.
const PENDING_STATUSES = new Set(['queued', 'in_progress']);

export function supportsDiscountedWindow(model) {
  const id = String(model || '').trim().toLowerCase();
  return DISCOUNTED_WINDOW_MODELS.some(name => id === name || id.startsWith(`${name}-`));
}

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * The AI settings in force, read from environment variables. Safe to show an
 * administrator: it never includes the API key itself.
 *
 * - On demand (the Generate button): OPENAI_MODEL, OPENAI_REASONING_EFFORT,
 *   OPENAI_MAX_OUTPUT_TOKENS — the same variables api/analyze.js reads.
 * - Scheduled runs: CAIP_SCHEDULED_MODEL and CAIP_SCHEDULED_COMPLETION_WINDOW
 *   override the model and window; otherwise the on-demand settings apply.
 */
export function getCaipAiConfig(env = process.env) {
  const model = String(env.OPENAI_MODEL || '').trim() || DEFAULT_OPENAI_MODEL;
  const reasoningEffort = String(env.OPENAI_REASONING_EFFORT || '').trim() || DEFAULT_REASONING_EFFORT;
  const maxOutputTokens = parsePositiveInt(env.OPENAI_MAX_OUTPUT_TOKENS, DEFAULT_MAX_OUTPUT_TOKENS);
  const scheduledModel = String(env.CAIP_SCHEDULED_MODEL || '').trim() || model;
  const requestedWindow = String(env.CAIP_SCHEDULED_COMPLETION_WINDOW || '').trim().toLowerCase();
  const completionWindow = COMPLETION_WINDOWS.includes(requestedWindow) ? requestedWindow : DEFAULT_COMPLETION_WINDOW;

  return {
    apiKeyConfigured: Boolean(env.OPENAI_KEY),
    onDemand: {
      model,
      modelSource: env.OPENAI_MODEL ? 'OPENAI_MODEL' : 'default',
      reasoningEffort,
      reasoningSource: env.OPENAI_REASONING_EFFORT ? 'OPENAI_REASONING_EFFORT' : 'default',
      maxOutputTokens,
      maxOutputTokensSource: env.OPENAI_MAX_OUTPUT_TOKENS ? 'OPENAI_MAX_OUTPUT_TOKENS' : 'default',
    },
    scheduled: {
      model: scheduledModel,
      modelSource: env.CAIP_SCHEDULED_MODEL ? 'CAIP_SCHEDULED_MODEL' : (env.OPENAI_MODEL ? 'OPENAI_MODEL' : 'default'),
      reasoningEffort,
      maxOutputTokens,
      completionWindow,
      completionWindowSource: COMPLETION_WINDOWS.includes(requestedWindow) ? 'CAIP_SCHEDULED_COMPLETION_WINDOW' : 'default',
      discountPct: WINDOW_DISCOUNTS[completionWindow],
      windowSupported: completionWindow === 'soonest' || supportsDiscountedWindow(scheduledModel),
    },
  };
}

/**
 * `retryable` means that sending the same request again cannot pay for it twice:
 * OpenAI either answered that it would not do it now, or never heard from us.
 */
export class OpenAIRequestError extends Error {
  constructor(message, { status = null, code = '', param = '', retryable = false } = {}) {
    super(message);
    this.name = 'OpenAIRequestError';
    this.status = status;
    this.code = code;
    this.param = param;
    this.retryable = retryable;
  }
}

// Connections that failed before anything was sent. If one breaks later than
// this, OpenAI may have the request.
const NEVER_CONNECTED = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT']);

async function request(path, { apiKey, body = undefined, method = 'GET', timeoutMs = QUICK_REQUEST_MS, fetchImpl }) {
  let response;
  try {
    response = await fetchImpl(`${RESPONSES_ENDPOINT}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new OpenAIRequestError(`The connection to OpenAI failed: ${error.cause?.code || error.message}`, {
      retryable: NEVER_CONNECTED.has(error.cause?.code),
    });
  }
  if (!response.ok) throw await readError(response);
  return response.json();
}

async function readError(response) {
  const data = await response.json().catch(() => ({}));
  const error = data?.error || {};
  return new OpenAIRequestError(
    error.message || `OpenAI request failed with HTTP ${response.status}.`,
    {
      status: response.status,
      code: error.code || error.type || '',
      param: error.param || '',
      retryable: response.status === 429 || response.status >= 500,
    },
  );
}

// True when OpenAI refused the discounted window itself (for example a model
// outside the beta), so the request is still worth sending without it.
function rejectedWindow(error) {
  if (error?.status !== 400) return false;
  const text = `${error.param} ${error.code} ${error.message}`;
  return /background_options|completion_window|completion window|service_tier/i.test(text);
}

const requestBody = ({ model, instructions, input, reasoningEffort, maxOutputTokens, metadata }) => ({
  model,
  input,
  store: true,
  ...(instructions ? { instructions } : {}),
  ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
  ...(maxOutputTokens ? { max_output_tokens: maxOutputTokens } : {}),
  ...(metadata ? { metadata } : {}),
});

/** Ask for a response and wait for it. This takes a minute or two. */
export const createResponse = ({ apiKey, timeoutMs, fetchImpl = fetch, ...details }) => (
  request('', { apiKey, method: 'POST', body: requestBody(details), timeoutMs, fetchImpl })
);

/**
 * Submit one background response. Returns { id, status, completionWindow,
 * windowFallback }. When OpenAI rejects the discounted window, the request is
 * re-sent once at the default (`soonest`) priority and `windowFallback` is true,
 * so a run never stalls because of the beta's model list.
 */
export async function createBackgroundResponse({
  apiKey,
  completionWindow = DEFAULT_COMPLETION_WINDOW,
  fetchImpl = fetch,
  ...details
}) {
  const send = (window) => {
    const body = { ...requestBody(details), background: true };
    if (window && window !== 'soonest') {
      // Discounted windows need Standard processing, so the tier is pinned.
      body.background_options = { completion_window: window };
      body.service_tier = 'default';
    }
    return request('', { apiKey, method: 'POST', body, fetchImpl });
  };

  try {
    const data = await send(completionWindow);
    return { id: data.id, status: data.status, completionWindow, windowFallback: false };
  } catch (error) {
    if (completionWindow === 'soonest' || !rejectedWindow(error)) throw error;
    const data = await send('soonest');
    return {
      id: data.id,
      status: data.status,
      completionWindow: 'soonest',
      windowFallback: true,
      windowError: error.message,
    };
  }
}

export const retrieveResponse = ({ apiKey, id, fetchImpl = fetch }) => (
  request(`/${encodeURIComponent(id)}`, { apiKey, fetchImpl })
);

/** Cancel a background response, and say how it ended: one that has just finished stays finished. */
export const cancelResponse = ({ apiKey, id, fetchImpl = fetch }) => (
  request(`/${encodeURIComponent(id)}/cancel`, { apiKey, method: 'POST', fetchImpl })
);

export const isPendingStatus = status => PENDING_STATUSES.has(status);

/** The assistant's text from a completed Responses API object. */
export function extractResponseText(data) {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const parts = [];
  for (const item of data?.output || []) {
    if (item?.type !== 'message' && item?.role !== 'assistant') continue;
    for (const content of item.content || []) {
      if ((content?.type === 'output_text' || content?.type === 'text') && typeof content.text === 'string') {
        parts.push(content.text);
      }
    }
  }
  return parts.join('\n').trim();
}

/** Token usage worth keeping for cost reporting. */
export function summariseUsage(data) {
  const usage = data?.usage || {};
  return {
    inputTokens: Number(usage.input_tokens) || 0,
    cachedInputTokens: Number(usage.input_tokens_details?.cached_tokens) || 0,
    outputTokens: Number(usage.output_tokens) || 0,
    reasoningTokens: Number(usage.output_tokens_details?.reasoning_tokens) || 0,
  };
}
