import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPracticeNameMap, resolvePracticeName } from '../api/_lib/practiceNames.js';
import { importAll, publishSampleData } from './helpers/nationalData.js';
import { createTestDatabase } from './helpers/testDatabase.js';

test('names come from the newest published month', async () => {
  const db = await createTestDatabase();
  assert.equal((await loadPracticeNameMap()).size, 0);
  await publishSampleData(db, ['2026-05']);
  await importAll(db, '2026-06', { codes: ['A00001', 'D00004'] });
  const names = await loadPracticeNameMap();
  assert.deepEqual([...names.keys()].sort(), ['A00001', 'B00002', 'C00003']);
  assert.equal(names.get('A00001'), 'A00001 SURGERY');
});

test('a saved name is kept unless it is only the code', () => {
  const names = new Map([['A00001', 'EXAMPLE SURGERY']]);
  assert.equal(resolvePracticeName({ odsCode: 'A00001', practiceName: 'The Example' }, names), 'The Example');
  assert.equal(resolvePracticeName({ odsCode: 'a00001', practiceName: 'A00001' }, names), 'EXAMPLE SURGERY');
  assert.equal(resolvePracticeName({ odsCode: 'A00001' }, names), 'EXAMPLE SURGERY');
  assert.equal(resolvePracticeName({ odsCode: 'B00002', practiceName: 'B00002' }, names), 'B00002');
  assert.equal(resolvePracticeName({ odsCode: 'B00002' }, null), 'B00002');
  assert.equal(resolvePracticeName({}, names), null);
});
