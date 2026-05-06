import { requireAdminToken } from './_lib/verifyAdminToken.js';
import {
  listVerifiedSubscribers,
  logDispatch,
  updateDispatch,
  markLastNotified,
} from './_lib/subscriptionStore.js';
import { sendBatch, getAppUrl } from './_lib/sendEmail.js';
import { monthlyUpdateEmail } from './_lib/emailTemplates.js';
import { listActiveNewsAdmin } from './_lib/newsStoreAdmin.js';

const FAILURE_LOG_CAP = 50;

/**
 * POST /api/send-monthly-update
 * Body: { month: 'March 2026', dryRun?: boolean }
 *
 * Builds and sends one personalised "monthly update" email per verified
 * subscriber, using the ODS code stored on each subscription. Active news
 * items are fetched server-side and embedded in every email.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireAdminToken(req, res)) return;

  const { month, dryRun = false } = req.body || {};

  if (!month || typeof month !== 'string' || month.length > 40) {
    return res.status(400).json({ error: 'A valid month string is required (e.g. "March 2026").' });
  }

  try {
    const allRecipients = await listVerifiedSubscribers();
    const recipients = allRecipients.filter(r => r.odsCode);
    const skippedNoOds = allRecipients.length - recipients.length;
    const targeted = recipients.length;

    if (dryRun) {
      return res.status(200).json({ dryRun: true, targeted, skippedNoOds });
    }

    const newsItems = await listActiveNewsAdmin();
    const appUrl = getAppUrl();

    if (targeted === 0) {
      const dispatchId = await logDispatch({
        triggeredBy: 'admin',
        type: 'monthly-update',
        month,
        subscribersTargeted: 0,
        emailsSent: 0,
        emailsFailed: 0,
        failures: [],
        skippedNoOds,
        newsItemsIncluded: newsItems.length,
      });
      await updateDispatch(dispatchId, {});
      return res.status(200).json({ dispatchId, targeted: 0, sent: 0, failed: 0, skippedNoOds });
    }

    const dispatchId = await logDispatch({
      triggeredBy: 'admin',
      type: 'monthly-update',
      month,
      subscribersTargeted: targeted,
      emailsSent: 0,
      emailsFailed: 0,
      failures: [],
      skippedNoOds,
      newsItemsIncluded: newsItems.length,
    });

    const buildMessage = (sub) => {
      const tpl = monthlyUpdateEmail({
        appUrl,
        month,
        practiceName: sub.practiceName || sub.odsCode,
        odsCode: sub.odsCode,
        newsItems,
        unsubscribeToken: sub.unsubscribeToken,
        email: sub.email,
      });
      const unsubUrl = `${appUrl}/?unsubscribe=${encodeURIComponent(sub.unsubscribeToken)}&email=${encodeURIComponent(sub.email)}`;
      return {
        to: sub.email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        headers: {
          'List-Unsubscribe': `<${unsubUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      };
    };

    const result = await sendBatch(recipients, buildMessage, { concurrency: 2 });

    const sentRecipients = recipients.filter(r => !result.failures.find(f => f.email === r.email));
    await markLastNotified(sentRecipients.map(r => r.id), 'monthly');

    await updateDispatch(dispatchId, {
      emailsSent: result.sent,
      emailsFailed: result.failed,
      failures: result.failures.slice(0, FAILURE_LOG_CAP),
    });

    return res.status(200).json({
      dispatchId,
      targeted,
      sent: result.sent,
      failed: result.failed,
      skippedNoOds,
      newsItemsIncluded: newsItems.length,
      failures: result.failures,
    });
  } catch (err) {
    console.error('send-monthly-update error', err);
    return res.status(500).json({ error: err.message || 'Failed to send monthly update.' });
  }
}
