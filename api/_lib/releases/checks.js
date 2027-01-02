// Is a new month believable beside the one before it?
//
// A file can be read perfectly and still be wrong: half the practices missing,
// or a column NHS England has moved. Each measure may move a little further than
// it ever has. Anything beyond that waits for an administrator to look.

import { monthToDate, dateToMonth } from '../national/records.js';

const share = (column, of) => `100.0 * sum(${column}) / nullif(sum(${of}), 0)`;

// `limits` are the lowest and highest believable change from the month before, in
// percent, or in percentage points where `isShare`.
const MEASURES = Object.freeze({
  population: {
    table: 'national.population',
    measures: [
      { name: 'Practices', sql: 'count(*)', limits: [-1.5, 1.5] },
      { name: 'Registered patients', sql: 'sum(patients)', limits: [-1, 1] },
    ],
  },
  telephony: {
    table: 'national.telephony',
    measures: [
      { name: 'Practices', sql: 'count(*)', limits: [-3, 15] },
      { name: 'Calls received', sql: 'sum(inbound_calls)', limits: [-30, 45] },
      { name: 'Calls answered', sql: share('answered', 'inbound_calls'), isShare: true, limits: [-6, 6] },
      { name: 'Calls missed', sql: share('missed', 'inbound_calls'), isShare: true, limits: [-4, 4] },
      { name: 'Callbacks requested', sql: share('callback_requested', 'inbound_calls'), isShare: true, limits: [-4, 4] },
    ],
  },
  'online-consultations': {
    table: 'national.online_consultations',
    measures: [
      { name: 'Practices', sql: 'count(*)', limits: [-3, 3] },
      { name: 'Practices taking part', sql: 'sum(participation)', limits: [-4, 5] },
      { name: 'Submissions', sql: 'sum(submissions)', limits: [-40, 60] },
      { name: 'Clinical submissions', sql: share('clinical_submissions', 'submissions'), isShare: true, limits: [-12, 12] },
    ],
  },
  workforce: {
    table: 'national.workforce',
    measures: [
      { name: 'Practices', sql: 'count(*)', limits: [-2, 2] },
      { name: 'Staff (full-time equivalent)', sql: 'sum(total_wte)', limits: [-5, 5] },
      { name: 'GPs (full-time equivalent)', sql: 'sum(total_gp_wte)', limits: [-5, 10] },
      { name: 'Staff (people)', sql: 'sum(total_headcount)', limits: [-5, 5] },
    ],
  },
  appointments: {
    table: 'national.appointments',
    measures: [
      { name: 'Practices', sql: 'count(*)', limits: [-2, 2] },
      { name: 'Registered patients', sql: 'sum(list_size)', limits: [-1, 1] },
      { name: 'Appointments', sql: 'sum(total_appointments)', limits: [-35, 45] },
      { name: 'With a GP', sql: share('staff_gp', 'total_appointments'), isShare: true, limits: [-8, 8] },
      { name: 'By telephone', sql: share('mode_telephone', 'total_appointments'), isShare: true, limits: [-8, 8] },
      { name: 'On the day', sql: share('wait_same_day', 'total_appointments'), isShare: true, limits: [-10, 10] },
      { name: 'Not attended', sql: share('status_dna', 'total_appointments'), isShare: true, limits: [-2.5, 2.5] },
    ],
  },
});

// Practices open and close, but nearly all of last month's should still be there.
const STILL_THERE = 97;

/**
 * Compare a month with the one held before it: one entry for each measure,
 * `{ name, isShare, value, previous, change, limits, ok }`.
 */
export async function checkMonth(db, dataset, month) {
  const { table, measures } = MEASURES[dataset];
  const { rows } = await db.query(
    `SELECT month, ${measures.map(({ sql }, index) => `(${sql})::float8 AS m${index}`).join(', ')}
     FROM ${table}
     WHERE month = $1 OR month = (SELECT max(month) FROM ${table} WHERE month < $1)
     GROUP BY month ORDER BY month DESC`,
    [monthToDate(month)],
  );
  const [current, before] = rows;
  const checks = measures.map(({ name, isShare = false, limits }, index) => {
    const value = current[`m${index}`];
    const previous = before?.[`m${index}`] ?? null;
    const change = value === null || !previous ? null : isShare ? value - previous : 100 * (value / previous - 1);
    return {
      name, isShare, value, previous, change, limits,
      ok: value !== null && (change === null || (change >= limits[0] && change <= limits[1])),
    };
  });
  if (!before) return checks;

  const { rows: [{ kept }] } = await db.query(
    `SELECT 100.0 * count(now.ods_code) / count(*) AS kept
     FROM ${table} earlier LEFT JOIN ${table} now ON now.ods_code = earlier.ods_code AND now.month = $1
     WHERE earlier.month = $2`,
    [monthToDate(month), monthToDate(dateToMonth(before.month))],
  );
  return [...checks, {
    name: 'Last month’s practices still there', isShare: true, value: Number(kept), previous: null, change: null,
    limits: [STILL_THERE, 100], ok: Number(kept) >= STILL_THERE,
  }];
}
