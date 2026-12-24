/** Turns gaps into appointments, hours and cost, then matches them to the people available. */
import { AREAS, AREA_APART, ROLES, ROLE_SKILLS } from './rules.js';
import { patientRange } from './model.js';

export const WEEKS_PER_MONTH = 52 / 12;
export const FULL_TIME_HOURS = 37.5;

export const DEFAULT_PLAN = Object.freeze({
  mode: 'gaps',
  saving: 0,
  rates: Object.freeze({}),
  visits: Object.freeze({}),
  patients: Object.freeze({}),
  roster: Object.freeze([]),
});

export const rateFor = (plan, role) => plan.rates?.[role] ?? ROLES[role]?.rate ?? 0;
export const visitsFor = (plan, area) => plan.visits?.[area] ?? [AREAS[area].team];

const sum = (values) => values.reduce((total, value) => total + value, 0);

/**
 * Patients to see per area.
 *   gaps  the fewest who would need seeing to reach full points
 *   year  everyone counted as done last year, for costing a full year's work
 */
export function areaWorkload(model, area, mode) {
  const rows = model.indicators.filter((row) => row.area === area);
  if (mode === 'year') {
    const seen = rows.map((row) => ({ code: row.code, toFull: row.lastNumerator || 0 }));
    const range = patientRange(seen, AREA_APART[area]);
    return { patients: range.least, most: range.most, points: sum(rows.map((row) => row.earned)), value: sum(rows.map((row) => row.value)) };
  }
  const open = rows.filter((row) => row.gapValue > 0 && row.toFull);
  const range = patientRange(open, AREA_APART[area]);
  return {
    patients: range.least,
    most: range.most,
    points: sum(open.map((row) => row.gapPoints)),
    value: sum(open.map((row) => row.gapValue)),
  };
}

/** Workload, hours, cost and income for every area. */
export function planTeam(model, plan) {
  const factor = 1 - (plan.saving || 0) / 100;
  const rows = Object.keys(AREAS).map((area) => {
    const work = areaWorkload(model, area, plan.mode);
    const own = plan.patients?.[area];
    const patients = Number.isFinite(own) ? own : work.patients;
    // Seeing part of the list earns part of the money; seeing more earns no extra.
    const share = work.patients > 0 ? Math.min(1, patients / work.patients) : 0;
    const visits = visitsFor(plan, area).map((visit) => {
      const hours = (patients * visit.minutes * factor) / 60;
      return { ...visit, hours, cost: hours * rateFor(plan, visit.role) };
    });
    const cost = sum(visits.map((visit) => visit.cost));
    const income = work.value * share;
    return {
      area,
      name: AREAS[area].name,
      modelled: work.patients,
      patients,
      overridden: Number.isFinite(own) && own !== work.patients,
      visits,
      hours: sum(visits.map((visit) => visit.hours)),
      cost,
      points: work.points * share,
      income,
      net: income - cost,
    };
  }).filter((row) => row.modelled > 0 || row.patients > 0);
  return {
    rows,
    patients: sum(rows.map((row) => row.patients)),
    hours: sum(rows.map((row) => row.hours)),
    cost: sum(rows.map((row) => row.cost)),
    points: sum(rows.map((row) => row.points)),
    income: sum(rows.map((row) => row.income)),
    net: sum(rows.map((row) => row.net)),
  };
}

/**
 * Shares the hours out between the people listed. The person with the fewest
 * skills goes first, so a specialist is not used up on work anyone could do.
 */
export function assignTeam(team, roster, weeks) {
  const needs = team.rows.flatMap((row) => row.visits
    .filter((visit) => visit.hours > 0)
    .map((visit, index) => ({ key: `${row.area}:${index}`, area: row.area, name: row.name, role: visit.role, hours: visit.hours, left: visit.hours, people: [] })));
  const people = roster.map((person) => ({
    ...person, capacity: Math.max(0, person.hoursPerWeek) * weeks, left: Math.max(0, person.hoursPerWeek) * weeks,
  }));
  [...people].sort((a, b) => a.skills.length - b.skills.length).forEach((person) => {
    needs
      .filter((need) => need.role === person.role && person.skills.includes(need.area))
      .sort((a, b) => b.left - a.left)
      .forEach((need) => {
        const hours = Math.min(person.left, need.left);
        if (hours <= 0) return;
        person.left -= hours;
        need.left -= hours;
        need.people.push({ name: person.name, hours });
      });
  });
  const roles = Object.keys(ROLES).map((role) => {
    const mine = needs.filter((need) => need.role === role);
    const needed = sum(mine.map((need) => need.hours));
    const short = sum(mine.map((need) => need.left));
    return {
      role,
      name: ROLES[role].name,
      needed,
      available: sum(people.filter((person) => person.role === role).map((person) => person.capacity)),
      covered: needed - short,
      short,
      wte: weeks > 0 ? short / (weeks * FULL_TIME_HOURS) : 0,
      areas: mine.filter((need) => need.left > 0.05).map((need) => need.name),
    };
  }).filter((row) => row.needed > 0 || row.available > 0);
  return {
    needs,
    roles,
    people: people.map((person) => ({ ...person, used: person.capacity - person.left })),
    needed: sum(needs.map((need) => need.hours)),
    capacity: sum(people.map((person) => person.capacity)),
    short: sum(needs.map((need) => need.left)),
  };
}

/** A starting roster from CAIP's published workforce data: one line per role. */
export function rosterFromWorkforce(records = [], weeklyShare = 0.1) {
  const wteByGroup = new Map(records.map((record) => [record.roleGroup, record.wte || 0]));
  return Object.entries(ROLES).flatMap(([role, { name, workforce }]) => {
    const wte = sum(workforce.map((group) => wteByGroup.get(group) || 0));
    if (wte < 0.05) return [];
    return [{
      id: `workforce-${role}`,
      name: `${name}s (${wte.toFixed(1)} full-time equivalent)`,
      role,
      wte,
      hoursPerWeek: Math.round(wte * FULL_TIME_HOURS * weeklyShare * 2) / 2,
      skills: [...ROLE_SKILLS[role]],
    }];
  });
}
