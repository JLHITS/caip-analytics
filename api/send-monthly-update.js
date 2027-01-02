// POST /api/send-monthly-update  Tells subscribers that a month of national data
// is out. Administrators only.
//
//   { month: 'October 2026', dryRun?: true }
//
// Each email opens that person's own practice and carries the news on the home
// page. Nobody is sent the same month twice, so sending again reaches only those
// who were missed or have joined since.

import { requireAdmin } from './_lib/auth/guards.js';
import { recordAction } from './_lib/auditLog.js';
import { EmailError } from './_lib/broadcastEmail.js';
import { listActiveSubscriptions } from './_lib/caipScheduleStore.js';
import { getDb } from './_lib/db/client.js';
import { monthlyUpdateEmail } from './_lib/emailTemplates.js';
import { alreadySentTo, checkMonth, monthlyUpdate, sendMailing, setRecipients } from './_lib/mailings.js';
import { activeNews } from './_lib/news.js';
import { loadPracticeNameMap, resolvePracticeName } from './_lib/practiceNames.js';
import { getAppUrl } from './_lib/sendEmail.js';
import { activeSubscribers } from './_lib/subscriptionStore.js';

/** Who it should go to, and how many it leaves out. */
async function audience(db, mailing, analysisSubscriptions) {
  const [people, subscriptions, had] = await Promise.all([
    activeSubscribers(db), analysisSubscriptions(db), alreadySentTo(db, mailing),
  ]);
  // The monthly CAIP Analysis for a practice announces the new data and carries
  // the same news, so whoever gets that doesn't need this.
  const getsAnalysis = new Set(subscriptions.map(({ email, odsCode }) => `${email}|${odsCode}`));
  const wanted = people.filter(({ email, odsCode }) => !getsAnalysis.has(`${email}|${odsCode}`));
  const recipients = wanted.filter(({ id }) => !had.has(id));
  return {
    recipients: recipients.map(({ id }) => id),
    counts: {
      targeted: recipients.length,
      alreadySent: wanted.length - recipients.length,
      genericVariants: recipients.filter(({ odsCode }) => !odsCode).length,
      skippedForAnalysis: people.length - wanted.length,
    },
  };
}

/** `sending` changes how `sendMailing` sends, for tests. */
export function createMonthlyUpdateHandler({ analysisSubscriptions = listActiveSubscriptions, ...sending } = {}) {
  return async function handler(req, res) {
    const admin = await requireAdmin(req, res);
    if (!admin) return undefined;
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    try {
      const db = getDb();
      const month = checkMonth(req.body?.month);
      const mailing = monthlyUpdate(month);
      const { recipients, counts } = await audience(db, mailing, analysisSubscriptions);
      if (req.body.dryRun) return res.status(200).json({ dryRun: true, ...counts });

      const appUrl = getAppUrl();
      const [newsItems, names] = await Promise.all([activeNews(db), loadPracticeNameMap()]);
      await setRecipients(db, mailing, recipients);
      const result = await sendMailing(db, {
        mailing,
        type: 'monthly-update',
        by: admin.email,
        detail: { month, genericVariants: counts.genericVariants, newsItemsIncluded: newsItems.length },
        write: (person) => monthlyUpdateEmail({
          appUrl,
          month,
          practiceName: resolvePracticeName(person, names),
          odsCode: person.odsCode,
          newsItems,
          unsubscribeToken: person.unsubscribeToken,
          email: person.email,
        }),
      }, sending);
      if (result.sent > 0) await recordAction(db, admin, 'Sent the monthly update', month, { sent: result.sent, failed: result.failed });
      return res.status(200).json({ ...counts, newsItemsIncluded: newsItems.length, ...result });
    } catch (error) {
      if (error instanceof EmailError) return res.status(error.status).json({ error: error.message });
      console.error('The monthly update failed:', error);
      return res.status(500).json({ error: 'Something went wrong, so some subscribers may not have been sent the update. It is safe to send it again.' });
    }
  };
}

export default createMonthlyUpdateHandler();
