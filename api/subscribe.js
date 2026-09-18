import { upsertSubscription, isValidEmail, normaliseEmail } from './_lib/subscriptionStore.js';
import { sendEmail, getAppUrl } from './_lib/sendEmail.js';
import { verificationEmail } from './_lib/emailTemplates.js';
import { NHS_EMAIL_ERROR } from './_lib/nhsEmail.js';

// In-memory rate limit (per cold-start). Good enough for a public subscribe endpoint
// behind Vercel's serverless boundary; falls open on cold starts which is acceptable.
const rateLimits = new Map();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX = 5;

function rateLimitKey(req) {
  return (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
}

function checkRateLimit(key) {
  const now = Date.now();
  const entry = rateLimits.get(key) || [];
  const recent = entry.filter(t => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) return false;
  recent.push(now);
  rateLimits.set(key, recent);
  return true;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const ip = rateLimitKey(req);
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes.' });
  }

  const {
    email,
    odsCode,
    practiceName,
    signupSource = 'unknown',
    consent = false,
  } = req.body || {};

  const normalised = normaliseEmail(email);
  if (!isValidEmail(normalised)) {
    return res.status(400).json({ error: NHS_EMAIL_ERROR });
  }
  if (!consent) {
    return res.status(400).json({ error: 'Consent is required to subscribe.' });
  }

  const cleanOds = String(odsCode || '').trim().toUpperCase();
  if (!cleanOds || cleanOds.length > 20) {
    return res.status(400).json({ error: 'A valid practice ODS code is required.' });
  }

  try {
    const result = await upsertSubscription({
      email: normalised,
      odsCode: cleanOds,
      practiceName: practiceName || null,
      signupSource,
    });

    const summaryHtml = `<strong>Practice:</strong> ${practiceName ? `${practiceName} (${cleanOds})` : cleanOds}<br><strong>Monthly data updates &amp; news</strong> from caip.app`;
    const template = verificationEmail({
      appUrl: getAppUrl(),
      verificationToken: result.verificationToken,
      summary: summaryHtml,
    });

    await sendEmail({
      to: normalised,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });

    return res.status(200).json({
      ok: true,
      alreadyExisted: result.alreadyExisted,
      alreadyVerified: result.verified,
    });
  } catch (err) {
    console.error('Subscribe error:', err);
    return res.status(500).json({ error: 'Something went wrong while subscribing. Please try again.' });
  }
}
