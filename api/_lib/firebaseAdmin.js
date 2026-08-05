/* global process, Buffer */
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

let cachedDb = null;
let cachedAuth = null;

function ensureAdminApp() {
  if (getApps().length > 0) return getApps()[0];

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT env var is not set.');
  }

  let serviceAccount;
  try {
    const jsonStr = raw.trim().startsWith('{')
      ? raw
      : Buffer.from(raw, 'base64').toString('utf8');
    serviceAccount = JSON.parse(jsonStr);
  } catch (err) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT could not be parsed as JSON: ' + err.message);
  }

  return initializeApp({ credential: cert(serviceAccount) });
}

/**
 * Lazily initialise a Firebase Admin app singleton and return a Firestore instance.
 *
 * Requires env var FIREBASE_SERVICE_ACCOUNT containing either:
 *  - the full service account JSON as a string, OR
 *  - a base64-encoded service account JSON (recommended for Vercel env vars).
 */
export function getAdminDb() {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(ensureAdminApp());
  return cachedDb;
}

/** Return the Firebase Admin Auth singleton used to verify client ID tokens. */
export function getAdminAuth() {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(ensureAdminApp());
  return cachedAuth;
}
