// The unsubscribe links in emails to subscribers.
//
//   GET  /api/unsubscribe?token=…   changes nothing: it opens the page that asks
//   POST /api/unsubscribe { token } unsubscribes
//
// Email security scanners, such as Safe Links in NHSmail, open every link in a
// message, so opening one must never unsubscribe anybody. The POST comes from the
// button on that page, or from an inbox's own unsubscribe button (RFC 8058), which
// puts the token in the address.

import { getDb } from './_lib/db/client.js';
import { getAppUrl } from './_lib/sendEmail.js';
import { unsubscribe } from './_lib/subscriptionStore.js';

export default async function handler(req, res) {
  const token = String(req.query?.token || req.body?.token || '');
  if (req.method !== 'POST') {
    return res.redirect(302, `${getAppUrl()}/?${token ? `unsubscribe=${encodeURIComponent(token)}` : 'unsubscribeResult=invalid'}`);
  }
  if (!token) return res.status(400).json({ error: 'Token required' });
  try {
    const found = await unsubscribe(getDb(), token);
    return found
      ? res.status(200).json({ ok: true })
      : res.status(404).json({ error: 'This unsubscribe link is invalid or has already been used.' });
  } catch (error) {
    console.error('Someone could not be unsubscribed:', error);
    return res.status(503).json({ error: 'Something went wrong, so you are still subscribed. Please try again in a moment.' });
  }
}
