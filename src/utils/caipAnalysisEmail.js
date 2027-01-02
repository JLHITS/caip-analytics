// Emailing a saved CAIP Analysis. The server has the analysis and its figures,
// so the browser only says whose to send, and to whom.

import { callApi } from './api.js';

const REMEMBERED_EMAIL_KEY = 'caip-analysis-email';

export const ANALYSIS_EMAIL_HINT = 'Only @nhs.net and nhs.uk addresses can receive analyses.';

export const ANALYSIS_EMAIL_FALLBACK_ERROR = 'The email could not be sent. Please check your connection and try again.';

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

/** Ask the server to email the saved analysis of a practice or PCN. Throws with a user-safe message. */
export async function emailCaipAnalysis({ to, odsCode }) {
  try {
    await callApi('/api/email-analysis', { to, odsCode });
  } catch (error) {
    throw new Error(error.data?.error || ANALYSIS_EMAIL_FALLBACK_ERROR);
  }
}
