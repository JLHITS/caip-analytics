// The figures shown beside an analysis, for those that were saved without them.

import { addEvidence, analysesWithoutEvidence } from './caipAnalyses.js';
import { buildEntityEvidence, loadCaipNationalContext } from './caipNationalData.js';

// Each month means loading that month's national data. In practice it is only
// ever the latest or the one before.
const MAX_MONTHS = 2;

/**
 * Work out and save the missing figures of the chosen analyses (see
 * `analysesWithoutEvidence`). An analysis is still worth showing without them, so
 * a failure is only logged.
 */
export async function fillInEvidence(db, which, { loadContext = loadCaipNationalContext } = {}) {
  const byMonth = Map.groupBy(await analysesWithoutEvidence(db, which), ({ month }) => month);
  const months = [...byMonth].sort(([, a], [, b]) => b.length - a.length).slice(0, MAX_MONTHS);
  for (const [month, analyses] of months) {
    try {
      const context = await loadContext({ month, includeHistory: false });
      const found = analyses.map(({ odsCode }) => [odsCode, buildEntityEvidence(context, odsCode)]);
      await addEvidence(db, month, Object.fromEntries(found.filter(([, evidence]) => evidence?.length)));
    } catch (error) {
      console.error(`The figures behind the ${month} analyses could not be worked out:`, error);
    }
  }
}
