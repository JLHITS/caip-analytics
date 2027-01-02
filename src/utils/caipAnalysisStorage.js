/** Usage events, lifetime totals and testimonials. */

import { doc, getDoc, setDoc, getDocs, addDoc, serverTimestamp, collection } from 'firebase/firestore';
import { db } from '../firebase/config';

// Global running-stats document. Holds lifetime counters that survive the
// monthly cache reset: `totalChecks` (data look-ups) and `totalAnalyses`
// (AI analyses ever generated).
const GLOBAL_STATS_PATH = ['usageStatsV3', 'global'];

/**
 * List all practice usage records
 * @returns {Promise<Array>} Array of practice usage objects sorted by most recent
 */
export async function listPracticeUsage() {
  try {
    const snapshot = await getDocs(collection(db, 'practiceUsage'));
    const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    data.sort((a, b) => {
      const aTime = a.lastUsed?.toDate?.() || a.lastUsed || 0;
      const bTime = b.lastUsed?.toDate?.() || b.lastUsed || 0;
      return bTime - aTime;
    });
    return data;
  } catch (error) {
    if (error?.code === 'permission-denied') throw error;
    throw error;
  }
}

/* ------------------------------------------------------------------ *
 * Usage analytics: append-only event logs + lifetime counters
 *
 * `analysisEvents` and `usageEvents` are immutable, append-only logs. They
 * are never touched by the monthly cache reset, so they provide a
 * permanent, time-stamped history for the admin dashboard and a running total
 * that no longer resets to zero each month.
 * ------------------------------------------------------------------ */

/**
 * Record that a practice's national data was looked up. Appends an event to
 * the `usageEvents` log. The lifetime `totalChecks` counter is incremented by
 * the caller (App.jsx). Best-effort: never throws.
 *
 * @param {Object} params
 * @param {string} params.odsCode
 * @param {string} [params.gpName]
 * @param {string} [params.pcnName]
 * @param {string} [params.icbName]
 */
export async function logUsageEvent({ odsCode, gpName = '', pcnName = '', icbName = '' }) {
  try {
    await addDoc(collection(db, 'usageEvents'), {
      eventType: 'national_lookup',
      odsCode: odsCode || '',
      gpName: gpName || '',
      pcnName: pcnName || '',
      icbName: icbName || '',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Events] Error logging usage event:', error.code);
  }
}

/**
 * Record a privacy-safe action in one of the browser-based local tools.
 * Local events share the already-deployed append-only `usageEvents` stream,
 * but are explicitly typed so the admin dashboard never counts them as
 * national practice look-ups.
 *
 * @param {Object} params
 * @param {string} params.tool - Stable local-tool identifier
 * @param {string} params.action - Stable action identifier
 * @param {string} [params.surface] - UI surface such as main or guide
 * @param {string} [params.source] - Aggregate source such as upload or sample
 * @param {string} [params.system] - Aggregate system such as systmconnect
 */
export async function logToolUsageEvent({ tool, action, surface = '', source = '', system = '' }) {
  try {
    await addDoc(collection(db, 'usageEvents'), {
      eventType: 'local_tool',
      tool,
      action,
      ...(surface ? { surface } : {}),
      ...(source ? { source } : {}),
      ...(system ? { system } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Events] Error logging local tool event:', error.code);
  }
}

/**
 * List all AI analysis events (append-only history).
 * Strict reads let admin reporting distinguish a failed request from no events.
 * @returns {Promise<Array>} Events sorted newest-first, createdAt as Date.
 */
export async function listAnalysisEvents({ strict = false } = {}) {
  try {
    const snapshot = await getDocs(collection(db, 'analysisEvents'));
    return snapshot.docs
      .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate() || null }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Events] Error listing analysis events:', error.code);
    if (strict) throw error;
    return [];
  }
}

/**
 * List all data-usage events (append-only history).
 * Strict reads let admin reporting distinguish a failed request from no events.
 * @returns {Promise<Array>} Events sorted newest-first, createdAt as Date.
 */
export async function listUsageEvents({ strict = false } = {}) {
  try {
    const snapshot = await getDocs(collection(db, 'usageEvents'));
    return snapshot.docs
      .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate() || null }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Events] Error listing usage events:', error.code);
    if (strict) throw error;
    return [];
  }
}

/**
 * Read the lifetime running totals from the global stats document. These never
 * reset on the monthly cache clear. If `totalAnalyses` has never been written
 * (legacy state), it is seeded once from the current cached-analyses count so
 * the running total starts from a sensible floor rather than zero.
 * Strict mode surfaces read/seed failures in the admin dashboard; public
 * counters retain their existing fallback behaviour.
 *
 * @returns {Promise<{totalChecks: number, totalAnalyses: number}>}
 */
export async function getLifetimeStats({ strict = false } = {}) {
  try {
    const ref = doc(db, ...GLOBAL_STATS_PATH);
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : {};
    let totalAnalyses = data.totalAnalyses;

    if (typeof totalAnalyses !== 'number') {
      // One-time seed from whatever is currently cached.
      try {
        const analysesSnap = await getDocs(collection(db, 'caip-analyses'));
        totalAnalyses = analysesSnap.size;
        await setDoc(ref, { totalAnalyses }, { merge: true });
      } catch (error) {
        if (strict) throw error;
        totalAnalyses = 0;
      }
    }

    return {
      totalChecks: typeof data.totalChecks === 'number' ? data.totalChecks : 0,
      totalAnalyses: totalAnalyses || 0,
    };
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Events] Error reading lifetime stats:', error.code);
    if (strict) throw error;
    return { totalChecks: 0, totalAnalyses: 0 };
  }
}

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

export default {
  listPracticeUsage,
  logUsageEvent,
  logToolUsageEvent,
  listAnalysisEvents,
  listUsageEvents,
  getLifetimeStats,
  submitTestimonial,
  listTestimonials,
};
