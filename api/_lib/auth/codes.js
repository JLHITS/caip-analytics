// The six-digit codes people sign in with. There are no passwords and no links:
// NHSmail's security scanners open links, which would use them up.

import { randomInt } from 'node:crypto';
import { keyedHash, sameHash } from '../serverSecret.js';

export const CODE_MINUTES = 10;
export const CODE_ATTEMPTS = 5;

const hashCode = (email, code) => keyedHash('sign-in-code', `${email}\0${code}`);

/** Save a new code and return its digits, which are never stored. */
export async function createCode(db, email) {
  const code = String(randomInt(1_000_000)).padStart(6, '0');
  const { rows: [{ id }] } = await db.query(
    `INSERT INTO app.sign_in_codes (email, code_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(mins => $3)) RETURNING id`,
    [email, hashCode(email, code), CODE_MINUTES],
  );
  return { id, code };
}

export const discardCode = (db, id) => db.query('DELETE FROM app.sign_in_codes WHERE id = $1', [id]);

/**
 * Check a code and use it up. Any code sent in the last few minutes works, so an
 * email that arrives after a second request is not wasted.
 *
 * The attempt is counted before the digits are compared. However many guesses
 * arrive at once, each code can only ever be tried CODE_ATTEMPTS times.
 */
export async function redeemCode(db, email, code) {
  const { rows } = await db.query(
    `UPDATE app.sign_in_codes SET failed_attempts = failed_attempts + 1
     WHERE email = $1 AND used_at IS NULL AND expires_at > now() AND failed_attempts < $2
     RETURNING id, code_hash, failed_attempts`,
    [email, CODE_ATTEMPTS],
  );
  if (rows.length === 0) return { ok: false, reason: 'expired' };

  const match = rows.find((row) => sameHash(row.code_hash, hashCode(email, code)));
  if (!match) {
    const attemptsLeft = Math.max(...rows.map((row) => CODE_ATTEMPTS - row.failed_attempts));
    return { ok: false, reason: attemptsLeft > 0 ? 'wrong' : 'locked', attemptsLeft };
  }
  const { rowCount } = await db.query(
    'UPDATE app.sign_in_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL',
    [match.id],
  );
  if (rowCount === 0) return { ok: false, reason: 'expired' };
  await db.query('DELETE FROM app.sign_in_codes WHERE email = $1 AND used_at IS NULL', [email]);
  return { ok: true };
}
