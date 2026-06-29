import { findByUnsubscribeToken, unsubscribeById } from './_lib/subscriptionStore.js';
import { getAppUrl } from './_lib/sendEmail.js';

/**
 * Handle unsubscribe links from emails.
 *
 * GET /api/unsubscribe?token=xxx[&email=yyy]
 *   → NON-destructive. Redirects to the in-app confirmation screen
 *     (`${APP_URL}/?unsubscribe=token`) which requires an explicit click.
 *     A GET must never opt anyone out: email link scanners and mail-client
 *     prefetchers (e.g. NHSmail / Microsoft Defender Safe Links) issue GETs
 *     to every URL in a message and would otherwise mass-unsubscribe a whole
 *     send in one sweep.
 *
 * POST /api/unsubscribe { token, email? }
 *   → Performs the unsubscribe. Used by the confirmation screen's button and
 *     by RFC 8058 one-click List-Unsubscribe-Post clients.
 */
export default async function handler(req, res) {
  const appUrl = getAppUrl();
  const token = req.query?.token || req.body?.token;

  // GET = a link was opened/scanned. Never mutate state here; hand off to the
  // app's confirmation screen so a real human has to confirm.
  if (req.method !== 'POST') {
    if (!token) return res.redirect(302, `${appUrl}/?unsubscribeResult=invalid`);
    return res.redirect(302, `${appUrl}/?unsubscribe=${encodeURIComponent(token)}`);
  }

  if (!token) return res.status(400).json({ error: 'Token required' });

  try {
    const sub = await findByUnsubscribeToken(token);
    if (!sub) {
      return res.status(404).json({ error: 'This unsubscribe link is invalid or has already been used.' });
    }
    await unsubscribeById(sub.id);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Unsubscribe error:', err);
    return res.status(500).json({ error: 'Unsubscribe failed' });
  }
}
