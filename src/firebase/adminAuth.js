import {
  GoogleAuthProvider,
  browserSessionPersistence,
  getIdTokenResult,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth } from './config';

const ADMIN_CLAIM = 'admin';

export class AdminAuthError extends Error {
  constructor(message, code = 'admin-auth/error') {
    super(message);
    this.name = 'AdminAuthError';
    this.code = code;
  }
}

async function assertAdmin(user, forceRefresh = false) {
  if (!user) {
    throw new AdminAuthError('Sign in with an approved administrator account.', 'admin-auth/signed-out');
  }

  const tokenResult = await getIdTokenResult(user, forceRefresh);
  if (tokenResult.claims?.[ADMIN_CLAIM] !== true) {
    throw new AdminAuthError(
      'This Google account is signed in but has not been approved as a CAIP administrator.',
      'admin-auth/forbidden',
    );
  }

  return user;
}

/**
 * Keep admin sessions scoped to the current browser tab/window. Firebase owns
 * token refresh and storage; raw tokens are never copied into application
 * storage.
 */
export async function signInAsAdmin() {
  await setPersistence(auth, browserSessionPersistence);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await signInWithPopup(auth, provider);
  try {
    return await assertAdmin(result.user, true);
  } catch (error) {
    await signOut(auth);
    throw error;
  }
}

export function signOutAdmin() {
  return signOut(auth);
}

/**
 * Resolve the initial Firebase session and re-check the latest custom claims.
 * The callback receives a small state object so the admin page can distinguish
 * loading, signed-out, forbidden, and operational-error states.
 */
export function watchAdminSession(callback) {
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      callback({ user: null, error: null });
      return;
    }

    try {
      const admin = await assertAdmin(user, true);
      callback({ user: admin, error: null });
    } catch (error) {
      await signOut(auth).catch(() => {});
      callback({ user: null, error });
    }
  });
}

export async function getAdminIdToken() {
  const user = await assertAdmin(auth.currentUser);
  return user.getIdToken();
}

/**
 * Same-origin fetch wrapper for admin APIs. A fresh Firebase ID token is
 * attached on every request; the SDK refreshes expired tokens automatically.
 */
export async function adminFetch(resource, options = {}) {
  const token = await getAdminIdToken();
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  return fetch(resource, {
    ...options,
    headers,
  });
}
