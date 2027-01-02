/**
 * GPAD Tables 2d / 2e — clinically urgent and non-clinically urgent booking waits.
 *
 * NHS England added these tables to the Annex 1 practice-level file in the
 * June 2026 release (published 30 July 2026) to support three new metrics:
 *   - clinically urgent appointments dealt with on the day of booking
 *   - non-urgent appointments dealt with within seven days of booking
 *   - non-urgent appointments dealt with within fourteen days of booking
 *
 * Definitions taken from the notes on each sheet:
 *   Table 2d "clinically urgent"     = National Category "General Consultation Acute"
 *   Table 2e "non-clinically urgent" = "General Consultation Routine" + "Care Home Visit"
 *
 * Both sheets carry NHS England's own published percentage columns alongside the
 * day-bucket counts. We use the published figure as the headline where present and
 * fall back to computing it from the buckets, which reproduces it exactly.
 *
 * This module works on raw `sheet_to_json(sheet, { header: 1 })` row arrays so it can
 * be shared by the importer (api/_lib/national) and the in-browser XLSX fallback parser.
 */

const normalise = (cell) => String(cell ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// Day buckets, in publication order. Header labels in the source file contain
// inconsistent double spaces ("8  to 14 Days"), hence the tolerant patterns.
const WAIT_BUCKETS = [
  { key: 'sameDay', pattern: /^same day$/ },
  { key: 'oneDay', pattern: /^1 day$/ },
  { key: 'twoToSevenDays', pattern: /^2 to 7 days$/ },
  { key: 'eightToFourteenDays', pattern: /^8 to 14 days$/ },
  { key: 'fifteenToTwentyOneDays', pattern: /^15 to 21 days$/ },
  { key: 'twentyTwoToTwentyEightDays', pattern: /^22 to 28 days$/ },
  { key: 'moreThan28Days', pattern: /^more than 28 days$/ },
  { key: 'unknown', pattern: /^unknown/ },
];

/**
 * Find the technical header row (the one whose second column is literally GP_CODE).
 * Table 2d/2e sit one row lower than Table 2a because of their extra note line, so
 * locating this row rather than hard-coding an index keeps the parser stable.
 */
export function findGpCodeHeaderRow(rawData, maxRows = 30) {
  for (let i = 0; i < Math.min(maxRows, rawData.length); i++) {
    if (String(rawData[i]?.[1] ?? '').trim() === 'GP_CODE') return i;
  }
  return -1;
}

function buildColumnIndex(headerRow, variant) {
  const columns = { buckets: {}, publishedSameDay: -1, publishedWithin7: -1, publishedWithin14: -1 };

  headerRow.forEach((cell, idx) => {
    const label = normalise(cell);
    if (!label) return;

    if (label.startsWith('%')) {
      if (variant === 'urgent' && label.includes('same day')) columns.publishedSameDay = idx;
      if (variant === 'nonUrgent' && label.includes('7 day')) columns.publishedWithin7 = idx;
      if (variant === 'nonUrgent' && label.includes('14 day')) columns.publishedWithin14 = idx;
      return;
    }

    const bucket = WAIT_BUCKETS.find(b => b.pattern.test(label));
    if (bucket && columns.buckets[bucket.key] === undefined) {
      columns.buckets[bucket.key] = idx;
    }
  });

  return columns;
}

const toPct = (fraction) => (Number.isFinite(fraction) ? fraction * 100 : null);

/**
 * Turn a set of day-bucket counts into the derived rates the dashboard reports.
 * `published` percentages arrive from NHS England as fractions (0-1); everything
 * this returns is a 0-100 percentage so it matches the rest of the codebase.
 */
export function summariseUrgencyWait(buckets, published = {}) {
  const counts = {};
  let total = 0;
  for (const { key } of WAIT_BUCKETS) {
    const value = Number(buckets[key]) || 0;
    counts[key] = value;
    total += value;
  }

  const pctOf = (value) => (total > 0 ? (value / total) * 100 : null);
  const withinWeek = counts.sameDay + counts.oneDay + counts.twoToSevenDays;
  const withinTwoWeeks = withinWeek + counts.eightToFourteenDays;

  const computedSameDayPct = pctOf(counts.sameDay);
  const computedWithin7Pct = pctOf(withinWeek);
  const computedWithin14Pct = pctOf(withinTwoWeeks);

  const publishedSameDayPct = toPct(published.sameDay);
  const publishedWithin7Pct = toPct(published.within7);
  const publishedWithin14Pct = toPct(published.within14);

  return {
    ...counts,
    total,
    // Headline rates: NHS England's published figure when the column exists,
    // otherwise derived from the buckets (the two agree exactly).
    sameDayPct: publishedSameDayPct ?? computedSameDayPct,
    within7DaysPct: publishedWithin7Pct ?? computedWithin7Pct,
    within14DaysPct: publishedWithin14Pct ?? computedWithin14Pct,
    beyond14DaysPct: total > 0 ? pctOf(total - withinTwoWeeks) : null,
    // Kept separately so the UI can state whether a figure is published or derived.
    publishedSameDayPct,
    publishedWithin7Pct,
    publishedWithin14Pct,
  };
}

/**
 * Parse Table 2d ('urgent') or Table 2e ('nonUrgent') into a map keyed by ODS code,
 * plus an England-level total summed across every practice (the practice-level annex
 * carries no England row of its own).
 *
 * Returns empty results for months published before these tables existed.
 */
export function parseUrgencyWaitTable(rawData, variant) {
  const data = {};
  if (!Array.isArray(rawData) || rawData.length === 0) {
    return { data, national: null };
  }

  const headerRowIndex = findGpCodeHeaderRow(rawData);
  if (headerRowIndex === -1) return { data, national: null };

  const columns = buildColumnIndex(rawData[headerRowIndex] || [], variant);
  if (columns.buckets.sameDay === undefined) return { data, national: null };

  // Up to and including the May 2026 release, "Table 2d" held an unrelated measure
  // (appointments not usually booked in advance) and there was no Table 2e at all.
  // NHS England's published percentage columns only exist on the new urgency tables,
  // so require them rather than trusting the sheet position.
  const hasUrgencyColumns = variant === 'urgent'
    ? columns.publishedSameDay >= 0
    : columns.publishedWithin7 >= 0 && columns.publishedWithin14 >= 0;
  if (!hasUrgencyColumns) return { data, national: null };

  const nationalBuckets = {};
  let practiceCount = 0;

  for (let i = headerRowIndex + 1; i < rawData.length; i++) {
    const row = rawData[i];
    if (!row || row.length === 0) continue;

    const odsCode = String(row[1] ?? '').trim();
    const gpName = String(row[2] ?? '').trim();
    if (!odsCode || odsCode === 'GP_CODE') continue;
    if (odsCode.toLowerCase() === 'unmapped' || gpName.toLowerCase() === 'unmapped') continue;

    const buckets = {};
    for (const { key } of WAIT_BUCKETS) {
      const idx = columns.buckets[key];
      const value = idx === undefined ? 0 : Number(row[idx]) || 0;
      buckets[key] = value;
      nationalBuckets[key] = (nationalBuckets[key] || 0) + value;
    }

    data[odsCode] = summariseUrgencyWait(buckets, {
      sameDay: columns.publishedSameDay >= 0 ? Number(row[columns.publishedSameDay]) : undefined,
      within7: columns.publishedWithin7 >= 0 ? Number(row[columns.publishedWithin7]) : undefined,
      within14: columns.publishedWithin14 >= 0 ? Number(row[columns.publishedWithin14]) : undefined,
    });
    practiceCount++;
  }

  if (practiceCount === 0) return { data: {}, national: null };

  return {
    data,
    national: { ...summariseUrgencyWait(nationalBuckets), practiceCount },
  };
}

export default {
  findGpCodeHeaderRow,
  summariseUrgencyWait,
  parseUrgencyWaitTable,
};
