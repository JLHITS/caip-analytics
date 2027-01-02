// POST /api/preview-monthly-update { month }  The monthly update as a sample
// practice would get it, with the news on the home page now. Administrators only.

import { requireAdmin } from './_lib/auth/guards.js';
import { EmailError } from './_lib/broadcastEmail.js';
import { getDb } from './_lib/db/client.js';
import { checkMonth } from './_lib/mailings.js';
import { activeNews } from './_lib/news.js';
import { SAMPLES } from './_lib/sampleEmails.js';

export default async function handler(req, res) {
  if (!await requireAdmin(req, res)) return undefined;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    const month = checkMonth(req.body?.month);
    const newsItems = await activeNews(getDb());
    const email = SAMPLES['monthly-update'].write({ month, newsItems, email: 'preview@example.nhs.uk' });
    return res.status(200).json({ ...email, newsItemsIncluded: newsItems.length });
  } catch (error) {
    if (error instanceof EmailError) return res.status(error.status).json({ error: error.message });
    console.error('The monthly update could not be previewed:', error);
    return res.status(500).json({ error: 'The preview could not be made. Please try again.' });
  }
}
