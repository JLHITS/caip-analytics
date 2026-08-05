/**
 * Grant, inspect, or revoke the Firebase `admin` custom claim.
 *
 * Usage:
 *   npm run admin:access -- status admin@example.com
 *   npm run admin:access -- grant admin@example.com
 *   npm run admin:access -- revoke admin@example.com
 *
 * The user must already exist in Firebase Authentication. The safest setup is
 * to have them attempt Google sign-in once, then grant access here.
 */
/* global process, Buffer */
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(scriptDir, '..');
const validActions = new Set(['status', 'grant', 'revoke']);

function loadServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    const json = raw.trim().startsWith('{')
      ? raw
      : Buffer.from(raw, 'base64').toString('utf8');
    return JSON.parse(json);
  }

  const filename = readdirSync(projectRoot).find((entry) => /firebase-adminsdk.*\.json$/i.test(entry));
  if (!filename) {
    throw new Error(
      'Set FIREBASE_SERVICE_ACCOUNT or place the gitignored Firebase service-account JSON in the project root.',
    );
  }
  return JSON.parse(readFileSync(join(projectRoot, filename), 'utf8'));
}

function normaliseEmail(value) {
  return String(value || '').trim().toLowerCase();
}

async function main() {
  const [action, rawEmail] = process.argv.slice(2);
  const email = normaliseEmail(rawEmail);

  if (!validActions.has(action) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Usage: npm run admin:access -- <status|grant|revoke> <email>');
  }

  if (getApps().length === 0) initializeApp({ credential: cert(loadServiceAccount()) });
  const adminAuth = getAuth();

  let user;
  try {
    user = await adminAuth.getUserByEmail(email);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') {
      throw new Error(
        `${email} does not exist in Firebase Authentication yet. Have that user attempt Google sign-in once, then retry.`,
      );
    }
    throw error;
  }

  const existingClaims = user.customClaims || {};

  if (action === 'status') {
    console.log(`${email}: admin=${existingClaims.admin === true ? 'yes' : 'no'} uid=${user.uid}`);
    return;
  }

  if (action === 'grant') {
    await adminAuth.setCustomUserClaims(user.uid, { ...existingClaims, admin: true });
    await adminAuth.revokeRefreshTokens(user.uid);
    console.log(`Granted CAIP administrator access to ${email}. They must sign in again.`);
    return;
  }

  const { admin: _removed, ...remainingClaims } = existingClaims;
  await adminAuth.setCustomUserClaims(user.uid, remainingClaims);
  await adminAuth.revokeRefreshTokens(user.uid);
  console.log(`Revoked CAIP administrator access from ${email}. Existing sessions have been revoked.`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
