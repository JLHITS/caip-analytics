// /api/admin/testimonials  What people have said about CAIP.
//   GET     every testimonial, newest first
//   DELETE  { id }

import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { TestimonialError, deleteTestimonial, listTestimonials } from '../_lib/testimonials.js';

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const db = getDb();
  try {
    if (req.method === 'GET') return res.status(200).json({ testimonials: await listTestimonials(db) });
    if (req.method === 'DELETE') {
      await deleteTestimonial(db, admin, req.body?.id);
      return res.status(200).json({ deleted: true });
    }
    res.setHeader('Allow', 'GET, DELETE');
    return res.status(405).json({ error: 'That request is not supported.' });
  } catch (error) {
    if (error instanceof TestimonialError) return res.status(error.status).json({ error: error.message });
    console.error('Testimonials request failed:', error);
    return res.status(500).json({ error: 'The testimonials could not be read or changed. Please try again.' });
  }
}
