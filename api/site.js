// GET /api/site  The news, usage counters and newest month of data every page starts with.

import { SITE_TAG, siteContent } from './_lib/site.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Only GET requests are accepted.' });
  }
  try {
    const content = await siteContent();
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=86400, stale-if-error=604800');
    res.setHeader('Vercel-Cache-Tag', SITE_TAG);
    return res.status(200).json(content);
  } catch (error) {
    console.error('Site content failed:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'This is not available at the moment. Please try again shortly.' });
  }
}
