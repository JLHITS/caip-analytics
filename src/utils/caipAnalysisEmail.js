/**
 * Emailing a saved CAIP Analysis.
 *
 * The server reads the analysis itself from Firestore; the browser sends only
 * the recipient, which saved analysis to use, and the figures shown beside it
 * (they need the national data that is loaded here, not on the server).
 */

const REMEMBERED_EMAIL_KEY = 'caip-analysis-email';

export const ANALYSIS_EMAIL_HINT = 'Only @nhs.net and nhs.uk addresses can receive analyses.';

export const ANALYSIS_EMAIL_FALLBACK_ERROR ='The email could not be sent. Please check your connection and try again.';

/** Last address used on this browser, purely as a convenience. */
export function loadRememberedAnalysisEmail() {
  try {
    return localStorage.getItem(REMEMBERED_EMAIL_KEY) || '';
  } catch {
    return '';
  }
}

export function rememberAnalysisEmail(email) {
  try {
    localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the form still works.
  }
}

/**
 * The figures charted beside the findings, reduced to plain numbers. The
 * presentation module is loaded on demand so the markdown parser stays out of
 * the main bundle, exactly as the lazily loaded report does.
 */
export async function buildAnalysisEmailEvidence(metrics, nationalArrays, workforceMetrics) {
  if (!metrics || !nationalArrays) return [];
  try {
    const { buildAnalysisEvidence } = await import('./nationalAnalysisPresentation');
    return buildAnalysisEvidence(metrics, nationalArrays, workforceMetrics)
      .map(({ key, value, percentile }) => ({ key, value, percentile }));
  } catch {
    // The email is still worth sending without its charts.
    return [];
  }
}

/** Ask the server to email a saved analysis. Throws with a user-safe message. */
export async function emailCaipAnalysis({ to, odsCode, cacheKey, evidence = [], evidenceMonth = null }) {
  let response;
  try {
    response = await fetch('/api/email-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, odsCode, cacheKey, evidence, evidenceMonth }),
    });
  } catch {
    throw new Error(ANALYSIS_EMAIL_FALLBACK_ERROR);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || ANALYSIS_EMAIL_FALLBACK_ERROR);
  return data;
}
