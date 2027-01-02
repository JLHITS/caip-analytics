// News, the people who get CAIP's emails, what was sent to them, and testimonials.

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { insertRows } from '../../api/_lib/db/bulkInsert.js';
import { inspectImage } from '../../api/_lib/emailLibraryStore.js';
import { monthlyUpdate } from '../../api/_lib/mailings.js';
import { normaliseEmail } from '../../api/_lib/subscriptionStore.js';

const isDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());
const isoOrNull = (value) => (isDate(value) ? value.toISOString() : null);

/** The newest of these dates, or 1970 if none of them is one, so that it is the same in every copy. */
const latest = (...values) => new Date(Math.max(0, ...values.filter(isDate).map(Number)));

/** Postgres cannot hold the character NUL, wherever in a document it is. */
function withoutNul(value) {
  if (typeof value === 'string') return value.replaceAll('\0', '');
  if (Array.isArray(value)) return value.map(withoutNul);
  if (value === null || typeof value !== 'object' || isDate(value) || value instanceof Uint8Array) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [withoutNul(key), withoutNul(item)]));
}

const text = (value, longest = Infinity) => (
  typeof value === 'string' ? [...withoutNul(value).trim()].slice(0, longest).join('') : ''
);
const whole = (value, least = 0, most = 2 ** 31 - 1) => Math.min(Math.max(Math.round(value) || 0, least), most);

/** An object without its empty values, or null if nothing is left. */
function filled(object) {
  const entries = Object.entries(object).filter(([, value]) => (
    value !== null && value !== undefined && value !== '' && (typeof value !== 'object' || isDate(value) || Object.keys(value).length > 0)
  ));
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/** `columns` holds each column's type, and every row has a value for each column. */
const insert = (db, table, columns, rows, suffix) => insertRows(
  db,
  table,
  Object.entries(columns).map(([name, type]) => ({ name, type })),
  rows.map((row) => Object.keys(columns).map((name) => row[name])),
  suffix,
);

/** Without anything an administrator has deleted since it was copied. It must not come back. */
async function notDeletedSince(db, action, documents) {
  const { rows } = await db.query(
    "SELECT detail->>'id' AS id FROM app.audit_log WHERE action = $1 AND detail->>'id' = ANY($2::text[])",
    [action, documents.map(({ id }) => id)],
  );
  const deleted = new Set(rows.map(({ id }) => id));
  return documents.filter(({ id }) => !deleted.has(id));
}

/* ---------------------------------- News ---------------------------------- */

const NEWS = {
  id: 'text', headline: 'text', body: 'text', active: 'boolean', priority: 'integer', created_at: 'timestamptz', updated_at: 'timestamptz',
};

async function saveNews(db, documents) {
  const items = (await notDeletedSince(db, 'Deleted a news item', documents)).map(({ id, data }) => ({
    id,
    headline: text(data.headline),
    body: text(data.body),
    active: data.active === true,
    priority: whole(data.priority, -1000, 1000),
    created_at: isoOrNull(data.createdAt) || latest(data.updatedAt).toISOString(),
    updated_at: latest(data.createdAt, data.updatedAt).toISOString(),
  })).filter(({ headline, body }) => headline || body);
  await insert(db, 'app.news AS held', NEWS, items, `
    ON CONFLICT (id) DO UPDATE SET
      headline = excluded.headline, body = excluded.body, active = excluded.active, priority = excluded.priority,
      updated_at = excluded.updated_at
    WHERE excluded.updated_at >= held.updated_at
  `);
  return documents.length - items.length;
}

/* ------------------------------- Subscribers ------------------------------ */

function statusOf({ verified, unsubscribedAt, updatedAt, verificationToken }) {
  if (verified === true) return 'active';
  if (!isDate(unsubscribedAt)) return 'pending';
  // Someone who left and then signed up again has a new link to confirm.
  return text(verificationToken) && isDate(updatedAt) && updatedAt > unsubscribedAt ? 'pending' : 'unsubscribed';
}

function subscriberFrom({ id, data }) {
  const {
    email, verified, verificationToken, unsubscribeToken, odsCode, practiceName, practices, practiceNames,
    createdAt, updatedAt, verifiedAt, unsubscribedAt, metadata, ...others
  } = withoutNul(data);
  const status = statusOf({ verified, unsubscribedAt, updatedAt, verificationToken });
  // The first sign-up form let people choose several practices.
  const codes = [practices].flat().map((code) => text(code).toUpperCase()).filter(Boolean);
  const names = [practiceNames].flat().map((name) => text(name)).filter(Boolean);
  const changedAt = latest(createdAt, updatedAt, verifiedAt, unsubscribedAt, others.reactivatedAt);
  const { signupSource, ...otherMetadata } = metadata && typeof metadata === 'object' ? metadata : {};
  return {
    id,
    email: normaliseEmail(email),
    status,
    ods_code: text(odsCode).toUpperCase() || codes[0] || null,
    practice_name: text(practiceName) || names[0] || null,
    signup_source: text(signupSource) || null,
    verification_token: (status !== 'unsubscribed' && text(verificationToken)) || null,
    // Everyone must be able to leave. This is the same each time it is worked out.
    unsubscribe_tokens: [text(unsubscribeToken) || createHash('sha256').update(`unsubscribe:${id}`).digest('hex').slice(0, 48)],
    created_at: isoOrNull(createdAt) || changedAt.toISOString(),
    updated_at: changedAt.toISOString(),
    verified_at: isoOrNull(verifiedAt),
    unsubscribed_at: isoOrNull(unsubscribedAt),
    legacy: JSON.stringify(filled({
      ...others,
      practices: codes.length > 1 ? codes : null,
      practiceNames: names.length > 1 ? names : null,
      metadata: filled(otherMetadata),
    }) || {}),
  };
}

const SUBSCRIBERS = {
  id: 'text', email: 'text', status: 'text', ods_code: 'text', practice_name: 'text', signup_source: 'text',
  verification_token: 'text', unsubscribe_tokens: 'text[]', created_at: 'timestamptz', updated_at: 'timestamptz',
  verified_at: 'timestamptz', unsubscribed_at: 'timestamptz', legacy: 'jsonb',
};

/** One person for each address. An unconfirmed sign-up counts for less than a confirmed one, then the latest wins. */
function onePerAddress(people) {
  const isPending = ({ status }) => Number(status === 'pending');
  const inOrder = [...people].sort((a, b) => isPending(a) - isPending(b) || b.updated_at.localeCompare(a.updated_at));
  const found = new Map();
  for (const person of inOrder) {
    const held = found.get(person.email);
    if (held) held.unsubscribe_tokens.push(...person.unsubscribe_tokens);
    else found.set(person.email, person);
  }
  return [...found.values()];
}

async function saveSubscribers(db, documents) {
  const people = onePerAddress(documents.map(subscriberFrom).filter(({ email }) => /^[^@\s]+@[^@\s]+$/.test(email)));
  const replaces = `excluded.updated_at >= held.updated_at
        AND (excluded.status <> 'pending' OR held.status = 'pending' OR excluded.id = held.id)`;
  const changing = Object.keys(SUBSCRIBERS).filter((name) => !['id', 'email', 'unsubscribe_tokens'].includes(name));
  await insert(db, 'app.email_subscribers AS held', SUBSCRIBERS, people, `
    ON CONFLICT (email) DO UPDATE SET
      ${changing.map((name) => `${name} = CASE WHEN ${replaces} THEN excluded.${name} ELSE held.${name} END`).join(',\n      ')},
      unsubscribe_tokens = held.unsubscribe_tokens || ARRAY(
        SELECT token FROM unnest(excluded.unsubscribe_tokens) AS token WHERE token <> ALL(held.unsubscribe_tokens)
      )
  `);
  const { rows: [{ count }] } = await db.query(
    'SELECT count(*) AS count FROM app.email_subscribers WHERE id = ANY($1::text[])', [documents.map(({ id }) => id)],
  );
  return documents.length - count;
}

/* ------------------------------- Emails sent ------------------------------ */

const DISPATCHES = {
  id: 'text', type: 'text', mailing: 'text', sent_by: 'text', detail: 'jsonb', targeted: 'integer', sent: 'integer',
  failed: 'integer', failures: 'jsonb', started_at: 'timestamptz', finished_at: 'timestamptz',
};

function dispatchFrom({ id, data }) {
  const {
    type, emailId, triggeredBy, subscribersTargeted, emailsSent, emailsFailed, failures, createdAt, completedAt, ...detail
  } = withoutNul(data);
  const month = type === 'monthly-update' && text(detail.month);
  return {
    id,
    type: text(type) || 'unknown',
    mailing: text(emailId) || (month ? monthlyUpdate(month) : null),
    sent_by: text(triggeredBy) || 'unknown',
    detail: JSON.stringify(filled(detail) || {}),
    targeted: whole(subscribersTargeted),
    sent: whole(emailsSent),
    failed: whole(emailsFailed),
    failures: JSON.stringify(Array.isArray(failures) ? failures : []),
    started_at: isoOrNull(createdAt) || latest(completedAt).toISOString(),
    finished_at: isoOrNull(completedAt),
  };
}

async function saveDispatches(db, documents) {
  await insert(db, 'app.email_dispatches AS held', DISPATCHES, documents.map(dispatchFrom), `
    ON CONFLICT (id) DO UPDATE SET
      sent = excluded.sent, failed = excluded.failed, failures = excluded.failures, finished_at = excluded.finished_at
    WHERE held.finished_at IS NULL
  `);
  // Subscribers were marked with the time their monthly update went, which says who
  // had which one. With that, sending a month again reaches only those who did not.
  await db.query(`
    WITH marked AS (
      SELECT id, CASE WHEN at ~ '^\\d{4}-\\d\\d-\\d\\dT' THEN at::timestamptz END AS at
      FROM (SELECT id, legacy->'lastNotifiedAt'->>'monthly' AS at FROM app.email_subscribers) AS subscribers
    )
    INSERT INTO app.email_deliveries (mailing, subscriber_id, status, dispatch_id, updated_at)
    SELECT dispatch.mailing, marked.id, 'sent', dispatch.id, marked.at
    FROM app.email_dispatches AS dispatch
    JOIN marked ON marked.at BETWEEN dispatch.started_at AND dispatch.finished_at
    WHERE dispatch.id = ANY($1::text[]) AND dispatch.type = 'monthly-update' AND dispatch.mailing IS NOT NULL
    ON CONFLICT (mailing, subscriber_id) DO NOTHING
  `, [documents.map(({ id }) => id)]);
}

/* -------------------------- Saved emails and pictures ---------------------- */

/** These record their times as milliseconds. */
const timeFrom = (value) => (Number.isFinite(value) ? new Date(value) : value);

/** The email inside a saved one, which was kept as JSON text. */
function emailIn({ email }) {
  try {
    const value = JSON.parse(email);
    return value && typeof value === 'object' ? JSON.stringify(withoutNul(value)) : null;
  } catch {
    return null;
  }
}

async function saveEmails(db, documents) {
  const emails = (await notDeletedSince(db, 'Deleted a draft email', documents))
    .map(({ id, data }) => ({ id, data, email: emailIn(data) }))
    .filter(({ id, email }) => email && /^[A-Za-z0-9-]{8,64}$/.test(id));
  for (const { id, data, email } of emails) {
    const [createdAt, updatedAt, sentAt] = [data.createdAt, data.updatedAt, data.sentAt].map(timeFrom);
    await db.query(`
      INSERT INTO app.saved_emails AS held (id, status, email, created_at, updated_at, updated_by, sent_at, targeted, sent)
      VALUES ($1, $2, $3::json, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (id) DO UPDATE SET
        status = excluded.status, email = excluded.email, updated_at = excluded.updated_at, updated_by = excluded.updated_by,
        sent_at = excluded.sent_at, targeted = excluded.targeted, sent = excluded.sent
      WHERE excluded.updated_at >= held.updated_at
    `, [
      id,
      // Anything but a draft is a record of what went out.
      ['draft', 'sending'].includes(data.status) ? data.status : 'sent',
      email,
      isDate(createdAt) ? createdAt : latest(updatedAt),
      latest(createdAt, updatedAt, sentAt),
      text(data.updatedBy) || 'unknown',
      isDate(sentAt) ? sentAt : null,
      data.targeted === undefined ? null : whole(data.targeted),
      data.sent === undefined ? null : whole(data.sent),
    ]);
  }
  return documents.length - emails.length;
}

async function savePictures(db, documents) {
  let leftOut = 0;
  for (const { id, data } of documents) {
    const bytes = data.data instanceof Uint8Array ? Buffer.from(data.data) : null;
    const image = bytes && inspectImage(bytes);
    if (!image || !/^[0-9a-f]{32}$/.test(id)) {
      leftOut += 1;
      continue;
    }
    // Uploading a picture again brings it back into the library with a new date.
    await db.query(`
      INSERT INTO app.email_images AS held (id, type, width, height, name, bytes, hidden, created_at, created_by)
      VALUES ($1, $2, $3, $4, $5, decode($6, 'base64'), $7, $8, $9)
      ON CONFLICT (id) DO UPDATE SET
        hidden = CASE WHEN excluded.created_at > held.created_at THEN excluded.hidden ELSE held.hidden OR excluded.hidden END,
        name = excluded.name, created_at = excluded.created_at, created_by = excluded.created_by
      WHERE excluded.created_at >= held.created_at
    `, [
      id, image.type, image.width, image.height, text(data.name), bytes.toString('base64'),
      data.hidden === true, latest(timeFrom(data.createdAt)), text(data.createdBy) || 'unknown',
    ]);
  }
  return leftOut;
}

/* ------------------------------- Testimonials ------------------------------ */

const TESTIMONIALS = {
  id: 'text', stars: 'smallint', text: 'text', name: 'text', role: 'text', display_consent: 'boolean', created_at: 'timestamptz',
};

async function saveTestimonials(db, documents) {
  const testimonials = (await notDeletedSince(db, 'Deleted a testimonial', documents)).map(({ id, data }) => ({
    id,
    stars: whole(data.stars),
    text: text(data.text),
    name: text(data.name),
    role: text(data.role),
    display_consent: data.displayConsent === true,
    created_at: latest(data.createdAt).toISOString(),
  })).filter((item) => item.stars >= 1 && item.stars <= 5 && item.text);
  await insert(db, 'app.testimonials', TESTIMONIALS, testimonials, 'ON CONFLICT (id) DO NOTHING');
  return documents.length - testimonials.length;
}

// Subscribers come before the emails sent to them, which are matched up with them.
export const newsAndEmail = [
  { collection: 'news', held: 'app.news', save: saveNews },
  { collection: 'emailSubscriptions', held: 'app.email_subscribers', save: saveSubscribers },
  { collection: 'notificationDispatches', held: 'app.email_dispatches', save: saveDispatches },
  { collection: 'savedEmails', held: 'app.saved_emails', save: saveEmails },
  { collection: 'emailImages', held: 'app.email_images', save: savePictures },
  { collection: 'testimonials', held: 'app.testimonials', save: saveTestimonials },
];
