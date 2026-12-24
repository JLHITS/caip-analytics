import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PREPROCESS_DATASETS,
  parsePreprocessOptions,
} from '../scripts/lib/preprocessOptions.js';

test('preprocessing defaults to every dataset', () => {
  const options = parsePreprocessOptions([]);
  assert.deepEqual(options.datasets, PREPROCESS_DATASETS);
  assert.equal(options.includes('appointments'), true);
  assert.equal(options.includes('qof'), true);
  assert.equal(PREPROCESS_DATASETS.at(-1), 'qof', 'QOF takes practice names from an earlier dataset');
  assert.equal(options.verify, false);
  assert.deepEqual(options.allowedRemovedMonths.appointments, []);
});

test('appointments-only and dataset aliases select bounded preprocessing work', () => {
  const appointments = parsePreprocessOptions(['--appointments-only', '--verify']);
  assert.deepEqual(appointments.datasets, ['appointments']);
  assert.equal(appointments.verify, true);

  const selected = parsePreprocessOptions(['--datasets=oc,telephony,oc']);
  assert.deepEqual(selected.datasets, ['online-consultations', 'telephony']);
  assert.equal(selected.includes('workforce'), false);
});

test('historical month removals require explicit dataset-scoped ISO month flags', () => {
  const options = parsePreprocessOptions([
    '--allow-remove-month=appointments:2025-01',
    '--allow-remove-month',
    'oc:2024-04',
    '--allow-remove-month=appointments:2025-01',
  ]);
  assert.deepEqual(options.allowedRemovedMonths.appointments, ['2025-01']);
  assert.deepEqual(options.allowedRemovedMonths['online-consultations'], ['2024-04']);
  assert.throws(
    () => parsePreprocessOptions(['--allow-remove-month=appointments:January-2025']),
    /must use <dataset>:YYYY-MM/,
  );
  assert.throws(
    () => parsePreprocessOptions(['--allow-remove-month=nope:2025-01']),
    /Unknown removal dataset/,
  );
});

test('unknown preprocessing options and datasets fail explicitly', () => {
  assert.throws(() => parsePreprocessOptions(['--datasets=appointments,nope']), /Unknown dataset/);
  assert.throws(() => parsePreprocessOptions(['--unexpected']), /Unknown preprocessing option/);
});
