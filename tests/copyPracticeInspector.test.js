import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectorFigures } from '../api/_lib/practiceAccess/figures.js';
import { finishSelfVerification } from '../api/_lib/practiceAccess/store.js';
import { claimFeedbackEmail, readFeedback, saveFeedback } from '../api/_lib/practiceAccess/usage.js';
import { COLLECTIONS } from '../scripts/firestore-copy/index.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const inDays = (days) => new Date(Date.now() + days * 86_400_000);
const MADE = inDays(-10);
const lasting = { createdAt: MADE, updatedAt: MADE, expiresAt: inDays(20) };
const all = async (sql) => (await db.query(sql)).rows;

beforeEach(() => db.exec(
  'TRUNCATE app.inspector_events, app.inspector_feedback, app.inspector_reports, app.inspector_self_verifications',
));

/** Copies documents the way the script does. Returns how many were left out and how many rows there are now. */
async function copy(collection, documents) {
  const { save, held } = COLLECTIONS.find((job) => job.collection === collection);
  const leftOut = await save(db, documents.map(({ id, ...data }) => ({ id, path: `${collection}/${id}`, data })));
  const [{ count }] = await all(`SELECT count(*) AS count FROM ${held}`);
  return { leftOut, rows: count };
}

const who = { visitorId: 'visitor_abcdefgh', sessionId: 'session_abcdefgh' };
const about = {
  inspectionId: 'inspection_abcdefgh', odsCode: 'C12345', practiceName: 'Orchard Surgery', domain: 'www.orchardsurgery.nhs.uk',
  status: 'complete', overallScore: 81.25, scoreBand: 'Good', ruleSetVersion: '2.1.0', pagesAttempted: 20, pagesSucceeded: 18, cached: false,
};

test('events are copied once, and those that cannot be used are counted', async () => {
  const event = { schemaVersion: 1, ...lasting, ...who };
  const events = [
    { id: 'event_viewed1', eventId: 'event_viewed1', eventType: 'report_viewed', ...event, ...about, findingsCount: 24, priorityActionsCount: 6 },
    { id: 'event_scroll1', eventId: 'event_scroll1', eventType: 'scroll_depth', ...event, scrollDepth: 75, section: 'findings' },
    { id: 'feedback_f1', eventType: 'feedback_submitted', usefulness: 'useful', hasText: true, ...event, ...about },
    { id: 'event_odd', eventType: 'export_used', createdAt: MADE, ...who, overallScore: 'high', domain: 'not a host', practiceName: 'Nul\0l', exportFormat: null },
    { id: 'event_expired', eventType: 'tool_opened', ...event, expiresAt: inDays(-1) },
    { id: 'event_undated', eventType: 'tool_opened', ...who },
    { id: 'event_nobody', eventType: 'tool_opened', ...lasting },
    { id: 'event_untyped', ...event },
  ];
  assert.deepEqual(await copy('practiceAccessEvents', events), { leftOut: 4, rows: 4 });
  await db.query("UPDATE app.inspector_events SET section = 'kept' WHERE id = 'event_scroll1'");
  assert.deepEqual(await copy('practiceAccessEvents', events), { leftOut: 4, rows: 4 });

  const copied = Object.fromEntries((await all('SELECT * FROM app.inspector_events')).map(({ id, ...row }) => [id, row]));
  const set = (row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));
  const base = { created_at: MADE, visitor_id: 'visitor_abcdefgh', session_id: 'session_abcdefgh' };
  const report = {
    inspection_id: 'inspection_abcdefgh', ods_code: 'C12345', practice_name: 'Orchard Surgery', domain: 'www.orchardsurgery.nhs.uk',
    status: 'complete', overall_score: 81.25, score_band: 'Good', rule_set_version: '2.1.0', cached: false, pages_attempted: 20, pages_succeeded: 18,
  };
  assert.deepEqual(set(copied.event_viewed1), { type: 'report_viewed', ...base, ...report, findings_count: 24, priority_actions_count: 6 });
  assert.deepEqual(set(copied.event_scroll1), { type: 'scroll_depth', ...base, scroll_depth: 75, section: 'kept' });
  assert.deepEqual(set(copied.feedback_f1), { type: 'feedback_submitted', ...base, ...report });
  assert.deepEqual(set(copied.event_odd), { type: 'export_used', ...base, practice_name: 'Null' });
});

test('feedback is copied with its email, and a newer answer is never undone', async () => {
  const comment = 'Clear,\nand practical.';
  const answers = [
    { id: 'feedback_sent1', feedbackId: 'feedback_sent1', ...lasting, ...who, ...about, usefulness: 'useful', feedback: comment, hasText: true, emailStatus: 'sent', emailClaimedAt: MADE, emailedAt: MADE },
    { id: 'feedback_rated', ...lasting, ...who, usefulness: 'not_useful', feedback: '', hasText: false, emailStatus: 'not_requested' },
    { id: 'feedback_failed', ...lasting, ...who, usefulness: 'useful', feedback: 'Retry me.', emailStatus: 'failed', emailError: 'Provider down', emailClaimedAt: null },
    { id: 'feedback_sending', ...lasting, ...who, usefulness: 'useful', feedback: 'Under way.', emailStatus: 'sending', emailClaimedAt: MADE },
    { id: 'feedback_unrated', ...lasting, ...who, usefulness: 'perhaps' },
    { id: 'feedback_expired', ...lasting, ...who, usefulness: 'useful', expiresAt: inDays(-1) },
  ];
  assert.deepEqual(await copy('practiceAccessFeedback', answers), { leftOut: 2, rows: 4 });
  assert.deepEqual(
    await all(`SELECT id, created_at, updated_at, usefulness, comment, ods_code, overall_score, email_status, email_error, emailed_at
      FROM app.inspector_feedback WHERE id IN ('feedback_sent1', 'feedback_rated') ORDER BY id DESC`),
    [
      { id: 'feedback_sent1', created_at: MADE, updated_at: MADE, usefulness: 'useful', comment, ods_code: 'C12345', overall_score: 81.25, email_status: 'sent', email_error: null, emailed_at: MADE },
      { id: 'feedback_rated', created_at: MADE, updated_at: MADE, usefulness: 'not_useful', comment: null, ods_code: null, overall_score: null, email_status: 'not_requested', email_error: null, emailed_at: null },
    ],
  );
  // Only the one that failed is still to be emailed, if its browser sends it again.
  const toEmail = await Promise.all(['feedback_sent1', 'feedback_rated', 'feedback_failed', 'feedback_sending'].map((id) => claimFeedbackEmail(db, id)));
  assert.deepEqual(toEmail.map((row) => row?.comment), [undefined, undefined, 'Retry me.', undefined]);

  // One visitor changes their mind on the new site, and another on the old one.
  await saveFeedback(db, readFeedback({ ...who, feedbackId: 'feedback_rated', usefulness: 'useful', feedback: 'Now I see.' }));
  const changed = answers.with(0, { ...answers[0], updatedAt: inDays(-5), usefulness: 'not_useful' });
  for (const documents of [answers, changed, answers]) {
    assert.deepEqual(await copy('practiceAccessFeedback', documents), { leftOut: 2, rows: 4 });
  }
  assert.deepEqual(await all("SELECT usefulness, comment FROM app.inspector_feedback WHERE id IN ('feedback_sent1', 'feedback_rated') ORDER BY id"), [
    { usefulness: 'useful', comment: 'Now I see.' }, { usefulness: 'not_useful', comment },
  ]);
  assert.equal((await all("SELECT email_status FROM app.inspector_feedback WHERE id = 'feedback_failed'"))[0].email_status, 'sending');
});

test('only the result of an inspection is copied, whichever rules it was made under', async () => {
  const report = {
    inspectionId: 'abcdef123456', reportId: 'abcdef123456', ruleSetVersion: '2.1.0', normalizedUrl: 'https://www.orchardsurgery.nhs.uk/',
    inspectedAt: inDays(-3).toISOString(), status: 'complete', overallScore: 71.5, scoreBand: 'Good',
    validation: { state: 'verified', practice: { odsCode: 'C12345', name: 'Orchard Surgery' } },
    pages: { attempted: 20, succeeded: 19, inspectedUrls: ['https://www.orchardsurgery.nhs.uk/'] },
    findings: [{ id: 'NHSE-01', status: 'well', evidence: 'A long quotation from the page' }, { id: 'NHSE-02', status: 'missing' }],
  };
  const inspections = [
    { id: 'abcdef123456', report, createdAt: MADE, expiresAt: inDays(20) },
    { id: 'old-rules', report: { normalizedUrl: 'https://hillpractice.nhs.uk/', findings: [{ id: 'phone-number', status: 'significant_issue' }] }, createdAt: MADE },
    { id: 'expired', report, createdAt: MADE, expiresAt: inDays(-1) },
    { id: 'empty', createdAt: MADE, expiresAt: inDays(20) },
  ];
  assert.deepEqual(await copy('practiceAccessInspections', inspections), { leftOut: 2, rows: 2 });
  assert.deepEqual(await copy('practiceAccessInspections', inspections), { leftOut: 2, rows: 2 });
  const [newRules, oldRules] = await all('SELECT * FROM app.inspector_reports ORDER BY id');
  assert.deepEqual(newRules, {
    id: 'abcdef123456', inspected_at: new Date(report.inspectedAt), website: 'https://www.orchardsurgery.nhs.uk/', ods_code: 'C12345',
    practice_name: 'Orchard Surgery', validation_state: 'verified', overall_score: 71.5, score_band: 'Good', rule_set_version: '2.1.0',
    pages_attempted: 20, pages_succeeded: 19, ratings: { 'NHSE-01': 'well', 'NHSE-02': 'missing' },
  });
  assert.deepEqual([oldRules.inspected_at, oldRules.ratings, oldRules.overall_score], [MADE, { 'phone-number': 'significant_issue' }, null]);
});

test('self-verifications are copied, and a newer outcome is never undone', async () => {
  const record = {
    id: 'sv-1', selfVerificationId: 'sv-1', ...lasting, submittedUrl: 'https://hillpractice.nhs.uk/', normalizedUrl: 'https://hillpractice.nhs.uk/',
    domain: 'hillpractice.nhs.uk', declaredPracticeName: 'Hill Practice', declaredOdsCode: '', declaredRole: 'Practice manager',
    automatedState: 'unable', automatedReason: 'Two practices share it.', ipAddress: '198.51.100.25', userAgent: 'Synthetic browser',
    ruleSetVersion: '2.1.0', outcome: 'started',
  };
  const finished = { ...record, updatedAt: inDays(-9), outcome: 'complete', inspectionId: 'abcdef123456', overallScore: 64 };
  const rest = [{ ...record, id: 'sv-2' }, { ...record, id: 'sv-3', expiresAt: inDays(-1) }, { id: 'sv-4', ipAddress: '198.51.100.25' }];
  // The newest state wins, in whichever order the two arrive.
  for (const first of [record, finished, record]) {
    assert.deepEqual(await copy('practiceAccessSelfVerifications', [first, ...rest]), { leftOut: 2, rows: 2 });
  }
  const [copied] = await all("SELECT * FROM app.inspector_self_verifications WHERE id = 'sv-1'");
  assert.deepEqual(copied, {
    id: 'sv-1', created_at: MADE, updated_at: finished.updatedAt, submitted_url: 'https://hillpractice.nhs.uk/', website: 'https://hillpractice.nhs.uk/',
    domain: 'hillpractice.nhs.uk', declared_practice_name: 'Hill Practice', declared_ods_code: null, declared_role: 'Practice manager',
    automated_state: 'unable', automated_reason: 'Two practices share it.', ip_address: '198.51.100.25', user_agent: 'Synthetic browser',
    rule_set_version: '2.1.0', outcome: 'complete', inspection_id: 'abcdef123456', overall_score: 64,
  });
  await finishSelfVerification(db, 'sv-2', { outcome: 'partial', overallScore: 50 });
  await copy('practiceAccessSelfVerifications', [finished, ...rest]);
  const { selfVerifications } = await inspectorFigures(db);
  assert.deepEqual(selfVerifications.map(({ id, outcome, fromAddress }) => [id, outcome, fromAddress]).sort(), [['sv-1', 'complete', 2], ['sv-2', 'partial', 2]]);
});

test('nothing a document holds can be refused by the database', async () => {
  const lone = '\ud83d';
  const odd = { ...lasting, ...who, ...Object.fromEntries(Object.keys(about).map((name) => [name, { nested: [1] }])), inspectionId: undefined };
  assert.deepEqual(await copy('practiceAccessEvents', [{ id: 'event_odd', eventType: `tool\0_opened${lone}`, ...odd }]), { leftOut: 0, rows: 1 });
  assert.deepEqual(
    await copy('practiceAccessFeedback', [{ id: 'feedback_odd', usefulness: 'useful', feedback: `a\0b${lone}`, ...odd, emailStatus: 'lost', emailError: lone, emailedAt: 'soon' }]),
    { leftOut: 0, rows: 1 },
  );
  assert.deepEqual(
    await copy('practiceAccessInspections', [{
      id: 'odd', ...lasting,
      report: { normalizedUrl: `https://a.example/\0${lone}`, inspectedAt: 'yesterday', overallScore: '9', scoreBand: lone, pages: 'many', findings: [{ id: lone, status: lone }] },
    }]),
    { leftOut: 0, rows: 1 },
  );
  assert.deepEqual(
    await copy('practiceAccessSelfVerifications', [{ id: 'odd', ...lasting, outcome: 7, overallScore: 'high', userAgent: lone, domain: { a: 1 } }]),
    { leftOut: 0, rows: 1 },
  );
});
