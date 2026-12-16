import test from 'node:test';
import assert from 'node:assert/strict';

import { CRITERIA, CRITERIA_BY_ID, SCALE_STATUSES, SECTION_DEFINITIONS, statusAllowed } from '../src/utils/practiceWebsite/criteria.js';
import { bandFor, categoryResults, priorityFindings, summariseFindings } from '../src/utils/practiceWebsite/scoring.js';

const POSITIVE = { rating: 'well', passfail: 'pass', advisory: 'found' };
const findingsWith = (overrides = {}) => CRITERIA.map((criterion) => ({
  id: criterion.id, status: overrides[criterion.id] || POSITIVE[criterion.scale],
}));
const ids = (findings) => findings.map((finding) => finding.id);

test('the criteria cover every row of the NHS England tool, in its own groups', () => {
  const items = CRITERIA.filter((criterion) => criterion.id.startsWith('NHSE-')).map((criterion) => criterion.item);
  assert.deepEqual(items, Array.from({ length: 50 }, (_, index) => index + 1));
  const rows = CRITERIA.filter((criterion) => /^(?:COMP|ADVISORY)-/.test(criterion.id)).map((criterion) => criterion.row);
  // Row 105 of NHS England's sheet is a heading.
  assert.deepEqual(rows, Array.from({ length: 45 }, (_, index) => index + 71).filter((row) => row !== 105));
  assert.equal(CRITERIA.filter((criterion) => criterion.section === 'patient').length, 36);
  assert.equal(CRITERIA.filter((criterion) => criterion.section === 'practice').length, 14);
});

test('every criterion says what each rating means and who can fix it', () => {
  assert.equal(new Set(ids(CRITERIA)).size, CRITERIA.length);
  for (const criterion of CRITERIA) {
    assert.ok(criterion.title && criterion.owner && SECTION_DEFINITIONS.some((section) => section.id === criterion.section), criterion.id);
    for (const status of SCALE_STATUSES[criterion.scale]) {
      assert.ok(criterion[status === 'not_found' ? 'notFound' : status], `${criterion.id} does not define ${status}`);
    }
    if (criterion.scale !== 'advisory' && !criterion.informational) assert.ok(criterion.action, `${criterion.id} has no action`);
  }
  assert.equal(statusAllowed('NHSE-01', 'pass'), false);
  assert.equal(statusAllowed('NHSE-01', 'to_check'), true);
});

test('the progress score weighs all 50 usability standards equally', () => {
  assert.equal(summariseFindings(findingsWith()).overallScore, 100);
  const halves = Object.fromEntries(CRITERIA.filter((criterion) => criterion.scale === 'rating').map((criterion) => [criterion.id, 'adequate']));
  assert.equal(summariseFindings(findingsWith(halves)).overallScore, 50);
  assert.equal(summariseFindings(findingsWith({ 'NHSE-02': 'inadequate' })).overallScore, 98);
  assert.equal(summariseFindings(findingsWith({ 'NHSE-50': 'inadequate' })).overallScore, 98);
});

test('compliance, technical and optional checks never raise or lower the progress score', () => {
  const failed = Object.fromEntries(CRITERIA.filter((criterion) => criterion.scale !== 'rating')
    .map((criterion) => [criterion.id, criterion.scale === 'passfail' ? 'fail' : 'not_found']));
  const summary = summariseFindings(findingsWith(failed));
  assert.equal(summary.overallScore, 100);
  assert.equal(summary.compliance.fail, 34);
});

test('checks waiting for a person are left out of the score and never counted as passes', () => {
  const summary = summariseFindings(findingsWith({ 'NHSE-01': 'to_check', 'NHSE-02': 'not_applicable', 'NHSE-03': 'inadequate' }));
  assert.equal(summary.usability.rated, 48);
  assert.equal(summary.usability.to_check, 1);
  assert.equal(summary.usability.well, 47);
  assert.equal(summary.overallScore, Math.round((47 / 48) * 100));
});

test('there is no score until enough standards have been rated', () => {
  const unrated = Object.fromEntries(CRITERIA.filter((criterion) => criterion.scale === 'rating').slice(0, 21).map((criterion) => [criterion.id, 'to_check']));
  const summary = summariseFindings(findingsWith(unrated));
  assert.equal(summary.usability.rated, 29);
  assert.equal(summary.overallScore, null);
  assert.equal(summary.scoreBand, 'Not scored');
});

test('a critical fault caps the band however good the rest of the site is', () => {
  const summary = summariseFindings(findingsWith({ 'TECH-01': 'fail' }));
  assert.equal(summary.overallScore, 100);
  assert.equal(summary.scoreBand, 'Needs improvement');
  assert.deepEqual(summary.criticalIssues, ['TECH-01']);
  assert.deepEqual([85, 84, 70, 69, 50, 49].map((score) => bandFor(score)), ['Strong', 'Good', 'Good', 'Needs improvement', 'Needs improvement', 'Needs urgent improvement']);
  assert.equal(bandFor(20, { critical: true }), 'Needs urgent improvement');
});

test('priorities run from critical faults to Inadequate patient priorities, then the rest', () => {
  const ordered = ids(priorityFindings(findingsWith({
    'NHSE-49': 'inadequate', 'NHSE-32': 'inadequate', 'COMP-78': 'fail', 'TECH-05': 'fail', 'NHSE-04': 'adequate', 'ADVISORY-107': 'not_found',
  })));
  assert.equal(ordered[0], 'TECH-05');
  assert.equal(ordered[1], 'NHSE-32');
  assert.deepEqual(new Set(ordered.slice(2)), new Set(['NHSE-49', 'COMP-78']));
});

test('a compliance row is not listed twice when the rating it repeats is already listed', () => {
  const repeated = CRITERIA.find((criterion) => criterion.covers?.length);
  const rated = repeated.covers[0];
  const status = CRITERIA_BY_ID[rated].scale === 'rating' ? 'inadequate' : 'fail';
  assert.equal(ids(priorityFindings(findingsWith({ [repeated.id]: 'fail', [rated]: status }))).includes(repeated.id), false);
  assert.equal(ids(priorityFindings(findingsWith({ [repeated.id]: 'fail' }))).includes(repeated.id), true);
});

test('category results count each scale in its own words', () => {
  const results = categoryResults(findingsWith({ 'NHSE-02': 'adequate', 'COMP-71': 'fail' }));
  const appointments = results.find((category) => category.id === 'appointments');
  const compliance = results.find((category) => category.id === 'compliance');
  assert.equal(appointments.adequate, 1);
  assert.equal(compliance.fail, 1);
  assert.equal(compliance.score, null);
});
