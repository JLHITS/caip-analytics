// What each function calls before doing anything private:
//
//   const admin = await requireAdmin(req, res);
//   if (!admin) return;
//
// The guard writes the error response itself when it returns null.

import { getDb } from '../db/client.js';
import { readSession, readToken } from './sessions.js';

/**
 * Cookies travel with every request, including ones started by other sites, so
 * anything that changes something must come from our own pages.
 */
export function isFromThisSite(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  const site = req.headers?.['sec-fetch-site'];
  if (site) return site === 'same-origin';
  try {
    return new URL(req.headers.origin).host === (req.headers['x-forwarded-host'] || req.headers.host);
  } catch {
    return false;
  }
}

/** The signed-in person or null, without writing a response. */
export async function currentUser(req) {
  return readToken(req) ? readSession(getDb(), req) : null;
}

async function guard(req, res, allows, refusal, code = 'not-allowed') {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!isFromThisSite(req)) {
    res.status(403).json({ error: 'This request did not come from CAIP.' });
    return null;
  }
  let user;
  try {
    user = await currentUser(req);
  } catch (error) {
    console.error('Sign-in could not be checked:', error);
    res.status(503).json({ error: 'We couldn’t check your sign-in. Please try again in a moment.' });
    return null;
  }
  if (!user) {
    res.status(401).json({ error: 'Please sign in.', code: 'signed-out' });
    return null;
  }
  if (!allows(user)) {
    res.status(403).json({ error: refusal, code });
    return null;
  }
  return user;
}

/** For the practice tools, which anyone may use once they have registered. */
export const requireRegistered = (req, res) => guard(
  req, res, (user) => Boolean(user.registeredAt), 'Please finish registering first.', 'not-registered',
);
export const requireAdmin = (req, res) => guard(req, res, (user) => user.isAdmin, 'This needs an administrator account.');
export const requireOwner = (req, res) => guard(req, res, (user) => user.isOwner, 'Only the owner can do this.');
