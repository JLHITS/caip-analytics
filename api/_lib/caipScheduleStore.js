// Firestore records for monthly scheduled CAIP Analyses.
//
// Every collection here is written only by the server's Admin SDK; the
// Firestore rules deny all browser access.
//
//   caipScheduleSubscriptions/{subscriptionId}  one person + one practice
//   caipSchedules/{odsCode}                     one per practice, however many people subscribe
//   caipScheduleRuns/{runId}                    one per data refresh
//   caipScheduleRuns/{runId}/jobs/{odsCode}     one analysis per practice per run
//   caipScheduleState/current                   the run new subscribers join
//   caipScheduleRateLimits/{hash}               durable send counters
//   caipScheduleLocks/{name}                    keeps two scheduler ticks apart
//
// Timestamps are written as Dates, which Firestore stores as Timestamps.

import { Buffer } from 'node:buffer';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const COLLECTIONS = Object.freeze({
  subscriptions: 'caipScheduleSubscriptions',
  schedules: 'caipSchedules',
  runs: 'caipScheduleRuns',
  jobs: 'jobs',
  state: 'caipScheduleState',
  rateLimits: 'caipScheduleRateLimits',
  locks: 'caipScheduleLocks',
  analyses: 'caip-analyses',
  history: 'caip-analysis-history',
  analysisEvents: 'analysisEvents',
  practiceUsage: 'practiceUsage',
  stats: 'usageStatsV3',
});

export const CODE_TTL_MS = 15 * 60_000;
export const CODE_RESEND_MS = 60_000;
export const MAX_CODE_ATTEMPTS = 5;

// A practice's ODS code (A81002) or a PCN's dashboard code (PCN-U00351).
export const ODS_CODE_PATTERN = /^(?:[A-Z][0-9]{5}|PCN-U[0-9]{5})$/;

/** Firestore Timestamp, Date or millisecond number → milliseconds (or null). */
export function toMillis(value) {
  if (value == null) return null;
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  return null;
}

export const subscriptionIdFor = (email, odsCode) => createHash('sha256')
  .update(`${String(email).toLowerCase()}|${String(odsCode).toUpperCase()}`)
  .digest('hex')
  .slice(0, 40);

export const generateCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

const generateToken = () => randomBytes(24).toString('hex');

const hashCode = (salt, subscriptionId, code) => createHmac('sha256', salt)
  .update(`${subscriptionId}:${code}`)
  .digest();

function codesMatch(salt, subscriptionId, code, storedHex) {
  if (typeof storedHex !== 'string' || storedHex.length !== 64) return false;
  return timingSafeEqual(hashCode(salt, subscriptionId, code), Buffer.from(storedHex, 'hex'));
}

/* ------------------------------ Rate limiting ------------------------------ */

/**
 * Count one action against every rule in a single transaction, or refuse it
 * when a rule's window is already full. Subjects are HMAC-hashed so the
 * collection never holds a raw address or IP.
 */
export async function consumeRateLimits(db, rules, subjects, { now, salt }) {
  const entries = rules.map(rule => {
    const windowStart = Math.floor(now / rule.windowMs) * rule.windowMs;
    const id = createHmac('sha256', salt)
      .update(`${rule.scope}:${subjects[rule.scope]}:${windowStart}`)
      .digest('hex');
    return { rule, windowStart, ref: db.collection(COLLECTIONS.rateLimits).doc(id) };
  });

  return db.runTransaction(async (transaction) => {
    const snapshots = await Promise.all(entries.map(({ ref }) => transaction.get(ref)));
    const counts = snapshots.map(snapshot => (snapshot.exists ? Number(snapshot.data()?.count || 0) : 0));
    const blocked = entries.find((entry, index) => counts[index] >= entry.rule.limit);
    if (blocked) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((blocked.windowStart + blocked.rule.windowMs - now) / 1000)),
      };
    }
    entries.forEach(({ rule, windowStart, ref }, index) => {
      transaction.set(ref, {
        scope: rule.scope,
        count: counts[index] + 1,
        windowStart: new Date(windowStart),
        expiresAt: new Date(windowStart + rule.windowMs * 2),
      });
    });
    return { allowed: true };
  });
}

/* ------------------------------ Subscriptions ------------------------------ */

/**
 * Store a fresh confirmation code for this person and practice. An existing
 * active subscription stays active; anything else waits for the code.
 * Returns { subscriptionId, code } or { throttled: true, retryAfterSeconds }.
 */
export async function issueConfirmationCode(db, { email, odsCode, practiceName, salt, now }) {
  const subscriptionId = subscriptionIdFor(email, odsCode);
  const ref = db.collection(COLLECTIONS.subscriptions).doc(subscriptionId);
  const code = generateCode();

  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const existing = snapshot.exists ? snapshot.data() : null;
    const lastSent = toMillis(existing?.codeSentAt);
    if (lastSent && now - lastSent < CODE_RESEND_MS) {
      return { throttled: true, retryAfterSeconds: Math.ceil((lastSent + CODE_RESEND_MS - now) / 1000) };
    }
    transaction.set(ref, {
      email,
      odsCode,
      practiceName: practiceName || existing?.practiceName || odsCode,
      status: existing?.status === 'active' ? 'active' : 'pending',
      codeHash: hashCode(salt, subscriptionId, code).toString('hex'),
      codeExpiresAt: new Date(now + CODE_TTL_MS),
      codeAttempts: 0,
      codeSentAt: new Date(now),
      unsubscribeToken: existing?.unsubscribeToken || generateToken(),
      createdAt: existing?.createdAt || new Date(now),
      confirmedAt: existing?.confirmedAt || null,
      cancelledAt: existing?.cancelledAt || null,
      updatedAt: new Date(now),
    });
    return { subscriptionId, code };
  });
}

/**
 * Check a code and, when it matches, activate the subscription and add the
 * person to their practice's schedule (creating the schedule if this is the
 * practice's first subscriber).
 *
 * Returns { ok: true, subscriptionId, alreadyActive, joinedExisting, ... } or
 * { ok: false, reason: 'no-code' | 'expired' | 'locked' | 'invalid', attemptsLeft }.
 */
export async function confirmSubscription(db, { email, odsCode, code, salt, now }) {
  const subscriptionId = subscriptionIdFor(email, odsCode);
  const subscriptionRef = db.collection(COLLECTIONS.subscriptions).doc(subscriptionId);
  const scheduleRef = db.collection(COLLECTIONS.schedules).doc(odsCode);

  return db.runTransaction(async (transaction) => {
    const [subscriptionSnap, scheduleSnap] = await Promise.all([
      transaction.get(subscriptionRef),
      transaction.get(scheduleRef),
    ]);
    const subscription = subscriptionSnap.exists ? subscriptionSnap.data() : null;
    if (!subscription?.codeHash) return { ok: false, reason: 'no-code' };
    if ((toMillis(subscription.codeExpiresAt) || 0) < now) return { ok: false, reason: 'expired' };
    const attempts = Number(subscription.codeAttempts || 0);
    if (attempts >= MAX_CODE_ATTEMPTS) return { ok: false, reason: 'locked' };

    if (!codesMatch(salt, subscriptionId, code, subscription.codeHash)) {
      transaction.update(subscriptionRef, { codeAttempts: attempts + 1, updatedAt: new Date(now) });
      const attemptsLeft = MAX_CODE_ATTEMPTS - attempts - 1;
      return { ok: false, reason: attemptsLeft > 0 ? 'invalid' : 'locked', attemptsLeft };
    }

    const alreadyActive = subscription.status === 'active';
    const schedule = scheduleSnap.exists ? scheduleSnap.data() : null;
    const joinedExisting = Boolean(schedule?.active && Number(schedule.activeSubscribers || 0) > 0);

    transaction.update(subscriptionRef, {
      status: 'active',
      codeHash: null,
      codeExpiresAt: null,
      codeAttempts: 0,
      confirmedAt: alreadyActive ? (subscription.confirmedAt || new Date(now)) : new Date(now),
      cancelledAt: null,
      updatedAt: new Date(now),
    });

    if (!alreadyActive) {
      transaction.set(scheduleRef, {
        odsCode,
        practiceName: subscription.practiceName || schedule?.practiceName || odsCode,
        active: true,
        activeSubscribers: (joinedExisting ? Number(schedule.activeSubscribers) : 0) + 1,
        createdAt: schedule?.createdAt || new Date(now),
        updatedAt: new Date(now),
        lastRunMonth: schedule?.lastRunMonth || null,
        lastAnalysisAt: schedule?.lastAnalysisAt || null,
      });
    }

    return {
      ok: true,
      subscriptionId,
      alreadyActive,
      joinedExisting: alreadyActive ? true : joinedExisting,
      practiceName: subscription.practiceName || odsCode,
      unsubscribeToken: subscription.unsubscribeToken,
    };
  });
}

/** Stop one subscription and take it off its practice's schedule. */
export async function cancelSubscription(db, { subscriptionId, now }) {
  const subscriptionRef = db.collection(COLLECTIONS.subscriptions).doc(subscriptionId);
  return db.runTransaction(async (transaction) => {
    const subscriptionSnap = await transaction.get(subscriptionRef);
    if (!subscriptionSnap.exists) return { ok: false, reason: 'not-found' };
    const subscription = subscriptionSnap.data();
    const scheduleRef = db.collection(COLLECTIONS.schedules).doc(subscription.odsCode);
    const scheduleSnap = await transaction.get(scheduleRef);
    if (subscription.status !== 'active') {
      if (subscription.status === 'pending') {
        transaction.update(subscriptionRef, { status: 'cancelled', codeHash: null, cancelledAt: new Date(now), updatedAt: new Date(now) });
      }
      return { ok: true, alreadyCancelled: true, odsCode: subscription.odsCode, practiceName: subscription.practiceName };
    }

    transaction.update(subscriptionRef, {
      status: 'cancelled',
      codeHash: null,
      cancelledAt: new Date(now),
      updatedAt: new Date(now),
    });
    if (scheduleSnap.exists) {
      const remaining = Math.max(0, Number(scheduleSnap.data().activeSubscribers || 0) - 1);
      transaction.update(scheduleRef, { activeSubscribers: remaining, active: remaining > 0, updatedAt: new Date(now) });
    }
    return { ok: true, alreadyCancelled: false, odsCode: subscription.odsCode, practiceName: subscription.practiceName };
  });
}

export async function findSubscriptionByUnsubscribeToken(db, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)) return null;
  const snapshot = await db.collection(COLLECTIONS.subscriptions)
    .where('unsubscribeToken', '==', token)
    .limit(1)
    .get();
  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  return { id: doc.id, ...doc.data() };
}

export async function listActiveSubscriptions(db, odsCode = null) {
  let query = db.collection(COLLECTIONS.subscriptions).where('status', '==', 'active');
  if (odsCode) query = query.where('odsCode', '==', odsCode);
  const snapshot = await query.get();
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

export async function listActiveSchedules(db) {
  const snapshot = await db.collection(COLLECTIONS.schedules).where('active', '==', true).get();
  return snapshot.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(schedule => Number(schedule.activeSubscribers || 0) > 0);
}

export async function getSchedule(db, odsCode) {
  const snapshot = await db.collection(COLLECTIONS.schedules).doc(odsCode).get();
  return snapshot.exists ? snapshot.data() : null;
}

/* --------------------------------- Locking --------------------------------- */

/** Take a short lease so overlapping cron ticks never process the same jobs. */
export async function acquireLock(db, name, { holder, leaseMs, now }) {
  const ref = db.collection(COLLECTIONS.locks).doc(name);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : null;
    if (current && (toMillis(current.expiresAt) || 0) > now && current.holder !== holder) return false;
    transaction.set(ref, { holder, expiresAt: new Date(now + leaseMs), acquiredAt: new Date(now) });
    return true;
  });
}

export async function releaseLock(db, name, holder) {
  const ref = db.collection(COLLECTIONS.locks).doc(name);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists && snapshot.data().holder === holder) transaction.delete(ref);
  });
}
