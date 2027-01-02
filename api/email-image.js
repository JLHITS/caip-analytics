// GET /api/email-image?id=…
//
// A picture used in a CAIP email. Public, because an inbox can't sign in. An
// address always shows the same picture, so the CDN keeps each one and sending an
// email to everybody reads the database about once.

import { getDb } from './_lib/db/client.js';
import { readImage } from './_lib/emailLibraryStore.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    const image = await readImage(getDb(), req.query?.id);
    if (!image) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).json({ error: 'Picture not found.' });
    }
    res.setHeader('Content-Type', image.type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('X-Robots-Tag', 'noindex');
    return res.status(200).send(image.bytes);
  } catch (error) {
    console.error('A picture could not be read:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'The picture couldn’t be loaded.' });
  }
}
