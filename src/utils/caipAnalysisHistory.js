/**
 * The months that CAIP Analyses describe. An analysis is compared with the one
 * for the month before, if that was kept.
 *
 * Pure and free of browser APIs: the server uses it too.
 */

import { isoMonthToLabel, monthLabelToIso } from '../data/appointmentTrendSchema.js';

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
