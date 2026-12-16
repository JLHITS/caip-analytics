/* global Buffer, process */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from './_lib/firebaseAdmin.js';
import { SELF_VERIFICATION } from './_lib/practiceAccess/constants.js';
import { listMemorySelfVerifications } from './_lib/practiceAccess/store.js';
import { requireAdmin } from './_lib/requireAdmin.js';
import { sendEmail } from './_lib/sendEmail.js';

const EVENTS_COLLECTION = 'practiceAccessEvents';
const FEEDBACK_COLLECTION = 'practiceAccessFeedback';
const SELF_VERIFICATION_COLLECTION = SELF_VERIFICATION.collection;
const SELF_VERIFICATION_LIST_LIMIT = 500;
// Keep the authenticated JSON response comfortably below serverless response
// limits even when every feedback entry contains the maximum permitted text.
const EVENT_LIST_LIMIT = 2_500;
const FEEDBACK_LIST_LIMIT = 300;
const MAX_BODY_BYTES = 24 * 1024;
const FEEDBACK_RECIPIENT = { email: 'jason.gomez@nhs.net', name: 'Jason Gomez' };
const RATE_WINDOW_MS = 10 * 60_000;
const RATE_LIMIT = 180;
const NETWORK_RATE_LIMIT = 600;
const TEXT_FEEDBACK_RATE_LIMIT = 30;
const TEXT_FEEDBACK_RATE_WINDOW_MS = 60 * 60_000;
const EVENT_RETENTION_MS = 400 * 24 * 60 * 60_000;
const FEEDBACK_RETENTION_MS = 730 * 24 * 60 * 60_000;
const NETWORK_HASH_SALT = randomUUID();
const memoryState = {
  events: new Map(),
  feedback: new Map(),
  rates: new Map(),
};

export const PRACTICE_ACCESS_EVENT_TYPES = new Set([
  'tool_opened',
  'inspection_started',
  'inspection_completed',
  'inspection_failed',
  'inspection_cancelled',
  'validation_failed',
  'self_verification_used',
  'report_viewed',
  'report_engaged',
  'scroll_depth',
  'section_viewed',
  'export_used',
  'new_inspection_started',
  'feedback_prompt_shown',
  'feedback_dismissed',
]);

const ID_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;
const ODS_PATTERN = /^[A-Z0-9]{3,20}$/;
const TOKEN_PATTERN = /^[a-z0-9_-]{1,64}$/;
const HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const cleanText = (value, maxLength) => String(value ?? '')
  .replace(/\r/g, '')
  .trim()
  .slice(0, maxLength);

const cleanInline = (value, maxLength) => cleanText(value, maxLength)
  .replace(/[\n\t]+/g, ' ')
  .replace(/\s+/g, ' ');

const cleanId = (value, field) => {
  const result = cleanInline(value, 100);
  if (!ID_PATTERN.test(result)) throw Object.assign(new Error(`${field} is invalid.`), { status: 400 });
  return result;
};

const optionalId = (value, field) => {
  if (value === undefined || value === null || value === '') return '';
  return cleanId(value, field);
};

const cleanToken = (value, maxLength = 64) => {
  const token = cleanInline(value, maxLength).toLowerCase();
  return TOKEN_PATTERN.test(token) ? token : '';
};

const boundedNumber = (value, min, max, { integer = false } = {}) => {
  if (value === '' || value === undefined || value === null) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const bounded = Math.max(min, Math.min(max, number));
  return integer ? Math.round(bounded) : Math.round(bounded * 100) / 100;
};

const cleanDomain = (value) => {
  let domain = cleanInline(value, 253).toLowerCase().replace(/\.$/, '');
  if (!domain) return '';
  try {
    if (domain.includes('://')) domain = new URL(domain).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
  return HOST_PATTERN.test(domain) ? domain : '';
};

const cleanOdsCode = (value) => {
  const code = cleanInline(value, 20).toUpperCase();
  return ODS_PATTERN.test(code) ? code : '';
};

function reportMetadata(body = {}) {
  const metadata = {
    inspectionId: optionalId(body.inspectionId, 'inspectionId'),
    odsCode: cleanOdsCode(body.odsCode),
    practiceName: cleanInline(body.practiceName, 300),
    domain: cleanDomain(body.domain),
    status: cleanToken(body.status),
    scoreBand: cleanInline(body.scoreBand, 50),
    ruleSetVersion: cleanInline(body.ruleSetVersion, 32),
    section: cleanToken(body.section),
    errorCode: cleanToken(body.errorCode),
    exportFormat: cleanToken(body.exportFormat, 32),
    source: cleanToken(body.source, 32),
    deviceClass: cleanToken(body.deviceClass, 16),
    overallScore: boundedNumber(body.overallScore, 0, 100),
    durationSeconds: boundedNumber(body.durationSeconds, 0, 86_400, { integer: true }),
    scrollDepth: boundedNumber(body.scrollDepth, 0, 100, { integer: true }),
    pagesAttempted: boundedNumber(body.pagesAttempted, 0, 100, { integer: true }),
    pagesSucceeded: boundedNumber(body.pagesSucceeded, 0, 100, { integer: true }),
    findingsCount: boundedNumber(body.findingsCount, 0, 1_000, { integer: true }),
    priorityActionsCount: boundedNumber(body.priorityActionsCount, 0, 1_000, { integer: true }),
  };

  if (typeof body.cached === 'boolean') metadata.cached = body.cached;
  return Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== '' && value !== null));
}

export function normalizeEventPayload(body = {}, { randomId = randomUUID } = {}) {
  const eventType = cleanToken(body.eventType);
  if (!PRACTICE_ACCESS_EVENT_TYPES.has(eventType)) {
    throw Object.assign(new Error('eventType is not supported.'), { status: 400 });
  }
  return {
    eventId: body.eventId ? cleanId(body.eventId, 'eventId') : randomId(),
    eventType,
    visitorId: cleanId(body.visitorId, 'visitorId'),
    sessionId: cleanId(body.sessionId, 'sessionId'),
    ...reportMetadata(body),
  };
}

export function normalizeFeedbackPayload(body = {}) {
  const usefulness = cleanToken(body.usefulness);
  if (!['useful', 'not_useful'].includes(usefulness)) {
    throw Object.assign(new Error('usefulness must be useful or not_useful.'), { status: 400 });
  }
  return {
    feedbackId: cleanId(body.feedbackId, 'feedbackId'),
    visitorId: cleanId(body.visitorId, 'visitorId'),
    sessionId: cleanId(body.sessionId, 'sessionId'),
    usefulness,
    feedback: cleanText(body.feedback, 4_000),
    ...reportMetadata(body),
  };
}

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function feedbackEmail(feedback) {
  const rating = feedback.usefulness === 'useful' ? 'Useful' : 'Not useful';
  const subject = `[CAIP.app] Practice Website Inspector feedback - ${rating}`;
  const rows = [
    ['Rating', rating],
    ['Practice', feedback.practiceName || 'Not recorded'],
    ['ODS code', feedback.odsCode || 'Not recorded'],
    ['Website domain', feedback.domain || 'Not recorded'],
    ['Inspection ID', feedback.inspectionId || 'Not recorded'],
    ['Anonymous browser ID', feedback.visitorId],
  ].map(([label, value]) => `<tr><th style="padding:6px 10px;text-align:left;border-bottom:1px solid #e2e8f0;color:#334155">${escapeHtml(label)}</th><td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#475569">${escapeHtml(value)}</td></tr>`).join('');

  return {
    to: FEEDBACK_RECIPIENT,
    subject,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a"><h2 style="color:#005eb8">Practice Website Inspector feedback</h2><table style="border-collapse:collapse;margin-bottom:18px">${rows}</table><h3>Anonymous feedback</h3><div style="white-space:pre-wrap;border:1px solid #e2e8f0;border-radius:8px;padding:12px;background:#f8fafc">${escapeHtml(feedback.feedback)}</div><p style="font-size:12px;color:#64748b">This message contains no account identity, IP address or full browser user-agent.</p></div>`,
    text: `Practice Website Inspector feedback\n\nRating: ${rating}\nPractice: ${feedback.practiceName || 'Not recorded'}\nODS code: ${feedback.odsCode || 'Not recorded'}\nWebsite domain: ${feedback.domain || 'Not recorded'}\nInspection ID: ${feedback.inspectionId || 'Not recorded'}\nAnonymous browser ID: ${feedback.visitorId}\n\nFeedback:\n${feedback.feedback}`,
    headers: { 'X-CAIP-Feedback-ID': feedback.feedbackId },
  };
}

function parseBody(req) {
  const contentLength = Number(req.headers?.['content-length'] || 0);
  if (contentLength > MAX_BODY_BYTES) {
    throw Object.assign(new Error('Request body is too large.'), { status: 413 });
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Request body is too large.'), { status: 413 });
    }
    try {
      return JSON.parse(req.body || '{}');
    } catch {
      throw Object.assign(new Error('Invalid JSON request body.'), { status: 400 });
    }
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BODY_BYTES) {
    throw Object.assign(new Error('Request body is too large.'), { status: 413 });
  }
  return body;
}

function assertSameOrigin(req) {
  const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    throw Object.assign(new Error('Content-Type must be application/json.'), { status: 415 });
  }

  const fetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite && !['same-origin', 'same-site', 'none'].includes(fetchSite)) {
    throw Object.assign(new Error('Cross-site requests are not accepted.'), { status: 403 });
  }

  const origin = cleanInline(req.headers?.origin, 500);
  const host = cleanInline(req.headers?.['x-forwarded-host'] || req.headers?.host, 300).toLowerCase();
  if (origin && host) {
    let originHost = '';
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      throw Object.assign(new Error('Request origin is invalid.'), { status: 403 });
    }
    if (originHost !== host) throw Object.assign(new Error('Cross-origin requests are not accepted.'), { status: 403 });
  }
}

function readNetworkAddress(req) {
  const raw = req.headers?.['x-vercel-forwarded-for']
    || req.headers?.['x-forwarded-for']
    || req.headers?.['x-real-ip']
    || req.socket?.remoteAddress
    || 'unknown';
  return String(raw).split(',')[0].trim().slice(0, 128);
}

const memoryNetworkRateKey = (address) => createHash('sha256')
  .update(`${NETWORK_HASH_SALT}:${address}`)
  .digest('hex');

function consumeRateBucket(key, limit, windowMs, now) {
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const bucketKey = `${key}:${windowStart}`;
  const current = memoryState.rates.get(bucketKey) || { count: 0, expiresAt: windowStart + windowMs * 2 };
  if (current.count >= limit) {
    throw Object.assign(new Error('Too many analytics requests. Please try again shortly.'), {
      status: 429,
      retryAfterSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1_000)),
    });
  }
  current.count += 1;
  memoryState.rates.set(bucketKey, current);
}

function consumeMemoryRate(visitorId, networkKey, hasTextFeedback, now = Date.now()) {
  if (memoryState.rates.size > 5_000) {
    for (const [key, value] of memoryState.rates) {
      if (value.expiresAt <= now) memoryState.rates.delete(key);
    }
  }
  consumeRateBucket(`visitor:${visitorId}`, RATE_LIMIT, RATE_WINDOW_MS, now);
  consumeRateBucket(`network:${networkKey}`, NETWORK_RATE_LIMIT, RATE_WINDOW_MS, now);
  if (hasTextFeedback) {
    consumeRateBucket(`feedback:${networkKey}`, TEXT_FEEDBACK_RATE_LIMIT, TEXT_FEEDBACK_RATE_WINDOW_MS, now);
  }
}

async function consumeDurableTextFeedbackRate({
  db,
  networkAddress,
  salt,
  now,
  timestampFromMillis,
  limit = TEXT_FEEDBACK_RATE_LIMIT,
}) {
  if (!db) return;
  if (!salt) throw Object.assign(new Error('Practice Website Inspector feedback rate limiting is not configured.'), { status: 503 });

  const windowStart = Math.floor(now / TEXT_FEEDBACK_RATE_WINDOW_MS) * TEXT_FEEDBACK_RATE_WINDOW_MS;
  const subject = createHmac('sha256', salt)
    .update(`practice-access-feedback:${networkAddress || 'unknown'}`)
    .digest('hex');
  const documentId = createHash('sha256').update(`${subject}:${windowStart}`).digest('hex');
  const ref = db.collection('practiceAccessRateLimits').doc(documentId);
  const result = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const count = snapshot.exists ? Number(snapshot.data()?.count || 0) : 0;
    if (count >= limit) return false;
    transaction.set(ref, {
      count: count + 1,
      windowStart: timestampFromMillis(windowStart),
      expiresAt: timestampFromMillis(windowStart + TEXT_FEEDBACK_RATE_WINDOW_MS * 2),
    }, { merge: true });
    return true;
  });
  if (!result) {
    throw Object.assign(new Error('Too many written feedback requests. Please try again later.'), {
      status: 429,
      retryAfterSeconds: Math.max(1, Math.ceil((windowStart + TEXT_FEEDBACK_RATE_WINDOW_MS - now) / 1_000)),
    });
  }
}

function isProductionDeployment() {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV === 'production';
  return process.env.NODE_ENV === 'production';
}

function resolveDb(getDb, production) {
  try {
    const db = getDb();
    if (db) return db;
  } catch (error) {
    if (production) throw error;
  }
  if (production) throw new Error('Durable Practice Website Inspector analytics storage is not configured.');
  return null;
}

const isAlreadyExists = (error) => error?.code === 6
  || error?.code === 'already-exists'
  || /already exists/i.test(String(error?.message || ''));

const timestampToIso = (value) => {
  const date = value?.toDate?.() || (value instanceof Date ? value : null);
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};

function serialiseSnapshot(snapshot) {
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      createdAt: timestampToIso(data.createdAt),
      updatedAt: timestampToIso(data.updatedAt),
      emailedAt: timestampToIso(data.emailedAt),
      emailClaimedAt: timestampToIso(data.emailClaimedAt),
      expiresAt: timestampToIso(data.expiresAt),
    };
  });
}

async function listAdminData(db) {
  if (!db) {
    const newest = (values, limit) => [...values]
      .sort((left, right) => (right.createdAt || 0) - (left.createdAt || 0))
      .slice(0, limit)
      .map((item) => ({
        ...item,
        createdAt: timestampToIso(item.createdAt),
        updatedAt: timestampToIso(item.updatedAt),
        emailedAt: timestampToIso(item.emailedAt),
        emailClaimedAt: timestampToIso(item.emailClaimedAt),
      }));
    return {
      events: newest(memoryState.events.values(), EVENT_LIST_LIMIT),
      feedback: newest(memoryState.feedback.values(), FEEDBACK_LIST_LIMIT),
      selfVerifications: newest(listMemorySelfVerifications(SELF_VERIFICATION_LIST_LIMIT), SELF_VERIFICATION_LIST_LIMIT),
      truncated: {
        events: memoryState.events.size > EVENT_LIST_LIMIT,
        feedback: memoryState.feedback.size > FEEDBACK_LIST_LIMIT,
        selfVerifications: false,
      },
      volatile: true,
    };
  }
  const [eventSnapshot, feedbackSnapshot, selfVerificationSnapshot] = await Promise.all([
    db.collection(EVENTS_COLLECTION).orderBy('createdAt', 'desc').limit(EVENT_LIST_LIMIT + 1).get(),
    db.collection(FEEDBACK_COLLECTION).orderBy('createdAt', 'desc').limit(FEEDBACK_LIST_LIMIT + 1).get(),
    db.collection(SELF_VERIFICATION_COLLECTION).orderBy('createdAt', 'desc')
      .limit(SELF_VERIFICATION_LIST_LIMIT + 1).get(),
  ]);
  return {
    events: serialiseSnapshot({ docs: eventSnapshot.docs.slice(0, EVENT_LIST_LIMIT) }),
    feedback: serialiseSnapshot({ docs: feedbackSnapshot.docs.slice(0, FEEDBACK_LIST_LIMIT) }),
    // Self-verification records are the abuse-review trail for inspections that
    // bypassed automated matching. They intentionally include the request IP
    // address and are only ever returned to an authenticated administrator.
    selfVerifications: serialiseSnapshot({
      docs: selfVerificationSnapshot.docs.slice(0, SELF_VERIFICATION_LIST_LIMIT),
    }),
    truncated: {
      events: eventSnapshot.docs.length > EVENT_LIST_LIMIT,
      feedback: feedbackSnapshot.docs.length > FEEDBACK_LIST_LIMIT,
      selfVerifications: selfVerificationSnapshot.docs.length > SELF_VERIFICATION_LIST_LIMIT,
    },
  };
}

async function storeEvent(db, event, serverTimestamp, timestampFromMillis, now) {
  if (!db) {
    const duplicate = memoryState.events.has(event.eventId);
    if (!duplicate) memoryState.events.set(event.eventId, {
      ...event, schemaVersion: 1, createdAt: new Date(now()), expiresAt: new Date(now() + EVENT_RETENTION_MS),
    });
    return duplicate;
  }
  const ref = db.collection(EVENTS_COLLECTION).doc(event.eventId);
  try {
    await ref.create({
      ...event,
      schemaVersion: 1,
      createdAt: serverTimestamp(),
      expiresAt: timestampFromMillis(now() + EVENT_RETENTION_MS),
    });
    return false;
  } catch (error) {
    if (isAlreadyExists(error)) return true;
    throw error;
  }
}

async function upsertFeedback(db, feedback, serverTimestamp, timestampFromMillis, nowMillis) {
  if (!db) {
    const existing = memoryState.feedback.get(feedback.feedbackId);
    if (existing && existing.visitorId !== feedback.visitorId) {
      throw Object.assign(new Error('This feedback response belongs to another anonymous browser.'), { status: 409 });
    }
    const existingText = cleanText(existing?.feedback, 4_000);
    const nextText = feedback.feedback || existingText;
    const shouldEmail = Boolean(nextText && !existing?.emailedAt
      && (!existing?.emailClaimedAt || existing?.emailStatus === 'failed'));
    const now = new Date(nowMillis());
    const record = {
      ...existing,
      ...feedback,
      feedback: nextText,
      hasText: Boolean(nextText),
      schemaVersion: 1,
      createdAt: existing?.createdAt || now,
      expiresAt: existing?.expiresAt || new Date(nowMillis() + FEEDBACK_RETENTION_MS),
      updatedAt: now,
      ...(shouldEmail ? { emailStatus: 'sending', emailClaimedAt: now } : {}),
      ...(!existing && !shouldEmail ? { emailStatus: 'not_requested' } : {}),
    };
    memoryState.feedback.set(feedback.feedbackId, record);
    memoryState.events.set(`feedback_${feedback.feedbackId}`, {
      eventId: `feedback_${feedback.feedbackId}`,
      eventType: 'feedback_submitted',
      visitorId: feedback.visitorId,
      sessionId: feedback.sessionId,
      usefulness: feedback.usefulness,
      hasText: Boolean(nextText),
      ...reportMetadata(feedback),
      schemaVersion: 1,
      createdAt: existing?.createdAt || now,
      expiresAt: existing?.expiresAt || new Date(nowMillis() + EVENT_RETENTION_MS),
      updatedAt: now,
    });
    return {
      shouldEmail,
      created: !existing,
      storedFeedback: { ...record },
      markEmailSent: async () => {
        Object.assign(record, { emailStatus: 'sent', emailedAt: new Date(), updatedAt: new Date() });
      },
      markEmailFailed: async (message) => {
        Object.assign(record, {
          emailStatus: 'failed', emailError: cleanInline(message, 300), emailClaimedAt: null, updatedAt: new Date(),
        });
      },
    };
  }

  const ref = db.collection(FEEDBACK_COLLECTION).doc(feedback.feedbackId);
  const eventRef = db.collection(EVENTS_COLLECTION).doc(`feedback_${feedback.feedbackId}`);
  let shouldEmail = false;
  let created = false;
  let storedFeedback = feedback;

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const existing = snapshot.exists ? snapshot.data() : null;
    if (existing && existing.visitorId !== feedback.visitorId) {
      throw Object.assign(new Error('This feedback response belongs to another anonymous browser.'), { status: 409 });
    }

    const existingText = cleanText(existing?.feedback, 4_000);
    const nextText = feedback.feedback || existingText;
    shouldEmail = Boolean(nextText && !existing?.emailedAt
      && (!existing?.emailClaimedAt || existing?.emailStatus === 'failed'));
    created = !existing;

    const next = {
      ...feedback,
      feedback: nextText,
      hasText: Boolean(nextText),
      schemaVersion: 1,
      updatedAt: serverTimestamp(),
      ...(existing ? {} : { createdAt: serverTimestamp() }),
      ...(existing ? {} : { expiresAt: timestampFromMillis(nowMillis() + FEEDBACK_RETENTION_MS) }),
      ...(shouldEmail ? { emailStatus: 'sending', emailClaimedAt: serverTimestamp() }
        : (!existing ? { emailStatus: 'not_requested' } : {})),
    };
    transaction.set(ref, next, { merge: true });
    storedFeedback = { ...existing, ...next, feedback: nextText };

    const event = {
      eventId: `feedback_${feedback.feedbackId}`,
      eventType: 'feedback_submitted',
      visitorId: feedback.visitorId,
      sessionId: feedback.sessionId,
      usefulness: feedback.usefulness,
      hasText: Boolean(nextText),
      ...reportMetadata(feedback),
      schemaVersion: 1,
      updatedAt: serverTimestamp(),
      ...(existing ? {} : { createdAt: serverTimestamp() }),
      ...(existing ? {} : { expiresAt: timestampFromMillis(nowMillis() + EVENT_RETENTION_MS) }),
    };
    transaction.set(eventRef, event, { merge: true });
  });

  return {
    shouldEmail,
    created,
    storedFeedback,
    markEmailSent: () => ref.set({
      emailStatus: 'sent', emailedAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }, { merge: true }),
    markEmailFailed: (message) => ref.set({
      emailStatus: 'failed',
      emailError: cleanInline(message, 300),
      emailClaimedAt: null,
      updatedAt: serverTimestamp(),
    }, { merge: true }),
  };
}

export function createPracticeAccessEventsHandler({
  getDb = getAdminDb,
  requireAdminFn = requireAdmin,
  sendEmailFn = sendEmail,
  serverTimestamp = () => FieldValue.serverTimestamp(),
  randomId = randomUUID,
  isProduction = isProductionDeployment,
  timestampFromMillis = (value) => Timestamp.fromMillis(value),
  now = () => Date.now(),
  rateLimitSalt = process.env.PRACTICE_ACCESS_RATE_LIMIT_SALT,
  textFeedbackRateLimit = TEXT_FEEDBACK_RATE_LIMIT,
} = {}) {
  return async function practiceAccessEventsHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    try {
      if (req.method === 'GET') {
        if (!await requireAdminFn(req, res)) return;
        return res.status(200).json(await listAdminData(resolveDb(getDb, isProduction())));
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.' });
      }

      assertSameOrigin(req);
      const body = parseBody(req);
      const identity = body.type === 'feedback'
        ? normalizeFeedbackPayload(body)
        : (body.type === 'event' ? normalizeEventPayload(body, { randomId }) : null);
      if (!identity) return res.status(400).json({ error: 'type must be event or feedback.' });
      const networkAddress = readNetworkAddress(req);
      consumeMemoryRate(
        identity.visitorId,
        memoryNetworkRateKey(networkAddress),
        body.type === 'feedback' && Boolean(identity.feedback),
        now(),
      );
      const db = resolveDb(getDb, isProduction());
      if (body.type === 'feedback' && identity.feedback) {
        await consumeDurableTextFeedbackRate({
          db,
          networkAddress,
          salt: rateLimitSalt,
          now: now(),
          timestampFromMillis,
          limit: textFeedbackRateLimit,
        });
      }

      if (body.type === 'feedback') {
        const feedback = identity;
        const { shouldEmail, created, storedFeedback, markEmailSent, markEmailFailed } = await upsertFeedback(
          db, feedback, serverTimestamp, timestampFromMillis, now,
        );
        let emailSent = false;
        let emailError = null;

        if (shouldEmail) {
          try {
            await sendEmailFn(feedbackEmail(storedFeedback));
            emailSent = true;
          } catch (error) {
            emailError = error;
            console.error('Practice Website Inspector feedback email failed:', error?.message || error);
            await markEmailFailed(error?.message || 'Email delivery failed.').catch(() => {});
          }
          if (emailSent) {
            // If this metadata update fails, leave the original `sending`
            // claim intact. Retrying the request then cannot send a duplicate.
            await markEmailSent().catch((error) => {
              console.error('Practice Website Inspector feedback email status update failed:', error?.message || error);
            });
          }
        }

        if (emailError) {
          return res.status(503).json({
            error: 'Your comment was saved, but its email notification could not be delivered. Please retry.',
            stored: true,
            retryable: true,
          });
        }

        return res.status(created ? 201 : 200).json({ ok: true, stored: true, emailSent });
      }

      const event = identity;
      const duplicate = await storeEvent(db, event, serverTimestamp, timestampFromMillis, now);
      return res.status(duplicate ? 200 : 201).json({ ok: true, duplicate });
    } catch (error) {
      const status = Number(error?.status) || 500;
      if (status === 429 && error.retryAfterSeconds) res.setHeader('Retry-After', String(error.retryAfterSeconds));
      if (status >= 500) console.error('Practice Website Inspector analytics error:', error?.message || error);
      return res.status(status).json({
        error: status >= 500 ? 'Practice Website Inspector analytics could not be recorded.' : error.message,
      });
    }
  };
}

export function clearMemoryPracticeAccessAnalytics() {
  Object.values(memoryState).forEach((map) => map.clear());
}

export default createPracticeAccessEventsHandler();
