import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FULL_DATA_MONTHS,
  MONTHS_NEWEST_FIRST,
  MONTHS_ORDERED,
  PRIORITY_MONTHS,
} from '../src/assets/appt/index.js';
import { getPreviousMonths } from '../src/utils/caipAnalysisPrompt.js';

test('September 2026 is the latest national-data month everywhere', () => {
  assert.equal(MONTHS_ORDERED.at(-1), 'September 2026');
  assert.equal(MONTHS_NEWEST_FIRST[0], 'September 2026');
  assert.deepEqual(PRIORITY_MONTHS, ['September 2026']);
  assert.equal(FULL_DATA_MONTHS.at(-1), 'September 2026');
});

test('analysis history walks back from September 2026 in calendar order', () => {
  assert.deepEqual(getPreviousMonths('September 2026', 3), [
    'August 2026',
    'July 2026',
    'June 2026',
  ]);
});
