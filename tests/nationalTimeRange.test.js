import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_TIME_RANGE_PRESET,
  TIME_RANGE_PRESETS,
  resolveTimeRangeMonths,
  snapshotMonthFor,
} from '../src/utils/nationalTimeRange.js';

const MONTHS = [
  'January 2025', 'February 2025', 'March 2025', 'April 2025',
  'May 2025', 'June 2025', 'July 2025', 'August 2025',
  'September 2025', 'October 2025', 'November 2025', 'December 2025',
  'January 2026', 'February 2026',
];

const resolve = (preset, extra = {}) => resolveTimeRangeMonths({ preset, months: MONTHS, ...extra });

test('presets return the newest months, oldest first', () => {
  assert.deepEqual(resolve('last3'), ['December 2025', 'January 2026', 'February 2026']);
  assert.equal(resolve('last6').length, 6);
  assert.equal(resolve('last6')[0], 'September 2025');
  assert.equal(resolve('last12').length, 12);
  assert.deepEqual(resolve('all'), MONTHS);
});

test('a preset asking for more months than exist returns the whole calendar', () => {
  assert.deepEqual(
    resolveTimeRangeMonths({ preset: 'last12', months: MONTHS.slice(-4) }),
    MONTHS.slice(-4),
  );
});

test('every preset ends on the newest published month, so snapshot figures do not move', () => {
  for (const preset of ['last3', 'last6', 'last12', 'all']) {
    assert.equal(
      snapshotMonthFor(resolve(preset)),
      'February 2026',
      `${preset} should keep the snapshot on the newest month`,
    );
  }
});

test('a custom range is inclusive and sets its own snapshot month', () => {
  const months = resolve('custom', { startMonth: 'October 2025', endMonth: 'January 2026' });
  assert.deepEqual(months, ['October 2025', 'November 2025', 'December 2025', 'January 2026']);
  assert.equal(snapshotMonthFor(months), 'January 2026');
});

test('a custom range given back to front is normalised', () => {
  assert.deepEqual(
    resolve('custom', { startMonth: 'January 2026', endMonth: 'October 2025' }),
    resolve('custom', { startMonth: 'October 2025', endMonth: 'January 2026' }),
  );
});

test('a single-month custom range resolves to that month alone', () => {
  const months = resolve('custom', { startMonth: 'May 2025', endMonth: 'May 2025' });
  assert.deepEqual(months, ['May 2025']);
  assert.equal(snapshotMonthFor(months), 'May 2025');
});

test('unknown months and unknown presets fall back to the default window', () => {
  const fallback = resolve(DEFAULT_TIME_RANGE_PRESET);
  assert.equal(fallback.length, TIME_RANGE_PRESETS[DEFAULT_TIME_RANGE_PRESET]);
  assert.deepEqual(resolve('custom', { startMonth: 'March 2019', endMonth: 'May 2025' }), fallback);
  assert.deepEqual(resolve('custom', { startMonth: 'May 2025', endMonth: undefined }), fallback);
  assert.deepEqual(resolve('nonsense'), fallback);
  assert.deepEqual(resolve(undefined), fallback);
});

test('an empty calendar resolves to no months and no snapshot month', () => {
  assert.deepEqual(resolveTimeRangeMonths({ preset: 'last6', months: [] }), []);
  assert.deepEqual(resolveTimeRangeMonths({ preset: 'last6', months: undefined }), []);
  assert.equal(snapshotMonthFor([]), null);
  assert.equal(snapshotMonthFor(undefined), null);
});

test('the resolver never hands back the caller’s calendar array', () => {
  const months = [...MONTHS];
  const resolved = resolveTimeRangeMonths({ preset: 'all', months });
  resolved.push('March 2026');
  assert.equal(months.length, MONTHS.length);
});
