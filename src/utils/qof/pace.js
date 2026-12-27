/**
 * "Are we where we should be by now?"
 *
 * QOF is scored on 31 March, so an autumn report always looks low. A record
 * counts if it falls inside the indicator's window before 31 March. Part of a
 * long window has already gone by on 1 April (a five-year blood pressure check
 * is 80% built), while a six-month window has not opened until 1 October.
 */
import { QOF_YEAR } from './rules.js';
import { clamp, pointsFor } from './money.js';

const DAY = 24 * 60 * 60 * 1000;

/** The QOF year a date falls in, and how much of it has gone. */
export function yearPosition(date) {
  const startYear = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  const start = new Date(startYear, 3, 1);
  const end = new Date(startYear + 1, 3, 1);
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysLeft = Math.max(0, Math.round((new Date(startYear + 1, 2, 31) - today) / DAY));
  return {
    startYear,
    label: `${startYear}/${String(startYear + 1).slice(2)}`,
    isToolYear: startYear === QOF_YEAR.startYear,
    fraction: clamp((date - start) / (end - start), 0, 1),
    daysLeft,
    weeksLeft: Math.floor(daysLeft / 7),
    monthsLeft: Math.round((daysLeft / 30.44) * 2) / 2,
  };
}

/** Share of the final figure that would normally be recorded by now. */
export function shareBuilt(indicator, fraction) {
  if (indicator.steady) return 1;
  const { window } = indicator;
  return clamp((window - 12 + 12 * fraction) / window, 0, 1);
}

/**
 * SystmOne's "How am I driving?" sheet scores the practice as if the year ended
 * today, so it is compared with last year's finish, not with part of it.
 */
export const fractionShown = (model, fraction) => (model.saved?.upload?.sheet === 'today' ? 1 : fraction);

/**
 * Compares the practice's uploaded figures with last year's finish at the same
 * stage. Vaccinations are left out: they follow birth cohorts, not the calendar.
 */
export function comparePace(model, date) {
  const position = yearPosition(date);
  const fraction = fractionShown(model, position.fraction);
  const rows = model.indicators
    .filter((row) => row.basis === 'yours' && !row.cohort)
    .map((row) => {
      const finish = row.lastPercentage ?? row.england;
      const share = shareBuilt(row, fraction);
      const expectedPercentage = finish * share;
      const expected = pointsFor(row.points, expectedPercentage, row.lower, row.upper);
      return {
        code: row.code,
        title: row.title,
        area: row.area,
        percentage: row.percentage,
        finish,
        finishIsEngland: row.lastPercentage === null,
        expectedPercentage,
        difference: row.percentage - expectedPercentage,
        earned: row.standardPoints,
        expected,
        behindPoints: expected - row.standardPoints,
        behindValue: (expected - row.standardPoints) * row.pointValue,
        lateStart: row.window < 12,
      };
    });
  const earned = rows.reduce((sum, row) => sum + row.earned, 0);
  const expected = rows.reduce((sum, row) => sum + row.expected, 0);
  const difference = earned - expected;
  // Within 3% of the points in play is noise, not news.
  const tolerance = Math.max(3, rows.reduce((sum, row) => sum + (model.byCode.get(row.code).points), 0) * 0.03);
  let verdict = 'on';
  if (difference > tolerance) verdict = 'ahead';
  else if (difference < -tolerance) verdict = 'behind';
  return {
    position,
    rows,
    earned,
    expected,
    difference,
    verdict,
    behind: rows.filter((row) => row.behindPoints > 0.05).sort((a, b) => b.behindValue - a.behindValue),
  };
}
