// What visitors do in the Practice Website Inspector, and what they think of it.
//
// A browser may send only what is listed here, under random ids it made up for
// itself. Nothing says who the visitor is: no account, address or full URL.

import { randomUUID } from 'node:crypto';
import { insertRows } from '../db/bulkInsert.js';

export const EVENT_TYPES = new Set([
  'tool_opened',
  'inspection_started',
  'inspection_completed',
  'inspection_failed',
  'inspection_cancelled',
  'validation_failed',
  'self_verification_used',
  'report_viewed',
  'report_engaged',
  'scroll_depth',
  'section_viewed',
  'export_used',
  'new_inspection_started',
  'feedback_prompt_shown',
  'feedback_dismissed',
]);

/** Something wrong with what was sent. */
export class UsageError extends Error {
  constructor(message, { status = 400, retryAfter = null } = {}) {
    super(message);
    this.name = 'UsageError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const ID_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;
const ODS_PATTERN = /^[A-Z0-9]{3,20}$/;
const TOKEN_PATTERN = /^[a-z0-9_-]{1,64}$/;
const HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// Each of these gives null for something missing or not as it should be.
const matching = (pattern, value) => (pattern.test(value) ? value : null);

// Postgres refuses the NUL character, and cutting text short can halve an emoji.
const cleanText = (value, longest) => String(value ?? '')
  .replace(/[^\P{Cc}\n\t]/gu, '')
  .trim()
  .slice(0, longest)
  .toWellFormed() || null;

const cleanLine = (value, longest) => cleanText(value, longest)?.replace(/\s+/g, ' ') ?? null;
const line = (longest) => (value) => cleanLine(value, longest);
const token = (longest = 64) => (value) => matching(TOKEN_PATTERN, cleanLine(value, longest)?.toLowerCase() ?? '');
const odsCode = (value) => matching(ODS_PATTERN, cleanLine(value, 20)?.toUpperCase() ?? '');

const number = (highest, decimals = 0) => (value) => {
  const given = value === '' || value === null ? NaN : Number(value);
  return Number.isFinite(given) ? Number(Math.max(0, Math.min(highest, given)).toFixed(decimals)) : null;
};

const domain = (value) => {
  let host = cleanLine(value, 253)?.toLowerCase() ?? '';
  if (host.includes('://')) host = URL.parse(host)?.hostname ?? '';
  return matching(HOST_PATTERN, host.replace(/\.$/, ''));
};

const requiredId = (value, name) => {
  const id = matching(ID_PATTERN, cleanLine(value, 100) ?? '');
  if (!id) throw new UsageError(`${name} is invalid.`);
  return id;
};
const optionalId = (value, name) => (value ? requiredId(value, name) : null);

// What a browser may say about a report, and about what was done with it: the
// name it uses, the column, its type and how it is cleaned.
const REPORT = [
  ['inspectionId', 'inspection_id', 'text', optionalId],
  ['odsCode', 'ods_code', 'text', odsCode],
  ['practiceName', 'practice_name', 'text', line(300)],
  ['domain', 'domain', 'text', domain],
  ['status', 'status', 'text', token()],
  ['overallScore', 'overall_score', 'numeric', number(100, 2)],
  ['scoreBand', 'score_band', 'text', line(50)],
  ['ruleSetVersion', 'rule_set_version', 'text', line(32)],
  ['cached', 'cached', 'boolean', (value) => (typeof value === 'boolean' ? value : null)],
  ['pagesAttempted', 'pages_attempted', 'smallint', number(100)],
  ['pagesSucceeded', 'pages_succeeded', 'smallint', number(100)],
  ['findingsCount', 'findings_count', 'smallint', number(1_000)],
  ['priorityActionsCount', 'priority_actions_count', 'smallint', number(1_000)],
];
const INTERACTION = [
  ['source', 'source', 'text', token(32)],
  ['section', 'section', 'text', token()],
  ['scrollDepth', 'scroll_depth', 'smallint', number(100)],
  ['durationSeconds', 'duration_seconds', 'integer', number(86_400)],
  ['exportFormat', 'export_format', 'text', token(32)],
  ['errorCode', 'error_code', 'text', token()],
];

const columnsOf = (fields) => fields.map(([, name, type]) => ({ name, type }));
const clean = (fields, sent) => Object.fromEntries(
  fields.map(([name, column, , cleaned]) => [column, cleaned(sent[name], name)]),
);
const insert = (db, table, columns, items, conflict) => (
  insertRows(db, table, columns, items.map((item) => columns.map(({ name }) => item[name] ?? null)), conflict)
);

const EVENT_COLUMNS = [
  { name: 'id', type: 'text' },
  { name: 'type', type: 'text' },
  { name: 'created_at', type: 'timestamptz' },
  { name: 'visitor_id', type: 'text' },
  { name: 'session_id', type: 'text' },
  ...columnsOf(REPORT),
  ...columnsOf(INTERACTION),
];
export const FEEDBACK_COLUMNS = [
  { name: 'id', type: 'text' },
  { name: 'created_at', type: 'timestamptz' },
  { name: 'updated_at', type: 'timestamptz' },
  { name: 'visitor_id', type: 'text' },
  { name: 'session_id', type: 'text' },
  { name: 'usefulness', type: 'text' },
  { name: 'comment', type: 'text' },
  ...columnsOf(REPORT),
  { name: 'email_status', type: 'text' },
  { name: 'email_error', type: 'text' },
  { name: 'emailed_at', type: 'timestamptz' },
];

/** What is kept of something a visitor did. Throws if it does not say which browser it was. */
export const cleanEvent = (sent, { id, type, createdAt }) => ({
  id,
  type,
  created_at: createdAt.toISOString(),
  visitor_id: requiredId(sent.visitorId, 'visitorId'),
  session_id: requiredId(sent.sessionId, 'sessionId'),
  ...clean(REPORT, sent),
  ...clean(INTERACTION, sent),
});

/** An event from a browser, ready to save. */
export function readEvent(body) {
  const type = token()(body.eventType);
  if (!EVENT_TYPES.has(type)) throw new UsageError('eventType is not supported.');
  const id = body.eventId ? requiredId(body.eventId, 'eventId') : randomUUID();
  return cleanEvent(body, { id, type, createdAt: new Date() });
}

/** An answer to “was this report useful?”, with or without a comment, ready to save. */
export function readFeedback(body, createdAt = new Date()) {
  const usefulness = token()(body.usefulness);
  if (!['useful', 'not_useful'].includes(usefulness)) {
    throw new UsageError('usefulness must be useful or not_useful.');
  }
  return {
    id: requiredId(body.feedbackId, 'feedbackId'),
    created_at: createdAt.toISOString(),
    updated_at: createdAt.toISOString(),
    visitor_id: requiredId(body.visitorId, 'visitorId'),
    session_id: requiredId(body.sessionId, 'sessionId'),
    usefulness,
    comment: cleanText(body.feedback, 4_000),
    ...clean(REPORT, body),
    email_status: 'not_requested',
  };
}

/** Save events. One that is there already stays as it is. Returns how many were new. */
export const saveEvents = (db, events) => (
  insert(db, 'app.inspector_events', EVENT_COLUMNS, events, 'ON CONFLICT (id) DO NOTHING')
);

/** Save an answer, or change the one this browser gave before. True if it is a new one. */
export async function saveFeedback(db, feedback) {
  const isNew = await insert(
    db, 'app.inspector_feedback', FEEDBACK_COLUMNS, [feedback], 'ON CONFLICT (id) DO NOTHING',
  ) === 1;
  if (!isNew) {
    const { rowCount } = await db.query(
      `UPDATE app.inspector_feedback
       SET usefulness = $3, comment = coalesce($4, comment), updated_at = now() WHERE id = $1 AND visitor_id = $2`,
      [feedback.id, feedback.visitor_id, feedback.usefulness, feedback.comment],
    );
    if (rowCount === 0) {
      throw new UsageError('This feedback response belongs to another anonymous browser.', { status: 409 });
    }
  }
  await saveEvents(db, [{ ...feedback, id: `feedback_${feedback.id}`, type: 'feedback_submitted' }]);
  return isNew;
}

/** The feedback, if its comment still has to be emailed. Only one caller is given it. */
export async function claimFeedbackEmail(db, id) {
  const { rows: [feedback] } = await db.query(
    `UPDATE app.inspector_feedback SET email_status = 'sending', updated_at = now()
     WHERE id = $1 AND comment IS NOT NULL AND email_status IN ('not_requested', 'failed') RETURNING *`,
    [id],
  );
  return feedback ?? null;
}

/** Say how sending it went. One that failed can be claimed again. */
export const finishFeedbackEmail = (db, id, problem = null) => db.query(
  `UPDATE app.inspector_feedback
   SET email_status = CASE WHEN $2::text IS NULL THEN 'sent' ELSE 'failed' END, email_error = $2,
     emailed_at = CASE WHEN $2::text IS NULL THEN now() END, updated_at = now()
   WHERE id = $1`,
  [id, problem && cleanLine(problem, 300)],
);
