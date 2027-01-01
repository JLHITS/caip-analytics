// How much CAIP is used.

/** The lifetime counters on the home page. */
export async function usageTotals() {
  return { totalChecks: 0, totalAnalyses: 0 };
}

/**
 * Count an AI analysis that has just been written. The details are `odsCode`,
 * `practiceName`, `pcnName`, `icbName`, `month`, `scope` and `promptVersion`.
 */
export async function recordAnalysis() {}
