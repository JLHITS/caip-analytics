// What visitors do in the Practice Website Inspector, and what they think of it.
//
//   POST /api/practice-access-events { type: 'event', … }      something a visitor did
//   POST /api/practice-access-events { type: 'feedback', … }   whether their report was useful
//   GET  /api/practice-access-events?from=…&to=…               the figures, for administrators

/* global Buffer */
import { isFromThisSite, requireAdmin } from './_lib/auth/guards.js';
import { getDb } from './_lib/db/client.js';
import { feedbackEmail } from './_lib/practiceAccess/feedbackEmail.js';
import { inspectorFigures } from './_lib/practiceAccess/figures.js';
import {
  UsageError, claimFeedbackEmail, finishFeedbackEmail, readEvent, readFeedback, saveEvents, saveFeedback,
} from './_lib/practiceAccess/usage.js';
import { countUse, visitorKey } from './_lib/rateLimits.js';
import { sendEmail } from './_lib/sendEmail.js';

const MAX_BODY_BYTES = 24 * 1024;
const MINUTE = 60;
const TOO_MANY = 'Too many analytics requests. Please try again shortly.';
const TOO_MANY_COMMENTS = 'Too many written feedback requests. Please try again later.';

// Many NHS staff share one address, so what it may send is generous.
const limitsFor = (req, { visitor_id: browser, comment }) => [
  { key: `inspector:visitor:${visitorKey(req)}`, limit: 600, seconds: 10 * MINUTE, refusal: TOO_MANY },
  { key: `inspector:browser:${browser}`, limit: 180, seconds: 10 * MINUTE, refusal: TOO_MANY },
  ...(comment ? [{ key: `inspector:comments:${visitorKey(req)}`, limit: 30, seconds: 60 * MINUTE, refusal: TOO_MANY_COMMENTS }] : []),
];

async function countRequest(db, limits) {
  for (const { key, refusal, ...rule } of limits) {
    const { allowed, retryAfter } = await countUse(db, key, rule);
    if (!allowed) throw new UsageError(refusal, { status: 429, retryAfter });
  }
}

function readBody(req) {
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    throw new UsageError('Content-Type must be application/json.', { status: 415 });
  }
  const body = req.body || {};
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) {
    throw new UsageError('Request body is too large.', { status: 413 });
  }
  return body;
}

/** A day such as 2026-12-31, or null if there is none. */
const readDay = (value) => {
  if (!value) return null;
  if (/^\d{4}-\d\d-\d\d$/.test(value) && new Date(value).toJSON()?.startsWith(value)) return value;
  throw new UsageError('Choose a valid reporting period.');
};

async function recordEvent(db, req, body) {
  const event = readEvent(body);
  await countRequest(db, limitsFor(req, event));
  const isNew = await saveEvents(db, [event]) === 1;
  return { status: isNew ? 201 : 200, answer: { ok: true, duplicate: !isNew } };
}

async function recordFeedback(db, req, body, send) {
  const feedback = readFeedback(body);
  await countRequest(db, limitsFor(req, feedback));
  const isNew = await saveFeedback(db, feedback);

  const toEmail = await claimFeedbackEmail(db, feedback.id);
  if (toEmail) {
    try {
      await send(feedbackEmail(toEmail));
    } catch (error) {
      console.error('Inspector feedback could not be emailed:', error);
      await finishFeedbackEmail(db, feedback.id, error.message || 'Email delivery failed.');
      return {
        status: 503,
        answer: {
          error: 'Your comment was saved, but its email notification could not be delivered. Please retry.',
          stored: true,
          retryable: true,
        },
      };
    }
    // If this fails it stays marked as being sent, so that nobody sends it twice.
    await finishFeedbackEmail(db, feedback.id).catch((error) => {
      console.error('Inspector feedback was emailed, but could not be marked as sent:', error);
    });
  }
  return { status: isNew ? 201 : 200, answer: { ok: true, stored: true, emailSent: Boolean(toEmail) } };
}

export function createPracticeAccessEventsHandler({ send = sendEmail } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (req.method === 'GET') {
        if (!await requireAdmin(req, res)) return undefined;
        const period = { from: readDay(req.query?.from), to: readDay(req.query?.to) };
        return res.status(200).json(await inspectorFigures(getDb(), period));
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.' });
      }
      if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });

      const body = readBody(req);
      if (!['event', 'feedback'].includes(body.type)) throw new UsageError('type must be event or feedback.');
      const record = body.type === 'event' ? recordEvent : recordFeedback;
      const { status, answer } = await record(getDb(), req, body, send);
      return res.status(status).json(answer);
    } catch (error) {
      if (error instanceof UsageError) {
        if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Inspector analytics request failed:', error);
      return res.status(500).json({
        error: req.method === 'GET'
          ? 'The inspector’s activity could not be read. Please try again.'
          : 'Practice Website Inspector analytics could not be recorded.',
      });
    }
  };
}

export default createPracticeAccessEventsHandler();
