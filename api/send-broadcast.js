import { requireAdmin } from './_lib/requireAdmin.js';
import {
  listVerifiedSubscribers,
  logDispatch,
  updateDispatch,
  markLastNotified,
} from './_lib/subscriptionStore.js';
import { sendBatch, sendEmail, getAppUrl } from './_lib/sendEmail.js';
import { customUpdateEmail, newsDigestEmail } from './_lib/emailTemplates.js';
import { listNewsByIdsAdmin } from './_lib/newsStoreAdmin.js';

const FAILURE_LOG_CAP = 50;
const VALID_TYPES = new Set(['custom-update', 'news-digest']);
const MAX_NEWS_ITEMS = 20;

/**
 * POST /api/send-broadcast
 *
 * One route for both admin-authored broadcasts, since audience selection,
 * staggered delivery and dispatch logging are identical for each:
 *
 *   type: 'custom-update'  → free-text email badged "CAIP.app Update"
 *     { heading, bodyText, subject?, ctaLabel?, ctaUrl? }
 *   type: 'news-digest'    → selected news items only
 *     { newsIds: [...], heading?, intro?, subject? }
 *
 * Modes (mutually exclusive, checked in this order):
 *   dryRun: true      → report the audience size without sending
 *   testEmail: '...'  → send one copy to that address only, nothing logged
 *   preview: true     → return the rendered HTML, send nothing
 *   (default)         → send to every verified subscriber
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const triggeredBy = admin.email || admin.uid;

  const {
    type,
    dryRun = false,
    preview = false,
    testEmail = '',
    heading = '',
    bodyText = '',
    intro = '',
    subject = '',
    ctaLabel = '',
    ctaUrl = '',
    newsIds = [],
  } = req.body || {};

  if (!VALID_TYPES.has(type)) {
    return res.status(400).json({ error: `type must be one of: ${[...VALID_TYPES].join(', ')}` });
  }

  // Validate the payload before touching Firestore or the email provider.
  if (type === 'custom-update') {
    if (!String(heading).trim()) return res.status(400).json({ error: 'A heading is required.' });
    if (!String(bodyText).trim()) return res.status(400).json({ error: 'Email body text is required.' });
    if (String(bodyText).length > 20000) return res.status(400).json({ error: 'Email body is too long.' });
  }
  if (type === 'news-digest') {
    if (!Array.isArray(newsIds) || newsIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one news item to include.' });
    }
    if (newsIds.length > MAX_NEWS_ITEMS) {
      return res.status(400).json({ error: `Select no more than ${MAX_NEWS_ITEMS} news items.` });
    }
  }

  try {
    const appUrl = getAppUrl();

    // News items are resolved server-side from Firestore rather than trusted
    // from the client, so the email can only ever contain real published copy.
    let newsItems = [];
    if (type === 'news-digest') {
      newsItems = await listNewsByIdsAdmin(newsIds);
      if (newsItems.length === 0) {
        return res.status(400).json({ error: 'None of the selected news items could be found.' });
      }
    }

    const buildTemplate = ({ email, unsubscribeToken }) => (
      type === 'custom-update'
        ? customUpdateEmail({ appUrl, heading, bodyText, subject, ctaLabel, ctaUrl, unsubscribeToken, email })
        : newsDigestEmail({ appUrl, newsItems, heading, intro, subject, unsubscribeToken, email })
    );

    if (preview) {
      const tpl = buildTemplate({ email: 'preview@example.com', unsubscribeToken: 'preview-token' });
      return res.status(200).json({
        preview: true,
        subject: tpl.subject,
        html: tpl.html,
        newsItemsIncluded: newsItems.length,
      });
    }

    if (testEmail) {
      const address = String(testEmail).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) {
        return res.status(400).json({ error: 'Enter a valid test email address.' });
      }
      const tpl = buildTemplate({ email: address, unsubscribeToken: 'test-unsubscribe-token' });
      await sendEmail({ to: address, subject: tpl.subject, html: tpl.html, text: tpl.text });
      return res.status(200).json({ test: true, email: address, subject: tpl.subject });
    }

    const recipients = await listVerifiedSubscribers();
    const targeted = recipients.length;

    if (dryRun) {
      return res.status(200).json({ dryRun: true, targeted, newsItemsIncluded: newsItems.length });
    }

    const dispatchId = await logDispatch({
      triggeredBy,
      type,
      subject: String(subject || '').trim() || null,
      heading: String(heading || '').trim() || null,
      subscribersTargeted: targeted,
      emailsSent: 0,
      emailsFailed: 0,
      failures: [],
      newsItemsIncluded: newsItems.length,
      newsIds: newsItems.map(n => n.id),
    });

    if (targeted === 0) {
      await updateDispatch(dispatchId, {});
      return res.status(200).json({ dispatchId, targeted: 0, sent: 0, failed: 0 });
    }

    const buildMessage = (sub) => {
      const tpl = buildTemplate({ email: sub.email, unsubscribeToken: sub.unsubscribeToken });
      // One-click unsubscribe, matching the monthly update: a POST opts the user
      // out, a scanner's GET only redirects to the in-app confirm screen.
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

    // Staggered send with retries — see sendBatch for the pacing rationale.
    const result = await sendBatch(recipients, buildMessage);

    const sentRecipients = recipients.filter(r => !result.failures.find(f => f.email === r.email));
    await markLastNotified(sentRecipients.map(r => r.id), type === 'news-digest' ? 'news' : 'custom');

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
      newsItemsIncluded: newsItems.length,
      failures: result.failures,
    });
  } catch (err) {
    console.error('send-broadcast error', err);
    return res.status(500).json({ error: err.message || 'Failed to send broadcast.' });
  }
}
