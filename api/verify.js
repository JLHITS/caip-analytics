// GET /api/verify?token=…  Confirms a subscription, then goes back to the app,
// which says how it went. The link is in the email sent by /api/subscribe.

import { getDb } from './_lib/db/client.js';
import { getAppUrl } from './_lib/sendEmail.js';
import { confirmSubscription } from './_lib/subscriptionStore.js';

export default async function handler(req, res) {
  const token = req.query?.token;
  let confirmed = false;
  try {
    confirmed = Boolean(token) && await confirmSubscription(getDb(), String(token));
  } catch (error) {
    console.error('A subscription could not be confirmed:', error);
  }
  return res.redirect(302, `${getAppUrl()}/?verifyResult=${confirmed ? 'success' : 'invalid'}`);
}
