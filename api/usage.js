// POST /api/usage  Counts something done on the site. The page does not wait for
// the answer: see src/utils/usage.js.
//
//   { event: 'look-up', odsCode, practiceName, pcnName, icbName }
//   { event: 'tool', tool, action, surface, source, system }

import { isLocalToolAction, safeToken } from '../src/constants/localTools.js';
import { isFromThisSite } from './_lib/auth/guards.js';
import { getDb } from './_lib/db/client.js';
import { countUse, visitorKey } from './_lib/rateLimits.js';
import { recordLookUp, recordToolUse } from './_lib/usage.js';

// Many NHS organisations share one network address, so this is generous.
const LIMIT = { limit: 600, seconds: 60 * 60 };

const ODS_CODE = /^(PCN-)?[A-Z0-9]{3,10}$/;

/** What to record, or null if the request makes no sense. */
function readEvent(body) {
  if (body?.event === 'look-up') {
    const odsCode = String(body.odsCode || '').trim().toUpperCase();
    return ODS_CODE.test(odsCode) ? (db) => recordLookUp(db, { ...body, odsCode }) : null;
  }
  if (body?.event === 'tool' && isLocalToolAction(body.tool, body.action)) {
    const [surface, source, system] = [body.surface, body.source, body.system].map(safeToken);
    return (db) => recordToolUse(db, { tool: body.tool, action: body.action, surface, source, system });
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });
  const record = readEvent(req.body);
  if (!record) return res.status(400).json({ error: 'There is nothing here to count.' });

  try {
    const db = getDb();
    const { allowed } = await countUse(db, `usage:${visitorKey(req)}`, LIMIT);
    if (!allowed) return res.status(429).json({ error: 'Too much has been counted from here. Please try again later.' });
    await record(db);
    return res.status(200).json({ counted: true });
  } catch (error) {
    console.error('Usage was not counted:', error);
    return res.status(503).json({ error: 'This could not be counted.' });
  }
}
