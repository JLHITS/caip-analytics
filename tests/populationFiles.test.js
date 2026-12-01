import test from 'node:test';
import assert from 'node:assert/strict';

import { populationMonthFromFilename } from '../scripts/lib/populationFiles.js';

test('population filenames accept abbreviated and full month names', () => {
  assert.equal(populationMonthFromFilename('PracPopJan26.csv'), 'January 2026');
  assert.equal(populationMonthFromFilename('PracPopJuly26.csv'), 'July 2026');
  assert.equal(populationMonthFromFilename('PracPopAug26.csv'), 'August 2026');
  assert.equal(populationMonthFromFilename('PracPopSep26.csv'), 'September 2026');
  assert.equal(populationMonthFromFilename('PracPopOct26.csv'), 'October 2026');
});

test('legacy yearless population filenames retain their 2025 mapping', () => {
  assert.equal(populationMonthFromFilename('PracPopOct.csv'), 'October 2025');
  assert.equal(populationMonthFromFilename('PracPopDec.csv'), 'December 2025');
});

test('population filenames reject unknown months and missing years', () => {
  assert.throws(
    () => populationMonthFromFilename('PracPopJunk26.csv'),
    /Unrecognised population month/,
  );
  assert.throws(
    () => populationMonthFromFilename('PracPopJuly.csv'),
    /does not identify a year/,
  );
});
