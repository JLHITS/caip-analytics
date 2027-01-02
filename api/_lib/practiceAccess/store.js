// What an inspection needs while it runs, and what is kept of it afterwards.
//
// Recent reports only save repeating work, so they are in the shared cache. The
// limits and the lock protect practices' websites and the NHS directory from
// being read too often: if they cannot be checked, nothing is read.

import { insertRows } from '../db/bulkInsert.js';
import { countUse, visitorKey } from '../rateLimits.js';
import { keyedHash } from '../serverSecret.js';
import { readCache, writeCache } from '../sharedCache.js';
import { RULE_SET_VERSION } from './constants.js';
import { StoreUnavailableError } from './errors.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

// Many NHS staff share one address, and a facilitator may audit a whole network
// in a session. The limit for each website is what protects practices.
const LIMITS = {
  visitor: { limit: 12, seconds: 15 * MINUTE },
  browser: { limit: 30, seconds: HOUR },
  website: { limit: 4, seconds: HOUR },
  // These skip the check against NHS records, so they have a tighter limit too.
  'self-verification': { limit: 5, seconds: HOUR },
  directory: { limit: 4, seconds: 1 },
};

/**
 * Ask the database again if it cannot be reached the first time. Everything in
 * this file can safely be asked twice.
 */
async function insist(ask) {
  try {
    return await ask();
  } catch {
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    return ask().catch((error) => { throw new StoreUnavailableError(error.message); });
  }
}

/** What a recent report and the lock are filed under. A change to the rules starts again. */
export const inspectionKey = (host, odsCode) => `${RULE_SET_VERSION}|${host}|${odsCode || '-'}`;

export const readRecentReport = (key) => readCache(`inspection:${key}`);
export const keepRecentReport = (key, report) => writeCache(`inspection:${key}`, report, { ttl: 6 * HOUR });

// Each of these gives `{ allowed, retryAfter }`, as `countUse` does.
const count = (db, name, subject) => insist(() => countUse(db, `inspect:${name}:${subject}`, LIMITS[name]));

/** Count a request for an inspection against what this visitor may ask for. */
export async function countInspection(db, req) {
  const visitor = visitorKey(req);
  const byVisitor = await count(db, 'visitor', visitor);
  if (!byVisitor.allowed) return byVisitor;
  const agent = String(req.headers?.['user-agent'] || '').slice(0, 300);
  return count(db, 'browser', keyedHash('inspector browser', `${visitor}|${agent}`));
}

export const countCrawl = (db, host) => count(db, 'website', host);
export const countSelfVerification = (db, req) => count(db, 'self-verification', visitorKey(req));
export const countDirectoryRequest = (db) => count(db, 'directory', 'all');

/**
 * Take the lock on a website, so that it is not read twice at once. True if
 * `owner` has it. It opens by itself in the end, in case an inspection stops
 * without releasing it.
 */
export async function claimWebsite(db, key, owner) {
  const { rowCount } = await insist(() => db.query(
    `INSERT INTO app.inspector_locks AS held (key, owner, expires_at) VALUES ($1, $2, now() + interval '5 minutes')
     ON CONFLICT (key) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
     WHERE held.expires_at <= now() OR held.owner = excluded.owner`,
    [key, owner],
  ));
  return rowCount === 1;
}

export const releaseWebsite = (db, key, owner) => insist(() => (
  db.query('DELETE FROM app.inspector_locks WHERE key = $1 AND owner = $2', [key, owner])
));

const REPORT_COLUMNS = [
  { name: 'id', type: 'text' },
  { name: 'inspected_at', type: 'timestamptz' },
  { name: 'website', type: 'text' },
  { name: 'ods_code', type: 'text' },
  { name: 'practice_name', type: 'text' },
  { name: 'validation_state', type: 'text' },
  { name: 'overall_score', type: 'numeric' },
  { name: 'score_band', type: 'text' },
  { name: 'rule_set_version', type: 'text' },
  { name: 'pages_attempted', type: 'smallint' },
  { name: 'pages_succeeded', type: 'smallint' },
  { name: 'ratings', type: 'jsonb' },
];

const reportRow = (report) => [
  report.inspectionId || report.reportId,
  report.inspectedAt,
  report.normalizedUrl,
  report.validation?.practice?.odsCode || null,
  report.validation?.practice?.name || null,
  report.validation?.state || null,
  report.overallScore ?? null,
  report.scoreBand || null,
  report.ruleSetVersion || null,
  report.pages?.attempted ?? null,
  report.pages?.succeeded ?? null,
  JSON.stringify(Object.fromEntries((report.findings || []).map(({ id, status }) => [id, status]))),
];

/** Keep the result of these inspections. Any already kept are left as they are. */
export const saveReports = (db, reports) => insist(() => (
  insertRows(db, 'app.inspector_reports', REPORT_COLUMNS, reports.map(reportRow), 'ON CONFLICT (id) DO NOTHING')
));

/** Record who said a website was their practice's, before it is inspected on their word. */
export const startSelfVerification = (db, {
  id, submittedUrl, website, domain, declaration, automated, ipAddress, userAgent,
}) => insist(() => db.query(
  `INSERT INTO app.inspector_self_verifications
     (id, submitted_url, website, domain, declared_practice_name, declared_ods_code, declared_role,
      automated_state, automated_reason, ip_address, user_agent, rule_set_version, outcome)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'started')
   ON CONFLICT (id) DO NOTHING`,
  [
    id, submittedUrl, website, domain, declaration.practiceName, declaration.odsCode || null, declaration.role || null,
    automated.state, automated.reason || null, ipAddress, userAgent || null, RULE_SET_VERSION,
  ],
));

export const finishSelfVerification = (db, id, { outcome, inspectionId = null, overallScore = null }) => insist(() => (
  db.query(
    `UPDATE app.inspector_self_verifications
     SET outcome = $2, inspection_id = $3, overall_score = $4, updated_at = now() WHERE id = $1`,
    [id, outcome, inspectionId, overallScore],
  )
));

/** The address recorded with a self-verification, and nowhere else. */
export function readClientIp(req) {
  const address = req.headers?.['x-vercel-forwarded-for']
    || req.headers?.['x-forwarded-for']
    || req.headers?.['x-real-ip']
    || req.socket?.remoteAddress
    || 'unknown';
  return String(address).split(',')[0].trim().slice(0, 128);
}
