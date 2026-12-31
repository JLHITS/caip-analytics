import {
  GoogleAuthProvider,
  browserLocalPersistence,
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

async function assertAdmin(user, forceRefresh = false, googleOnly = false) {
  if (!user) {
    throw new AdminAuthError('Sign in with an approved administrator account.', 'admin-auth/signed-out');
  }

  const tokenResult = await getIdTokenResult(user, forceRefresh);
  if (tokenResult.claims?.[ADMIN_CLAIM] !== true || (googleOnly && tokenResult.signInProvider !== 'google.com')) {
    throw new AdminAuthError(
      'This Google account is signed in but has not been approved as a CAIP administrator.',
      'admin-auth/forbidden',
    );
  }

  return user;
}

/**
 * Keep the administrator signed in on this browser until they sign out.
 * Firebase owns token refresh and storage, and the admin claim is checked again
 * each time the page opens and on every admin API request.
 */
export async function signInAsAdmin() {
  await setPersistence(auth, browserLocalPersistence);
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
export function watchAdminSession(callback, { googleOnly = false, passive = false } = {}) {
  let revision = 0;
  const stop = onAuthStateChanged(auth, async (user) => {
    const current = ++revision;
    if (!user) {
      callback({ user: null, error: null });
      return;
    }

    try {
      const admin = await assertAdmin(user, !passive, googleOnly);
      if (current !== revision) return;
      callback({ user: admin, error: null });
    } catch (error) {
      // Only an account that isn't an administrator is signed out. A dropped
      // connection must not cost someone their saved sign-in.
      if (current !== revision) return;
      if (!passive && error?.code === 'admin-auth/forbidden') await signOut(auth).catch(() => {});
      if (current !== revision) return;
      callback({
        user: null,
        error: error?.code === 'auth/network-request-failed'
          ? new AdminAuthError('We couldn’t check your sign-in. Check your connection, then refresh this page.', error.code)
          : error,
      });
    }
  });
  return () => { revision++; stop(); };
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
