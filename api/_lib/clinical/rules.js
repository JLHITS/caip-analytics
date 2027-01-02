import { z } from 'zod';
import { clusters } from '../reportMaker/planner.js';
import { inputWarning } from '../../../src/utils/reportRequest.js';
import { isInvitation } from '../reportMaker/events.js';
import { today } from '../reportMaker/dates.js';

export class ClinicalError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function ensure(ok, message, status) {
  if (!ok) throw new ClinicalError(message, status);
}

export const domains = [
  'www.nhs.uk',
  'www.gov.uk',
  'www.england.nhs.uk',
  'digital.nhs.uk',
  'www.nice.org.uk',
  'cdrc.nhs.uk',
];
export function trusted(raw) {
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      domains.includes(u.hostname) &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname.length > 1 &&
      raw.length <= 450 &&
      !/[%\\@]/.test(raw) &&
      u.href === raw
    );
  } catch {
    return false;
  }
}

const short = z
  .string()
  .trim()
  .min(1)
  .max(90)
  .regex(/^[\p{L}\d ,'()&/+–.-]+$/u)
  .refine((t) => !inputWarning(t));
const whole = (n) => z.number().int().min(0).max(n);
const date = z.iso.date();
const group = z.string().regex(/^@[a-zA-Z][a-zA-Z0-9]{0,38}$/);
const set = z.union([group, z.enum([...clusters.keys()])]);
const route = z.strictObject({
  name: short,
  min: whole(130),
  max: whole(130),
  bornFrom: z.union([date, z.literal('')]),
  bornTo: z.union([date, z.literal('')]),
  conditions: z
    .array(z.strictObject({ set, exclude: z.boolean(), within: whole(36000), gap: whole(36000) }))
    .max(12),
});
export const topicId = z.string().regex(/^[a-z][a-z0-9-]{1,58}$/);
export const definition = z.strictObject({
  title: short,
  summary: z
    .string()
    .trim()
    .min(8)
    .max(1600)
    .refine((t) => !inputWarning(t)),
  from: date,
  until: date,
  aliases: z.array(short).min(1).max(16),
  sources: z.array(z.string().refine(trusted)).max(6),
  invitation: z.union([set, z.literal('')]),
  sets: z
    .array(
      z.strictObject({
        key: group,
        system: z.enum(['ctv3', 'snomed']),
        evidence: z
          .string()
          .trim()
          .min(5)
          .max(180)
          .refine((t) => !inputWarning(t)),
        entries: z
          .array(z.strictObject({ code: z.string().max(18), term: short }))
          .min(1)
          .max(100),
      }),
    )
    .max(24),
  routes: z.array(route).max(10),
  tests: z
    .array(
      z.strictObject({
        born: date,
        asOf: date,
        expected: z.boolean(),
        events: z.array(z.strictObject({ set, ago: whole(36000) })).max(40),
      }),
    )
    .max(60),
});

export const shift = (day, by) => new Date(Date.parse(day) + by * 86400000).toISOString().slice(0, 10);
function yearsBefore(day, age) {
  const d = new Date(day);
  const year = d.getUTCFullYear() - age;
  d.setUTCFullYear(year);
  // 29 February maps to the final day in February in a non-leap year.
  if (day.endsWith('-02-29') && d.getUTCMonth() === 2) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}
export function birthBounds(r, asOf) {
  return [
    [shift(yearsBefore(asOf, r.max + 1), 1), r.bornFrom].sort().at(-1),
    [yearsBefore(asOf, r.min), r.bornTo || '9999-12-31'].sort()[0],
  ];
}

export function runCases(body) {
  return body.tests.map((test) => {
    const routes = body.routes.flatMap((r, i) => {
      const [lo, hi] = birthBounds(r, test.asOf);
      return test.born >= lo &&
        test.born <= hi &&
        r.conditions.every(
          (c) =>
            c.exclude !==
            test.events.some((e) => e.set === c.set && e.ago >= c.gap && (!c.within || e.ago < c.within)),
        )
        ? [i]
        : [];
    });
    return { routes, actual: !!routes.length, passed: !!routes.length === test.expected };
  });
}

// SNOMED CT concept partition and Verhoeff check digit. Only the local
// terminology browser can establish currency, meaning and suitability.
export function conceptId(code) {
  if (!/^[1-9]\d{2,14}[01]0\d$/.test(code)) return false;
  const product = [
    '0123456789',
    '1234067895',
    '2340178956',
    '3401289567',
    '4012395678',
    '5987604321',
    '6598710432',
    '7659821043',
    '8765932104',
    '9876543210',
  ];
  const permutation = [
    '0123456789',
    '1576283094',
    '5803796142',
    '8916043527',
    '9453126870',
    '4286573901',
    '2793806415',
    '7046913258',
  ];
  return [...code].reverse().reduce((n, d, i) => Number(product[n][permutation[i % 8][d]]), 0) === 0;
}

export function issues(body, day = today()) {
  const problems = [];
  if (!body.sources.length) problems.push('Add an official guidance page.');
  if (!body.routes.length) problems.push('Add a clinical route for inclusion.');
  if (new Set(body.sources).size !== body.sources.length) problems.push('Remove duplicate sources.');
  if (body.aliases.some((a) => !/[a-z]{2}/i.test(a))) problems.push('Choose meaningful names for this topic.');
  const used = new Set(body.routes.flatMap((r) => r.conditions.map((c) => c.set)));
  if (body.invitation) {
    if (used.has(body.invitation)) problems.push('An invitation cannot also establish clinical eligibility.');
    used.add(body.invitation);
    if (!body.invitation.startsWith('@') && !isInvitation(clusters.get(body.invitation)?.description)) {
      problems.push('Choose a specific invitation set, not a diagnosis or vaccination.');
    }
  }
  for (const name of used) {
    if (name.startsWith('@') && !body.sets.some((s) => s.key === name))
      problems.push('Map and verify ' + name + ' in SystmOne.');
  }
  if (new Set(body.sets.map((s) => s.key)).size !== body.sets.length)
    problems.push('Local set names must be unique.');
  const invites = new Set(body.sets.find((s) => s.key === body.invitation)?.entries.map((e) => e.code));
  for (const s of body.sets) {
    const codes = s.entries.map((e) => e.code);
    const valid = s.system === 'snomed' ? conceptId : (code) => /^[a-zA-Z0-9.]{5}$/.test(code);
    if (!used.has(s.key) || new Set(codes).size !== codes.length || codes.some((c) => !valid(c)))
      problems.push('Check ' + s.key + ' for unused, duplicate or invalid codes.');
    if (s.key === body.invitation && s.entries.some((e) => !isInvitation(e.term)))
      problems.push('Every invitation term must identify an invitation.');
    if (s.key !== body.invitation && codes.some((c) => invites.has(c)))
      problems.push('Invitation and eligibility codes overlap.');
  }
  if (body.from > day || body.until < day || body.until > shift(day, 366))
    problems.push('Choose current effective dates and a review deadline within a year.');
  const results = runCases(body);
  body.routes.forEach((r, i) => {
    const [lo, hi] = birthBounds(r, day);
    if (r.conditions.some((c) => c.set === '@Severe' && !c.exclude && !c.within))
      problems.push(
        'Set a locally agreed time limit for confirmed severe immunosuppression. Check for resolution or changed treatment.',
      );
    if (lo > hi || r.conditions.some((c) => c.within && c.within <= c.gap))
      problems.push('Check dates, ages and event limits in ' + r.name + '.');
    if (r.min === 0 && r.max === 130 && !r.bornFrom && !r.bornTo && !r.conditions.some((c) => !c.exclude))
      problems.push('An unrestricted population is unsafe.');
    if (!results.some((t) => t.passed && t.routes.includes(i)))
      problems.push('Add a passing inclusion scenario for ' + r.name + '.');
  });
  if (!results.some((t) => t.passed && !t.actual)) problems.push('Test at least one excluded patient.');
  if (results.some((t) => !t.passed)) problems.push('Correct the failing synthetic scenarios.');
  if (
    body.tests.some(
      (t) =>
        t.born > t.asOf ||
        t.events.some((e) => shift(t.asOf, -e.ago) < t.born) ||
        t.asOf < body.from ||
        t.asOf > body.until ||
        t.events.some((e) => !used.has(e.set)),
    )
  )
    problems.push('Check scenario dates and group names against this version.');
  return problems;
}

export function usable(row, now = Date.now()) {
  const dateInLondon = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
  return (
    row?.state === 'approved' &&
    row.approved_at &&
    row.reviewer &&
    row.checked_at &&
    now - new Date(row.checked_at).getTime() < 48 * 3600000 &&
    row.baseline?.length &&
    row.body.from <= dateInLondon &&
    dateInLondon <= row.body.until
  );
}
