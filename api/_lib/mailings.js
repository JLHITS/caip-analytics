// Sends an email to many subscribers and keeps the record of it.
//
// A mailing is one email, named by the id of a saved one or in words, such as
// "monthly-update:October 2026". Everyone it is for has a row in
// app.email_deliveries, which is claimed just before theirs goes. So pressing
// send twice, or again after a failure, only reaches people who have not had it.

import { setTimeout as wait } from 'node:timers/promises';
import { monthLabelToIso } from '../../src/data/appointmentTrendSchema.js';
import { EmailError } from './broadcastEmail.js';
import { getAppUrl, sendBatch, sendEmail } from './sendEmail.js';
import { normaliseEmail } from './subscriptionStore.js';

const GROUP = 10;
// sendBatch leaves this long between emails too, to stay under the providers' limits.
const PAUSE = 400;
// Vercel stops a function after five minutes.
const LONGEST_RUN = 4 * 60 * 1000;
const FAILURES_KEPT = 50;

/** A month as it is written in emails: "October 2026". */
export function checkMonth(value) {
  try {
    monthLabelToIso(value);
    return String(value).trim();
  } catch {
    throw new EmailError('Choose a month, such as “October 2026”.');
  }
}

/** The name of a monthly update as a mailing. */
export const monthlyUpdate = (month) => `monthly-update:${month}`;

/** Send one copy to an address an administrator typed. `write(address)` returns the email, or a promise of it. */
export async function sendTestCopy(address, write, send = sendEmail) {
  const to = normaliseEmail(address);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 254) throw new EmailError('Enter a valid email address for the test.');
  const message = { to, ...await write(to) };
  try {
    await send(message);
  } catch (error) {
    console.error('A test email was not sent:', error.message);
    throw new EmailError(`The test email could not be sent. ${error.message}`, 502);
  }
  return message;
}

/** SQL that is true while `mailing` is going out. A run that was cut short stops counting after six minutes. */
export const isBeingSent = (mailing) => `EXISTS (
  SELECT 1 FROM app.email_dispatches
  WHERE mailing = ${mailing} AND finished_at IS NULL AND started_at > now() - interval '6 minutes'
)`;

/** SQL for the people who should still get `mailing`. */
export const stillToSend = (mailing) => `
  app.email_deliveries AS delivery
  JOIN app.email_subscribers AS person ON person.id = delivery.subscriber_id AND person.status = 'active'
  WHERE delivery.mailing = ${mailing} AND delivery.status IN ('waiting', 'failed')`;

/** The ids of everyone who has had this email, or may have. */
export async function alreadySentTo(db, mailing) {
  const { rows } = await db.query(
    "SELECT subscriber_id AS id FROM app.email_deliveries WHERE mailing = $1 AND status IN ('sending', 'sent')",
    [mailing],
  );
  return new Set(rows.map(({ id }) => id));
}

/** Choose who an email is for. Anyone who has had it already is not sent it again. */
export async function setRecipients(db, mailing, subscriberIds) {
  await db.query(`
    WITH not_any_more AS (
      DELETE FROM app.email_deliveries
      WHERE mailing = $1 AND status IN ('waiting', 'failed') AND subscriber_id <> ALL($2::text[])
    )
    INSERT INTO app.email_deliveries (mailing, subscriber_id) SELECT $1, unnest($2::text[])
    ON CONFLICT (mailing, subscriber_id) DO NOTHING
  `, [mailing, subscriberIds]);
}

/** Take the next few people to send to, so that nobody else sends theirs. */
async function claim(db, mailing, dispatchId) {
  const { rows } = await db.query(`
    UPDATE app.email_deliveries AS claimed SET status = 'sending', dispatch_id = $2, updated_at = now()
    FROM (
      SELECT person.* FROM ${stillToSend('$1')} AND delivery.dispatch_id IS DISTINCT FROM $2
      ORDER BY person.created_at, person.id
      LIMIT ${GROUP} FOR UPDATE OF delivery SKIP LOCKED
    ) AS next
    WHERE claimed.mailing = $1 AND claimed.subscriber_id = next.id
    RETURNING next.id, next.email, next.ods_code AS "odsCode", next.practice_name AS "practiceName",
      next.unsubscribe_tokens[1] AS "unsubscribeToken", next.legacy->>'wantsAIAnalysis' = 'true' AS "wantsAnalysis"
  `, [mailing, dispatchId]);
  return rows;
}

/** One-click unsubscribing (RFC 8058). A link scanner that opens the address changes nothing. */
const unsubscribeHeaders = (appUrl, token) => ({
  'List-Unsubscribe': `<${appUrl}/api/unsubscribe?token=${encodeURIComponent(token)}>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
});

/**
 * Send a mailing to everyone it is addressed to who has not had it.
 * `write(person)` returns `{ subject, html, text }`, and `detail` is kept with the record.
 *
 * `failed` were refused and can be tried again. `remaining` were not reached in
 * the time there is. Sending again carries on with both.
 */
export async function sendMailing(db, { mailing, type, by, detail = {}, write }, {
  sendAll = sendBatch, pause = PAUSE, longestRun = LONGEST_RUN,
} = {}) {
  const { rows: [now] } = await db.query(
    `SELECT ${isBeingSent('$1')} AS busy, (SELECT count(*) FROM ${stillToSend('$1')}) AS people`, [mailing],
  );
  if (now.busy) throw new EmailError('This email is already being sent. “Emails sent” on the Subscribers page shows how it is going.', 409);
  const targeted = now.people;
  if (targeted === 0) return { targeted, sent: 0, failed: 0, remaining: 0, failures: [] };

  const { rows: [{ id: dispatchId }] } = await db.query(
    `INSERT INTO app.email_dispatches (mailing, type, sent_by, detail, targeted)
     VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING id`,
    [mailing, type, by, JSON.stringify(detail), targeted],
  );
  const appUrl = getAppUrl();
  const stopAt = Date.now() + longestRun;
  const failures = [];
  let sent = 0;
  try {
    for (let people = await claim(db, mailing, dispatchId); people.length > 0; people = await claim(db, mailing, dispatchId)) {
      const result = await sendAll(people, (person) => ({
        to: person.email, ...write(person), headers: unsubscribeHeaders(appUrl, person.unsubscribeToken),
      }));
      sent += result.sent;
      failures.push(...result.failures);
      const refused = result.failures.map(({ email }) => people.find((person) => person.email === email).id);
      await db.query(`
        WITH went AS (
          UPDATE app.email_deliveries
          SET status = CASE WHEN subscriber_id = ANY($3::text[]) THEN 'failed' ELSE 'sent' END, updated_at = now()
          WHERE mailing = $1 AND subscriber_id = ANY($2::text[])
        )
        UPDATE app.email_dispatches SET sent = $5, failed = $6, failures = $7::jsonb WHERE id = $4
      `, [mailing, people.map(({ id }) => id), refused, dispatchId, sent, failures.length, JSON.stringify(failures.slice(0, FAILURES_KEPT))]);
      if (Date.now() >= stopAt) break;
      await wait(pause);
    }
  } finally {
    await db.query('UPDATE app.email_dispatches SET finished_at = now() WHERE id = $1', [dispatchId])
      .catch((error) => console.error('An email was sent but not marked as finished:', error));
  }
  const { rows: [{ remaining }] } = await db.query(
    `SELECT count(*) FILTER (WHERE delivery.status = 'waiting') AS remaining FROM ${stillToSend('$1')}`, [mailing],
  );
  return { dispatchId, targeted, sent, failed: failures.length, remaining, failures };
}

/** The latest times an email was sent to subscribers, newest first. */
export async function listDispatches(db, limit = 20) {
  const { rows } = await db.query(`
    SELECT id, type, sent_by AS "sentBy", detail, targeted, sent, failed, failures,
      started_at AS "startedAt", finished_at AS "finishedAt"
    FROM app.email_dispatches ORDER BY started_at DESC LIMIT $1
  `, [limit]);
  return rows;
}
