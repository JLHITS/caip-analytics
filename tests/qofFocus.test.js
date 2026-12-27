import test from 'node:test';
import assert from 'node:assert/strict';

import { FOCUS_GROUPS, buildFocus, topFocus } from '../src/utils/qof/focus.js';
import { buildModel } from '../src/utils/qof/model.js';
import { comparePace, shareBuilt, yearPosition } from '../src/utils/qof/pace.js';
import { achievementTable } from '../src/utils/qof/exports.js';
import { emptyRecord } from '../src/utils/qof/storage.js';
import { directory, loadPractice } from './helpers/qofData.js';

const CHRISTMAS = new Date(2026, 11, 24);

/** A made-up report: every published indicator at a multiple of where last year would be today. */
function report(odsCode, push = () => 1, date = CHRISTMAS) {
  const source = loadPractice(odsCode);
  const { fraction } = yearPosition(date);
  const indicators = {};
  buildModel(source).indicators.forEach((row) => {
    if (row.basis !== 'published' || !row.denominator) return;
    const share = row.cohort ? 1 : shareBuilt(row, fraction);
    const numerator = Math.min(row.denominator, Math.round((row.percentage * share * push(row) * row.denominator) / 100));
    indicators[row.code] = { numerator, denominator: row.denominator, percentage: (numerator / row.denominator) * 100, source: 'upload' };
  });
  return buildModel({ ...source, saved: { ...emptyRecord(), indicators } });
}

test('a sheet that scores today as year end is compared with a whole year, not part of one', () => {
  const model = report('A81001');
  const asToday = { ...model, saved: { ...model.saved, upload: { sheet: 'today' } } };
  const expected = (one, code) => comparePace(one, CHRISTMAS).rows.find((row) => row.code === code).expectedPercentage;
  const finish = model.byCode.get('AST015').lastPercentage;
  assert.ok(expected(model, 'AST015') < finish);
  assert.equal(expected(asToday, 'AST015'), finish);
  const behind = (one) => buildFocus(one, CHRISTMAS).lists.find((list) => list.key === 'behind').rows.length;
  assert.ok(behind(asToday) > behind(model));
});

test('nothing is highlighted until a practice adds its own report', () => {
  const source = loadPractice('A81001');
  assert.equal(buildFocus(buildModel(source), CHRISTMAS), null);
  const saved = { ...emptyRecord(), indicators: { DM020: { numerator: 10, denominator: 200, percentage: 5 } } };
  assert.equal(buildFocus(buildModel({ ...source, saved }), CHRISTMAS), null);
});

test('every reported indicator is counted once, in one list or in the remainder', () => {
  directory.practices.filter((practice) => practice.shard).filter((_, position) => position % 400 === 0).forEach(({ odsCode }) => {
    const model = report(odsCode, (row) => (row.code.charCodeAt(1) % 2 ? 0.7 : 1.1));
    const focus = buildFocus(model, CHRISTMAS);
    const rows = focus.lists.flatMap((list) => list.rows);
    assert.equal(new Set(rows.map((row) => row.code)).size, rows.length);
    const leftOut = model.indicators.filter((row) => row.basis === 'yours' && row.state !== 'full' && (!row.toFull || row.outOfReach)).length;
    assert.equal(rows.length + focus.done + focus.onCourse + leftOut, focus.reported, odsCode);
    rows.forEach((row) => assert.ok(row.toFull >= 1 && row.gapValue > 0 && row.basis === 'yours', `${odsCode} ${row.code}`));
    focus.lists.forEach((list) => {
      assert.ok(Math.abs(list.total.value - list.rows.reduce((sum, row) => sum + row.gapValue, 0)) < 1e-9);
      assert.equal(list.name, FOCUS_GROUPS[list.key].name);
    });
  });
});

test('quick wins need 20 patients or fewer, and the best paid come first', () => {
  const { lists: [quick], first } = buildFocus(report('A81001'), CHRISTMAS);
  assert.ok(quick.rows.length > 0);
  assert.equal(first.code, quick.rows[0].code);
  quick.rows.forEach((row, position) => {
    assert.ok(row.toFull <= 20 && !row.improvement);
    if (position > 1) assert.ok(quick.rows[position - 1].perPatient >= row.perPatient);
  });
});

test('a test tied to the date of diagnosis is listed but never leads', () => {
  const { lists: [quick], first } = buildFocus(report('C84621'), CHRISTMAS);
  const best = quick.rows.reduce((a, b) => (b.perPatient > a.perPatient ? b : a));
  assert.equal(best.code, 'AST014');
  assert.equal(first.steady, undefined);
  assert.equal(quick.rows[1].code, 'AST014');
});

test('a slipping indicator is flagged, and one keeping last year’s pace is not', () => {
  const slipping = buildFocus(report('A81001', (row) => (row.code === 'HYP010' ? 0.7 : 1)), CHRISTMAS);
  const behind = slipping.lists.find((list) => list.key === 'behind').rows;
  assert.deepEqual(behind.map((row) => row.code), ['HYP010']);
  assert.ok(behind[0].usual > behind[0].percentage && behind[0].atRisk > 0);
  const steady = buildFocus(report('A81001'), CHRISTMAS);
  assert.equal(steady.byCode.get('HYP010')?.focus === 'behind', false);
  assert.ok(steady.onCourse > 0);
});

test('six-month prescriptions are left to repeats when the practice is keeping pace', () => {
  const focus = buildFocus(report('A81001', () => 1.02), CHRISTMAS);
  focus.lists[0].rows.filter((row) => row.window <= 6).forEach((row) => assert.ok(row.shortfall > 0, row.code));
});

test('a perfect report leaves nothing to chase', () => {
  const source = loadPractice('A81001');
  const indicators = Object.fromEntries(buildModel(source).indicators.map((row) => [row.code, { numerator: 100, denominator: 100, percentage: 100 }]));
  const focus = buildFocus(buildModel({ ...source, saved: { ...emptyRecord(), indicators } }), CHRISTMAS);
  assert.equal(focus.first, null);
  assert.equal(focus.done, 43);
  assert.deepEqual(topFocus(focus, 3), []);
});

test('the short list mixes the three groups, and the export names them', () => {
  const model = report('A81001', (row) => (['HYP010', 'NDH003'].includes(row.code) ? 0.7 : 1));
  const focus = buildFocus(model, CHRISTMAS);
  assert.deepEqual(topFocus(focus, 3).map((row) => row.focus), ['quick', 'behind', 'big']);
  assert.equal(topFocus(focus, 6).length, 6);
  const [head, ...rows] = achievementTable(model, focus);
  assert.equal(head.at(-1), 'Focus');
  assert.equal(rows.find(([code]) => code === 'HYP010').at(-1), 'Falling behind');
  assert.ok(rows.every((row) => row.length === head.length));
  assert.equal(achievementTable(model)[0].at(-1), 'England %');
});
