// Staying signed in. The browser holds a random token in a cookie that page
// scripts cannot read, and the database holds only a hash of it.

import { randomBytes } from 'node:crypto';
import process from 'node:process';
import { sha256 } from '../serverSecret.js';
import { ACCOUNT_COLUMNS, accountFrom } from './accounts.js';

export const SESSION_DAYS = 14;
const MAX_AGE = SESSION_DAYS * 24 * 60 * 60;

// "__Host-" makes browsers insist on HTTPS and refuse copies set by other
// sites. It cannot be used on http://localhost.
const secure = () => Boolean(process.env.VERCEL);
const cookieName = () => (secure() ? '__Host-caip-session' : 'caip-session');
// Tells our own pages that it is worth asking who is signed in. It proves nothing.
const HINT_COOKIE = 'caip-signed-in';

const buildCookie = (name, value, { maxAge, httpOnly }) => [
  `${name}=${value}`, 'Path=/', `Max-Age=${maxAge}`, 'SameSite=Lax', httpOnly && 'HttpOnly', secure() && 'Secure',
].filter(Boolean).join('; ');

function setCookies(res, token, maxAge) {
  res.setHeader('Set-Cookie', [
    buildCookie(cookieName(), token, { maxAge, httpOnly: true }),
    buildCookie(HINT_COOKIE, maxAge > 0 ? '1' : '', { maxAge, httpOnly: false }),
  ]);
}

export function readToken(req) {
  const name = `${cookieName()}=`;
  const found = String(req.headers?.cookie || '').split(';').map((item) => item.trim()).find((item) => item.startsWith(name));
  const token = found?.slice(name.length) || '';
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

const BROWSERS = [['Edg', 'Edge'], ['OPR', 'Opera'], ['Firefox', 'Firefox'], ['Chrome', 'Chrome'], ['Safari', 'Safari']];
const SYSTEMS = [['Windows', 'Windows'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Mac OS', 'Mac'], ['CrOS', 'ChromeOS'], ['Linux', 'Linux']];

/** "Edge on Windows", so people can recognise their own devices. */
export function describeDevice(userAgent) {
  const pick = (options) => options.find(([token]) => String(userAgent || '').includes(token))?.[1];
  const [browser, system] = [pick(BROWSERS), pick(SYSTEMS)];
  return [browser, system].filter(Boolean).join(' on ') || 'Unknown device';
}

export async function startSession(db, req, res, userId) {
  const token = randomBytes(32).toString('base64url');
  const { rows: [{ expires_at: expiresAt }] } = await db.query(
    `INSERT INTO app.sessions (token_hash, user_id, expires_at, device)
     VALUES ($1, $2, now() + make_interval(days => $3), $4) RETURNING expires_at`,
    [sha256(token), userId, SESSION_DAYS, describeDevice(req.headers?.['user-agent'])],
  );
  setCookies(res, token, MAX_AGE);
  return expiresAt;
}

/** The signed-in person, or null. Blocked people count as signed out. */
export async function readSession(db, req) {
  const token = readToken(req);
  if (!token) return null;
  const { rows: [row] } = await db.query(`
    WITH found AS (
      SELECT ${ACCOUNT_COLUMNS.map((column) => `person.${column}`).join(', ')}, held.token_hash, held.expires_at, held.last_seen_at
      FROM app.sessions held JOIN app.users person ON person.id = held.user_id
      WHERE held.token_hash = $1 AND held.expires_at > now() AND person.blocked_at IS NULL
    ), seen AS (
      -- Once an hour is enough to show when a device was last used.
      UPDATE app.sessions SET last_seen_at = now()
      WHERE token_hash = (SELECT token_hash FROM found WHERE last_seen_at < now() - interval '1 hour')
    )
    SELECT * FROM found
  `, [sha256(token)]);
  return row ? { ...accountFrom(row), signedInUntil: row.expires_at.toISOString() } : null;
}

export async function endSession(db, req, res) {
  const token = readToken(req);
  setCookies(res, '', 0);
  if (token) await db.query('DELETE FROM app.sessions WHERE token_hash = $1', [sha256(token)]);
}

export const endEverySession = (db, userId) => db.query('DELETE FROM app.sessions WHERE user_id = $1', [userId]);

export async function listSessions(db, req, userId) {
  const current = sha256(readToken(req) || '');
  const { rows } = await db.query(
    `SELECT token_hash, device, created_at, last_seen_at FROM app.sessions
     WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC`,
    [userId],
  );
  return rows.map((row) => ({
    device: row.device, signedInAt: row.created_at, lastUsedAt: row.last_seen_at, current: row.token_hash === current,
  }));
}
