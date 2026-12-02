import { requireAdmin } from './_lib/requireAdmin.js';
import {
  listVerifiedSubscribers,
  logDispatch,
  updateDispatch,
  markLastNotified,
} from './_lib/subscriptionStore.js';
import { sendBatch, getAppUrl } from './_lib/sendEmail.js';
import { monthlyUpdateEmail } from './_lib/emailTemplates.js';
import { listActiveNewsAdmin } from './_lib/newsStoreAdmin.js';
import { getAdminDb } from './_lib/firebaseAdmin.js';
import { listActiveSubscriptions } from './_lib/caipScheduleStore.js';
import { loadPracticeNameMap, resolvePracticeName } from './_lib/practiceNames.js';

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
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const triggeredBy = admin.email || admin.uid;

  const { month, dryRun = false } = req.body || {};

  if (!month || typeof month !== 'string' || month.length > 40) {
    return res.status(400).json({ error: 'A valid month string is required (e.g. "March 2026").' });
  }

  try {
    // People who also get the monthly CAIP Analysis for the same practice skip
    // this email: theirs announces the new data and carries the same news.
    const [verified, caipSubscriptions] = await Promise.all([
      listVerifiedSubscribers(),
      listActiveSubscriptions(getAdminDb()),
    ]);
    const analysisRecipients = new Set(caipSubscriptions.map(sub => `${sub.email}|${sub.odsCode}`));
    const recipients = verified.filter(sub => !analysisRecipients.has(`${sub.email}|${sub.odsCode}`));
    const skippedForAnalysis = verified.length - recipients.length;
    const targeted = recipients.length;
    const genericVariants = recipients.filter(r => !r.odsCode).length;

    if (dryRun) {
      return res.status(200).json({ dryRun: true, targeted, genericVariants, skippedForAnalysis });
    }

    const newsItems = await listActiveNewsAdmin();
    const appUrl = getAppUrl();
    // Resolve real practice names from published data so emails never fall back
    // to a bare ODS code for subscriptions missing a stored practiceName.
    const nameMap = await loadPracticeNameMap();

    if (targeted === 0) {
      const dispatchId = await logDispatch({
        triggeredBy,
        type: 'monthly-update',
        month,
        subscribersTargeted: 0,
        emailsSent: 0,
        emailsFailed: 0,
        failures: [],
        genericVariants: 0,
        newsItemsIncluded: newsItems.length,
      });
      await updateDispatch(dispatchId, {});
      return res.status(200).json({ dispatchId, targeted: 0, sent: 0, failed: 0, genericVariants: 0, skippedForAnalysis });
    }

    const dispatchId = await logDispatch({
      triggeredBy,
      type: 'monthly-update',
      month,
      subscribersTargeted: targeted,
      emailsSent: 0,
      emailsFailed: 0,
      failures: [],
      genericVariants,
      newsItemsIncluded: newsItems.length,
    });

    const buildMessage = (sub) => {
      const tpl = monthlyUpdateEmail({
        appUrl,
        month,
        practiceName: resolvePracticeName(sub, nameMap),
        odsCode: sub.odsCode,
        newsItems,
        unsubscribeToken: sub.unsubscribeToken,
        email: sub.email,
      });
      // List-Unsubscribe points at the API endpoint: a one-click POST opts the
      // user out, while a scanner's GET is non-destructive (redirects to the
      // in-app confirm screen). The human-facing link in the email body still
      // goes to the SPA confirm screen via the template footer.
      const oneClickUrl = `${appUrl}/api/unsubscribe?token=${encodeURIComponent(sub.unsubscribeToken)}`;
      return {
        to: sub.email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        headers: {
          'List-Unsubscribe': `<${oneClickUrl}>`,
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
      genericVariants,
      skippedForAnalysis,
      newsItemsIncluded: newsItems.length,
      failures: result.failures,
    });
  } catch (err) {
    console.error('send-monthly-update error', err);
    return res.status(500).json({ error: err.message || 'Failed to send monthly update.' });
  }
}
