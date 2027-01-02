// POST /api/send-testimonial { stars, text, name?, role?, displayConsent }
//
// Keeps a testimonial and tells the administrators about it.

import { waitUntil } from '@vercel/functions';
import { emailAdministrators } from './_lib/adminEmails.js';
import { isFromThisSite } from './_lib/auth/guards.js';
import { getDb } from './_lib/db/client.js';
import { countUse, tryAgainText, visitorKey } from './_lib/rateLimits.js';
import { TestimonialError, addTestimonial } from './_lib/testimonials.js';

const HOUR = 60 * 60;
const LIMITS = (visitor) => [
  { key: `testimonial:${visitor}`, limit: 10, seconds: HOUR },
  { key: 'testimonial:everyone', limit: 100, seconds: 24 * HOUR },
];

const emailAbout = ({ stars, text, name, role, displayConsent }) => ({
  subject: `New testimonial: ${stars} out of 5${name ? ` from ${name.replace(/\s+/g, ' ')}` : ''}`,
  heading: 'New testimonial',
  paragraphs: text.split(/\n+/),
  table: {
    columns: ['Rating', 'Name', 'Role or practice', 'May be shown publicly'],
    rows: [[`${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`, name || 'Not given', role || 'Not given', displayConsent ? 'Yes' : 'No']],
  },
  link: { section: 'testimonials', text: 'Open testimonials' },
});

/** `later` is given the work that carries on after the answer, for tests. */
export function createTestimonialHandler({ tellAdministrators = emailAdministrators, later = waitUntil } = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });
    try {
      const db = getDb();
      for (const { key, ...rule } of LIMITS(visitorKey(req))) {
        const { allowed, retryAfter } = await countUse(db, key, rule);
        if (!allowed) throw new TestimonialError(`Too many testimonials have been sent from here. Please try again ${tryAgainText(retryAfter)}.`, 429);
      }
      const testimonial = await addTestimonial(db, req.body || {});
      later(tellAdministrators(db, emailAbout(testimonial)).catch((error) => {
        console.error('Administrators were not told about a testimonial:', error.message);
      }));
      return res.status(200).json({ ok: true });
    } catch (error) {
      if (error instanceof TestimonialError) return res.status(error.status).json({ error: error.message });
      console.error('A testimonial could not be saved:', error);
      return res.status(503).json({ error: 'Something went wrong. Please try again.' });
    }
  };
}

export default createTestimonialHandler();
