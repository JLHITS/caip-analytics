// The Practice Website Inspector: how it is used, what visitors think of it, the
// results of inspections and who confirmed a website was their practice's.
//
// Each of these documents expires. One that has, but is still there, is left out,
// as is one without a date or the ids it needs. Recent reports, answers from the
// NHS directory, limits and locks are not copied: they last a few hours at most.

import { insertRows } from '../../api/_lib/db/bulkInsert.js';
import { saveReports } from '../../api/_lib/practiceAccess/store.js';
import {
  FEEDBACK_COLUMNS, UsageError, cleanEvent, readFeedback, saveEvents,
} from '../../api/_lib/practiceAccess/usage.js';

const isDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());
const isoOr = (value, otherwise) => (isDate(value) ? value.toISOString() : otherwise);
const number = (value) => (Number.isFinite(value) ? value : null);

// Postgres refuses the NUL character, and half of an emoji.
const clean = (string) => string.replaceAll('\0', '').toWellFormed();
const text = (value) => (typeof value === 'string' && clean(value).trim()) || null;
const cleanWithin = (value) => JSON.parse(JSON.stringify(value), (key, item) => (typeof item === 'string' ? clean(item) : item));

/** `read` gives what to keep of a document, or null if it cannot be used. */
const saveUnexpired = (read, insert) => async (db, documents) => {
  const now = new Date();
  const kept = documents
    .filter(({ data }) => isDate(data.createdAt) && !(isDate(data.expiresAt) && data.expiresAt <= now))
    .map(read)
    .filter(Boolean);
  await insert(db, kept);
  return documents.length - kept.length;
};

/** Null if a browser could not have sent this: it lacks an id, for example. */
const ifValid = (read) => (document) => {
  try {
    return read(document);
  } catch (error) {
    if (error instanceof UsageError) return null;
    throw error;
  }
};

/** Inserts rows, and replaces one that is held only with one that was changed later. */
const replaceOlder = (table, columns) => (db, rows) => insertRows(
  db,
  `${table} AS held`,
  columns,
  rows.map((row) => columns.map(({ name }) => row[name] ?? null)),
  `ON CONFLICT (id) DO UPDATE SET ${columns.map(({ name }) => `${name} = excluded.${name}`).join(', ')}
   WHERE excluded.updated_at > held.updated_at`,
);

const readEvent = ({ id, data }) => (
  text(data.eventType) && cleanEvent(data, { id, type: text(data.eventType), createdAt: data.createdAt })
);

const EMAIL_STATUSES = ['not_requested', 'sending', 'sent', 'failed'];

const readAnswer = ({ id, data }) => ({
  ...readFeedback({ ...data, feedbackId: id }, data.createdAt),
  updated_at: isoOr(data.updatedAt, data.createdAt.toISOString()),
  email_status: EMAIL_STATUSES.includes(data.emailStatus) ? data.emailStatus : (data.emailedAt && 'sent') || 'not_requested',
  email_error: text(data.emailError),
  emailed_at: isoOr(data.emailedAt, null),
});

function readReport({ id, data: { report, createdAt } }) {
  const { inspectedAt, overallScore, pages, ...rest } = cleanWithin(report ?? {});
  return rest.normalizedUrl ? {
    ...rest,
    inspectionId: id,
    inspectedAt: isoOr(new Date(inspectedAt ?? NaN), createdAt.toISOString()),
    overallScore: number(overallScore),
    pages: { attempted: number(pages?.attempted), succeeded: number(pages?.succeeded) },
  } : null;
}

const SELF_VERIFICATION = [
  ['id', 'text', ({ id }) => id],
  ['created_at', 'timestamptz', ({ data }) => data.createdAt.toISOString()],
  ['updated_at', 'timestamptz', ({ data }) => isoOr(data.updatedAt, data.createdAt.toISOString())],
  ['submitted_url', 'text', ({ data }) => text(data.submittedUrl)],
  ['website', 'text', ({ data }) => text(data.normalizedUrl)],
  ['domain', 'text', ({ data }) => text(data.domain)],
  ['declared_practice_name', 'text', ({ data }) => text(data.declaredPracticeName)],
  ['declared_ods_code', 'text', ({ data }) => text(data.declaredOdsCode)],
  ['declared_role', 'text', ({ data }) => text(data.declaredRole)],
  ['automated_state', 'text', ({ data }) => text(data.automatedState)],
  ['automated_reason', 'text', ({ data }) => text(data.automatedReason)],
  ['ip_address', 'text', ({ data }) => text(data.ipAddress)],
  ['user_agent', 'text', ({ data }) => text(data.userAgent)],
  ['rule_set_version', 'text', ({ data }) => text(data.ruleSetVersion)],
  ['outcome', 'text', ({ data }) => text(data.outcome) || 'started'],
  ['inspection_id', 'text', ({ data }) => text(data.inspectionId)],
  ['overall_score', 'numeric', ({ data }) => number(data.overallScore)],
];

export const practiceInspector = [
  {
    collection: 'practiceAccessEvents',
    held: 'app.inspector_events',
    save: saveUnexpired(ifValid(readEvent), saveEvents),
  },
  {
    collection: 'practiceAccessFeedback',
    held: 'app.inspector_feedback',
    save: saveUnexpired(ifValid(readAnswer), replaceOlder('app.inspector_feedback', FEEDBACK_COLUMNS)),
  },
  {
    collection: 'practiceAccessInspections',
    held: 'app.inspector_reports',
    save: saveUnexpired(readReport, saveReports),
  },
  {
    collection: 'practiceAccessSelfVerifications',
    held: 'app.inspector_self_verifications',
    save: saveUnexpired(
      (document) => Object.fromEntries(SELF_VERIFICATION.map(([name, , valueOf]) => [name, valueOf(document)])),
      replaceOlder('app.inspector_self_verifications', SELF_VERIFICATION.map(([name, type]) => ({ name, type }))),
    ),
  },
];
