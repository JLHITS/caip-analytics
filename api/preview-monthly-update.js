import { requireAdminToken } from './_lib/verifyAdminToken.js';
import { getAppUrl } from './_lib/sendEmail.js';
import { monthlyUpdateEmail } from './_lib/emailTemplates.js';
import { listActiveNewsAdmin } from './_lib/newsStoreAdmin.js';

/**
 * POST /api/preview-monthly-update
 * Body: { month, practiceName?, odsCode? }
 *
 * Returns the rendered HTML + subject + plain-text for the monthly update
 * email so the admin panel can show an in-browser preview. Uses real news
 * items currently active on caip.app. Practice info defaults to a sample
 * if none is supplied.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireAdminToken(req, res)) return;

  const { month, practiceName, odsCode } = req.body || {};
  if (!month || typeof month !== 'string') {
    return res.status(400).json({ error: 'month is required.' });
  }

  try {
    const newsItems = await listActiveNewsAdmin();
    const tpl = monthlyUpdateEmail({
      appUrl: getAppUrl(),
      month,
      practiceName: practiceName || 'Riverside Medical Centre',
      odsCode: (odsCode || 'C84025').toUpperCase(),
      newsItems,
      unsubscribeToken: 'preview-token',
      email: 'preview@example.nhs.uk',
    });

    return res.status(200).json({
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      newsItemsIncluded: newsItems.length,
    });
  } catch (err) {
    console.error('preview-monthly-update error', err);
    return res.status(500).json({ error: err.message || 'Failed to render preview.' });
  }
}
