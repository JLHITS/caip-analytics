// POST /api/send-test-email { type, email, month? }  One of CAIP's emails, filled in
// with a sample practice. Nothing is recorded. Administrators only.

import { requireAdmin } from './_lib/auth/guards.js';
import { EmailError } from './_lib/broadcastEmail.js';
import { getDb } from './_lib/db/client.js';
import { checkMonth, sendTestCopy } from './_lib/mailings.js';
import { activeNews } from './_lib/news.js';
import { SAMPLES } from './_lib/sampleEmails.js';
import { sendEmail } from './_lib/sendEmail.js';

const SAMPLE_MONTH = 'April 2026';

export function createTestEmailHandler({ send = sendEmail } = {}) {
  return async function handler(req, res) {
    if (!await requireAdmin(req, res)) return undefined;
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const { type, email, month } = req.body || {};
    if (!Object.hasOwn(SAMPLES, type)) return res.status(400).json({ error: `type must be one of: ${Object.keys(SAMPLES).join(', ')}` });
    try {
      const details = {
        month: checkMonth(month || SAMPLE_MONTH),
        newsItems: type === 'monthly-update' ? await activeNews(getDb()) : [],
      };
      const sent = await sendTestCopy(email, async (to) => {
        const { subject, ...rest } = await SAMPLES[type].write({ ...details, email: to });
        return { subject: `[TEST] ${subject}`, ...rest };
      }, send);
      return res.status(200).json({ ok: true, email: sent.to, type, label: SAMPLES[type].label });
    } catch (error) {
      if (error instanceof EmailError) return res.status(error.status).json({ error: error.message });
      console.error('A test email could not be made:', error);
      return res.status(500).json({ error: 'The test email could not be sent. Please try again.' });
    }
  };
}

export default createTestEmailHandler();
