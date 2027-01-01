import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot } from '../api/_lib/national/files.js';
import { DETAIL_COLUMNS, detailsOf, recordsFor, WAIT_FIELDS_MATCH_SCHEMA } from '../api/_lib/national/records.js';
import { validateWorkforceSnapshot } from '../src/data/supplementalDataSchema.js';
import {
  appointmentsMonth, onlineConsultationsMonth, telephonyMonth, workforceMonth,
} from './helpers/nationalMonths.js';

/** Take a snapshot apart into columns and put it back together, without a database. */
function roundTrip(dataset, snapshot, month) {
  const records = recordsFor(dataset);
  const rows = snapshot.practices.map((practice) => ({
    ...Object.fromEntries(DETAIL_COLUMNS.map((name, index) => [name, detailsOf(practice).values[index]])),
    ...Object.fromEntries(records.columns.map((column) => [column.name, column.read(practice)])),
  }));
  return records.toSnapshot({ month, national: snapshot.national, rows });
}

const listSizes = { populationByOds: { A00001: 7001, B00002: 7002 } };

for (const [name, dataset, monthData, month, enrichment] of [
  ['appointments with the urgency tables', 'appointments', appointmentsMonth('June 2026'), '2026-06'],
  ['appointments from before the urgency tables', 'appointments', appointmentsMonth('May 2026', { urgent: false }), '2026-05'],
  ['telephony with time of day', 'telephony', telephonyMonth('June 2026'), '2026-06', listSizes],
  ['telephony from before time of day', 'telephony', telephonyMonth('May 2026', { timeOfDay: false }), '2026-05', listSizes],
  ['online consultations', 'online-consultations', onlineConsultationsMonth('June 2026'), '2026-06'],
  ['workforce', 'workforce', workforceMonth('June 2026'), '2026-06'],
]) {
  test(`${name} survive the trip into columns and back, byte for byte`, () => {
    const snapshot = buildSnapshot(dataset, monthData, enrichment);
    assert.equal(JSON.stringify(roundTrip(dataset, snapshot, month)), JSON.stringify(snapshot));
  });
}

test('a practice whose ICB was corrected keeps the correction', () => {
  const monthData = appointmentsMonth('June 2026');
  Object.assign(monthData.practices[1], { icbCode: 'QT1', icbName: 'CORRECTED ICB' });
  const restored = roundTrip('appointments', monthData, '2026-06');
  assert.equal(JSON.stringify(restored), JSON.stringify(monthData));
  assert.equal(Object.hasOwn(restored.practices[0], 'icbCode'), false);
});

test('a role a practice did not report stays absent, not zero', () => {
  const snapshot = buildSnapshot('workforce', workforceMonth('June 2026'));
  assert.deepEqual(validateWorkforceSnapshot(snapshot), []);
  const [full, , partial] = roundTrip('workforce', snapshot, '2026-06').practices;
  assert.ok(full.workforce.records.length > partial.workforce.records.length);
  assert.equal(partial.workforce.records.length, 3);
});

test('a change to the appointment categories is refused, and says what changed', () => {
  const snapshot = appointmentsMonth('June 2026');
  snapshot.national.categoryHeaders = [...snapshot.national.categoryHeaders.slice(1), 'Something New'];
  assert.throws(
    () => recordsFor('appointments').check(snapshot),
    /new: Something New; no longer listed: General Consultation Acute/,
  );
});

test('the same practice details always have the same fingerprint', () => {
  const [first] = telephonyMonth('June 2026').practices;
  const [later] = telephonyMonth('July 2026', { scale: 3 }).practices;
  assert.equal(detailsOf(first).fingerprint, detailsOf(later).fingerprint);
  assert.notEqual(detailsOf(first).fingerprint, detailsOf({ ...first, pcnName: 'RENAMED PCN' }).fingerprint);
  assert.match(detailsOf(first).fingerprint, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});

test('the wait columns match the published layout', () => assert.ok(WAIT_FIELDS_MATCH_SCHEMA));
