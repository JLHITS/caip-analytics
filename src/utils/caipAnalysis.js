// CAIP Analyses, as the pages use them: /api/analyses and /api/analyze. The
// server writes each analysis from the published data and keeps it for everyone.

import { PROMPT_VERSION } from '../constants/caipAnalysisVersion.js';
import { callApi } from './api.js';

const OUTDATED_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The analysis saved for a practice or PCN, and the one kept from the month
 * before: `{ saved, previous }`, each null if there is none. The page works
 * without them, so a failure to read them counts as none.
 */
export async function loadAnalyses(odsCode, month, { signal } = {}) {
  try {
    return await callApi(`/api/analyses?${new URLSearchParams({ odsCode, month })}`, undefined, { signal });
  } catch {
    return { saved: null, previous: null };
  }
}

/** Have an analysis written and saved, and return it. */
export async function generateAnalysis(odsCode, month, { signal } = {}) {
  const { analysis } = await callApi('/api/analyze', { odsCode, month }, { signal });
  return analysis;
}

/** Whether to say that an analysis may be out of date: a month old, or from an earlier prompt. */
export function isAnalysisOutdated({ generatedAt, promptVersion }) {
  const age = generatedAt ? Date.now() - new Date(generatedAt) : 0;
  return age > OUTDATED_AFTER_MS || promptVersion !== PROMPT_VERSION;
}
