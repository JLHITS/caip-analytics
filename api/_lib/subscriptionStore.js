// The people who get CAIP's updates and news by email. Someone signs up with an
// NHS address, confirms it with the link we send, and can leave with the link at
// the foot of every email.

import { randomBytes } from 'node:crypto';
import { escapeHtml } from './emailTemplates.js';

const newToken = (bytes) => randomBytes(bytes).toString('hex');

export const normaliseEmail = (value) => String(value ?? '').trim().toLowerCase();

/** What someone is signing up for, as the email that asks them to confirm it puts it. */
export const signUpSummary = ({ odsCode, practiceName }) => (
  `<strong>Practice:</strong> ${escapeHtml(practiceName ? `${practiceName} (${odsCode})` : odsCode)}<br><strong>Monthly data updates &amp; news</strong> from caip.app`
);

/**
 * Put someone on the list, or change the practice of someone who is already on
 * it. Returns the token for the link that confirms it. Links sent before stop working.
 */
export async function subscribe(db, { email, odsCode, practiceName, signupSource }) {
  const { rows: [{ verification_token: token }] } = await db.query(`
    INSERT INTO app.email_subscribers AS held
      (email, ods_code, practice_name, signup_source, verification_token, unsubscribe_tokens)
    VALUES ($1, $2, $3, $4, $5, ARRAY[$6])
    ON CONFLICT (email) DO UPDATE SET
      status = CASE held.status WHEN 'active' THEN 'active' ELSE 'pending' END,
      ods_code = excluded.ods_code,
      practice_name = coalesce(excluded.practice_name, CASE held.ods_code WHEN excluded.ods_code THEN held.practice_name END),
      signup_source = excluded.signup_source,
      verification_token = excluded.verification_token,
      legacy = held.legacy - 'practices' - 'practiceNames',
      updated_at = now()
    RETURNING verification_token
  `, [email, odsCode, practiceName || null, signupSource, newToken(16), newToken(24)]);
  return token;
}

/** Someone opened the link that confirms their address. It works once. False if it isn't one of ours. */
export async function confirmSubscription(db, token) {
  const { rowCount } = await db.query(`
    UPDATE app.email_subscribers SET
      status = 'active', verification_token = NULL, updated_at = now(),
      verified_at = CASE status WHEN 'active' THEN verified_at ELSE now() END
    WHERE verification_token = $1
  `, [token]);
  return rowCount > 0;
}

/** Stop emailing whoever this link belongs to. False if it isn't one of ours. */
export async function unsubscribe(db, token) {
  const { rowCount } = await db.query(`
    UPDATE app.email_subscribers SET
      status = 'unsubscribed', unsubscribed_at = now(), updated_at = now(), verification_token = NULL,
      ods_code = NULL, practice_name = NULL, legacy = legacy - 'practices' - 'practiceNames'
    WHERE $1 = ANY(unsubscribe_tokens)
  `, [token]);
  return rowCount > 0;
}

/** Everyone who should get emails: `[{ id, email, odsCode }]`. */
export async function activeSubscribers(db) {
  const { rows } = await db.query(`
    SELECT id, email, ods_code AS "odsCode" FROM app.email_subscribers WHERE status = 'active' ORDER BY created_at, id
  `);
  return rows;
}

/**
 * The ones who asked for a topic on CAIP's first sign-up form, which let people
 * choose: `news-blast`, `all-data`, or `data-release` for one practice.
 */
export async function subscribersTo(db, { topic, odsCode }) {
  const { rows } = await db.query(`
    SELECT id FROM app.email_subscribers
    WHERE status = 'active' AND CASE $1
      WHEN 'news-blast' THEN legacy->>'subscribedToNews' = 'true'
      WHEN 'all-data' THEN legacy->>'subscribedToAllDataReleases' = 'true'
      WHEN 'data-release' THEN legacy->>'subscribedToAllDataReleases' = 'true' OR ods_code = $2 OR legacy->'practices' ? $2
    END
  `, [topic, odsCode]);
  return rows;
}

/** Everyone who has ever signed up, newest first, for the admin portal. */
export async function listSubscribers(db) {
  const { rows } = await db.query(`
    SELECT id, email, status, ods_code AS "odsCode", practice_name AS "practiceName", signup_source AS "signupSource",
      created_at AS "createdAt", verified_at AS "verifiedAt", unsubscribed_at AS "unsubscribedAt"
    FROM app.email_subscribers ORDER BY created_at DESC, id
  `);
  return rows;
}

export async function subscriberTotals(db) {
  const { rows: [totals] } = await db.query(`
    SELECT
      count(*) FILTER (WHERE status = 'active') AS verified,
      count(*) FILTER (WHERE status = 'pending') AS pending,
      count(*) FILTER (WHERE status = 'unsubscribed') AS unsubscribed,
      count(ods_code) FILTER (WHERE status = 'active') AS "withPractice"
    FROM app.email_subscribers
  `);
  return totals;
}
