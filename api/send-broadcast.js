import { requireAdmin } from './_lib/requireAdmin.js';
import {
  listVerifiedSubscribers,
  logDispatch,
  markLastNotified,
  normaliseEmail,
  updateDispatch,
} from './_lib/subscriptionStore.js';
import { getAppUrl, sendBatch, sendEmail } from './_lib/sendEmail.js';
import { broadcastEmail, emailProblems, newsIdsIn, readEmail } from './_lib/broadcastEmail.js';
import { createEmailLibrary } from './_lib/emailLibraryStore.js';
import { listNewsByIdsAdmin } from './_lib/newsStoreAdmin.js';

const FAILURE_LOG_CAP = 50;

/**
 * POST /api/send-broadcast
 *
 * Sends an email written in the admin editor. `email` is what the editor
 * holds: { label, heading, subject, previewText, doc }.
 *
 * Modes, checked in this order:
 *   { dryRun: true }          how many subscribers would get it
 *   { testEmail, email }      one copy to that address, nothing logged
 *   { id, email }             every verified subscriber; `id` is the saved
 *                             email, which can only be sent once
 */
export function createSendBroadcastHandler({
  authenticate = requireAdmin,
  library = createEmailLibrary(),
  subscribers = listVerifiedSubscribers,
  news = listNewsByIdsAdmin,
  log = logDispatch,
  updateLog = updateDispatch,
  markNotified = markLastNotified,
  send = sendEmail,
  sendAll = sendBatch,
  logger = console,
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed' });
    }
    const admin = await authenticate(req, res);
    if (!admin) return undefined;
    const by = admin.email || admin.uid;
    const { dryRun = false, testEmail = '', id } = req.body || {};
    let claimed = false;
    let delivered = false;

    try {
      if (dryRun) return res.status(200).json({ dryRun: true, targeted: (await subscribers()).length });

      const appUrl = getAppUrl();
      const email = readEmail(req.body?.email);
      // News is read from the database, not the request, so an email can only
      // carry the published wording.
      const newsIds = newsIdsIn(email.doc);
      const newsItems = new Map((newsIds.length ? await news(newsIds) : []).map((item) => [item.id, item]));
      const stop = emailProblems(email, { news: newsItems }).find((problem) => problem.level === 'error');
      if (stop) return res.status(400).json({ error: stop.text });

      if (testEmail) {
        const address = normaliseEmail(testEmail);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) return res.status(400).json({ error: 'Enter a valid test email address.' });
        const message = broadcastEmail({ email, news: newsItems, appUrl, to: address, unsubscribeToken: 'test-unsubscribe-token' });
        await send({ to: address, ...message });
        return res.status(200).json({ test: true, email: address, subject: message.subject });
      }

      const recipients = await subscribers();
      const targeted = recipients.length;
      if (!targeted) return res.status(400).json({ error: 'There are no verified subscribers to send this to.' });

      await library.claimForSending({ id, email, by });
      claimed = true;
      const type = email.label === 'news' ? 'news-digest' : 'custom-update';
      const dispatchId = await log({
        triggeredBy: by,
        type,
        emailId: id,
        subject: email.subject || null,
        heading: email.heading,
        subscribersTargeted: targeted,
        emailsSent: 0,
        emailsFailed: 0,
        failures: [],
        newsItemsIncluded: newsItems.size,
        newsIds,
      });

      // Staggered send with retries: see sendBatch for the pacing.
      const result = await sendAll(recipients, (subscriber) => {
        // One-click unsubscribe, matching the monthly update: a POST opts the
        // user out, a scanner's GET only opens the confirm screen.
        const oneClickUrl = `${appUrl}/api/unsubscribe?token=${encodeURIComponent(subscriber.unsubscribeToken)}`;
        return {
          to: subscriber.email,
          ...broadcastEmail({ email, news: newsItems, appUrl, to: subscriber.email, unsubscribeToken: subscriber.unsubscribeToken }),
          headers: { 'List-Unsubscribe': `<${oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        };
      });
      delivered = result.sent > 0;

      if (delivered) await library.markSent(id, { sent: result.sent, targeted });
      else await library.releaseToDraft(id);

      const failed = new Set(result.failures.map((failure) => failure.email));
      await markNotified(recipients.filter((r) => !failed.has(r.email)).map((r) => r.id), type === 'news-digest' ? 'news' : 'custom');
      await updateLog(dispatchId, { emailsSent: result.sent, emailsFailed: result.failed, failures: result.failures.slice(0, FAILURE_LOG_CAP) });

      return res.status(200).json({ dispatchId, targeted, sent: result.sent, failed: result.failed, failures: result.failures });
    } catch (error) {
      if (error.expose) return res.status(error.status).json({ error: error.message });
      logger.error('send-broadcast error', error);
      // sendAll records failures rather than throwing, so an error before it
      // returned means nothing went out.
      if (claimed && !delivered) await library.releaseToDraft(id).catch(() => {});
      return res.status(500).json({ error: error.message || 'Failed to send broadcast.' });
    }
  };
}

export default createSendBroadcastHandler();
