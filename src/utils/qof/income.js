/** Cash flow through the year: monthly aspiration payments, then the balancing payment. */
import {
  ASPIRATION_SHARE, CERVICAL, FLAT, POINT_VALUE, PREVIOUS_PAYS, PREVIOUS_POINT_VALUE, TOTAL_POINTS,
} from './rules.js';
import { populationIndex } from './money.js';
import { countFor, englandCount } from './model.js';

/**
 * SFE Section 5, the 80% method. Last year's points are taken at last year's
 * value and prevalence, uprated to this year's value, scaled for the change in
 * available points, and paid in twelve equal instalments. The population index
 * is applied once: "unadjusted" means before it.
 */
export function estimateAspiration(model) {
  const year = model.results?.current;
  const { national } = model;
  const maximumPoints = model.index.years.at(-1).maximumPoints;
  if (!year) return null;
  let points = 0;
  let unadjusted = 0;
  let assumed = 0;
  Object.entries(year.indicators).forEach(([code, item]) => {
    const pays = PREVIOUS_PAYS[code];
    if (!pays || !item.points) return;
    points += item.points;
    let prevalence = 1;
    if (pays !== FLAT) {
      const count = countFor(pays, year.registers, year);
      if (count === null) assumed += 1;
      else prevalence = (count / year.listSize) / (englandCount(pays, national) / national.listSize);
    }
    unadjusted += item.points * PREVIOUS_POINT_VALUE * prevalence;
  });
  const lastYearValue = unadjusted * populationIndex(year.listSize);
  const annual = lastYearValue * (POINT_VALUE / PREVIOUS_POINT_VALUE) * ASPIRATION_SHARE * (TOTAL_POINTS / maximumPoints);
  return { points, maximumPoints, lastYearValue, annual, monthly: annual / 12, assumed };
}

/** What is left to pay (or repay) once the year is scored. */
export function balancingPayment(earned, aspirationAnnual) {
  const balance = earned - aspirationAnnual;
  return { earned, balance, monthlyRecovery: balance < 0 ? -balance / 12 : 0 };
}

/** One entry per £ rate, so the page can show exactly how each was reached. */
export function pointValueBreakdown(model) {
  return Object.entries(model.pointValues).map(([key, item]) => {
    const rows = model.indicators.filter((row) => row.pays === key);
    const england = key === FLAT ? null : englandCount(key, model.national);
    return {
      key,
      count: item.count,
      basis: item.basis,
      pointValue: item.value,
      englandCount: england,
      practiceRate: item.count === null ? null : (item.count / model.listSize) * 100,
      englandRate: england === null ? null : (england / model.national.listSize) * 100,
      points: rows.reduce((sum, row) => sum + row.points, 0),
      codes: rows.map((row) => row.code),
      value: rows.reduce((sum, row) => sum + row.value, 0),
      maximumValue: rows.reduce((sum, row) => sum + row.maximumValue, 0),
      kind: key === FLAT ? 'flat' : key === CERVICAL ? 'cervical' : 'register',
    };
  }).sort((a, b) => b.maximumValue - a.maximumValue);
}
