/**
 * "What should we work on first?", once a practice has added its own figures.
 *
 * Every indicator still paying less than it could goes into one list only:
 *   quick   a few patients from full points
 *   behind  further back than last year at this stage, with money at risk
 *   big     the most money that carrying on as usual won't bring in
 * Anything likely to reach full points by itself is left off and counted.
 */
import { fractionShown, shareBuilt, yearPosition } from './pace.js';
import { clamp, pointsFor } from './money.js';

/** Fewer results than this is a correction or two, not a report. */
export const FOCUS_MINIMUM = 5;
// A few pence is not a priority: ignore anything under 0.05% of what QOF could pay.
const WORTHWHILE = 0.0005;
const BEHIND_PERCENT = 3;
const BEHIND_PATIENTS = 3;

export const FOCUS_GROUPS = Object.freeze({
  quick: { name: 'Quick wins', note: 'A few patients from full points.' },
  behind: { name: 'Falling behind', note: 'Further back than last year at this stage.' },
  big: { name: 'Biggest gaps', note: 'The most points and money still to earn.' },
});

const totalOf = (rows) => rows.reduce((sum, row) => ({
  patients: sum.patients + (row.toFull || 0), value: sum.value + row.gapValue, points: sum.points + row.gapPoints,
}), { patients: 0, value: 0, points: 0 });

/** Where an indicator would finish if the rest of the year goes like last year. */
function outlook(row, fraction) {
  const finish = row.lastPercentage ?? row.england;
  // Vaccinations follow birthdays, and our own estimates are no guide to a usual year.
  const comparable = !row.cohort && !(row.lastPercentage === null && row.englandEstimated);
  const share = comparable ? shareBuilt(row, fraction) : 1;
  const usual = comparable ? finish * share : null;
  const projected = comparable ? clamp(row.percentage + finish * (1 - share), 0, 100) : row.percentage;
  const earnedAt = (percentage) => Math.max(
    pointsFor(row.points, percentage, row.lower, row.upper),
    percentage <= row.percentage ? row.earned : 0,
  );
  return {
    usual,
    projected,
    usualIsEngland: row.lastPercentage === null,
    patientsBehind: usual === null || !row.denominator ? 0 : Math.round(((usual - row.percentage) * row.denominator) / 100),
    atRisk: comparable ? Math.max(0, pointsFor(row.points, finish, row.lower, row.upper) - earnedAt(projected)) * row.pointValue : 0,
    shortfall: Math.max(0, row.points - earnedAt(projected)) * row.pointValue,
  };
}

/** @returns null until the practice has added enough of its own results. */
export function buildFocus(model, date) {
  const own = model.indicators.filter((row) => row.basis === 'yours');
  if (own.length < FOCUS_MINIMUM) return null;
  const fraction = fractionShown(model, yearPosition(date).fraction);
  const worthwhile = model.totals.maximumValue * WORTHWHILE;
  const groups = { quick: [], behind: [], big: [] };
  let onCourse = 0;
  let done = 0;
  own.forEach((row) => {
    if (row.state === 'full') { done += 1; return; }
    if (!row.toFull || row.outOfReach) return;
    const item = { ...row, ...outlook(row, fraction) };
    // A medicine only has to be prescribed after 1 October, so repeats will close these gaps.
    const byRepeats = row.window <= 6 && item.usual !== null && item.shortfall < worthwhile;
    if (row.quickWin && !byRepeats && row.gapValue >= worthwhile) groups.quick.push(item);
    else if (item.usual !== null && item.usual - row.percentage >= BEHIND_PERCENT
      && item.patientsBehind >= BEHIND_PATIENTS && item.atRisk >= worthwhile) groups.behind.push(item);
    else if (item.shortfall >= worthwhile) groups.big.push(item);
    else onCourse += 1;
  });
  groups.quick.sort((a, b) => b.perPatient - a.perPatient);
  // Tests and referrals tied to the date of diagnosis can be too late to fix, so they never lead.
  const lead = groups.quick.findIndex((row) => !row.steady);
  if (lead > 0) groups.quick.unshift(...groups.quick.splice(lead, 1));
  groups.behind.sort((a, b) => b.atRisk - a.atRisk);
  groups.big.sort((a, b) => b.shortfall - a.shortfall);

  const lists = Object.entries(groups).map(([key, rows]) => ({
    key, ...FOCUS_GROUPS[key], rows: rows.map((row) => ({ ...row, focus: key })), total: totalOf(rows),
  }));
  return {
    lists,
    byCode: new Map(lists.flatMap((list) => list.rows.map((row) => [row.code, row]))),
    first: lists.flatMap((list) => list.rows)[0] || null,
    onCourse,
    done,
    reported: own.length,
    unreported: model.indicators.length - own.length,
  };
}

/** A short mixed list: the best of each group in turn, then grouped again. */
export function topFocus(focus, limit) {
  const picked = [];
  for (let place = 0; picked.length < limit && focus.lists.some((list) => list.rows[place]); place += 1) {
    focus.lists.forEach((list) => {
      if (list.rows[place] && picked.length < limit) picked.push(list.rows[place]);
    });
  }
  const order = Object.keys(FOCUS_GROUPS);
  return picked.sort((a, b) => order.indexOf(a.focus) - order.indexOf(b.focus));
}
