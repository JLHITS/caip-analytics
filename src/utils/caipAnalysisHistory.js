/**
 * Earlier CAIP Analyses.
 *
 * When an administrator confirms a monthly data refresh, each cached analysis
 * is moved into the `caip-analysis-history` collection, one document per
 * practice (or PCN) per data month, with the figures it was written from. The
 * dashboard and the monthly emails read last month's to show what changed.
 *
 * Pure and free of browser APIs: the server's scheduler uses it too.
 */

import { isoMonthToLabel, monthLabelToIso } from '../data/appointmentTrendSchema.js';

export const ANALYSIS_HISTORY_COLLECTION = 'caip-analysis-history';

/** "A81002" + "October 2026" → "A81002_2026-10", or null for an unrecognised month. */
export function analysisHistoryId(code, monthLabel) {
  if (!code) return null;
  try {
    return `${code}_${monthLabelToIso(monthLabel)}`;
  } catch {
    return null;
  }
}

/** "October 2026" → "2026-10", or null for an unrecognised month. Sorts chronologically. */
export function analysisMonthId(monthLabel) {
  try {
    return monthLabelToIso(monthLabel);
  } catch {
    return null;
  }
}

/** "November 2026" → "October 2026"; "January 2027" → "December 2026". Null if unrecognised. */
export function previousMonthLabel(monthLabel) {
  try {
    const [year, month] = monthLabelToIso(monthLabel).split('-').map(Number);
    return month === 1
      ? isoMonthToLabel(`${year - 1}-12`)
      : isoMonthToLabel(`${year}-${String(month - 1).padStart(2, '0')}`);
  } catch {
    return null;
  }
}
