import { beforeEach, describe, expect, it, vi } from 'vitest';

const firebase = vi.hoisted(() => ({
  browserLocalPersistence: { type: 'LOCAL' },
  GoogleAuthProvider: class { setCustomParameters() {} },
  getIdTokenResult: vi.fn(),
  onAuthStateChanged: vi.fn(),
  setPersistence: vi.fn(async () => {}),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(async () => {}),
}));
vi.mock('firebase/auth', () => firebase);
vi.mock('../src/firebase/config', () => ({ auth: { name: 'auth' } }));

const { signInAsAdmin, watchAdminSession } = await import('../src/firebase/adminAuth');
const user = { uid: 'admin-1' };
const claims = (admin) => async () => ({ claims: { admin } });

/** Opens the admin page as `returning`, the account Firebase found saved in the browser. */
const openPage = (returning, options) => new Promise((resolve) => {
  firebase.onAuthStateChanged.mockImplementation((_, listener) => { listener(returning); return () => {}; });
  watchAdminSession(resolve, options);
});

beforeEach(() => vi.clearAllMocks());

describe('admin sign-in', () => {
  it('is remembered after the browser closes', async () => {
    firebase.signInWithPopup.mockResolvedValue({ user });
    firebase.getIdTokenResult.mockImplementation(claims(true));
    expect(await signInAsAdmin()).toBe(user);
    expect(firebase.setPersistence).toHaveBeenCalledWith(expect.anything(), firebase.browserLocalPersistence);
    expect(firebase.setPersistence.mock.invocationCallOrder[0]).toBeLessThan(firebase.signInWithPopup.mock.invocationCallOrder[0]);
  });

  it('lets a returning administrator straight in, after a fresh permission check', async () => {
    firebase.getIdTokenResult.mockImplementation(claims(true));
    expect(await openPage(user)).toEqual({ user, error: null });
    expect(firebase.getIdTokenResult).toHaveBeenCalledWith(user, true);
    expect(firebase.signOut).not.toHaveBeenCalled();
  });

  it('signs out an account that is not, or is no longer, an administrator', async () => {
    firebase.getIdTokenResult.mockImplementation(claims(false));
    const { user: found, error } = await openPage(user);
    expect(found).toBeNull();
    expect(error.code).toBe('admin-auth/forbidden');
    expect(firebase.signOut).toHaveBeenCalledOnce();
  });

  it('only shows the pilot for a Google administrator without signing out public visitors', async () => {
    const options = { passive: true, googleOnly: true };
    firebase.getIdTokenResult.mockResolvedValue({ claims: { admin: true }, signInProvider: 'password' });
    expect((await openPage(user, options)).user).toBeNull();
    firebase.getIdTokenResult.mockResolvedValue({ claims: { admin: false }, signInProvider: 'google.com' });
    expect((await openPage(user, options)).user).toBeNull();
    firebase.getIdTokenResult.mockResolvedValue({ claims: { admin: true }, signInProvider: 'google.com' });
    expect((await openPage(user, options)).user).toBe(user);
    expect(firebase.signOut).not.toHaveBeenCalled();
  });

  it('keeps the saved sign-in when the connection drops, without letting anyone in', async () => {
    firebase.getIdTokenResult.mockRejectedValue(Object.assign(new Error('Firebase: Error'), { code: 'auth/network-request-failed' }));
    const { user: found, error } = await openPage(user);
    expect(found).toBeNull();
    expect(error.message).toMatch(/Check your connection/);
    expect(firebase.signOut).not.toHaveBeenCalled();
  });
});
