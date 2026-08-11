import { Buffer } from 'node:buffer';
import { Worker } from 'node:worker_threads';
import * as cheerio from 'cheerio';
import { buildUnableAccessibilityResult } from './accessibilityResults.js';

export { buildUnableAccessibilityResult, summarizeAxeResults } from './accessibilityResults.js';

export const MAX_AUDIT_HTML_BYTES = 250 * 1024;
export const MAX_AUDIT_DOM_ELEMENTS = 2_500;
export const ACCESSIBILITY_AUDIT_TIMEOUT_MS = 6_000;
export const ACCESSIBILITY_QUEUE_TIMEOUT_MS = 45_000;

const MIN_TEST_TIMEOUT_MS = 25;
// Cold serverless instances and parallel test workers can spend several
// seconds loading JSDOM and axe before the worker becomes ready. This budget is
// separate from both queue wait and the hard per-audit runtime limit.
const WORKER_STARTUP_TIMEOUT_MS = 30_000;
const WORKER_IDLE_TIMEOUT_MS = 30_000;
const AUDIT_WORKER_URL = new URL('./accessibilityWorker.js', import.meta.url);

let auditWorker = null;
let auditWorkerReady = false;
let startupTimer = null;
let idleTimer = null;
let activeJob = null;
let nextJobId = 0;
const pendingJobs = [];

const boundedLimit = (value, hardLimit, minimum = 1) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return hardLimit;
  return Math.max(minimum, Math.min(hardLimit, Math.floor(numeric)));
};

const limitError = (message, code) => {
  const error = new RangeError(message);
  error.code = code;
  return error;
};

/**
 * Parse and inert a byte-bounded document before handing it to JSDOM. Cheerio
 * remains on the API thread, but its input and output element counts are hard
 * capped before the more expensive JSDOM/axe work enters the worker.
 */
export function prepareHtmlForAudit(html, {
  maxHtmlBytes = MAX_AUDIT_HTML_BYTES,
} = {}) {
  const source = String(html || '');
  const byteLimit = boundedLimit(maxHtmlBytes, MAX_AUDIT_HTML_BYTES);
  if (Buffer.byteLength(source, 'utf8') > byteLimit) {
    throw limitError(
      `The page exceeded the ${byteLimit}-byte static accessibility HTML limit.`,
      'accessibility_html_limit',
    );
  }

  const $ = cheerio.load(source, {
    xmlMode: false,
    scriptingEnabled: false,
  });
  const sourceElementCount = $('*').length;

  $('script,style,iframe,frame,object,embed,applet,link[rel~="stylesheet"],link[rel~="preload"],link[rel~="prefetch"],meta[http-equiv="refresh"]').remove();
  $('*').each((_, element) => {
    for (const attribute of Object.keys(element.attribs || {})) {
      if (/^on/i.test(attribute)) $(element).removeAttr(attribute);
    }
  });
  const sanitizedHtml = $.html();
  if (Buffer.byteLength(sanitizedHtml, 'utf8') > byteLimit) {
    throw limitError(
      `The sanitised page exceeded the ${byteLimit}-byte static accessibility HTML limit.`,
      'accessibility_html_limit',
    );
  }

  return {
    html: sanitizedHtml,
    sourceElementCount,
    elementCount: $('*').length,
  };
}

export function sanitizeHtmlForAudit(html, options) {
  return prepareHtmlForAudit(html, options).html;
}

const validWorkerResult = (result) => (
  result && ['tested', 'unable'].includes(result.state)
);

const finishJob = (job, result, error = null) => {
  if (!job || job.settled) return;
  job.settled = true;
  clearTimeout(job.activeTimer);
  clearTimeout(job.queueTimer);
  job.signal?.removeEventListener('abort', job.onAbort);
  if (error) job.reject(error);
  else job.resolve(result);
};

const disposeWorker = (worker = auditWorker) => {
  if (!worker) return;
  if (worker === auditWorker) {
    auditWorker = null;
    auditWorkerReady = false;
    clearTimeout(startupTimer);
    clearTimeout(idleTimer);
    startupTimer = null;
    idleTimer = null;
  }
  worker.removeAllListeners();
  void worker.terminate().catch(() => {});
};

const scheduleIdleDisposal = () => {
  clearTimeout(idleTimer);
  if (!auditWorker || activeJob || pendingJobs.length) return;
  auditWorker.unref();
  idleTimer = setTimeout(() => disposeWorker(), WORKER_IDLE_TIMEOUT_MS);
  idleTimer.unref?.();
};

const failWorker = (reason, code = 'accessibility_worker_failed') => {
  const failedWorker = auditWorker;
  const job = activeJob || pendingJobs.shift();
  activeJob = null;
  finishJob(job, buildUnableAccessibilityResult(reason, code));
  disposeWorker(failedWorker);
  queueMicrotask(pumpWorkerQueue);
};

const handleWorkerMessage = (message) => {
  if (message?.type === 'ready') {
    clearTimeout(startupTimer);
    startupTimer = null;
    auditWorkerReady = true;
    pumpWorkerQueue();
    return;
  }
  if (message?.type !== 'result' || !activeJob || message.id !== activeJob.id) return;

  const completed = activeJob;
  activeJob = null;
  const result = validWorkerResult(message.result)
    ? message.result
    : buildUnableAccessibilityResult(
      'The static accessibility worker returned an invalid result.',
      'accessibility_worker_failed',
    );
  finishJob(completed, result);
  pumpWorkerQueue();
  scheduleIdleDisposal();
};

const startWorker = () => {
  try {
    auditWorker = new Worker(AUDIT_WORKER_URL, {
      // Do not inherit node --test, --input-type or custom loader flags from
      // the API process; this entry point is already an ESM module.
      execArgv: [],
    });
  } catch (error) {
    const job = pendingJobs.shift();
    finishJob(job, buildUnableAccessibilityResult(error?.message, 'accessibility_worker_failed'));
    queueMicrotask(pumpWorkerQueue);
    return;
  }

  auditWorkerReady = false;
  auditWorker.on('message', handleWorkerMessage);
  auditWorker.once('error', (error) => failWorker(error?.message));
  auditWorker.once('exit', (code) => {
    if (auditWorker) {
      failWorker(`The static accessibility worker exited unexpectedly (code ${code}).`);
    }
  });
  startupTimer = setTimeout(() => {
    failWorker(
      'The static accessibility worker did not start within its safety limit.',
      'accessibility_worker_startup_timeout',
    );
  }, WORKER_STARTUP_TIMEOUT_MS);
  startupTimer.unref?.();
};

function pumpWorkerQueue() {
  if (activeJob || !pendingJobs.length) {
    scheduleIdleDisposal();
    return;
  }
  if (!auditWorker) {
    startWorker();
    return;
  }
  if (!auditWorkerReady) return;

  clearTimeout(idleTimer);
  idleTimer = null;
  const job = pendingJobs.shift();
  activeJob = job;
  clearTimeout(job.queueTimer);
  job.queueTimer = null;
  // The hard axe/JSDOM runtime starts only once a ready worker owns the job.
  // Cold module loading and bounded queue time are controlled separately.
  job.activeTimer = setTimeout(() => timeoutWorkerJob(job), job.timeout);
  auditWorker.ref();
  try {
    auditWorker.postMessage({
      type: 'audit',
      id: job.id,
      html: job.html,
      pageUrl: job.pageUrl,
      axeSource: job.axeSource,
      maxDomElements: job.maxDomElements,
    });
  } catch (error) {
    activeJob = null;
    finishJob(job, buildUnableAccessibilityResult(error?.message, 'accessibility_worker_failed'));
    disposeWorker();
    pumpWorkerQueue();
  }
}

function timeoutWorkerJob(job) {
  if (activeJob === job) {
    activeJob = null;
    finishJob(job, buildUnableAccessibilityResult(
      `Static accessibility checks exceeded the ${job.timeout}-millisecond time limit.`,
      'accessibility_timeout',
    ));
    disposeWorker();
    pumpWorkerQueue();
    return;
  }
}

function timeoutQueuedJob(job) {
  const queuedIndex = pendingJobs.indexOf(job);
  if (queuedIndex === -1) return;
  pendingJobs.splice(queuedIndex, 1);
  finishJob(job, buildUnableAccessibilityResult(
    `Static accessibility checks could not start within the ${job.queueTimeout}-millisecond queue limit.`,
    'accessibility_queue_timeout',
  ));
  if (!activeJob && !pendingJobs.length) disposeWorker();
}

function cancelWorkerJob(job) {
  const reason = job.signal?.reason || new DOMException('The operation was aborted.', 'AbortError');
  if (activeJob === job) {
    activeJob = null;
    finishJob(job, null, reason);
    // axe cannot be interrupted within a thread, so cancellation must stop the
    // worker before another request is allowed to use it.
    disposeWorker();
    pumpWorkerQueue();
    return;
  }
  const queuedIndex = pendingJobs.indexOf(job);
  if (queuedIndex === -1) return;
  pendingJobs.splice(queuedIndex, 1);
  finishJob(job, null, reason);
  if (!activeJob && !pendingJobs.length) disposeWorker();
}

const enqueueWorkerAudit = (input, signal) => new Promise((resolve, reject) => {
  const job = {
    ...input,
    id: nextJobId += 1,
    resolve,
    reject,
    signal,
    onAbort: null,
    activeTimer: null,
    queueTimer: null,
    settled: false,
  };
  if (signal?.aborted) {
    finishJob(job, null, signal.reason || new DOMException('The operation was aborted.', 'AbortError'));
    return;
  }
  job.onAbort = () => cancelWorkerJob(job);
  signal?.addEventListener('abort', job.onAbort, { once: true });
  job.queueTimer = setTimeout(() => timeoutQueuedJob(job), job.queueTimeout);
  pendingJobs.push(job);
  pumpWorkerQueue();
});

/**
 * JSDOM and axe execute only in a reusable ESM worker. Each page gets a hard
 * end-to-end worker timer; a timeout terminates an active worker before the
 * next page runs.
 */
export async function runAccessibilityAudit(html, pageUrl, {
  axeSource,
  signal,
  timeoutMs = ACCESSIBILITY_AUDIT_TIMEOUT_MS,
  queueTimeoutMs = ACCESSIBILITY_QUEUE_TIMEOUT_MS,
  maxHtmlBytes = MAX_AUDIT_HTML_BYTES,
  maxDomElements = MAX_AUDIT_DOM_ELEMENTS,
} = {}) {
  if (signal?.aborted) throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
  const source = String(html || '');
  const byteLimit = boundedLimit(maxHtmlBytes, MAX_AUDIT_HTML_BYTES);
  const domLimit = boundedLimit(maxDomElements, MAX_AUDIT_DOM_ELEMENTS);
  const timeout = boundedLimit(timeoutMs, ACCESSIBILITY_AUDIT_TIMEOUT_MS, MIN_TEST_TIMEOUT_MS);
  const queueTimeout = boundedLimit(queueTimeoutMs, ACCESSIBILITY_QUEUE_TIMEOUT_MS, timeout);

  if (Buffer.byteLength(source, 'utf8') > byteLimit) {
    return buildUnableAccessibilityResult(
      `The page exceeded the ${byteLimit}-byte static accessibility HTML limit.`,
      'accessibility_html_limit',
    );
  }

  let prepared;
  try {
    prepared = prepareHtmlForAudit(source, { maxHtmlBytes: byteLimit });
  } catch (error) {
    return buildUnableAccessibilityResult(error?.message, error?.code);
  }
  if (prepared.sourceElementCount > domLimit || prepared.elementCount > domLimit) {
    return buildUnableAccessibilityResult(
      `The page exceeded the ${domLimit}-element static accessibility DOM limit.`,
      'accessibility_dom_limit',
    );
  }
  if (signal?.aborted) throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');

  return enqueueWorkerAudit({
    html: prepared.html,
    pageUrl: String(pageUrl || ''),
    axeSource: typeof axeSource === 'string' ? axeSource : null,
    maxDomElements: domLimit,
    timeout,
    queueTimeout,
  }, signal);
}
