// Who is signed in, shared by every page.
//
// Being signed in is a cookie that page scripts cannot read, and the server
// checks it on every private request. What is kept here is only for display: it
// lets pages show a name at once, without asking the server each time.

import { ApiError, callApi } from './api.js';

const STORAGE_KEY = 'caip-account';
const CHECK_AGAIN_AFTER = 60 * 60 * 1000;
const ACCOUNT_API = '/api/account';

const hasSession = () => /(?:^|;\s*)caip-signed-in=1/.test(document.cookie);

function readStored() {
  if (!hasSession()) return null;
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

let held = readStored();
const listeners = new Set();

function setHeld(next) {
  held = next;
  try {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private browsing can refuse storage. The cookie still works.
  }
  listeners.forEach((listener) => listener());
}

const keep = (account) => {
  setHeld(account ? { account, checkedAt: Date.now() } : null);
  return account;
};

/** The last known account, or null. Never use it to decide what someone may do. */
export const getAccount = () => held?.account ?? null;

/** Whether it is worth asking the server who is signed in. */
export const mayBeSignedIn = () => hasSession();

export function onAccountChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (typeof window !== 'undefined') {
  // Signing in or out in one tab shows in the others.
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    held = readStored();
    listeners.forEach((listener) => listener());
  });
}

/** Ask the server who is signed in. Without `now`, at most once an hour. */
export async function checkAccount({ now = false } = {}) {
  if (!hasSession()) return held ? keep(null) : null;
  if (!now && held && Date.now() - held.checkedAt < CHECK_AGAIN_AFTER) return held.account;
  const { account } = await callApi(ACCOUNT_API);
  return keep(account);
}

export const sendSignInCode = (email) => callApi(ACCOUNT_API, { action: 'send-code', email });

const withAccount = async (body) => keep((await callApi(ACCOUNT_API, body)).account);

export const signIn = (email, code) => withAccount({ action: 'sign-in', email, code });
export const saveAccountDetails = (details) => withAccount({ action: 'save-details', ...details });
export const signOut = () => withAccount({ action: 'sign-out' });
export const signOutEverywhere = () => withAccount({ action: 'sign-out-everywhere' });
export const deleteAccount = () => withAccount({ action: 'delete-account' });
export const listDevices = async () => (await callApi(ACCOUNT_API, { action: 'list-devices' })).devices;

/** Call with the failure of any private request made without `callPrivateApi`. */
export const noticeSignedOut = ({ status, code }) => {
  if (status === 401 || (status === 403 && ['not-allowed', 'not-registered'].includes(code))) keep(null);
};

/** `callApi` for anything that needs a sign-in: if that has ended, the page shows it. */
export async function callPrivateApi(path, body, options) {
  try {
    return await callApi(path, body, options);
  } catch (error) {
    if (error instanceof ApiError) noticeSignedOut(error);
    throw error;
  }
}
export const callAdminApi = callPrivateApi;

/** `fetch` for the admin portal, for code that needs the whole response. */
export async function adminFetch(resource, options = {}) {
  const response = await fetch(resource, { credentials: 'same-origin', ...options });
  if (response.status === 401) noticeSignedOut(response);
  return response;
}
