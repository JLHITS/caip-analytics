import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase } from './helpers/testDatabase.js';
import { inspectorFigures } from '../api/_lib/practiceAccess/figures.js';
import { cleanEvent, readFeedback, saveEvents, saveFeedback } from '../api/_lib/practiceAccess/usage.js';

let db;
let made;
before(async () => { db = await createTestDatabase(); });
beforeEach(async () => {
  made = 0;
  await db.exec('TRUNCATE app.inspector_events, app.inspector_feedback, app.inspector_self_verifications');
});

const browser = { visitorId: 'visitor_abcdefgh', sessionId: 'session_abcdefgh' };
const record = (events) => saveEvents(db, events.map(({ type, at = '2026-12-16T09:00:00Z', ...sent }) => {
  made += 1;
  return cleanEvent({ ...browser, ...sent }, { id: `event_${made}`, type, createdAt: new Date(at) });
}));

test('www aliases are one practice, and only completed inspections are scored', async () => {
  const common = { domain: 'www.orchardsurgery.nhs.uk' };
  const report = { ...common, odsCode: 'C82040', inspectionId: 'inspection_one', overallScore: 80 };
  await record([
    { ...common, type: 'inspection_started', at: '2026-08-12T09:00:00Z' },
    {
      ...report, domain: 'orchardsurgery.nhs.uk', type: 'inspection_completed', practiceName: 'Orchard Surgery',
      status: 'complete', cached: false, at: '2026-08-12T09:01:00Z',
    },
    { ...report, type: 'report_viewed', at: '2026-08-12T09:02:00Z' },
    { ...report, type: 'section_viewed', section: 'findings', at: '2026-08-12T09:03:00Z' },
    {
      ...report, type: 'inspection_completed', inspectionId: 'inspection_two', practiceName: 'Orchard Surgery', overallScore: 100,
      status: 'partial', cached: true, visitorId: 'visitor_somebody', at: '2026-08-12T10:01:00Z',
    },
  ]);

  const { practices, breakdowns, totals } = await inspectorFigures(db);
  assert.deepEqual(practices, [{
    key: 'domain:orchardsurgery.nhs.uk',
    practiceName: 'Orchard Surgery',
    odsCode: 'C82040',
    domain: 'www.orchardsurgery.nhs.uk',
    visitors: 2,
    completed: 2,
    stopped: 0,
    averageScore: 90,
    lastAt: new Date('2026-08-12T10:01:00Z'),
    total: 1,
  }]);
  assert.deepEqual(breakdowns.outcomes, [{ key: 'complete', count: 1 }, { key: 'partial', count: 1 }]);
  assert.deepEqual(breakdowns.sources, [{ key: 'cached', count: 1 }, { key: 'live', count: 1 }]);
  assert.deepEqual(
    [totals.visitors, totals.sessions, totals.started, totals.completed, totals.stopped], [2, 1, 1, 2, 0],
  );
});

test('practices without a website are grouped by their code, and then by name', async () => {
  await record([
    { type: 'inspection_failed', odsCode: 'C82040', practiceName: 'Orchard Surgery', at: '2026-08-12T09:00:00Z' },
    { type: 'inspection_failed', odsCode: 'C82040', practiceName: 'The Orchard Surgery', at: '2026-08-12T10:00:00Z' },
    { type: 'validation_failed', practiceName: 'Hill Practice', at: '2026-08-12T11:00:00Z' },
    { type: 'tool_opened', practiceName: 'HILL PRACTICE', at: '2026-08-12T12:00:00Z' },
    { type: 'tool_opened' },
  ]);
  const { practices } = await inspectorFigures(db);
  assert.deepEqual(practices.map(({ key, practiceName, stopped, averageScore }) => [key, practiceName, stopped, averageScore]), [
    ['name:hill practice', 'HILL PRACTICE', 1, null],
    ['ods:C82040', 'The Orchard Surgery', 2, null],
  ]);
});

test('interactions and stops are broken down, and feedback is counted', async () => {
  await record([
    { type: 'section_viewed', section: 'findings' },
    { type: 'section_viewed', section: 'findings' },
    { type: 'section_viewed', section: 'actions' },
    { type: 'section_viewed' },
    { type: 'scroll_depth', scrollDepth: 100 },
    { type: 'scroll_depth', scrollDepth: 50 },
    { type: 'scroll_depth', scrollDepth: 50 },
    { type: 'scroll_depth', scrollDepth: 25 },
    { type: 'scroll_depth' },
    { type: 'export_used', exportFormat: 'pdf' },
    { type: 'inspection_failed', errorCode: 'request_timeout' },
    { type: 'validation_failed', status: 'validation_failed', errorCode: 'practice_not_verified' },
    { type: 'inspection_failed' },
    { type: 'report_engaged', durationSeconds: 30 },
    { type: 'report_engaged', durationSeconds: 91 },
    { type: 'report_engaged' },
    { type: 'feedback_dismissed' },
  ]);
  const answer = (feedbackId, usefulness) => saveFeedback(db, readFeedback({ ...browser, feedbackId, usefulness }));
  await answer('feedback_1', 'useful');
  await answer('feedback_2', 'not_useful');

  const { breakdowns, totals, feedback, events } = await inspectorFigures(db);
  assert.deepEqual(breakdowns.sections, [{ key: 'findings', count: 2 }, { key: 'actions', count: 1 }, { key: 'unknown', count: 1 }]);
  assert.deepEqual(breakdowns.scrolls, [{ key: '25', count: 1 }, { key: '50', count: 2 }, { key: '100', count: 1 }]);
  assert.deepEqual(breakdowns.exports, [{ key: 'pdf', count: 1 }]);
  assert.deepEqual(breakdowns.stops.map(({ key }) => key), ['inspection_failed', 'practice_not_verified', 'request_timeout']);
  assert.deepEqual(breakdowns.events.find(({ key }) => key === 'feedback_submitted'), { key: 'feedback_submitted', count: 2 });
  assert.deepEqual([totals.stopped, totals.exports, totals.dismissed], [3, 1, 1]);
  assert.deepEqual([totals.engaged, totals.averageSeconds], [3, 61], 'a visit of unknown length is left out of the average');
  assert.deepEqual([totals.useful, totals.notUseful, feedback.length, feedback[0].total], [1, 1, 2, 2]);
  assert.equal(events.length, 19);
});

test('scores from different versions of the rules are never averaged together', async () => {
  const average = async (scores) => {
    await db.exec('TRUNCATE app.inspector_events');
    await record(scores.map(([overallScore, ruleSetVersion]) => ({
      type: 'inspection_completed', domain: 'orchardsurgery.nhs.uk', overallScore, ruleSetVersion,
    })));
    return (await inspectorFigures(db)).practices[0].averageScore;
  };
  assert.equal(await average([[98, '1.3.0'], [96, '1.4.0'], [70, '2.0.0'], [80, '2.1.0']]), 75);
  assert.equal(await average([[98, '1.3.0'], [96, undefined]]), 98);
  assert.equal(await average([[90, '1.3.0'], [80, '1.4.0']]), 85);
  assert.equal(await average([[90, '1.3.0'], [null, '2.0.0']]), 90, 'a report without a score does not hide older ones');
  // Anyone can send a version, so it must not stop the figures from loading.
  assert.equal(await average([[90, '1.3.0'], [50, '99999999999999999999999999999999']]), 50);
});

test('a period is made of whole days in London, and can be left open', async () => {
  await record([
    { type: 'tool_opened', at: '2026-06-30T22:59:59.999Z' },
    { type: 'tool_opened', at: '2026-06-30T23:00:00Z' }, // midnight on 1 July
    { type: 'tool_opened', at: '2026-07-31T22:59:59.999Z' },
    { type: 'tool_opened', at: '2026-07-31T23:00:00Z' }, // midnight on 1 August
    { type: 'tool_opened', at: '2026-12-31T23:30:00Z' },
  ]);
  const opened = async (period) => (await inspectorFigures(db, period)).breakdowns.events[0]?.count ?? 0;
  assert.equal(await opened({ from: '2026-07-01', to: '2026-07-31' }), 2);
  assert.equal(await opened({ from: '2026-12-31', to: '2026-12-31' }), 1);
  assert.equal(await opened({ to: '2026-07-31' }), 3);
  assert.equal(await opened({ from: '2026-08-01' }), 2);
  assert.equal(await opened({}), 5);
  assert.equal(await opened({ from: '2027-01-01', to: '2027-01-31' }), 0);
});

test('with nothing recorded there are zeroes rather than gaps', async () => {
  const empty = await inspectorFigures(db, { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(empty, {
    totals: {
      visitors: 0, sessions: 0, started: 0, completed: 0, stopped: 0, engaged: 0, averageSeconds: 0, exports: 0, dismissed: 0,
      useful: 0, notUseful: 0,
    },
    breakdowns: { events: [], sections: [], scrolls: [], exports: [], stops: [], outcomes: [], sources: [] },
    practices: [],
    feedback: [],
    selfVerifications: [],
    events: [],
  });
});

test('long lists are cut to the newest and say how many there are', async () => {
  await db.query(`
    INSERT INTO app.inspector_self_verifications (id, created_at, ip_address, outcome)
    SELECT 'sv-' || n, now() - make_interval(mins => n), CASE WHEN n <= 3 THEN '198.51.100.25' ELSE '203.0.113.' || n END, 'complete'
    FROM generate_series(1, 210) AS n`);
  await record(Array.from({ length: 160 }, (_, index) => ({
    type: 'inspection_completed', odsCode: `A${10000 + index}`, at: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(),
  })));

  const { selfVerifications, practices, events } = await inspectorFigures(db);
  assert.equal(selfVerifications.length, 200);
  assert.equal(selfVerifications[0].id, 'sv-1');
  assert.equal(selfVerifications[0].total, 210);
  assert.deepEqual(selfVerifications.slice(0, 4).map(({ fromAddress }) => fromAddress), [3, 3, 3, 1]);
  assert.equal(practices.length, 100);
  assert.deepEqual([practices[0].odsCode, practices[0].total], ['A10159', 160]);
  assert.equal(events.length, 150);
  assert.equal(events[0].odsCode, 'A10159');
});
