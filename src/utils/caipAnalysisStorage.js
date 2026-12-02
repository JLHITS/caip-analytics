/**
 * CAIP Analysis Storage Utilities
 *
 * Handles saving and loading CAIP analyses to/from Firebase.
 * Each analysis is cached by practice ODS code + cache key.
 * The display month is stored separately so cache identity can be decoupled
 * from the month label shown in the UI/admin tooling.
 */

import { doc, getDoc, setDoc, getDocs, deleteDoc, addDoc, increment, serverTimestamp, collection } from 'firebase/firestore';
import { db } from '../firebase/config';
import { PROMPT_VERSION } from '../constants/caipAnalysisVersion.js';
import { ANALYSIS_HISTORY_COLLECTION, analysisHistoryId } from './caipAnalysisHistory.js';

// Global running-stats document. Holds lifetime counters that survive the
// monthly cache reset: `totalChecks` (data look-ups) and `totalAnalyses`
// (AI analyses ever generated).
const GLOBAL_STATS_PATH = ['usageStatsV3', 'global'];

export { PROMPT_VERSION };
export const ENTIRE_TIMEFRAME_ANALYSIS_KEY = 'entire_timeframe';

/**
 * Generate document ID for an analysis
 * @param {string} odsCode - Practice ODS code
 * @param {string} cacheKey - Cache key (e.g., "November 2025" or "entire_timeframe")
 * @returns {string} Document ID
 */
function getDocumentId(odsCode, cacheKey) {
  const sanitizedCacheKey = String(cacheKey).replace(/\s+/g, '_');
  return `${odsCode}_${sanitizedCacheKey}`;
}

/**
 * Save an analysis to Firebase
 *
 * @param {Object} params
 * @param {string} params.odsCode - Practice ODS code
 * @param {string} params.practiceName - Practice name
 * @param {string} params.month - Month string (e.g., "November 2025")
 * @param {string} params.analysis - The AI-generated analysis text
 * @param {string} [params.cacheKey] - Optional cache key override
 * @param {string} [params.scope] - Optional analysis scope metadata
 * @param {string} [params.pcnName] - Optional PCN name (for usage analytics)
 * @param {string} [params.icbName] - Optional ICB name (for usage analytics)
 * @returns {Promise<boolean>} True if saved successfully
 */
export async function saveAnalysis({
  odsCode,
  practiceName,
  month,
  analysis,
  cacheKey = month,
  scope = 'month',
  pcnName = '',
  icbName = '',
}) {
  try {
    const docId = getDocumentId(odsCode, cacheKey);
    const docRef = doc(db, 'caip-analyses', docId);

    await setDoc(docRef, {
      odsCode,
      practiceName,
      month,
      cacheKey,
      scope,
      analysis,
      generatedAt: serverTimestamp(),
      promptVersion: PROMPT_VERSION,
    });

    // Append an immutable usage event + bump the lifetime counter. This is
    // deliberately decoupled from the cache document above so that clearing
    // the cache each month never erases the historical record or the total.
    await logAnalysisEvent({ odsCode, practiceName, pcnName, icbName, month, scope });

    return true;
  } catch (error) {
    // Only log errors in development
    if (import.meta.env.DEV) {
      console.error('[CAIP Cache] Error saving analysis:', error.code);
    }
    return false;
  }
}

/**
 * Load an analysis from Firebase
 *
 * @param {string} odsCode - Practice ODS code
 * @param {string} month - Month string (e.g., "November 2025")
 * @param {string} [cacheKey=month] - Optional cache key override
 * @returns {Promise<Object|null>} Analysis object or null if not found
 */
export async function loadAnalysis(odsCode, month, cacheKey = month) {
  try {
    const docId = getDocumentId(odsCode, cacheKey);
    const docRef = doc(db, 'caip-analyses', docId);
    const docSnap = await getDoc(docRef);

    if (docSnap.exists()) {
      const data = docSnap.data();
      return {
        odsCode: data.odsCode,
        practiceName: data.practiceName,
        month: data.month,
        cacheKey: data.cacheKey || cacheKey,
        scope: data.scope || 'month',
        analysis: data.analysis,
        generatedAt: data.generatedAt?.toDate() || null,
        promptVersion: data.promptVersion,
      };
    }

    return null;
  } catch (error) {
    // Only log errors in development
    if (import.meta.env.DEV) {
      console.error('[CAIP Cache] Error loading analysis:', error.code);
    }
    return null;
  }
}

/**
 * Load the analysis archived for a practice (or PCN) for an earlier data month,
 * with the figures it was written from. Analyses are archived when an
 * administrator confirms the next month's data refresh.
 *
 * @param {string} odsCode - Practice ODS code or PCN code (PCN-U00351)
 * @param {string} month - Data month, e.g. "October 2026"
 * @returns {Promise<Object|null>} The archived analysis, or null if there isn't one
 */
export async function loadArchivedAnalysis(odsCode, month) {
  const id = analysisHistoryId(odsCode, month);
  if (!id) return null;
  try {
    const snapshot = await getDoc(doc(db, ANALYSIS_HISTORY_COLLECTION, id));
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    if (typeof data.analysis !== 'string' || !data.analysis.trim()) return null;
    return {
      odsCode: data.odsCode,
      practiceName: data.practiceName,
      month: data.month,
      analysis: data.analysis,
      evidence: Array.isArray(data.evidence) ? data.evidence : [],
      generatedAt: data.generatedAt?.toDate?.() || null,
      promptVersion: data.promptVersion || null,
    };
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Cache] Error loading archived analysis:', error.code);
    return null;
  }
}

/**
 * Check if an analysis exists for a practice/month
 *
 * @param {string} odsCode - Practice ODS code
 * @param {string} month - Month string (e.g., "November 2025")
 * @param {string} [cacheKey=month] - Optional cache key override
 * @returns {Promise<boolean>} True if analysis exists
 */
export async function hasAnalysis(odsCode, month, cacheKey = month) {
  try {
    const docId = getDocumentId(odsCode, cacheKey);
    const docRef = doc(db, 'caip-analyses', docId);
    const docSnap = await getDoc(docRef);
    return docSnap.exists();
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Cache] Error checking analysis:', error.code);
    return false;
  }
}

/**
 * Check if an analysis exists and is recent (within last 30 days)
 * Stale analyses can be regenerated
 *
 * @param {string} odsCode - Practice ODS code
 * @param {string} month - Month string (e.g., "November 2025")
 * @param {string} [cacheKey=month] - Optional cache key override
 * @returns {Promise<{exists: boolean, isStale: boolean, analysis: Object|null}>}
 */
export async function checkAnalysisStatus(odsCode, month, cacheKey = month) {
  try {
    const analysis = await loadAnalysis(odsCode, month, cacheKey);

    if (!analysis) {
      return { exists: false, isStale: false, analysis: null };
    }

    // Check if analysis is older than 30 days
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const isStale = analysis.generatedAt && analysis.generatedAt < thirtyDaysAgo;

    // Also check if prompt version has changed
    const isOutdatedPrompt = analysis.promptVersion !== PROMPT_VERSION;

    return {
      exists: true,
      isStale: isStale || isOutdatedPrompt,
      analysis,
    };
  } catch {
    // Silently fail - Firebase permissions may not be configured
    return { exists: false, isStale: false, analysis: null };
  }
}

/**
 * List all stored CAIP analyses
 * @returns {Promise<Array>} Array of analysis metadata objects
 */
export async function listAllAnalyses() {
  try {
    const snapshot = await getDocs(collection(db, 'caip-analyses'));
    return snapshot.docs.map(d => ({
      id: d.id,
      ...d.data(),
      generatedAt: d.data().generatedAt?.toDate() || null,
    })).sort((a, b) => (b.generatedAt || 0) - (a.generatedAt || 0));
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Cache] Error listing analyses:', error.code);
    return [];
  }
}

/**
 * Delete a single CAIP analysis by ODS code and month
 * @param {string} odsCode
 * @param {string} month
 * @param {string} [cacheKey=month]
 * @returns {Promise<boolean>}
 */
export async function deleteAnalysis(odsCode, month, cacheKey = month) {
  try {
    const docId = getDocumentId(odsCode, cacheKey);
    await deleteDoc(doc(db, 'caip-analyses', docId));
    return true;
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Cache] Error deleting analysis:', error.code);
    return false;
  }
}

/**
 * Delete all CAIP analyses for a specific ODS code (all months)
 * @param {string} odsCode
 * @returns {Promise<number>} Number of documents deleted
 */
export async function deleteAllAnalysesForPractice(odsCode) {
  try {
    const snapshot = await getDocs(collection(db, 'caip-analyses'));
    const toDelete = snapshot.docs.filter(d => d.data().odsCode === odsCode);
    await Promise.all(toDelete.map(d => deleteDoc(d.ref)));
    return toDelete.length;
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Cache] Error deleting practice analyses:', error.code);
    return 0;
  }
}

/**
 * Delete ALL CAIP analyses from Firebase
 * @returns {Promise<number>} Number of documents deleted
 */
export async function clearAllAnalyses() {
  try {
    const snapshot = await getDocs(collection(db, 'caip-analyses'));
    await Promise.all(snapshot.docs.map(d => deleteDoc(d.ref)));
    return snapshot.docs.length;
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Cache] Error clearing all analyses:', error.code);
    return 0;
  }
}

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
 * are never touched by the monthly cache reset (clearAllAnalyses), so they
 * provide a permanent, time-stamped history for the admin dashboard and a
 * running total that no longer resets to zero each month.
 * ------------------------------------------------------------------ */

/**
 * Record that an AI analysis was generated. Appends an event and bumps the
 * lifetime `totalAnalyses` counter on the global stats document. Best-effort:
 * never throws, so it can't break analysis generation.
 *
 * @param {Object} params
 * @param {string} params.odsCode
 * @param {string} [params.practiceName]
 * @param {string} [params.pcnName]
 * @param {string} [params.icbName]
 * @param {string} [params.month] - Data month the analysis covered
 * @param {string} [params.scope]
 */
export async function logAnalysisEvent({ odsCode, practiceName = '', pcnName = '', icbName = '', month = '', scope = 'month' }) {
  try {
    await addDoc(collection(db, 'analysisEvents'), {
      odsCode: odsCode || '',
      practiceName: practiceName || '',
      pcnName: pcnName || '',
      icbName: icbName || '',
      month: month || '',
      scope: scope || 'month',
      promptVersion: PROMPT_VERSION,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Events] Error logging analysis event:', error.code);
  }
  // Bump the lifetime counter independently so a failure in one path does not
  // block the other. setDoc+merge creates the doc if it does not yet exist.
  try {
    await setDoc(doc(db, ...GLOBAL_STATS_PATH), { totalAnalyses: increment(1) }, { merge: true });
  } catch (error) {
    if (import.meta.env.DEV) console.error('[CAIP Events] Error incrementing analyses counter:', error.code);
  }
}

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

/**
 * Validate a beta access code
 * Checks if the code exists in Firestore and has not been used
 *
 * @param {string} code - The beta access code to validate
 * @returns {Promise<{valid: boolean, error: string|null}>}
 */
export async function validateBetaCode(code) {
  try {
    const docRef = doc(db, 'beta-access-codes', code);
    const docSnap = await getDoc(docRef);

    if (!docSnap.exists()) {
      return { valid: false, error: 'Code not found. Please check your code and try again.' };
    }

    const data = docSnap.data();
    if (data.used) {
      return { valid: false, error: 'This code has already been used.' };
    }

    return { valid: true, error: null };
  } catch (error) {
    if (import.meta.env.DEV) {
      console.error('[Beta Code] Error validating code:', error.code);
    }
    return { valid: false, error: 'Unable to verify code. Please try again.' };
  }
}

/**
 * Mark a beta access code as used after successful analysis generation
 *
 * @param {string} code - The beta access code
 * @param {string} odsCode - The ODS code of the practice that used it
 * @returns {Promise<boolean>} True if marked successfully
 */
export async function consumeBetaCode(code, odsCode) {
  try {
    const docRef = doc(db, 'beta-access-codes', code);
    await setDoc(docRef, {
      used: true,
      usedAt: serverTimestamp(),
      usedBy: odsCode,
    }, { merge: true });
    return true;
  } catch (error) {
    if (import.meta.env.DEV) {
      console.error('[Beta Code] Error consuming code:', error.code);
    }
    return false;
  }
}

export default {
  saveAnalysis,
  loadAnalysis,
  hasAnalysis,
  checkAnalysisStatus,
  listAllAnalyses,
  deleteAnalysis,
  deleteAllAnalysesForPractice,
  clearAllAnalyses,
  listPracticeUsage,
  logAnalysisEvent,
  logUsageEvent,
  logToolUsageEvent,
  listAnalysisEvents,
  listUsageEvents,
  getLifetimeStats,
  submitTestimonial,
  listTestimonials,
  validateBetaCode,
  consumeBetaCode,
};
