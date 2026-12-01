import test from 'node:test';
import assert from 'node:assert/strict';

import { getAffectedSuppliers, getNhsDataNotes } from '../src/constants/nhsDataNotes.js';

const ids = (notes) => notes.map((note) => note.id);

test('August 2026 notes appear on the tabs whose figures they affect', () => {
  assert.deepEqual(
    ids(getNhsDataNotes({ months: ['August 2026'], datasets: ['online-consultations'] })),
    ['2026-08-registered-patients', '2026-08-oc-incomplete', '2026-10-oc-coverage'],
  );
  for (const dataset of ['appointments', 'telephony', 'workforce']) {
    assert.deepEqual(
      ids(getNhsDataNotes({ months: ['August 2026'], datasets: [dataset] })),
      ['2026-08-registered-patients'],
      dataset,
    );
  }
});

test('September 2026 notes appear on the tabs whose figures they affect', () => {
  assert.deepEqual(
    ids(getNhsDataNotes({ months: ['September 2026'], datasets: ['online-consultations'] })),
    ['2026-09-registered-patients', '2026-09-oc-new-suppliers', '2026-09-oc-incomplete', '2026-10-oc-coverage'],
  );
  for (const dataset of ['appointments', 'telephony', 'workforce']) {
    assert.deepEqual(
      ids(getNhsDataNotes({ months: ['September 2026'], datasets: [dataset] })),
      ['2026-09-registered-patients'],
      dataset,
    );
  }
});

test('October 2026 notes appear on the tabs whose figures they affect', () => {
  assert.deepEqual(
    ids(getNhsDataNotes({ months: ['October 2026'], datasets: ['online-consultations'] })),
    ['2026-10-registered-patients', '2026-10-oc-coverage', '2026-10-oc-incomplete'],
  );
  for (const dataset of ['appointments', 'telephony', 'workforce']) {
    assert.deepEqual(
      ids(getNhsDataNotes({ months: ['October 2026'], datasets: [dataset] })),
      ['2026-10-registered-patients'],
      dataset,
    );
  }
});

test('notes are limited to the months on screen', () => {
  assert.deepEqual(getNhsDataNotes({ months: ['June 2026'] }), []);
  assert.deepEqual(
    ids(getNhsDataNotes({ months: ['April 2026', 'May 2026', 'August 2026'] })),
    ['2026-04-oc-incomplete', '2026-08-registered-patients', '2026-08-oc-incomplete', '2026-10-oc-coverage'],
  );
});

test('a note NHS England flags for several months covers each of them once', () => {
  for (const month of ['July 2026', 'August 2026', 'September 2026', 'October 2026']) {
    assert.ok(
      ids(getNhsDataNotes({ months: [month], datasets: ['online-consultations'] })).includes('2026-10-oc-coverage'),
      month,
    );
  }
  assert.deepEqual(
    ids(getNhsDataNotes({ months: ['July 2026', 'August 2026', 'September 2026', 'October 2026'] }))
      .filter((id) => id === '2026-10-oc-coverage'),
    ['2026-10-oc-coverage'],
  );
  assert.deepEqual(getNhsDataNotes({ months: ['July 2026'], datasets: ['telephony'] }), []);
});

test('the registered-patient notes quote the NHS England figures', () => {
  const [august] = getNhsDataNotes({ months: ['August 2026'], datasets: ['appointments'] });
  assert.match(august.summary, /declined by 198,600 in August 2026/);
  const [september] = getNhsDataNotes({ months: ['September 2026'], datasets: ['appointments'] });
  assert.match(september.summary, /declined by 118,255 in September 2026/);
  const [october] = getNhsDataNotes({ months: ['October 2026'], datasets: ['appointments'] });
  assert.match(october.summary, /declined by 105,684 in October 2026/);
});

test('practices are matched to the suppliers NHS England named', () => {
  assert.deepEqual(
    getAffectedSuppliers({
      month: 'August 2026',
      dataset: 'online-consultations',
      suppliers: ['ECONSULT HEALTH LIMITED', 'ACCURX LIMITED', 'SILICON PRACTICE LTD', 'RAPID HEALTH'],
    }),
    ['ECONSULT HEALTH LIMITED', 'SILICON PRACTICE LTD', 'RAPID HEALTH'],
  );
  // July's only note is the unnamed-supplier coverage issue, so no practice is flagged.
  assert.deepEqual(
    getAffectedSuppliers({ month: 'July 2026', dataset: 'online-consultations', suppliers: ['ECONSULT HEALTH LIMITED'] }),
    [],
  );
  assert.deepEqual(
    getAffectedSuppliers({ month: 'August 2026', dataset: 'telephony', suppliers: ['ECONSULT HEALTH LIMITED'] }),
    [],
  );
  // Supplier names as published in the September 2026 practice-level table.
  assert.deepEqual(
    getAffectedSuppliers({
      month: 'September 2026',
      dataset: 'online-consultations',
      suppliers: ['ECONSULT HEALTH LIMITED', 'RAPID HEALTH', 'GP TRIAGE', 'ARCHVALE LTD', 'SILICON PRACTICE LTD', 'ACCURX LIMITED'],
    }),
    ['RAPID HEALTH', 'GP TRIAGE', 'ARCHVALE LTD', 'SILICON PRACTICE LTD'],
  );
  // Supplier names as published in the October 2026 practice-level table.
  assert.deepEqual(
    getAffectedSuppliers({
      month: 'October 2026',
      dataset: 'online-consultations',
      suppliers: ['ACCURX LIMITED', 'GP TRIAGE', 'OneAdvanced Limited', 'SILICON PRACTICE LTD', 'Smart General Practice Ltd',
        'RAPID HEALTH', 'ARCHVALE LTD'],
    }),
    ['GP TRIAGE', 'OneAdvanced Limited', 'SILICON PRACTICE LTD', 'Smart General Practice Ltd'],
  );
});
