// Everything a person does with their own account: sign in, register, sign out.
//
//   GET  /api/account                                who is signed in
//   POST /api/account { action: 'send-code', … }     see ACTIONS below

import { getDb } from './_lib/db/client.js';
import { AccountError, deleteAccount, recordSignIn, saveProfile } from './_lib/auth/accounts.js';
import { CODE_MINUTES, createCode, discardCode, redeemCode } from './_lib/auth/codes.js';
import { currentUser, isFromThisSite } from './_lib/auth/guards.js';
import { endEverySession, endSession, listSessions, startSession } from './_lib/auth/sessions.js';
import { signInCodeEmail } from './_lib/codeEmail.js';
import { findOrganisation } from './_lib/national/organisations.js';
import { NHS_NET_EMAIL_ERROR, isNhsNetEmail } from './_lib/nhsEmail.js';
import { countUse, tryAgainText, visitorKey } from './_lib/rateLimits.js';
import { getAppUrl, sendEmail } from './_lib/sendEmail.js';

const HOUR = 60 * 60;

// Many NHS organisations share one network address, so the limit for a visitor
// is generous. The limits for an address are what stop codes being guessed or
// someone's inbox being filled.
const CODE_LIMITS = (email, visitor) => [
  { key: `code:hour:${email}`, limit: 8, seconds: HOUR },
  { key: `code:day:${email}`, limit: 25, seconds: 24 * HOUR },
  { key: `code:visitor:${visitor}`, limit: 120, seconds: HOUR },
  { key: 'code:everyone', limit: 600, seconds: HOUR },
];

const clean = (value, maximum) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maximum);

const cleanAddress = (value) => {
  if (!isNhsNetEmail(value)) throw new AccountError(NHS_NET_EMAIL_ERROR);
  return String(value).trim().toLowerCase();
};

/** What the browser is told about the signed-in person. */
export const publicAccount = (user) => user && {
  email: user.email,
  name: user.name,
  organisation: user.organisation,
  isAdmin: user.isAdmin,
  isOwner: user.isOwner,
  registered: Boolean(user.registeredAt),
  signedInUntil: user.signedInUntil,
};

async function sendCode({ db, req, body, send }) {
  const email = cleanAddress(body.email);
  for (const { key, ...rule } of CODE_LIMITS(email, visitorKey(req))) {
    const { allowed, retryAfter } = await countUse(db, key, rule);
    if (!allowed) {
      throw new AccountError(`Too many codes have been requested. Use the last one we sent, or try again ${tryAgainText(retryAfter)}.`, 429);
    }
  }
  const { id, code } = await createCode(db, email);
  try {
    await send({ to: email, ...await signInCodeEmail({ appUrl: getAppUrl(), code, minutes: CODE_MINUTES }) });
  } catch (error) {
    console.error('Sign-in code was not sent:', error.message);
    await discardCode(db, id);
    throw new AccountError('We couldn’t send your code. Please try again in a minute.', 502);
  }
  return { sent: true, minutes: CODE_MINUTES };
}

const CODE_PROBLEMS = {
  wrong: ({ attemptsLeft }) => `That code isn’t right. You have ${attemptsLeft} more ${attemptsLeft === 1 ? 'try' : 'tries'}.`,
  locked: () => 'That code isn’t right, and it can’t be tried again. Please ask for a new one.',
  expired: () => 'That code has expired or has been used. Please ask for a new one.',
};

async function signIn({ db, req, res, body }) {
  const email = cleanAddress(body.email);
  const code = String(body.code ?? '').replace(/\D/g, '');
  if (code.length !== 6) throw new AccountError('Enter the 6-digit code from the email.');
  const result = await redeemCode(db, email, code);
  if (!result.ok) throw new AccountError(CODE_PROBLEMS[result.reason](result));

  const user = await recordSignIn(db, email);
  if (user.blockedAt) throw new AccountError('This account can’t sign in to CAIP.', 403);
  const expiresAt = await startSession(db, req, res, user.id);
  return { account: publicAccount({ ...user, signedInUntil: expiresAt.toISOString() }) };
}

/** Practices, PCNs and ICBs are chosen from a list. Anything else is typed in. */
async function checkedOrganisation({ type, code, name }) {
  if (!type) throw new AccountError('Choose where you work.');
  if (type === 'other') {
    const given = clean(name, 120);
    if (given.length < 2) throw new AccountError('Enter the name of your organisation.');
    return { type, code: '', name: given };
  }
  const found = await findOrganisation(String(type), String(code));
  if (!found) throw new AccountError('Choose your organisation from the list.');
  return found;
}

async function saveDetails({ db, user, body }) {
  const name = clean(body.name, 80);
  if (name.length < 2) throw new AccountError('Enter your full name.');
  const organisation = await checkedOrganisation(body.organisation || {});
  const saved = await saveProfile(db, user.id, { name, organisation });
  return { account: publicAccount({ ...saved, signedInUntil: user.signedInUntil }) };
}

// `signedIn` actions are given the signed-in person as `user`.
const ACTIONS = {
  'send-code': { run: sendCode },
  'sign-in': { run: signIn },
  'sign-out': { run: async ({ db, req, res }) => { await endSession(db, req, res); return { account: null }; } },
  'sign-out-everywhere': {
    signedIn: true,
    run: async ({ db, req, res, user }) => { await endEverySession(db, user.id); await endSession(db, req, res); return { account: null }; },
  },
  'save-details': { signedIn: true, run: saveDetails },
  'list-devices': { signedIn: true, run: async ({ db, req, user }) => ({ devices: await listSessions(db, req, user.id) }) },
  'delete-account': {
    signedIn: true,
    run: async ({ db, req, res, user }) => {
      if (user.isAdmin) throw new AccountError('Administrator accounts can’t be deleted here.', 403);
      await deleteAccount(db, user.id);
      await endSession(db, req, res);
      return { account: null };
    },
  },
};

export function createAccountHandler({ send = sendEmail } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      if (req.method === 'GET') return res.status(200).json({ account: publicAccount(await currentUser(req)) });
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.' });
      }
      if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });
      const body = req.body || {};
      const action = Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : null;
      if (!action) return res.status(400).json({ error: 'Unknown request.' });

      const user = action.signedIn ? await currentUser(req) : null;
      if (action.signedIn && !user) return res.status(401).json({ error: 'Please sign in again.', code: 'signed-out' });
      return res.status(200).json(await action.run({ db: getDb(), req, res, body, user, send }));
    } catch (error) {
      if (error instanceof AccountError) return res.status(error.status).json({ error: error.message });
      console.error('Account request failed:', error);
      return res.status(503).json({ error: 'Something went wrong on our side. Please try again in a moment.' });
    }
  };
}

export default createAccountHandler();
