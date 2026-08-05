import { getAdminAuth } from './firebaseAdmin.js';

export function readBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== 'string') return null;

  const match = header.match(/^Bearer\s+([^\s]+)$/i);
  return match ? match[1] : null;
}

export function isAdminClaims(decodedToken) {
  return Boolean(decodedToken && decodedToken.admin === true && decodedToken.uid);
}

/**
 * Verify a Firebase ID token and require the server-managed `admin` custom
 * claim. `checkRevoked` is deliberately enabled for this sensitive surface so
 * disabling a user or revoking their refresh tokens takes effect immediately.
 *
 * Returns the decoded token on success, otherwise writes the response and
 * returns null.
 */
export async function requireAdmin(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');

  const token = readBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Administrator sign-in is required.' });
    return null;
  }

  let decodedToken;
  try {
    decodedToken = await getAdminAuth().verifyIdToken(token, true);
  } catch (error) {
    const code = String(error?.code || '');
    const configFailure = code.includes('credential') || code.includes('project')
      || /FIREBASE_SERVICE_ACCOUNT/.test(String(error?.message || ''));

    if (configFailure) {
      console.error('Admin authentication configuration error:', error.message);
      res.status(500).json({ error: 'Administrator authentication is not configured.' });
      return null;
    }

    res.status(401).json({ error: 'Administrator session is invalid or expired.' });
    return null;
  }

  if (!isAdminClaims(decodedToken)) {
    res.status(403).json({ error: 'This account is not authorised as a CAIP administrator.' });
    return null;
  }

  return decodedToken;
}
