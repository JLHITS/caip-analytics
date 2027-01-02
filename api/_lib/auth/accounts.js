// The people who use CAIP, and what each of them may do.
//
//   user    anyone who has signed in with an NHS.net address. Once they have said who
//           they are and where they work, they are registered and may use the tools
//   admin   may use the admin portal
//   owner   the one person who can also give or remove admin access

import { recordAction } from '../auditLog.js';

export const ACCOUNT_COLUMNS = Object.freeze([
  'id', 'email', 'role', 'full_name', 'organisation_type', 'organisation_code', 'organisation_name',
  'created_at', 'registered_at', 'last_signed_in_at', 'sign_in_count', 'blocked_at',
]);

const iso = (date) => (date ? date.toISOString() : null);

export const isAdminRole = (role) => role === 'owner' || role === 'admin';

export function accountFrom(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    isAdmin: isAdminRole(row.role),
    isOwner: row.role === 'owner',
    name: row.full_name || '',
    organisation: row.organisation_type
      ? { type: row.organisation_type, code: row.organisation_code || '', name: row.organisation_name }
      : null,
    createdAt: iso(row.created_at),
    registeredAt: iso(row.registered_at),
    lastSignedInAt: iso(row.last_signed_in_at),
    signInCount: row.sign_in_count,
    blockedAt: iso(row.blocked_at),
  };
}

/** Called once a code has proved the address: creates the account on first use. */
export async function recordSignIn(db, email) {
  const { rows: [row] } = await db.query(`
    INSERT INTO app.users AS person (email, last_signed_in_at, sign_in_count) VALUES ($1, now(), 1)
    ON CONFLICT (email) DO UPDATE SET
      last_signed_in_at = CASE WHEN person.blocked_at IS NULL THEN now() ELSE person.last_signed_in_at END,
      sign_in_count = person.sign_in_count + CASE WHEN person.blocked_at IS NULL THEN 1 ELSE 0 END
    RETURNING ${ACCOUNT_COLUMNS.join(', ')}
  `, [email]);
  return accountFrom(row);
}

/** Who the person is and where they work. Giving these for the first time registers them. */
export async function saveProfile(db, userId, { name, organisation }) {
  const { rows: [row] } = await db.query(
    `UPDATE app.users
     SET full_name = $2, organisation_type = $3, organisation_code = $4, organisation_name = $5,
         registered_at = coalesce(registered_at, now())
     WHERE id = $1 RETURNING ${ACCOUNT_COLUMNS.join(', ')}`,
    [userId, name, organisation.type, organisation.code || null, organisation.name],
  );
  return accountFrom(row);
}

/** Remove someone's account for good. The owner's cannot be removed. */
export async function deleteAccount(db, userId) {
  const { rowCount } = await db.query("DELETE FROM app.users WHERE id = $1 AND role <> 'owner'", [userId]);
  return rowCount > 0;
}

/** Everyone who should hear about a problem with the service. */
export async function adminEmails(db) {
  const { rows } = await db.query(
    "SELECT email FROM app.users WHERE role IN ('owner', 'admin') AND blocked_at IS NULL ORDER BY role DESC, email",
  );
  return rows.map((row) => row.email);
}

export class AccountError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'AccountError';
    this.status = status;
  }
}

async function findOther(db, id) {
  const { rows: [row] } = await db.query(`SELECT ${ACCOUNT_COLUMNS.join(', ')} FROM app.users WHERE id = $1`, [id]);
  if (!row) throw new AccountError('That account no longer exists.', 404);
  if (row.role === 'owner') throw new AccountError('The owner’s access cannot be changed.', 403);
  return accountFrom(row);
}

/** Give admin access to an NHS.net address, whether or not they have signed in yet. */
export async function grantAdmin(db, owner, email) {
  const { rows: [row] } = await db.query(
    `INSERT INTO app.users AS person (email, role) VALUES ($1, 'admin')
     ON CONFLICT (email) DO UPDATE SET role = 'admin', blocked_at = NULL WHERE person.role = 'user'
     RETURNING ${ACCOUNT_COLUMNS.join(', ')}`,
    [email],
  );
  if (!row) throw new AccountError(`${email} already has admin access.`, 409);
  await recordAction(db, owner, 'Gave admin access', email);
  return accountFrom(row);
}

export async function revokeAdmin(db, owner, id) {
  const person = await findOther(db, id);
  await db.query("UPDATE app.users SET role = 'user' WHERE id = $1", [id]);
  await recordAction(db, owner, 'Removed admin access', person.email);
}

export async function setBlocked(db, admin, id, blocked) {
  const person = await findOther(db, id);
  if (person.isAdmin && !admin.isOwner) throw new AccountError('Only the owner can block another administrator.', 403);
  await db.query(
    `UPDATE app.users SET blocked_at = ${blocked ? 'now()' : 'NULL'}, role = 'user' WHERE id = $1`,
    [id],
  );
  if (blocked) await db.query('DELETE FROM app.sessions WHERE user_id = $1', [id]);
  await recordAction(db, admin, blocked ? 'Blocked an account' : 'Unblocked an account', person.email);
}

export async function removeAccount(db, admin, id) {
  const person = await findOther(db, id);
  if (person.isAdmin && !admin.isOwner) throw new AccountError('Only the owner can remove another administrator.', 403);
  await deleteAccount(db, id);
  await recordAction(db, admin, 'Deleted an account', person.email);
}

export async function listAccounts(db, { search = '', limit = 200 } = {}) {
  const { rows } = await db.query(`
    SELECT ${ACCOUNT_COLUMNS.map((column) => `person.${column}`).join(', ')},
      (SELECT count(*) FROM app.sessions held WHERE held.user_id = person.id AND held.expires_at > now()) AS devices
    FROM app.users person
    WHERE $1 = '' OR concat_ws(' ', email, full_name, organisation_code, organisation_name) ILIKE '%' || $1 || '%'
    ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, last_signed_in_at DESC NULLS LAST, email
    LIMIT $2
  `, [search.replace(/[\\%_]/g, '\\$&'), limit]);
  const { rows: [totals] } = await db.query(`
    SELECT count(*) AS people, count(registered_at) AS registered,
      count(*) FILTER (WHERE role <> 'user') AS admins,
      count(*) FILTER (WHERE last_signed_in_at > now() - interval '30 days') AS recent
    FROM app.users
  `);
  return { accounts: rows.map((row) => ({ ...accountFrom(row), devices: row.devices })), totals };
}
