import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import analyses from '../api/analyses.js';
import {
  addEvidence,
  analysesByMonth,
  analysesWithoutEvidence,
  archiveAnalyses,
  archivedAnalysis,
  deleteAnalysis,
  deleteEveryAnalysis,
  deleteMonth,
  listAnalyses,
  saveAnalysis,
  savedAnalysis,
} from '../api/_lib/caipAnalyses.js';
import { refreshAnalysisIndex } from '../api/_lib/caipAnalysisIndex.js';
import { fillInEvidence } from '../api/_lib/caipAnalysisEvidence.js';
import { LAST_MONTH, MONTH, clearAnalyses, loadContext, publishBothMonths, statementsDuring } from './helpers/analyses.js';
import { createBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const FIGURES = [{ key: 'dnaPct', value: 6.5, percentile: 80 }];

let db;
before(async () => {
  db = await createTestDatabase();
  await publishBothMonths(db);
});
beforeEach(() => clearAnalyses(db));

const save = (odsCode, month, details = {}) => saveAnalysis(db, {
  odsCode, practiceName: `${odsCode} SURGERY`, month, analysis: `${odsCode} in ${month}`, evidence: FIGURES,
  promptVersion: '2.2', model: 'gpt-6.2-astra', source: 'dashboard', ...details,
});
const saveWithoutMonth = (odsCode) => db.query(
  "INSERT INTO app.analyses (ods_code, practice_name, analysis, source) VALUES ($1, 'No month', 'text', 'dashboard')", [odsCode],
);
const open = (odsCode, month = MONTH) => createBrowser().call(analyses, { query: { odsCode, month } });
const codes = (rows) => rows.map((row) => row.odsCode).sort();

test('each practice has one analysis, and an older month never takes its place', async () => {
  const first = await save('A00001', LAST_MONTH);
  assert.equal(first.month, LAST_MONTH);
  assert.ok(first.generatedAt instanceof Date);

  const second = await save('A00001', MONTH, { source: 'scheduled' });
  assert.deepEqual([second.month, second.source, second.evidence], [MONTH, 'scheduled', FIGURES]);

  const late = await save('A00001', LAST_MONTH, { analysis: 'finished too late' });
  assert.equal(late.month, MONTH, 'the newer one is what the page shows');
  assert.equal((await savedAnalysis(db, 'A00001')).analysis, `A00001 in ${MONTH}`);
  assert.equal(await savedAnalysis(db, 'B00002'), undefined);
});

test('a month can be archived or deleted without touching the others', async () => {
  await save('A00001', MONTH);
  await save('B00002', LAST_MONTH);
  await save('C00003', LAST_MONTH);
  await save('D00004', 'August 2026');
  await saveWithoutMonth('D00005');

  assert.deepEqual(await archiveAnalyses(db, { month: LAST_MONTH }), { cleared: 2, archived: 2 });
  const kept = await archivedAnalysis(db, 'B00002', LAST_MONTH);
  assert.deepEqual([kept.analysis, kept.evidence, kept.model], [`B00002 in ${LAST_MONTH}`, FIGURES, 'gpt-6.2-astra']);
  assert.ok(kept.generatedAt instanceof Date);

  assert.deepEqual(
    (await analysesByMonth(db)).map(({ month, count, archived }) => [month, count, archived]),
    [[MONTH, 1, 0], [LAST_MONTH, 0, 2], ['August 2026', 1, 0], [null, 1, 0]],
  );
  assert.equal(await deleteMonth(db, 'August 2026'), 1);
  assert.equal(await deleteMonth(db, null), 1);
  const left = await listAnalyses(db);
  assert.deepEqual(codes(left), ['A00001']);
  assert.equal(left[0].analysis, undefined, 'the list does not carry the text');
});

test('archiving everything but the newest month keeps what it can, and a second archive replaces the first', async () => {
  await save('A00001', MONTH);
  await save('B00002', LAST_MONTH);
  await saveWithoutMonth('D00005');
  assert.deepEqual(await archiveAnalyses(db, { except: MONTH }), { cleared: 2, archived: 1 });
  assert.deepEqual(codes(await listAnalyses(db)), ['A00001']);

  await save('B00002', LAST_MONTH, { analysis: 'written again' });
  await archiveAnalyses(db, { month: LAST_MONTH });
  assert.equal((await archivedAnalysis(db, 'B00002', LAST_MONTH)).analysis, 'written again');
});

test('deleting leaves the archive alone', async () => {
  await save('A00001', LAST_MONTH);
  await archiveAnalyses(db, { month: LAST_MONTH });
  await save('A00001', MONTH);
  await save('B00002', MONTH);
  assert.equal(await deleteAnalysis(db, 'A00001'), 1);
  assert.equal(await deleteAnalysis(db, 'A00001'), 0);
  assert.equal(await deleteEveryAnalysis(db), 1);
  assert.equal((await archivedAnalysis(db, 'A00001', LAST_MONTH)).month, LAST_MONTH);
});

test('figures are worked out once for analyses saved without them', async (t) => {
  await save('A00001', MONTH, { evidence: [] });
  await save('B00002', MONTH);
  await save('C00003', LAST_MONTH, { evidence: null });
  await save('Z99999', LAST_MONTH, { evidence: [] });
  assert.deepEqual(codes(await analysesWithoutEvidence(db)), ['A00001', 'C00003', 'Z99999']);
  assert.deepEqual(codes(await analysesWithoutEvidence(db, { except: MONTH })), ['C00003', 'Z99999']);

  const loaded = [];
  const watched = (options) => { loaded.push(options); return loadContext(options); };
  await fillInEvidence(db, { except: MONTH }, { loadContext: watched });
  assert.deepEqual(loaded, [{ month: LAST_MONTH, includeHistory: false }]);
  const { evidence } = await savedAnalysis(db, 'C00003');
  assert.ok(evidence.length > 0);
  assert.ok(evidence.every((entry) => Object.keys(entry).sort().join() === 'key,percentile,value'));
  assert.deepEqual((await savedAnalysis(db, 'Z99999')).evidence, [], 'a practice that has closed has none');

  await fillInEvidence(db, { odsCode: 'B00002' }, { loadContext: watched });
  assert.equal(loaded.length, 1, 'nothing is loaded when nothing is missing');
  await addEvidence(db, MONTH, { B00002: [] });
  assert.deepEqual((await savedAnalysis(db, 'B00002')).evidence, FIGURES, 'figures already saved are not replaced');

  const log = t.mock.method(console, 'error', () => {});
  await fillInEvidence(db, { odsCode: 'A00001' }, { loadContext: async () => { throw new Error('the site is down'); } });
  assert.equal(log.mock.callCount(), 1, 'a failure is logged, and the analysis is left as it was');
});

test('a page is given its analysis and last month’s, and the database is not asked again', async () => {
  await save('A00001', LAST_MONTH);
  await archiveAnalyses(db, { month: LAST_MONTH });
  await save('A00001', MONTH);

  let first;
  assert.ok(await statementsDuring(db, async () => { first = await open('A00001'); }) > 0);
  assert.equal(first.status, 200);
  assert.deepEqual(Object.keys(first.body.saved).sort(), ['analysis', 'generatedAt', 'month', 'odsCode', 'practiceName', 'promptVersion']);
  assert.equal(first.body.saved.analysis, `A00001 in ${MONTH}`);
  assert.equal(first.body.previous.month, LAST_MONTH);
  assert.deepEqual(first.body.previous.evidence, FIGURES);

  const statements = await statementsDuring(db, async () => {
    assert.deepEqual((await open('A00001')).body, first.body);
    assert.deepEqual((await open('B00002')).body, { saved: null, previous: null });
  });
  assert.equal(statements, 0, 'neither for an analysis already opened nor for one that does not exist');
});

test('what was missing is not remembered as missing once it has been written', async () => {
  assert.deepEqual((await open('A00001')).body, { saved: null, previous: null });
  await save('A00001', MONTH);
  await refreshAnalysisIndex(db);
  assert.equal((await open('A00001')).body.saved.month, MONTH);

  await save('A00001', MONTH, { analysis: 'written again' });
  await refreshAnalysisIndex(db);
  assert.equal((await open('A00001')).body.saved.analysis, 'written again');

  await deleteAnalysis(db, 'A00001');
  await refreshAnalysisIndex(db);
  assert.equal((await open('A00001')).body.saved, null);
});

test('with nothing saved, the month on screen decides which archived analysis is offered', async () => {
  await save('A00001', LAST_MONTH);
  await archiveAnalyses(db, { month: LAST_MONTH });
  assert.equal((await open('A00001', MONTH)).body.previous.month, LAST_MONTH);
  assert.equal((await open('A00001', LAST_MONTH)).body.previous, null);
});

test('a PCN has an analysis too, and nonsense is refused', async () => {
  await save('PCN-U00001', MONTH);
  await save('PCN-U', MONTH);
  assert.equal((await open('PCN-U00001')).body.saved.month, MONTH);
  assert.equal((await open('PCN-U')).body.saved.month, MONTH);
  for (const [odsCode, month] of [['a00001', MONTH], ['A00001', 'Smarch 2026'], [undefined, MONTH], ['A00001', undefined], ['__proto__', MONTH]]) {
    assert.equal((await createBrowser().call(analyses, { query: { odsCode, month } })).status, 400);
  }
  assert.equal((await createBrowser().call(analyses, { method: 'POST' })).status, 405);
});

test('if the database cannot be reached, the last good answer is used', async (t) => {
  await save('A00001', MONTH);
  await open('A00001');
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  const index = JSON.parse(db.cache.values.get('analyses:index'));
  db.cache.values.set('analyses:index', JSON.stringify({ ...index, at: 0 }));
  const { query } = db;
  db.query = async () => { throw new Error('asleep'); };
  try {
    assert.equal((await open('A00001')).body.saved.month, MONTH);
    db.cache.values.clear();
    const refused = await open('A00001');
    assert.equal(refused.status, 503);
    assert.match(refused.body.error, /Please try again in a moment/);
  } finally {
    db.query = query;
  }
});
