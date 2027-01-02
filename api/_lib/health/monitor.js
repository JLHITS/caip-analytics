// Runs the health checks, keeps what they found, and emails administrators when
// something starts to need attention or gets worse.
//
// api/health-tick.js asks every half hour. Checking wakes the database, whose
// waking hours are limited, so it is only done every six hours, or sooner if
// something went wrong in the meantime (see faults.js).

import { emailAdministrators, emailPeople } from '../adminEmails.js';
import { markNotified, raiseAlert, resolveAlert } from '../alerts.js';
import { adminEmails } from '../auth/accounts.js';
import { isDatabaseDown, isSuspended } from '../db/client.js';
import { tidyUp } from '../housekeeping.js';
import { readSettings } from '../settings.js';
import { clearCache, readCache, writeCache } from '../sharedCache.js';
import { planNamed, runChecks } from './checks.js';
import { attentionEmail, outageEmail, recoveredEmail } from './emails.js';
import { clearTrouble, isTroubleNoted } from './faults.js';
import { NeonKeyError, readNeonUsage } from './neonUsage.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// A little under, so that a check is not put off for half an hour by a few seconds.
const CHECK_EVERY = 6 * HOUR - 5 * MINUTE;

const CHECKED_KEY = 'health:checked-at';
const OUTAGE_KEY = 'health:outage';
// Who to tell if the database, where the accounts are, is what has failed.
const ADMINISTRATORS_KEY = 'health:administrators';

async function readUsage(options) {
  try {
    return { usage: await readNeonUsage(options) };
  } catch (error) {
    return { usage: null, usageProblem: error.message, isKeyRefused: error instanceof NeonKeyError };
  }
}

/** Neon's counters as they were a few days ago, to see how fast they are rising. */
async function earlierUsage(db, usage, now) {
  if (!usage) return null;
  const { rows: [row] } = await db.query(
    `SELECT checked_at, compute_seconds, transfer_bytes FROM app.health_checks
     WHERE checked_at BETWEEN $1 AND $2 AND compute_seconds IS NOT NULL ORDER BY checked_at LIMIT 1`,
    [new Date(Math.max(usage.from, now - 7 * DAY)).toISOString(), new Date(now - DAY).toISOString()],
  );
  return row ? { at: row.checked_at.getTime(), computeSeconds: row.compute_seconds, transferBytes: row.transfer_bytes } : null;
}

async function updateAlerts(db, results) {
  const news = [];
  await Promise.all(results.map(async (result) => {
    const key = `health:${result.id}`;
    if (result.status === 'ok') await resolveAlert(db, key);
    else if (result.status !== 'unknown'
      && await raiseAlert(db, { key, level: result.status, message: `${result.name}: ${result.summary}` })) news.push(result);
  }));
  if (news.length === 0) return;
  await emailAdministrators(db, attentionEmail(news));
  await markNotified(db, news.map(({ id }) => `health:${id}`));
}

/** Check everything now. Fails if the database cannot be reached. */
export async function checkHealth(db, { trigger, now = Date.now(), env, fetchImpl = fetch }) {
  const settings = await readSettings(db);
  const { usage, ...problem } = await readUsage({ env, fetchImpl });
  const results = await runChecks({
    db, now, fetchImpl, usage, ...problem,
    plan: planNamed(usage?.plan || settings.neonPlan, usage),
    earlier: await earlierUsage(db, usage, now),
  });
  const status = ['critical', 'warning'].find((level) => results.some((result) => result.status === level)) || 'ok';
  await db.query(
    `INSERT INTO app.health_checks (checked_at, trigger, status, results, storage_bytes, compute_seconds, transfer_bytes)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
    [
      new Date(now).toISOString(), trigger, status, JSON.stringify(results),
      results.find(({ id }) => id === 'storage')?.used ?? null, usage?.computeSeconds ?? null, usage?.transferBytes ?? null,
    ],
  );
  await updateAlerts(db, results);
  await writeCache(CHECKED_KEY, now);
  await writeCache(ADMINISTRATORS_KEY, await adminEmails(db));
  return { status, results };
}

async function reportOutage(error, now) {
  const outage = await readCache(OUTAGE_KEY);
  const since = outage?.since ?? now;
  // One failure can be a passing fault. Being suspended is not.
  const isSure = Boolean(outage) || isSuspended(error);
  const isDue = isSure && now - (outage?.toldAt ?? 0) >= DAY;
  if (isDue) {
    const people = await readCache(ADMINISTRATORS_KEY) || [];
    if (await emailPeople(people, outageEmail({ since, isSuspended: isSuspended(error) })) === 0) {
      console.error('The database is not answering, and no administrator could be told.');
    }
  }
  await writeCache(OUTAGE_KEY, { since, toldAt: isDue ? now : outage?.toldAt ?? null });
}

async function endOutage(db) {
  const outage = await readCache(OUTAGE_KEY);
  if (!outage) return;
  if (outage.toldAt) await emailAdministrators(db, recoveredEmail(outage));
  await clearCache(OUTAGE_KEY);
}

/** Do the regular check if it is due. Returns `{ idle: true }`, without touching the database, if not. */
export async function runScheduledHealthCheck(db, { now = Date.now(), ...options } = {}) {
  const checkedAt = await readCache(CHECKED_KEY);
  if (checkedAt && now - checkedAt < CHECK_EVERY && !await isTroubleNoted()) return { idle: true };
  await clearTrouble();
  try {
    const { status, results } = await checkHealth(db, { trigger: 'scheduled', now, ...options });
    await endOutage(db);
    const tidied = await tidyUp(db);
    return {
      status,
      attention: results.filter((result) => ['warning', 'critical'].includes(result.status)).map(({ id }) => id),
      removed: tidied.reduce((total, { removed }) => total + removed, 0),
    };
  } catch (error) {
    if (!isDatabaseDown(error)) throw error;
    await reportOutage(error, now);
    return { status: 'out of reach' };
  }
}
