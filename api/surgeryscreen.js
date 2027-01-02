// GET /surgeryscreen/v1/…  Practice summaries for waiting-room displays.
//
// vercel.json sends index.json and practices/<code>.json here. The displays run
// on another site, so any origin may read them.

import { SURGERYSCREEN_TAG, surgeryScreenFiles } from './_lib/surgeryScreen/published.js';

const PRACTICE = /^practices\/([A-Z]\d{5})\.json$/;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Only GET requests are accepted.' });
  }

  const path = String(req.query.file || '');
  const odsCode = PRACTICE.exec(path)?.[1];
  try {
    const files = odsCode || path === 'index.json' ? await surgeryScreenFiles() : null;
    const content = odsCode ? files.practices[odsCode] : files?.index;
    if (!content) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).json({ error: 'There is no such file. Only enabled practices have one.' });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=2592000');
    res.setHeader('Vercel-Cache-Tag', SURGERYSCREEN_TAG);
    return res.status(200).end(`${JSON.stringify(content, null, 2)}\n`);
  } catch (error) {
    console.error(`SurgeryScreen request failed for ${path}:`, error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'The practice data is not available at the moment. Please try again shortly.' });
  }
}
