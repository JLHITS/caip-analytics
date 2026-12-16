/* global Buffer, process */
import { randomUUID } from 'node:crypto';
import { RULE_SET_VERSION, SELF_VERIFICATION } from './_lib/practiceAccess/constants.js';
import { InspectorError, StoreUnavailableError, isAbortError } from './_lib/practiceAccess/errors.js';
import { normalizeOdsCode } from './_lib/practiceAccess/ods.js';
import { createPracticeAccessInspectionService } from './_lib/practiceAccess/service.js';
import {
  consumeInspectionLimits,
  consumeSelfVerificationLimit,
  createInspectionStore,
  isProductionDeployment,
  publicCacheKey,
  readClientIp,
} from './_lib/practiceAccess/store.js';
import { canonicalWebsiteHost, normalizeSubmittedUrl } from './_lib/practiceAccess/urlSafety.js';

const REPORT_CACHE_TTL_MS = 6 * 60 * 60_000;
const OVERALL_DEADLINE_MS = 240_000;
const LOCK_TTL_MS = 5 * 60_000;
const LOCK_RELEASE_TIMEOUT_MS = 5_000;
const MAX_BODY_BYTES = 12_000;

function sendJson(res, status, payload, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(JSON.stringify(payload));
}

export function parseRequestBody(req) {
  let body = req?.body;
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') {
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
      throw new InspectorError('The request body was too large.', { code: 'request_too_large', status: 413 });
    }
    try {
      body = JSON.parse(body);
    } catch {
      throw new InspectorError('The request body was not valid JSON.', { code: 'invalid_json', status: 400 });
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new InspectorError('Enter a GP practice website address.', { code: 'invalid_request', status: 400 });
  }
  let encoded;
  try {
    encoded = JSON.stringify(body);
  } catch {
    throw new InspectorError('The request body was not valid JSON data.', { code: 'invalid_json', status: 400 });
  }
  if (Buffer.byteLength(encoded, 'utf8') > MAX_BODY_BYTES) {
    throw new InspectorError('The request body was too large.', { code: 'request_too_large', status: 413 });
  }
  return body;
}

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * A self-verification is an explicit, attributable declaration, so it is
 * accepted only when the confirmation is present and a practice name is given.
 * Returns null when the request contains no declaration at all.
 */
export function parseSelfVerification(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InspectorError('The self-verification details were not valid.', {
      code: 'invalid_self_verification', status: 400,
    });
  }
  const practiceName = clean(raw.practiceName, SELF_VERIFICATION.maxPracticeNameLength);
  if (practiceName.length < SELF_VERIFICATION.minPracticeNameLength) {
    throw new InspectorError('Enter the name of the practice you are confirming.', {
      code: 'invalid_self_verification_practice', status: 400,
    });
  }
  if (raw.confirmed !== true) {
    throw new InspectorError('Confirm that this is your practice website before continuing.', {
      code: 'self_verification_not_confirmed', status: 400,
    });
  }
  const odsCode = raw.odsCode ? normalizeOdsCode(raw.odsCode) : '';
  if (raw.odsCode && !odsCode) {
    throw new InspectorError('Enter a valid ODS code using 3 to 10 letters or numbers.', {
      code: 'invalid_ods_code', status: 400,
    });
  }
  return {
    confirmed: true,
    practiceName,
    odsCode: odsCode || '',
    role: clean(raw.role, SELF_VERIFICATION.maxRoleLength),
  };
}

function beginNdjson(res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Encoding', 'identity');
  res.flushHeaders?.();
}

export async function writeNdjson(res, event, { signal, timeoutMs = 5_000 } = {}) {
  if (res.destroyed || res.writableEnded) throw new Error('Response stream is closed.');
  if (res.write(`${JSON.stringify(event)}\n`)) return;
  if (signal?.aborted) throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
  await new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      res.removeListener?.('drain', onDrain);
      res.removeListener?.('close', onClose);
      res.removeListener?.('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    const finish = (callback, value) => {
      cleanup();
      callback(value);
    };
    const onDrain = () => finish(resolve);
    const onClose = () => finish(reject, new Error('Response stream closed during backpressure.'));
    const onError = (error) => finish(reject, error);
    const onAbort = () => finish(reject, signal.reason || new DOMException('The operation was aborted.', 'AbortError'));
    res.once?.('drain', onDrain);
    res.once?.('close', onClose);
    res.once?.('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => finish(reject, new InspectorError('The response stream remained backpressured.', {
      code: 'stream_backpressure_timeout', status: 408, retryable: true,
      publicMessage: 'The connection was too slow to receive the inspection. Please try again.',
    })), Math.max(1, timeoutMs));
  });
}

async function awaitWithSignal(operation, signal) {
  if (!signal) return operation;
  if (signal.aborted) throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
  return new Promise((resolve, reject) => {
    const onAbort = () => finish(reject, signal.reason || new DOMException('The operation was aborted.', 'AbortError'));
    const finish = (callback, value) => {
      signal.removeEventListener('abort', onAbort);
      callback(value);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(operation).then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
  });
}

async function releaseLockWithinDeadline(store, key, owner, timeoutMs = LOCK_RELEASE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort(new DOMException('Lock cleanup timed out.', 'TimeoutError'));
  }, Math.max(1, Number(timeoutMs) || LOCK_RELEASE_TIMEOUT_MS));
  timeout.unref?.();
  try {
    await awaitWithSignal(Promise.resolve().then(() => store.releaseLock(key, owner)), controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

function publicError(error) {
  if (error instanceof InspectorError) {
    return {
      error: error.publicMessage || error.message,
      code: error.code,
      retryable: error.retryable === true,
      status: error.status || 500,
    };
  }
  if (isAbortError(error)) {
    return {
      error: 'The inspection was cancelled before it could finish.',
      code: 'inspection_cancelled',
      retryable: true,
      status: 499,
    };
  }
  return {
    error: 'The inspection could not be completed safely. Please try again.',
    code: 'inspection_failed',
    retryable: true,
    status: 500,
  };
}

function safeLog(logger, level, event, fields = {}) {
  const entry = JSON.stringify({ event, ...fields });
  const method = typeof logger?.[level] === 'function' ? logger[level] : logger?.log;
  method?.call(logger, entry);
}

export function cachedReportMatchesUrl(report, requestedUrl) {
  try {
    const cached = new URL(report?.normalizedUrl);
    const requested = new URL(requestedUrl);
    if (canonicalWebsiteHost(cached.hostname) !== canonicalWebsiteHost(requested.hostname)) return false;
    const cachedPath = cached.pathname.replace(/\/+$/, '') || '/';
    const requestedPath = requested.pathname.replace(/\/+$/, '') || '/';
    return cachedPath === '/' || requestedPath === cachedPath || requestedPath.startsWith(`${cachedPath}/`);
  } catch {
    return false;
  }
}

export function createPracticeAccessHandler({
  createStore = createInspectionStore,
  createService = createPracticeAccessInspectionService,
  logger = console,
  now = () => Date.now(),
  newOwner = randomUUID,
  lockReleaseTimeoutMs = LOCK_RELEASE_TIMEOUT_MS,
} = {}) {
  return async function practiceAccessHandler(req, res) {
    const startedAt = now();
    let store;
    const heldLocks = [];
    let streamed = false;
    let hostLogKey = null;
    let selfVerificationId = null;
    const production = isProductionDeployment();

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendJson(res, 405, { error: 'Method not allowed.', code: 'method_not_allowed', retryable: false });
      return;
    }
    const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
    if (!contentType.startsWith('application/json')) {
      sendJson(res, 415, {
        error: 'Requests to this inspection service must use JSON.',
        code: 'unsupported_media_type',
        retryable: false,
      });
      return;
    }
    if (String(req.headers?.['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
      sendJson(res, 403, {
        error: 'Cross-site inspection requests are not accepted.',
        code: 'cross_site_request',
        retryable: false,
      });
      return;
    }

    let body;
    let submitted;
    let odsCode;
    let selfVerification;
    let fresh;
    try {
      body = parseRequestBody(req);
      submitted = normalizeSubmittedUrl(body.url);
      odsCode = body.odsCode ? normalizeOdsCode(body.odsCode) : '';
      selfVerification = parseSelfVerification(body.selfVerification);
      // A re-audit needs the site as it is now, not a report from this morning.
      // It still uses the site's hourly crawl allowance.
      fresh = body.fresh === true;
      if (body.odsCode && !odsCode) {
        throw new InspectorError('Enter a valid ODS code using 3 to 10 letters or numbers.', {
          code: 'invalid_ods_code', status: 400,
        });
      }
      if (production && !process.env.PRACTICE_ACCESS_RATE_LIMIT_SALT) {
        throw new StoreUnavailableError('PRACTICE_ACCESS_RATE_LIMIT_SALT is not configured.');
      }
      store = createStore({ allowMemory: !production });
      if (production && !store?.durable) throw new StoreUnavailableError();
    } catch (error) {
      const output = publicError(error);
      sendJson(res, output.status, output);
      return;
    }

    let activeHost = canonicalWebsiteHost(submitted.hostname);
    let cacheKey = publicCacheKey(`${RULE_SET_VERSION}|${activeHost}|${odsCode || '-'}`);
    let lockKey = `inspection-${cacheKey}`;
    hostLogKey = publicCacheKey(canonicalWebsiteHost(submitted.hostname)).slice(0, 12);
    const limiterSalt = process.env.PRACTICE_ACCESS_RATE_LIMIT_SALT || 'caip-local-development-rate-limit';

    const controller = new AbortController();
    const deadline = setTimeout(() => {
      controller.abort(new InspectorError('The inspection reached its overall time limit.', {
        code: 'inspection_deadline', status: 504, retryable: true,
      }));
    }, OVERALL_DEADLINE_MS);
    deadline.unref?.();
    const onClientAbort = () => {
      if (!res.writableEnded) controller.abort(new DOMException('The client disconnected.', 'AbortError'));
    };
    const onClientError = () => onClientAbort();
    req.once?.('aborted', onClientAbort);
    req.once?.('error', onClientError);
    res.once?.('close', onClientAbort);
    res.once?.('error', onClientError);

    try {
      try {
        const baseRate = await awaitWithSignal(consumeInspectionLimits(store, {
          ip: readClientIp(req),
          userAgent: req.headers?.['user-agent'],
          domain: activeHost,
          freshScan: false,
          salt: limiterSalt,
        }), controller.signal);
        if (!baseRate.allowed) {
          const retryAfter = Math.max(1, Math.ceil(baseRate.retryAfterMs / 1_000));
          sendJson(res, 429, {
            error: 'Too many inspections have been requested. Please wait a little while and try again.',
            code: 'rate_limited',
            retryable: true,
          }, { 'Retry-After': String(retryAfter) });
          return;
        }

        const cached = fresh ? null : await awaitWithSignal(store.getCachedReport(cacheKey), controller.signal);
        if (cached && (!cached.normalizedUrl || cachedReportMatchesUrl(cached, submitted))) {
          beginNdjson(res);
          streamed = true;
          try {
            await writeNdjson(res, { type: 'progress', stage: { id: 'cache', label: 'Load recent report', message: 'Using a recent inspection for this website.', completed: 1, total: 1 } }, { signal: controller.signal });
            await writeNdjson(res, { type: 'result', report: { ...cached, cached: true, cache: { hit: true } } }, { signal: controller.signal });
            res.end();
            safeLog(logger, 'info', 'practice_access_cache_hit', { hostKey: hostLogKey, durationMs: now() - startedAt });
          } catch {
            res.destroy?.();
          }
          return;
        }
      } catch (error) {
        const storeError = production && !(error instanceof InspectorError) && !isAbortError(error)
          ? new StoreUnavailableError(error.message)
          : error;
        const output = publicError(storeError);
        sendJson(res, output.status, output);
        return;
      }

      beginNdjson(res);
      streamed = true;
      const service = createService({ store });
      const report = await service.inspect({
        websiteUrl: submitted.toString(),
        odsCode,
        selfDeclaration: selfVerification,
        signal: controller.signal,
        onSelfDeclared: async ({ declaration, automatedValidation, finalUrl }) => {
          const selfVerificationRate = await awaitWithSignal(consumeSelfVerificationLimit(store, {
            ip: readClientIp(req),
            salt: limiterSalt,
          }), controller.signal);
          if (!selfVerificationRate.allowed) {
            throw new InspectorError('The self-verification allowance for this address has been used.', {
              code: 'self_verification_rate_limited',
              status: 429,
              retryable: true,
              publicMessage: 'You have self-verified the maximum number of practices for now. Please try again later.',
            });
          }
          selfVerificationId = randomUUID().replaceAll('-', '').slice(0, 24);
          // The address is retained in this administrator-only record so
          // repeated or implausible declarations can be traced. It is
          // deliberately absent from the report and from analytics.
          await awaitWithSignal(store.saveSelfVerification(selfVerificationId, {
            submittedUrl: submitted.toString(),
            normalizedUrl: finalUrl,
            domain: canonicalWebsiteHost(new URL(finalUrl).hostname),
            declaredPracticeName: declaration.practiceName,
            declaredOdsCode: declaration.odsCode,
            declaredRole: declaration.role,
            automatedState: automatedValidation?.state || 'unable',
            automatedReason: clean(automatedValidation?.reason, 500),
            ipAddress: readClientIp(req),
            userAgent: clean(req.headers?.['user-agent'], 300),
            ruleSetVersion: RULE_SET_VERSION,
            outcome: 'started',
          }, { initial: true }), controller.signal);
          safeLog(logger, 'warn', 'practice_access_self_verified', {
            hostKey: hostLogKey,
            selfVerificationId,
            automatedState: automatedValidation?.state || 'unable',
          });
        },
        onResolvedWebsite: async (finalUrl) => {
          const finalHost = canonicalWebsiteHost(new URL(finalUrl).hostname);
          if (finalHost === activeHost) return null;
          const finalCacheKey = publicCacheKey(`${RULE_SET_VERSION}|${finalHost}|${odsCode || '-'}`);
          const finalCached = fresh ? null : await awaitWithSignal(store.getCachedReport(finalCacheKey), controller.signal);
          activeHost = finalHost;
          cacheKey = finalCacheKey;
          lockKey = `inspection-${cacheKey}`;
          if (finalCached && cachedReportMatchesUrl(finalCached, finalUrl)) {
            return { report: { ...finalCached, cached: true, cache: { hit: true } } };
          }
          return null;
        },
        beforeCrawl: async ({ finalUrl }) => {
          const crawlHost = canonicalWebsiteHost(new URL(finalUrl).hostname);
          if (crawlHost !== activeHost) {
            activeHost = crawlHost;
            cacheKey = publicCacheKey(`${RULE_SET_VERSION}|${activeHost}|${odsCode || '-'}`);
            lockKey = `inspection-${cacheKey}`;
          }

          // Lock first so a concurrent 409 never consumes the site's limited
          // fresh-crawl allowance.
          const requestedOwner = newOwner();
          const lockAcquisition = Promise.resolve().then(() => (
            store.acquireLock(lockKey, requestedOwner, LOCK_TTL_MS)
          ));
          let lock;
          try {
            lock = await awaitWithSignal(lockAcquisition, controller.signal);
          } catch (error) {
            // Firestore transactions cannot be cancelled. If request
            // cancellation wins the race but the transaction later acquires
            // the lock, release that late result on its own bounded cleanup.
            void lockAcquisition.then(async (lateLock) => {
              if (!lateLock?.acquired) return;
              try {
                await releaseLockWithinDeadline(
                  store,
                  lockKey,
                  lateLock.owner || requestedOwner,
                  lockReleaseTimeoutMs,
                );
              } catch {
                safeLog(logger, 'error', 'practice_access_late_lock_release_failed', { hostKey: hostLogKey });
              }
            }).catch(() => {});
            throw error;
          }
          if (!lock.acquired) {
            throw new InspectorError('The resolved website is already being inspected.', {
              code: 'inspection_in_progress',
              status: 409,
              retryable: true,
              publicMessage: 'The resolved practice website is already being inspected. Please try again in a few minutes.',
            });
          }
          heldLocks.push({ key: lockKey, owner: lock.owner || requestedOwner });

          const freshRate = await awaitWithSignal(consumeInspectionLimits(store, {
            ip: readClientIp(req),
            userAgent: req.headers?.['user-agent'],
            domain: activeHost,
            freshScan: true,
            includeClient: false,
            salt: limiterSalt,
          }), controller.signal);
          if (!freshRate.allowed) {
            throw new InspectorError('The resolved practice website has reached its fresh-crawl allowance.', {
              code: 'domain_rate_limited',
              status: 429,
              retryable: true,
              publicMessage: 'This website has been checked several times in the last hour. Please try again later.',
            });
          }
        },
        progress: async (stage) => {
          try {
            await writeNdjson(res, { type: 'progress', stage }, { signal: controller.signal });
          } catch (error) {
            controller.abort(new DOMException('The client disconnected.', 'AbortError'));
            throw error;
          }
        },
      });
      await writeNdjson(res, { type: 'progress', stage: { id: 'report', label: 'Prepare report', message: 'Preparing the final report.', completed: 1, total: 1 } });
      await writeNdjson(res, { type: 'result', report });
      res.end();
      const selfDeclared = report.validation?.selfDeclared === true;
      if (report.status === 'complete' && report.cached !== true) {
        try {
          // A self-declared identity is one person's assertion. Caching it
          // would serve their unverified practice details to every later
          // visitor who inspects the same domain.
          if (!selfDeclared) {
            await awaitWithSignal(store.setCachedReport(cacheKey, report, REPORT_CACHE_TTL_MS), controller.signal);
          }
          await awaitWithSignal(store.saveInspection(report.inspectionId || report.reportId, report), controller.signal);
        } catch {
          // Rate limiting and locking have already succeeded durably. A later
          // cache/archive write must not discard a completed, useful report.
          safeLog(logger, 'error', 'practice_access_persistence_failed', { hostKey: hostLogKey });
        }
      }
      if (selfVerificationId) {
        try {
          await awaitWithSignal(store.saveSelfVerification(selfVerificationId, {
            outcome: report.status || 'complete',
            inspectionId: report.inspectionId || report.reportId || '',
            overallScore: report.overallScore ?? null,
          }), controller.signal);
        } catch {
          safeLog(logger, 'error', 'practice_access_self_verification_update_failed', {
            hostKey: hostLogKey, selfVerificationId,
          });
        }
      }
      safeLog(logger, 'info', 'practice_access_complete', {
        hostKey: hostLogKey,
        inspectionId: report.inspectionId || report.reportId,
        status: report.status,
        cache: report.cached === true,
        selfVerified: selfDeclared,
        validationState: report.validation?.state,
        validationConfidence: report.validation?.confidenceScore || null,
        pagesAttempted: report.pages?.attempted || 0,
        pagesSucceeded: report.pages?.succeeded || 0,
        pageFailures: report.pages?.failed || 0,
        actionableFindings: (report.findings || []).filter((finding) => (
          finding.status === 'inadequate' || finding.status === 'fail'
        )).length,
        durationMs: now() - startedAt,
      });
    } catch (error) {
      const output = publicError(error);
      safeLog(logger, 'error', 'practice_access_failed', {
        hostKey: hostLogKey,
        code: output.code,
        durationMs: now() - startedAt,
      });
      if (selfVerificationId) {
        // Keep the declaration visible to administrators even when the
        // inspection it authorised did not finish.
        try {
          await store.saveSelfVerification(selfVerificationId, { outcome: `failed:${output.code}` });
        } catch {
          safeLog(logger, 'error', 'practice_access_self_verification_update_failed', {
            hostKey: hostLogKey, selfVerificationId,
          });
        }
      }
      if (!res.destroyed && !res.writableEnded) {
        if (!streamed && !res.headersSent) sendJson(res, output.status, output);
        else {
          try {
            await writeNdjson(res, {
              type: 'error',
              error: output.error,
              code: output.code,
              retryable: output.retryable,
              status: output.status,
            });
            res.end();
          } catch {
            res.destroy?.();
          }
        }
      }
    } finally {
      clearTimeout(deadline);
      req.removeListener?.('aborted', onClientAbort);
      req.removeListener?.('error', onClientError);
      res.removeListener?.('close', onClientAbort);
      res.removeListener?.('error', onClientError);
      for (const heldLock of heldLocks.reverse()) {
        try {
          await releaseLockWithinDeadline(
            store,
            heldLock.key,
            heldLock.owner,
            lockReleaseTimeoutMs,
          );
        } catch {
          safeLog(logger, 'error', 'practice_access_lock_release_failed', { hostKey: hostLogKey });
        }
      }
    }
  };
}

export default createPracticeAccessHandler();
