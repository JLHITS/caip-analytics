// Monthly CAIP Analyses, for the people who receive them.
//
//   GET  /api/caip-schedule?odsCode=A81002      whether anyone receives this practice's, and how this month's is coming on
//   GET  /api/caip-schedule?unsubscribe=TOKEN   the link in every email, which opens a page that asks first
//   POST /api/caip-schedule?unsubscribe=TOKEN   one-click unsubscribe, sent by a mail client (RFC 8058)
//   POST /api/caip-schedule { action, … }       see ACTIONS below

import { isFromThisSite } from './_lib/auth/guards.js';
import { refreshAnalysisIndex, scheduleStatus } from './_lib/caipAnalysisIndex.js';
import { scheduleCodeEmail, scheduleUnsubscribeUrl, scheduleWelcomeEmail } from './_lib/caipScheduleEmails.js';
import {
  CODE_MINUTES,
  ODS_CODE_PATTERN,
  confirmSubscription,
  createSubscriptionCode,
  practicesFollowed,
  unsubscribe,
} from './_lib/caipScheduleStore.js';
import { createCaipScheduler } from './_lib/caipScheduler.js';
import { getDb } from './_lib/db/client.js';
import { NHS_NET_OR_UK_EMAIL_ERROR, isNhsNetOrUkEmail } from './_lib/nhsEmail.js';
import { countUse, visitorKey } from './_lib/rateLimits.js';
import { getAppUrl, isEmailConfigured, sendEmail } from './_lib/sendEmail.js';
import { keyedHash } from './_lib/serverSecret.js';

const HOUR = 60 * 60;

export const CODE_LIMITS = (email, visitor) => [
  { key: `analysis-code:${keyedHash('analysis-code', email)}`, limit: 5, seconds: HOUR },
  { key: `analysis-code:visitor:${visitor}`, limit: 20, seconds: HOUR },
  { key: 'analysis-code:everyone', limit: 300, seconds: 24 * HOUR },
];
export const CONFIRM_LIMITS = (visitor) => [
  { key: `analysis-confirm:visitor:${visitor}`, limit: 40, seconds: HOUR },
];

// One address can follow several practices (a PCN manager, say), within reason.
export const MAX_PRACTICES_PER_EMAIL = 20;

/** A problem the person can do something about. */
class ScheduleError extends Error {
  constructor(message, { status = 400, reason } = {}) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

const cleanName = (value) => String(value ?? '').replace(/[<>\s]+/g, ' ').trim().slice(0, 160);

function readRequest({ email, odsCode }) {
  const details = { email: String(email ?? '').trim().toLowerCase(), odsCode: String(odsCode ?? '').trim().toUpperCase() };
  if (!isNhsNetOrUkEmail(details.email)) throw new ScheduleError(NHS_NET_OR_UK_EMAIL_ERROR);
  if (!ODS_CODE_PATTERN.test(details.odsCode)) throw new ScheduleError('Choose a GP practice first.');
  return details;
}

async function checkLimits(db, rules, message) {
  for (const { key, ...rule } of rules) {
    if (!(await countUse(db, key, rule)).allowed) throw new ScheduleError(message, { status: 429 });
  }
}

/** The answer is the same whether or not the address follows the practice already, so nobody can find out who does. */
async function requestCode({ db, req, body, send, appUrl }) {
  const { email, odsCode } = readRequest(body);
  const practiceName = cleanName(body.practiceName) || odsCode;

  const followed = await practicesFollowed(db, email);
  if (!followed.includes(odsCode) && followed.length >= MAX_PRACTICES_PER_EMAIL) {
    throw new ScheduleError(`One address can receive monthly analyses for up to ${MAX_PRACTICES_PER_EMAIL} practices.`);
  }
  await checkLimits(db, CODE_LIMITS(email, visitorKey(req)), 'Too many codes have been requested. Please try again later.');
  const code = await createSubscriptionCode(db, { email, odsCode, practiceName });
  if (!code) {
    throw new ScheduleError('A code was sent less than a minute ago. Check your inbox, or wait a moment and try again.', { status: 429 });
  }
  await send({ to: email, ...scheduleCodeEmail({ appUrl, code, practiceName, odsCode, expiresMinutes: CODE_MINUTES }) });
  return { ok: true, expiresInMinutes: CODE_MINUTES };
}

const CODE_PROBLEMS = {
  'no-code': 'Request a new code, then enter it here.',
  expired: 'That code has expired. Request a new one.',
  locked: 'Too many incorrect attempts. Request a new code.',
  invalid: 'That code isn’t right. Check the email and try again.',
};

async function confirm({ db, req, body, send, scheduler, appUrl }) {
  const { email, odsCode } = readRequest(body);
  const code = String(body.code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw new ScheduleError('Enter the 6-digit code from the email.');
  await checkLimits(db, CONFIRM_LIMITS(visitorKey(req)), 'Too many attempts. Please try again later.');

  const subscription = await confirmSubscription(db, { email, odsCode, code });
  if (!subscription.ok) throw new ScheduleError(CODE_PROBLEMS[subscription.reason], { reason: subscription.reason });
  const { practiceName, wasActive, hasColleagues } = subscription;
  await refreshAnalysisIndex(db);

  // They are signed up by now, so nothing that goes wrong below is theirs to fix.
  const firstAnalysis = await scheduler.welcomeSubscriber({ odsCode, subscriptionId: subscription.id }).catch((error) => {
    console.error('A new subscriber’s first analysis was not arranged:', error);
    return 'next-release';
  });
  if (!wasActive) {
    await send({
      to: email,
      ...scheduleWelcomeEmail({
        appUrl,
        recipient: email,
        practiceName,
        odsCode,
        unsubscribeUrl: scheduleUnsubscribeUrl(appUrl, subscription.unsubscribeToken),
        joinedExisting: hasColleagues,
        firstAnalysis,
      }),
    }).catch((error) => console.error(`A monthly analysis welcome email was not sent (${error.status || error.name}).`));
  }
  return { ok: true, alreadyActive: wasActive, joinedExisting: hasColleagues, firstAnalysis, practiceName };
}

async function stop(db, token) {
  const subscription = await unsubscribe(db, String(token));
  if (!subscription) throw new ScheduleError('This link is invalid or has already been used.', { status: 404 });
  await refreshAnalysisIndex(db);
  return { ok: true, practiceName: subscription.practiceName };
}

const ACTIONS = {
  'request-code': { sendsEmail: true, run: requestCode },
  confirm: { sendsEmail: true, run: confirm },
  // The button on the page an unsubscribe link opens.
  unsubscribe: { run: ({ db, body }) => stop(db, body.token) },
};

export function createCaipScheduleHandler({
  send = sendEmail,
  emailConfigured = isEmailConfigured,
  scheduler = createCaipScheduler({ send }),
  appUrl = getAppUrl(),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    const { unsubscribe: token, odsCode } = req.query || {};
    try {
      if (req.method === 'GET') {
        // Mail filters open links to check them, so a GET never changes anything.
        if (token) return res.redirect(302, `${appUrl}/?caipUnsubscribe=${encodeURIComponent(token)}`);
        if (!ODS_CODE_PATTERN.test(odsCode)) throw new ScheduleError('Choose a GP practice first.');
        return res.status(200).json(await scheduleStatus(odsCode));
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.' });
      }
      // A mail client is another site, and the token is all it needs.
      if (token) return res.status(200).json(await stop(getDb(), token));

      if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });
      const body = req.body || {};
      const action = Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : null;
      if (!action) return res.status(400).json({ error: 'Unknown request.' });
      if (action.sendsEmail && !emailConfigured()) {
        console.error('Monthly analyses cannot be set up: no email provider is configured.');
        return res.status(503).json({ error: 'Monthly analyses can’t be set up right now. Please try again later.' });
      }
      return res.status(200).json(await action.run({ db: getDb(), req, body, send, scheduler, appUrl }));
    } catch (error) {
      if (error instanceof ScheduleError) return res.status(error.status).json({ error: error.message, reason: error.reason });
      console.error('A monthly analysis request failed:', error.status ? `the email provider answered ${error.status}` : error);
      return res.status(502).json({ error: 'Something went wrong. Please try again shortly.' });
    }
  };
}

export default createCaipScheduleHandler();
