import process from 'node:process';
import { getAdminDb } from './_lib/firebaseAdmin.js';
import { getAppUrl, isEmailConfigured, sendEmail } from './_lib/sendEmail.js';
import { NHS_NET_OR_UK_EMAIL_ERROR, isNhsNetOrUkEmail } from './_lib/nhsEmail.js';
import {
  CODE_TTL_MS,
  COLLECTIONS,
  ODS_CODE_PATTERN,
  cancelSubscription,
  confirmSubscription,
  consumeRateLimits,
  findSubscriptionByUnsubscribeToken,
  issueConfirmationCode,
} from './_lib/caipScheduleStore.js';
import { createCaipScheduler } from './_lib/caipScheduler.js';
import { scheduleCodeEmail, scheduleUnsubscribeUrl, scheduleWelcomeEmail } from './_lib/caipScheduleEmails.js';

// Monthly scheduled CAIP Analyses, for practices.
//
//   GET  ?odsCode=A81002                  whether the practice has a schedule (no personal data)
//   GET  ?unsubscribe=TOKEN               email link: hands off to the in-app confirmation page
//   POST ?unsubscribe=TOKEN               RFC 8058 one-click unsubscribe from a mail client
//   POST { action: 'request-code', email, odsCode, practiceName }
//   POST { action: 'confirm', email, odsCode, code }
//   POST { action: 'unsubscribe', token } the in-app confirmation page's button
//
// Codes go only to @nhs.net and nhs.uk inboxes, the same rule as emailed analyses.

const HOUR_MS = 60 * 60_000;

export const CODE_REQUEST_LIMITS = Object.freeze([
  { scope: 'recipient', limit: 5, windowMs: HOUR_MS },
  { scope: 'network', limit: 20, windowMs: HOUR_MS },
  { scope: 'all', limit: 300, windowMs: 24 * HOUR_MS },
]);

export const CONFIRM_LIMITS = Object.freeze([
  { scope: 'network', limit: 40, windowMs: HOUR_MS },
]);

// One address can follow several practices (a PCN manager, say), within reason.
export const MAX_PRACTICES_PER_EMAIL = 20;

const CODE_PATTERN = /^\d{6}$/;
const UNAVAILABLE = 'Monthly analyses can’t be set up right now. Please try again later.';

const CONFIRM_ERRORS = {
  'no-code': 'Request a new code, then enter it here.',
  expired: 'That code has expired. Request a new one.',
  locked: 'Too many incorrect attempts. Request a new code.',
  invalid: 'That code isn’t right. Check the email and try again.',
};

function readNetworkAddress(req) {
  const raw = req.headers?.['x-vercel-forwarded-for']
    || req.headers?.['x-forwarded-for']
    || req.headers?.['x-real-ip']
    || req.socket?.remoteAddress
    || 'unknown';
  return String(raw).split(',')[0].trim().slice(0, 128);
}

function isCrossSite(req) {
  const fetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite && !['same-origin', 'same-site', 'none'].includes(fetchSite)) return true;
  const origin = String(req.headers?.origin || '');
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').toLowerCase();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() !== host;
  } catch {
    return true;
  }
}

const cleanName = value => String(value ?? '').replace(/[\r\n<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);

function parseBody(req) {
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

export function createCaipScheduleHandler({
  getDb = getAdminDb,
  send = sendEmail,
  emailConfigured = isEmailConfigured,
  scheduler = null,
  env = process.env,
  now = Date.now,
  appUrl = getAppUrl(),
  logger = console,
} = {}) {
  const salt = env.CAIP_SCHEDULE_SALT || env.ANALYSIS_EMAIL_RATE_LIMIT_SALT || env.PRACTICE_ACCESS_RATE_LIMIT_SALT || 'caip-schedule';
  const getScheduler = () => scheduler || createCaipScheduler({ getDb, env, send, appUrl, logger });

  async function unsubscribe(db, token, res) {
    const subscription = await findSubscriptionByUnsubscribeToken(db, token);
    if (!subscription) {
      return res.status(404).json({ error: 'This link is invalid or has already been used.' });
    }
    const result = await cancelSubscription(db, { subscriptionId: subscription.id, now: now() });
    return res.status(200).json({ ok: true, practiceName: result.practiceName || subscription.odsCode });
  }

  async function requestCode(db, body, req, res) {
    const email = String(body.email ?? '').trim().toLowerCase();
    const odsCode = String(body.odsCode ?? '').trim().toUpperCase();
    if (!isNhsNetOrUkEmail(email)) return res.status(400).json({ error: NHS_NET_OR_UK_EMAIL_ERROR });
    if (!ODS_CODE_PATTERN.test(odsCode)) return res.status(400).json({ error: 'Choose a GP practice first.' });
    const practiceName = cleanName(body.practiceName) || odsCode;

    const active = await db.collection(COLLECTIONS.subscriptions)
      .where('email', '==', email)
      .where('status', '==', 'active')
      .get();
    const followsThisPractice = active.docs.some(doc => doc.data().odsCode === odsCode);
    if (!followsThisPractice && active.size >= MAX_PRACTICES_PER_EMAIL) {
      return res.status(400).json({ error: `One address can receive monthly analyses for up to ${MAX_PRACTICES_PER_EMAIL} practices.` });
    }

    const rate = await consumeRateLimits(db, CODE_REQUEST_LIMITS, {
      recipient: email,
      network: readNetworkAddress(req),
      all: 'all',
    }, { now: now(), salt });
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Too many codes have been requested. Please try again later.' });
    }

    const issued = await issueConfirmationCode(db, { email, odsCode, practiceName, salt, now: now() });
    if (issued.throttled) {
      res.setHeader('Retry-After', String(issued.retryAfterSeconds));
      return res.status(429).json({ error: 'A code was sent less than a minute ago. Check your inbox, or wait a moment and try again.' });
    }

    const message = scheduleCodeEmail({
      appUrl,
      code: issued.code,
      practiceName,
      odsCode,
      expiresMinutes: Math.round(CODE_TTL_MS / 60_000),
    });
    await send({ to: email, subject: message.subject, html: message.html, text: message.text });
    // The same answer whether or not the address already follows the practice,
    // so the endpoint can't be used to discover who is subscribed.
    return res.status(200).json({ ok: true, expiresInMinutes: Math.round(CODE_TTL_MS / 60_000) });
  }

  async function confirm(db, body, req, res) {
    const email = String(body.email ?? '').trim().toLowerCase();
    const odsCode = String(body.odsCode ?? '').trim().toUpperCase();
    const code = String(body.code ?? '').replace(/\s+/g, '');
    if (!isNhsNetOrUkEmail(email) || !ODS_CODE_PATTERN.test(odsCode)) {
      return res.status(400).json({ error: 'Invalid request.' });
    }
    if (!CODE_PATTERN.test(code)) return res.status(400).json({ error: 'Enter the 6-digit code from the email.' });

    const rate = await consumeRateLimits(db, CONFIRM_LIMITS, { network: readNetworkAddress(req) }, { now: now(), salt });
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
    }

    const result = await confirmSubscription(db, { email, odsCode, code, salt, now: now() });
    if (!result.ok) {
      return res.status(400).json({ error: CONFIRM_ERRORS[result.reason] || CONFIRM_ERRORS.invalid, reason: result.reason });
    }

    let firstAnalysis = 'next-release';
    try {
      firstAnalysis = await getScheduler().onSubscriptionConfirmed({ odsCode, subscriptionId: result.subscriptionId });
    } catch (error) {
      logger.error('CAIP schedule: could not arrange the first analysis:', error.message);
    }

    if (!result.alreadyActive) {
      try {
        const message = scheduleWelcomeEmail({
          appUrl,
          recipient: email,
          practiceName: result.practiceName,
          odsCode,
          unsubscribeUrl: scheduleUnsubscribeUrl(appUrl, result.unsubscribeToken),
          joinedExisting: result.joinedExisting,
          firstAnalysis,
        });
        await send({ to: email, subject: message.subject, html: message.html, text: message.text });
      } catch (error) {
        logger.error('CAIP schedule welcome email failed:', error.message);
      }
    }

    return res.status(200).json({
      ok: true,
      alreadyActive: result.alreadyActive,
      joinedExisting: result.joinedExisting,
      firstAnalysis,
      practiceName: result.practiceName,
    });
  }

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    const unsubscribeToken = typeof req.query?.unsubscribe === 'string' ? req.query.unsubscribe : null;

    if (req.method === 'GET') {
      // An emailed link was opened, or scanned by a mail filter. Never act on a
      // GET: hand off to the app, where a person confirms with a click.
      if (unsubscribeToken) {
        return res.redirect(302, `${appUrl}/?caipUnsubscribe=${encodeURIComponent(unsubscribeToken)}`);
      }
      const odsCode = String(req.query?.odsCode ?? '').trim().toUpperCase();
      if (!ODS_CODE_PATTERN.test(odsCode)) return res.status(400).json({ error: 'A practice ODS code is required.' });
      try {
        return res.status(200).json(await getScheduler().getPracticeStatus(odsCode));
      } catch (error) {
        logger.error('CAIP schedule status failed:', error.message);
        return res.status(503).json({ error: UNAVAILABLE });
      }
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    let db;
    try {
      db = getDb();
    } catch (error) {
      logger.error('CAIP schedule: Firestore is unavailable.', error.message);
      return res.status(503).json({ error: UNAVAILABLE });
    }

    try {
      // RFC 8058 one-click: the mail client POSTs to the List-Unsubscribe URL.
      if (unsubscribeToken) return await unsubscribe(db, unsubscribeToken, res);

      if (!String(req.headers?.['content-type'] || '').toLowerCase().startsWith('application/json')) {
        return res.status(415).json({ error: 'Content-Type must be application/json.' });
      }
      if (isCrossSite(req)) return res.status(403).json({ error: 'Cross-site requests are not accepted.' });
      const body = parseBody(req);
      if (!body) return res.status(400).json({ error: 'Invalid request.' });

      if (body.action === 'unsubscribe') return await unsubscribe(db, String(body.token ?? ''), res);

      if (!emailConfigured()) {
        logger.error('CAIP schedule: no email provider is configured.');
        return res.status(503).json({ error: UNAVAILABLE });
      }
      if (body.action === 'request-code') return await requestCode(db, body, req, res);
      if (body.action === 'confirm') return await confirm(db, body, req, res);
      return res.status(400).json({ error: 'Unknown action.' });
    } catch (error) {
      logger.error('CAIP schedule request failed:', error.message);
      return res.status(502).json({ error: 'Something went wrong. Please try again shortly.' });
    }
  };
}

export default createCaipScheduleHandler();
