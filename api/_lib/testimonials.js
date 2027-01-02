// What people say about CAIP when it thanks them for coming back.

import { recordAction } from './auditLog.js';

export class TestimonialError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'TestimonialError';
    this.status = status;
  }
}

const clean = (value, longest) => String(value ?? '').replace(/\r/g, '').trim().slice(0, longest);

/** Keep a testimonial. Returns it as it was kept. */
export async function addTestimonial(db, { stars, text, name, role, displayConsent }) {
  const testimonial = {
    stars: Math.round(Number(stars)),
    text: clean(text, 2000),
    name: clean(name, 120),
    role: clean(role, 120),
    displayConsent: displayConsent === true,
  };
  if (!(testimonial.stars >= 1 && testimonial.stars <= 5)) throw new TestimonialError('Please choose a star rating from 1 to 5.');
  if (!testimonial.text) throw new TestimonialError('Please write a short testimonial before submitting.');
  await db.query(
    'INSERT INTO app.testimonials (stars, text, name, role, display_consent) VALUES ($1, $2, $3, $4, $5)',
    Object.values(testimonial),
  );
  return testimonial;
}

/** Every testimonial, newest first. */
export async function listTestimonials(db) {
  const { rows } = await db.query(`
    SELECT id, stars, text, name, role, display_consent AS "displayConsent", created_at AS "createdAt"
    FROM app.testimonials ORDER BY created_at DESC, id
  `);
  return rows;
}

export async function deleteTestimonial(db, admin, id) {
  const { rows: [deleted] } = await db.query('DELETE FROM app.testimonials WHERE id = $1 RETURNING id, stars', [String(id)]);
  if (!deleted) throw new TestimonialError('That testimonial has already been deleted.', 404);
  await recordAction(db, admin, 'Deleted a testimonial', `${deleted.stars} out of 5`, { id: deleted.id });
}
