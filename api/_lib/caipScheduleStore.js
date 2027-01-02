// Who is emailed the monthly analysis of which practice or PCN.

import { randomBytes, randomInt } from 'node:crypto';
import { keyedHash, sameHash } from './serverSecret.js';

/** A practice's ODS code (A81002) or a PCN's code on the dashboard (PCN-U00351). */
export const ODS_CODE_PATTERN = /^(?:[A-Z][0-9]{5}|PCN-U[0-9]{5})$/;

export const CODE_MINUTES = 15;
export const CODE_ATTEMPTS = 5;
export const RESEND_SECONDS = 60;

const hashCode = (email, odsCode, code) => keyedHash('analysis-subscription', `${email}\0${odsCode}\0${code}`);

/**
 * Save a new confirmation code for one person and practice, and return its
 * digits, which are never stored. Null if the last code was sent within a minute.
 * Someone who already receives the analysis carries on receiving it.
 */
export async function createSubscriptionCode(db, { email, odsCode, practiceName }) {
  const code = String(randomInt(1_000_000)).padStart(6, '0');
  const { rowCount } = await db.query(`
    INSERT INTO app.analysis_subscriptions AS held (email, ods_code, practice_name, unsubscribe_token, code_hash)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (email, ods_code) DO UPDATE SET
      status = CASE held.status WHEN 'active' THEN 'active' ELSE 'pending' END,
      practice_name = CASE held.status WHEN 'active' THEN held.practice_name ELSE excluded.practice_name END,
      code_hash = excluded.code_hash, code_sent_at = now(), code_attempts = 0
    WHERE held.code_sent_at < now() - make_interval(secs => $6)
  `, [email, odsCode, practiceName, randomBytes(24).toString('hex'), hashCode(email, odsCode, code), RESEND_SECONDS]);
  return rowCount ? code : null;
}

/**
 * Check a code and, if it is right, start the monthly emails. Gives `ok: false`
 * with a reason (no-code, expired, locked or invalid), or the subscription, with
 * whether it was active already and whether anyone else follows the practice.
 *
 * The attempt is counted before the digits are compared, so however many guesses
 * arrive at once, each code can only be tried CODE_ATTEMPTS times.
 */
export async function confirmSubscription(db, { email, odsCode, code }) {
  const { rows: [held] } = await db.query(`
    UPDATE app.analysis_subscriptions SET code_attempts = least(code_attempts + 1, $3 + 1)
    WHERE email = $1 AND ods_code = $2 AND code_hash IS NOT NULL
    RETURNING id, status, code_hash, code_attempts, code_sent_at < now() - make_interval(mins => $4) AS expired
  `, [email, odsCode, CODE_ATTEMPTS, CODE_MINUTES]);
  if (!held) return { ok: false, reason: 'no-code' };
  if (held.expired) return { ok: false, reason: 'expired' };
  if (held.code_attempts > CODE_ATTEMPTS) return { ok: false, reason: 'locked' };
  if (!sameHash(held.code_hash, hashCode(email, odsCode, code))) {
    return { ok: false, reason: held.code_attempts < CODE_ATTEMPTS ? 'invalid' : 'locked' };
  }

  const { rows: [subscription] } = await db.query(`
    UPDATE app.analysis_subscriptions AS held SET
      confirmed_at = CASE held.status WHEN 'active' THEN held.confirmed_at ELSE now() END,
      status = 'active', cancelled_at = NULL, code_hash = NULL, code_attempts = 0
    WHERE id = $1
    RETURNING id, practice_name AS "practiceName", unsubscribe_token AS "unsubscribeToken", EXISTS (
      SELECT 1 FROM app.analysis_subscriptions AS other
      WHERE other.ods_code = held.ods_code AND other.status = 'active' AND other.id <> held.id
    ) AS "hasColleagues"
  `, [held.id]);
  return { ok: true, ...subscription, wasActive: held.status === 'active' };
}

/** Stop one subscription, found by `id` or `unsubscribe_token`. Returns it, or undefined if there is none. */
async function cancel(db, column, value) {
  const { rows } = await db.query(`
    UPDATE app.analysis_subscriptions SET
      status = 'cancelled', cancelled_at = coalesce(cancelled_at, now()), code_hash = NULL
    WHERE ${column} = $1
    RETURNING ods_code AS "odsCode", practice_name AS "practiceName"
  `, [value]);
  return rows[0];
}

export const unsubscribe = async (db, token) => (
  /^[a-f0-9]{48}$/.test(token) ? cancel(db, 'unsubscribe_token', token) : undefined
);

export const cancelSubscription = (db, id) => cancel(db, 'id', id);

/** The codes of the practices this address receives every month. */
export async function practicesFollowed(db, email) {
  const { rows } = await db.query(
    "SELECT ods_code FROM app.analysis_subscriptions WHERE email = $1 AND status = 'active'",
    [email],
  );
  return rows.map((row) => row.ods_code);
}

/** Everyone who receives a monthly analysis, or those who receive one practice's. */
export async function listActiveSubscriptions(db, odsCode = null) {
  const { rows } = await db.query(`
    SELECT id, email, ods_code AS "odsCode", practice_name AS "practiceName",
      unsubscribe_token AS "unsubscribeToken", confirmed_at AS "confirmedAt"
    FROM app.analysis_subscriptions
    WHERE status = 'active' AND ($1::text IS NULL OR ods_code = $1)
    ORDER BY confirmed_at, email
  `, [odsCode]);
  return rows;
}

/** The practices and PCNs with at least one subscriber. */
export async function listScheduledPractices(db) {
  const { rows } = await db.query(`
    SELECT ods_code AS "odsCode", max(practice_name) AS "practiceName"
    FROM app.analysis_subscriptions WHERE status = 'active' GROUP BY ods_code ORDER BY ods_code
  `);
  return rows;
}
