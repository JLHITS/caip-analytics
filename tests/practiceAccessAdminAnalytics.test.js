import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalPracticeDomain,
  summarisePracticeAccessAnalytics,
} from '../src/utils/practiceAccessAdminAnalytics.js';

test('practice analytics coalesces www aliases and scores completed inspections once', () => {
  const common = {
    visitorId: 'visitor_abcdefgh',
    sessionId: 'session_abcdefgh',
    domain: 'www.orchardsurgery.nhs.uk',
  };
  const events = [
    { ...common, eventType: 'inspection_started', createdAt: '2026-08-12T09:00:00Z' },
    {
      ...common,
      domain: 'orchardsurgery.nhs.uk',
      eventType: 'inspection_completed',
      inspectionId: 'inspection_one',
      odsCode: 'C82040',
      practiceName: 'Orchard Surgery',
      overallScore: 80,
      status: 'complete',
      cached: false,
      createdAt: '2026-08-12T09:01:00Z',
    },
    {
      ...common,
      eventType: 'report_viewed',
      inspectionId: 'inspection_one',
      odsCode: 'C82040',
      overallScore: 80,
    },
    {
      ...common,
      eventType: 'section_viewed',
      inspectionId: 'inspection_one',
      odsCode: 'C82040',
      overallScore: 80,
      section: 'findings',
    },
    {
      ...common,
      eventType: 'inspection_completed',
      inspectionId: 'inspection_two',
      odsCode: 'C82040',
      practiceName: 'Orchard Surgery',
      overallScore: 100,
      status: 'partial',
      cached: true,
      createdAt: '2026-08-12T10:01:00Z',
    },
  ];

  const result = summarisePracticeAccessAnalytics(events, []);

  assert.equal(canonicalPracticeDomain('WWW.OrchardSurgery.nhs.uk.'), 'orchardsurgery.nhs.uk');
  assert.equal(result.practiceRows.length, 1);
  assert.equal(result.practiceRows[0].starts, 1);
  assert.equal(result.practiceRows[0].completed, 2);
  assert.equal(result.practiceRows[0].averageScore, 90);
  assert.equal(result.practiceRows[0].odsCode, 'C82040');
  assert.equal(result.practiceRows[0].practiceName, 'Orchard Surgery');
  assert.deepEqual(result.statusBreakdown.map(({ key, count }) => ({ key, count })), [
    { key: 'complete', count: 1 },
    { key: 'partial', count: 1 },
  ]);
  assert.deepEqual(result.cacheBreakdown.map(({ key, count }) => ({ key, count })), [
    { key: 'cached', count: 1 },
    { key: 'live', count: 1 },
  ]);
});

test('practice analytics builds detailed interaction and failure breakdowns', () => {
  const events = [
    { eventType: 'section_viewed', section: 'findings' },
    { eventType: 'section_viewed', section: 'findings' },
    { eventType: 'section_viewed', section: 'actions' },
    { eventType: 'scroll_depth', scrollDepth: 50 },
    { eventType: 'scroll_depth', scrollDepth: 25 },
    { eventType: 'export_used', exportFormat: 'pdf' },
    { eventType: 'inspection_failed', errorCode: 'request_timeout' },
    { eventType: 'validation_failed', status: 'validation_failed', errorCode: 'practice_not_verified' },
  ];

  const result = summarisePracticeAccessAnalytics(events, [
    { usefulness: 'useful' },
    { usefulness: 'not_useful' },
  ]);

  assert.deepEqual(result.sectionBreakdown.map(({ key, count }) => ({ key, count })), [
    { key: 'findings', count: 2 },
    { key: 'actions', count: 1 },
  ]);
  assert.deepEqual(result.scrollBreakdown.map(({ label, count }) => ({ label, count })), [
    { label: '25%', count: 1 },
    { label: '50%', count: 1 },
  ]);
  assert.deepEqual(result.exportBreakdown.map(({ label, count }) => ({ label, count })), [
    { label: 'PDF', count: 1 },
  ]);
  assert.equal(result.failureBreakdown.length, 2);
  assert.equal(result.useful, 1);
  assert.equal(result.notUseful, 1);
});

test('scores from different versions of the rules are never averaged together', () => {
  const inspection = (overallScore, ruleSetVersion) => ({
    eventType: 'inspection_completed', domain: 'orchardsurgery.nhs.uk', odsCode: 'C82040', overallScore, ruleSetVersion, createdAt: '2026-12-16T09:00:00Z',
  });
  const average = (events) => summarisePracticeAccessAnalytics(events).practiceRows[0].averageScore;
  assert.equal(average([inspection(98, '1.3.0'), inspection(96, '1.4.0'), inspection(70, '2.0.0'), inspection(80, '2.1.0')]), 75);
  assert.equal(average([inspection(98, '1.3.0'), inspection(96, undefined)]), 98);
  assert.equal(average([inspection(90, '1.3.0'), inspection(80, '1.4.0')]), 85);
});
