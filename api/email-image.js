import { createEmailLibrary } from './_lib/emailLibraryStore.js';

/**
 * GET /api/email-image?id=…
 *
 * Serves a picture used in a CAIP email. Public, because an inbox can't sign
 * in. An id always shows the same bytes, so the CDN keeps each picture and a
 * send to every subscriber reads the database about once.
 */
export function createEmailImageHandler({ library = createEmailLibrary(), logger = console } = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    try {
      const image = await library.readImage(req.query?.id);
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
      logger.error('email-image error', error);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(500).json({ error: 'The picture couldn’t be loaded.' });
    }
  };
}

export default createEmailImageHandler();
