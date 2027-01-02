import test from 'node:test';
import assert from 'node:assert/strict';

import { getPreviousMonths } from '../src/utils/caipAnalysisPrompt.js';

test('analysis history walks back through the calendar, whatever the year', () => {
  assert.deepEqual(getPreviousMonths('October 2026', 3), ['September 2026', 'August 2026', 'July 2026']);
  assert.deepEqual(getPreviousMonths('January 2028', 2), ['December 2027', 'November 2027']);
});

test('analysis history goes back no further than April 2024', () => {
  assert.deepEqual(getPreviousMonths('June 2024', 3), ['May 2024', 'April 2024']);
  assert.deepEqual(getPreviousMonths('April 2024', 3), []);
  assert.deepEqual(getPreviousMonths('not a month', 3), []);
});
