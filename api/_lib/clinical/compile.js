import { clusters } from '../reportMaker/planner.js';
import { counted } from '../reportMaker/events.js';
import { birthBounds, ensure, shift } from './rules.js';

function event(body, key, which = 'any') {
  if (!key.startsWith('@')) {
    ensure(clusters.has(key), 'An unknown group cannot be used.');
    return { ask: 'cluster', name: key, which };
  }
  const local = body.sets.find((s) => s.key === key);
  ensure(local, 'A local code set still needs review.');
  return {
    ask: 'codes',
    system: local.system,
    exactly: local.entries.map((e) => e.code),
    which,
    because: local.evidence,
  };
}

function dates(start, end) {
  if (!start) return { ask: 'date', before: shift(end, 1) };
  return start === end ? { ask: 'date', on: end } : { ask: 'date', between: [start, end] };
}

// A dated snapshot, never a moving invitation window against frozen birth cohorts.
// At-invitation searches pair each candidate day with its own as-of rules.
export function clinicalPlan(row, selection, unit, day) {
  const { body, revision } = row;
  const { mode, days, n, when } = selection;
  const first = mode === 'none' ? day : shift(day, 1 - days);
  const atEvent = mode !== 'none' && when === 'invitation';
  ensure(!atEvent || mode !== 'at most', 'Use the report date when the count can include zero.');
  ensure(!atEvent || days <= 31, 'At-invitation assessment supports up to 31 calendar days.');
  ensure(
    (atEvent ? first : day) >= body.from && day <= body.until,
    'The definition must cover every assessment date.',
  );
  ensure(mode === 'none' || body.invitation, 'Map the invitation codes before requesting an invitation count.');
  const reports = [];
  const add = (kind, label, where = [], join) => {
    const key = 'c' + (reports.length + 1);
    ensure(reports.length < 450, 'This report would be too large. Choose a shorter time period.');
    reports.push({
      key,
      title: ('CK ' + key + ' ' + kind + ' - ' + label).slice(0, 140),
      patients: 'gms',
      ...(where.length ? { where } : {}),
      ...(join ? { join } : {}),
    });
    return key;
  };
  const combine = (keys, op, label) => (keys.length === 1 ? keys[0] : add('GROUP', label, [], { [op]: keys }));
  function eligible(on) {
    const choices = body.routes
      .map((r) => {
        const [lo, hi] = birthBounds(r, on);
        if (lo > hi) return null;
        const includes = [],
          excludes = [];
        for (const c of r.conditions) {
          const start = c.within ? shift(on, 1 - c.within) : null;
          const end = shift(on, -c.gap);
          const key = add(c.exclude ? 'EX' : 'TEST', c.set + ' at ' + on, [event(body, c.set), dates(start, end)]);
          (c.exclude ? excludes : includes).push(key);
        }
        const join = {};
        if (includes.length) join['in all'] = combine(includes, 'in all', r.name + ' requirements');
        if (excludes.length) join['not in'] = combine(excludes, 'in any', r.name + ' exclusions');
        return add(
          'ROUTE',
          r.name + ' at ' + on,
          [{ ask: 'born', between: [lo, hi] }],
          Object.keys(join).length ? join : null,
        );
      })
      .filter(Boolean);
    ensure(choices.length, 'No applicable route for that date.');
    return combine(choices, 'in any', 'Eligibility at ' + on);
  }
  const required = [];
  const period = first + ' to ' + day;
  let summary = body.title + ' • ' + (atEvent ? 'eligible on an invitation date' : 'eligible on ' + day);
  if (mode !== 'none') {
    const invite = event(body, body.invitation, mode === 'first' ? 'earliest' : 'any');
    const where = [invite, dates(first, day)];
    const label = 'Invitation ' + period;
    required.push(mode === 'first' ? add('FIRST', label, where) : counted(add, where, label, { op: mode, n }));
    summary +=
      ' • ' +
      (mode === 'first'
        ? 'first recorded invitation ever'
        : mode + ' ' + n + ' recorded invitation event' + (n === 1 ? '' : 's')) +
      ' from ' +
      period;
    if (atEvent) {
      const matches = Array.from({ length: days }, (_, i) => {
        const on = shift(first, i);
        const sent = add('INVITE', 'Invitation on ' + on, [invite, dates(on, on)]);
        return combine([sent, eligible(on)], 'in all', 'Eligible when invited on ' + on);
      });
      required.push(combine(matches, 'in any', 'At least one qualifying invitation date'));
    }
  }
  if (!atEvent) required.push(eligible(day));
  add('LIST', summary, [], { 'in all': required });
  const terms = Object.fromEntries(body.sets.flatMap((s) => s.entries.map((e) => [e.code, e.term])));
  const plan = {
    question: summary,
    purpose:
      body.summary + ' Dated local review only. Confirm eligibility clinically before any contact. Rebuild for another date.',
    unit,
    include: [],
    titles: {},
    reports,
    folder: ['CAIP - Clinical Knowledge', body.title.slice(0, 60) + ' v' + revision],
    basis:
      'England. Reviewed definition v' +
      revision +
      ' • ' +
      body.from +
      ' to ' +
      body.until +
      '. Snapshot ' +
      day +
      '.',
    sources: [...body.sources, ...body.sets.map((s) => s.key + ' ' + s.system + ' • ' + s.evidence)],
    assumptions: [
      body.summary,
      'Active GMS registration at run date. Criteria use recorded events through the end of each assessment day.',
      'Each matching coded entry counts once. Duplicate entries can represent a single contact. Uncoded messages are not counted.',
      ...body.sets.map((s) => s.key + ' • ' + s.entries.map((e) => e.code + ' ' + e.term).join(', ')),
    ],
  };
  return { plan, terms, filename: 'CAIP-' + row.topic + '-v' + revision + '-' + day };
}
