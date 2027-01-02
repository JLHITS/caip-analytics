// POST /api/subscribe { email, odsCode, practiceName?, signupSource?, consent }
//
// Puts someone on the list for CAIP's updates and news, and emails them a link to
// confirm it. The answer does not say whether they were on the list already.

import { isFromThisSite } from './_lib/auth/guards.js';
import { getDb } from './_lib/db/client.js';
import { verificationEmail } from './_lib/emailTemplates.js';
import { NHS_EMAIL_ERROR, isNhsEmail } from './_lib/nhsEmail.js';
import { countUse, tryAgainText, visitorKey } from './_lib/rateLimits.js';
import { getAppUrl, sendEmail } from './_lib/sendEmail.js';
import { normaliseEmail, signUpSummary, subscribe } from './_lib/subscriptionStore.js';

const HOUR = 60 * 60;

// Many NHS organisations share one network address, so the limit for a visitor is
// generous. The one for an address stops someone's inbox being filled.
const LIMITS = (email, visitor) => [
  { key: `subscribe:${email}`, limit: 5, seconds: HOUR },
  { key: `subscribe:visitor:${visitor}`, limit: 60, seconds: HOUR },
  { key: 'subscribe:everyone', limit: 300, seconds: HOUR },
];

const clean = (value, longest) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, longest);

export function createSubscribeHandler({ send = sendEmail } = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });
    const { consent, ...body } = req.body || {};
    const email = normaliseEmail(body.email);
    const odsCode = clean(body.odsCode, 21).toUpperCase();
    const practiceName = clean(body.practiceName, 200);
    if (!isNhsEmail(email)) return res.status(400).json({ error: NHS_EMAIL_ERROR });
    if (!consent) return res.status(400).json({ error: 'Consent is required to subscribe.' });
    if (!/^[A-Z0-9]{3,20}$/.test(odsCode)) return res.status(400).json({ error: 'A valid practice ODS code is required.' });

    try {
      const db = getDb();
      for (const { key, ...rule } of LIMITS(email, visitorKey(req))) {
        const { allowed, retryAfter } = await countUse(db, key, rule);
        if (!allowed) return res.status(429).json({ error: `Too many requests. Please try again ${tryAgainText(retryAfter)}.` });
      }
      const verificationToken = await subscribe(db, { email, odsCode, practiceName, signupSource: clean(body.signupSource, 60) || 'unknown' });
      await send({
        to: email,
        ...verificationEmail({ appUrl: getAppUrl(), verificationToken, summary: signUpSummary({ odsCode, practiceName }) }),
      });
      return res.status(200).json({ ok: true });
    } catch (error) {
      console.error('Someone could not be subscribed:', error);
      return res.status(503).json({ error: 'Something went wrong while subscribing. Please try again.' });
    }
  };
}

export default createSubscribeHandler();
