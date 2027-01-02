/** Testimonials. */

import { getDocs, addDoc, serverTimestamp, collection } from 'firebase/firestore';
import { db } from '../firebase/config';

/* ------------------------------------------------------------------ *
 * Testimonials: ad-hoc written feedback from power users
 *
 * `testimonials` is a create-only collection written from the client when a
 * user submits the power-user thank-you prompt. Clients never read it; the
 * admin panel reads it back via listTestimonials(). `displayConsent` records
 * whether the user is happy for the quote to appear publicly on caip.app.
 * ------------------------------------------------------------------ */

/**
 * Submit a user testimonial. Throws on validation failure or if the write is
 * blocked, so the caller can surface a message to the user.
 *
 * @param {Object} params
 * @param {number} params.stars - 1–5 rating
 * @param {string} params.text - The written testimonial
 * @param {boolean} params.displayConsent - May we show it publicly on caip.app
 * @param {string} [params.name] - Optional name to attribute the quote
 * @param {string} [params.role] - Optional role/practice for attribution
 * @returns {Promise<boolean>}
 */
export async function submitTestimonial({ stars, text, displayConsent, name = '', role = '' }) {
  const rating = Math.round(Number(stars));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    throw new Error('Please choose a star rating from 1 to 5.');
  }
  const message = String(text || '').trim();
  if (!message) {
    throw new Error('Please write a short testimonial before submitting.');
  }

  await addDoc(collection(db, 'testimonials'), {
    stars: rating,
    text: message.slice(0, 2000),
    displayConsent: Boolean(displayConsent),
    name: String(name || '').trim().slice(0, 120),
    role: String(role || '').trim().slice(0, 120),
    approved: false,
    createdAt: serverTimestamp(),
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  });
  return true;
}

/**
 * List all submitted testimonials (admin only).
 * @returns {Promise<Array>} Testimonials sorted newest-first, createdAt as Date.
 */
export async function listTestimonials() {
  try {
    const snapshot = await getDocs(collection(db, 'testimonials'));
    return snapshot.docs
      .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate() || null }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch (error) {
    if (import.meta.env.DEV) console.error('[Testimonials] Error listing testimonials:', error.code);
    return [];
  }
}
