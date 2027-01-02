// POST /api/send-notifications  Emails about one topic. Administrators only.
//
//   { type: 'news-blast', headline, body, newsId? }
//   { type: 'all-data', dataset, month }
//   { type: 'data-release', dataset, month, odsCode, practiceName? }
//   Add dryRun: true to find out how many people it would reach.
//
// These go to people who chose the topic on CAIP's first sign-up form. Nothing in
// the admin portal uses them: everybody now gets the monthly update instead.

import { requireAdmin } from './_lib/auth/guards.js';
import { recordAction } from './_lib/auditLog.js';
import { EmailError } from './_lib/broadcastEmail.js';
import { getDb } from './_lib/db/client.js';
import { allDataReleaseEmail, newsBlastEmail, practiceDataEmail } from './_lib/emailTemplates.js';
import { alreadySentTo, checkMonth, sendMailing, setRecipients } from './_lib/mailings.js';
import { getAppUrl } from './_lib/sendEmail.js';
import { sha256 } from './_lib/serverSecret.js';
import { subscribersTo } from './_lib/subscriptionStore.js';

const DATASETS = ['appointments', 'telephony', 'oc', 'workforce'];

const text = (value, longest) => String(value ?? '').trim().slice(0, longest);

function datasetAndMonth({ dataset, month }) {
  if (!DATASETS.includes(dataset)) throw new EmailError(`dataset must be one of: ${DATASETS.join(', ')}`);
  return { dataset, month: checkMonth(month) };
}

// For each type: its details, checked; a name, so that nobody is sent the same one
// twice; and the email for one person.
const TYPES = {
  'news-blast': {
    read({ headline, body, newsId }) {
      const news = { headline: text(headline, 200), newsBody: text(body, 10_000), newsId: text(newsId, 100) || null };
      if (!news.headline || !news.newsBody) throw new EmailError('headline and body are required for news blasts.');
      return news;
    },
    name: ({ headline, newsBody, newsId }) => newsId || sha256(`${headline}\n${newsBody}`).slice(0, 32),
    record: ({ headline, newsId }) => ({ heading: headline, newsId }),
    write: ({ headline, newsBody }, common) => newsBlastEmail({ headline, newsBody, ...common }),
  },
  'all-data': {
    read: datasetAndMonth,
    name: ({ dataset, month }) => `${dataset}:${month}`,
    record: (details) => details,
    write: (details, common) => allDataReleaseEmail({ ...details, ...common }),
  },
  'data-release': {
    read({ odsCode, practiceName, ...rest }) {
      const code = text(odsCode, 20).toUpperCase();
      if (!code) throw new EmailError('odsCode is required for practice data releases.');
      return { ...datasetAndMonth(rest), odsCode: code, practiceName: text(practiceName, 200) || code };
    },
    name: ({ dataset, month, odsCode }) => `${dataset}:${month}:${odsCode}`,
    record: (details) => details,
    write: (details, common, person) => practiceDataEmail({ ...details, wantsAIAnalysis: person.wantsAnalysis, ...common }),
  },
};

/** `sending` changes how `sendMailing` sends, for tests. */
export function createNotificationsHandler(sending = {}) {
  return async function handler(req, res) {
    const admin = await requireAdmin(req, res);
    if (!admin) return undefined;
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const { type, dryRun, ...body } = req.body || {};
    if (!Object.hasOwn(TYPES, type)) return res.status(400).json({ error: `type must be one of: ${Object.keys(TYPES).join(', ')}` });
    const { read, name, record, write } = TYPES[type];
    try {
      const db = getDb();
      const details = read(body);
      const mailing = `${type}:${name(details)}`;
      const [people, had] = await Promise.all([subscribersTo(db, { topic: type, odsCode: details.odsCode ?? null }), alreadySentTo(db, mailing)]);
      const recipients = people.map(({ id }) => id).filter((id) => !had.has(id));
      if (dryRun) return res.status(200).json({ dryRun: true, targeted: recipients.length, alreadySent: people.length - recipients.length });

      const appUrl = getAppUrl();
      await setRecipients(db, mailing, recipients);
      const result = await sendMailing(db, {
        mailing,
        type,
        by: admin.email,
        detail: record(details),
        write: (person) => write(details, { appUrl, unsubscribeToken: person.unsubscribeToken, email: person.email }, person),
      }, sending);
      if (result.sent > 0) await recordAction(db, admin, 'Sent an email about one topic', mailing, { sent: result.sent, failed: result.failed });
      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof EmailError) return res.status(error.status).json({ error: error.message });
      console.error('An email about one topic failed:', error);
      return res.status(500).json({ error: 'Something went wrong, so some people may not have been sent this. It is safe to send it again.' });
    }
  };
}

export default createNotificationsHandler();
