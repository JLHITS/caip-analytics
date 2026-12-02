import process from 'node:process';
import { createHmac } from 'node:crypto';
import { getAdminDb } from './_lib/firebaseAdmin.js';
import { getAppUrl, isEmailConfigured, sendEmail } from './_lib/sendEmail.js';
import { NHS_NET_OR_UK_EMAIL_ERROR, isNhsNetOrUkEmail } from './_lib/nhsEmail.js';
import { analysisEmail } from './_lib/analysisEmail.js';
import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';

// Emails a saved CAIP Analysis to an @nhs.net or nhs.uk inbox.
//
// The browser names the analysis (practice + cache key) and supplies only the
// figures shown beside it. The analysis text is always read from Firestore, so
// the email matches what the app shows for that practice.

const ANALYSES_COLLECTION = 'caip-analyses';
const RATE_LIMIT_COLLECTION = 'analysisEmailRateLimits';
const HOUR_MS = 60 * 60_000;

// Recipients are limited to NHS inboxes, but saved analyses are publicly
// writable, so sends are also capped durably: per mailbox so no one can be
// flooded, per network (generous, because whole NHS sites often share one
// public IP) and overall as a ceiling on any distributed misuse.
export const ANALYSIS_EMAIL_RATE_LIMITS = Object.freeze([
  { scope: 'recipient', limit: 5, windowMs: HOUR_MS },
  { scope: 'network', limit: 30, windowMs: HOUR_MS },
  { scope: 'all', limit: 500, windowMs: 24 * HOUR_MS },
]);

// A practice ODS code, or a PCN's dashboard code such as PCN-U00351.
const ODS_CODE = /^(?:PCN-)?[A-Z0-9]{3,10}$/;
const CACHE_KEY = /^[A-Za-z0-9_ -]{1,80}$/;
const DATA_MONTH = /^[A-Z][a-z]+ \d{4}$/;
const MAX_EVIDENCE = 40;

const UNAVAILABLE_ERROR = 'Emailing analyses is not available right now. Please try again later.';
const SEND_ERROR = 'The email could not be sent. Please try again shortly.';

// Mirrors getDocumentId in src/utils/caipAnalysisStorage.js.
const analysisDocumentId = (odsCode, cacheKey) => `${odsCode}_${cacheKey.replace(/\s+/g, '_')}`;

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

/**
 * Count this send against every limit in one transaction, or refuse it if any
 * limit is already reached. Subjects are HMAC-hashed so the collection never
 * holds a raw address or IP.
 */
async function consumeRateLimits(db, subjects, { now, salt }) {
  const entries = ANALYSIS_EMAIL_RATE_LIMITS.map(rule => {
    const windowStart = Math.floor(now / rule.windowMs) * rule.windowMs;
    const id = createHmac('sha256', salt)
      .update(`${rule.scope}:${subjects[rule.scope]}:${windowStart}`)
      .digest('hex');
    return { rule, windowStart, ref: db.collection(RATE_LIMIT_COLLECTION).doc(id) };
  });

  return db.runTransaction(async (transaction) => {
    const snapshots = await Promise.all(entries.map(({ ref }) => transaction.get(ref)));
    const counts = snapshots.map(snapshot => (snapshot.exists ? Number(snapshot.data()?.count || 0) : 0));
    const blocked = entries.find((entry, index) => counts[index] >= entry.rule.limit);
    if (blocked) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((blocked.windowStart + blocked.rule.windowMs - now) / 1000)),
      };
    }
    entries.forEach(({ rule, windowStart, ref }, index) => {
      transaction.set(ref, {
        scope: rule.scope,
        count: counts[index] + 1,
        windowStart: new Date(windowStart),
        expiresAt: new Date(windowStart + rule.windowMs * 2),
      });
    });
    return { allowed: true };
  });
}

export function createAnalysisEmailHandler({
  getDb = getAdminDb,
  send = sendEmail,
  emailConfigured = isEmailConfigured,
  env = process.env,
  now = Date.now,
  logger = console,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!String(req.headers?.['content-type'] || '').toLowerCase().startsWith('application/json')) {
      return res.status(415).json({ error: 'Content-Type must be application/json.' });
    }
    if (isCrossSite(req)) {
      return res.status(403).json({ error: 'Cross-site requests are not accepted.' });
    }

    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch { /* handled below */ }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Invalid request.' });
    }

    const to = String(body.to ?? '').trim().toLowerCase();
    if (!isNhsNetOrUkEmail(to)) {
      return res.status(400).json({ error: NHS_NET_OR_UK_EMAIL_ERROR });
    }
    const odsCode = String(body.odsCode ?? '').trim().toUpperCase();
    const cacheKey = String(body.cacheKey ?? '').trim();
    if (!ODS_CODE.test(odsCode) || !CACHE_KEY.test(cacheKey)) {
      return res.status(400).json({ error: 'Open a practice’s analysis before emailing it.' });
    }
    if (body.evidence !== undefined && (!Array.isArray(body.evidence) || body.evidence.length > MAX_EVIDENCE)) {
      return res.status(400).json({ error: 'Invalid request.' });
    }

    if (!emailConfigured()) {
      logger.error('Analysis email not sent: no email provider is configured.');
      return res.status(503).json({ error: UNAVAILABLE_ERROR });
    }

    let db;
    try {
      db = getDb();
    } catch (error) {
      logger.error('Analysis email not sent: Firestore is unavailable.', error.message);
      return res.status(503).json({ error: UNAVAILABLE_ERROR });
    }

    try {
      const snapshot = await db.collection(ANALYSES_COLLECTION).doc(analysisDocumentId(odsCode, cacheKey)).get();
      const saved = snapshot.exists ? snapshot.data() : null;
      if (
        typeof saved?.analysis !== 'string'
        || !saved.analysis.trim()
        || String(saved.odsCode || '').toUpperCase() !== odsCode
      ) {
        return res.status(404).json({ error: 'No saved analysis was found for this practice. Generate it again, then retry.' });
      }

      const rate = await consumeRateLimits(db, {
        recipient: to,
        network: readNetworkAddress(req),
        all: 'all',
      }, {
        now: now(),
        salt: env.ANALYSIS_EMAIL_RATE_LIMIT_SALT || env.PRACTICE_ACCESS_RATE_LIMIT_SALT || 'caip-analysis-email',
      });
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({ error: 'Too many analysis emails have been sent recently. Please try again later.' });
      }

      // Figures belong to one data month. As on the page, they are shown only
      // when that month is the one the analysis describes.
      const evidenceMonth = DATA_MONTH.test(String(body.evidenceMonth || '')) ? body.evidenceMonth : null;
      const showFigures = Boolean(evidenceMonth) && evidenceMonth === saved.month;
      const message = analysisEmail({
        appUrl: getAppUrl(),
        recipient: to,
        practiceName: saved.practiceName,
        odsCode,
        entityType: odsCode.startsWith('PCN-') ? 'pcn' : 'practice',
        month: saved.month,
        generatedAt: saved.generatedAt,
        text: saved.analysis,
        evidence: showFigures ? body.evidence : [],
        evidenceMonth: showFigures ? evidenceMonth : null,
        isStale: saved.promptVersion !== PROMPT_VERSION,
      });

      // No `from` override: like every other user-facing CAIP email, this goes
      // out from the configured sender (alerts@caip.app).
      const result = await send({ to, subject: message.subject, html: message.html, text: message.text });
      logger.info?.('CAIP analysis emailed.', { odsCode, provider: result?.provider || null });
      return res.status(200).json({ ok: true });
    } catch (error) {
      logger.error('CAIP analysis email failed:', error.message);
      return res.status(502).json({ error: SEND_ERROR });
    }
  };
}

export default createAnalysisEmailHandler();
