import test from 'node:test';
import assert from 'node:assert/strict';

import { getAffectedSuppliers, getNhsDataNotes } from '../src/constants/nhsDataNotes.js';

const ids = (notes) => notes.map((note) => note.id);

test('August 2026 notes appear on the tabs whose figures they affect', () => {
  assert.deepEqual(
    ids(getNhsDataNotes({ months: ['August 2026'], datasets: ['online-consultations'] })),
    ['2026-08-registered-patients', '2026-08-oc-incomplete'],
  );
  for (const dataset of ['appointments', 'telephony', 'workforce']) {
    assert.deepEqual(
      ids(getNhsDataNotes({ months: ['August 2026'], datasets: [dataset] })),
      ['2026-08-registered-patients'],
      dataset,
    );
  }
});

test('notes are limited to the months on screen', () => {
  assert.deepEqual(getNhsDataNotes({ months: ['July 2026'] }), []);
  assert.deepEqual(
    ids(getNhsDataNotes({ months: ['April 2026', 'May 2026', 'August 2026'] })),
    ['2026-04-oc-incomplete', '2026-08-registered-patients', '2026-08-oc-incomplete'],
  );
});

test('the registered-patient note quotes the NHS England figure', () => {
  const [note] = getNhsDataNotes({ months: ['August 2026'], datasets: ['appointments'] });
  assert.match(note.summary, /declined by 198,600 in August 2026/);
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
  assert.deepEqual(
    getAffectedSuppliers({ month: 'July 2026', dataset: 'online-consultations', suppliers: ['ECONSULT HEALTH LIMITED'] }),
    [],
  );
  assert.deepEqual(
    getAffectedSuppliers({ month: 'August 2026', dataset: 'telephony', suppliers: ['ECONSULT HEALTH LIMITED'] }),
    [],
  );
});
