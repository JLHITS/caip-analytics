/** Pure arithmetic from the SFE: points for a percentage, patients to a target, £ per point. */
import { ENGLAND_AVERAGE_LIST, POINT_VALUE } from './rules.js';

// Binary fractions turn 30.3 + 30 into 60.300000000000004, which would ask for one patient too many.
const EPSILON = 1e-9;

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Nothing at or below the lower threshold, everything at or above the upper, a straight line between. */
export function pointsFor(points, percentage, lower, upper) {
  if (!Number.isFinite(percentage)) return 0;
  return points * clamp((percentage - lower) / (upper - lower), 0, 1);
}

/** Smallest number achieved that reaches `threshold`% of the eligible patients. */
export const achievedNeededFor = (threshold, denominator) => Math.ceil((threshold * denominator) / 100 - EPSILON);

/** Extra patients to reach full points. */
export const patientsToReach = (threshold, numerator, denominator) => (
  Math.max(0, achievedNeededFor(threshold, denominator) - numerator)
);

/** Extra patients before the first money arrives: the lower threshold itself still pays nothing. */
export const patientsToStart = (threshold, numerator, denominator) => (
  Math.max(0, Math.floor((threshold * denominator) / 100 + EPSILON) + 1 - numerator)
);

/** Contractor Population Index: this practice's list against the England average. */
export const populationIndex = (listSize) => listSize / ENGLAND_AVERAGE_LIST;

/**
 * £ for one point paid through a disease register.
 *
 * The SFE multiplies £227.95 by list ÷ average list, then by the practice's
 * prevalence ÷ England's. List size cancels out, leaving the register count.
 */
export const registerPointValue = (count, englandCount, englandList, pointValue = POINT_VALUE) => (
  englandCount > 0 ? (pointValue * count * englandList) / (ENGLAND_AVERAGE_LIST * englandCount) : 0
);

export const flatPointValue = (listSize, pointValue = POINT_VALUE) => pointValue * populationIndex(listSize);
