/**
 * Shared GPAD calendar metadata.
 *
 * Raw XLSX files are build-time inputs only. Keeping this browser module free of
 * `?url` imports prevents every historical spreadsheet from becoming a runtime
 * asset merely because a component needs the list of available months.
 */

/**
 * Ordered array of all months (oldest to newest)
 */
export const MONTHS_ORDERED = [
  'April 2023',
  'May 2023',
  'June 2023',
  'July 2023',
  'August 2023',
  'September 2023',
  'October 2023',
  'November 2023',
  'December 2023',
  'January 2024',
  'February 2024',
  'March 2024',
  'April 2024',
  'May 2024',
  'June 2024',
  'July 2024',
  'August 2024',
  'September 2024',
  'October 2024',
  'November 2024',
  'December 2024',
  'January 2025',
  'February 2025',
  'March 2025',
  'April 2025',
  'May 2025',
  'June 2025',
  'July 2025',
  'August 2025',
  'September 2025',
  'October 2025',
  'November 2025',
  'December 2025',
  'January 2026',
  'February 2026',
  'March 2026',
  'April 2026',
  'May 2026',
  'June 2026',
  'July 2026',
  'August 2026',
  'September 2026',
  'October 2026',
];

/**
 * Ordered array of months (newest to oldest) for dropdown selectors
 */
export const MONTHS_NEWEST_FIRST = [...MONTHS_ORDERED].reverse();

/**
 * Priority months for initial loading (just the most recent for fast startup)
 */
export const PRIORITY_MONTHS = [
  'October 2026',
  // Additional months loaded on demand when user selects a practice
];

/**
 * Get months in a range (inclusive)
 */
export function getMonthsInRange(startMonth, endMonth) {
  const startIdx = MONTHS_ORDERED.indexOf(startMonth);
  const endIdx = MONTHS_ORDERED.indexOf(endMonth);

  if (startIdx === -1 || endIdx === -1) return [];

  const [fromIdx, toIdx] = startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
  return MONTHS_ORDERED.slice(fromIdx, toIdx + 1);
}

/**
 * Get the latest N months
 */
export function getLatestMonths(count = 3) {
  return MONTHS_NEWEST_FIRST.slice(0, count);
}

/**
 * Get months where all data sources overlap (appointments, telephony, OC)
 * Telephony: Oct 2025-October 2026
 * OC: Apr 2024 onwards
 */
export const FULL_DATA_MONTHS = [
  'October 2025',
  'November 2025',
  'December 2025',
  'January 2026',
  'February 2026',
  'March 2026',
  'April 2026',
  'May 2026',
  'June 2026',
  'July 2026',
  'August 2026',
  'September 2026',
  'October 2026',
];

/**
 * Get months where appointments and OC overlap (telephony not required)
 */
export const APPT_OC_OVERLAP_MONTHS = MONTHS_ORDERED.filter(m => {
  const idx = MONTHS_ORDERED.indexOf(m);
  const apr2024Idx = MONTHS_ORDERED.indexOf('April 2024');
  return idx >= apr2024Idx;
});

export default {
  MONTHS_ORDERED,
  MONTHS_NEWEST_FIRST,
  PRIORITY_MONTHS,
  FULL_DATA_MONTHS,
  APPT_OC_OVERLAP_MONTHS,
  getMonthsInRange,
  getLatestMonths,
};
