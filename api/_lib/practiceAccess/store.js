/* global process */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '../firebaseAdmin.js';
import { SELF_VERIFICATION } from './constants.js';
import { StoreUnavailableError } from './errors.js';

const COLLECTIONS = Object.freeze({
  cache: 'practiceAccessCache',
  rate: 'practiceAccessRateLimits',
  lock: 'practiceAccessLocks',
  ods: 'practiceAccessOdsCache',
  inspections: 'practiceAccessInspections',
  selfVerifications: SELF_VERIFICATION.collection,
});

const memoryState = {
  cache: new Map(),
  rate: new Map(),
  lock: new Map(),
  ods: new Map(),
  inspections: new Map(),
  selfVerifications: new Map(),
};

const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');

export function hmacKey(scope, value, salt = process.env.PRACTICE_ACCESS_RATE_LIMIT_SALT || '') {
  if (!salt) throw new StoreUnavailableError('PRACTICE_ACCESS_RATE_LIMIT_SALT is not configured.');
  return createHmac('sha256', salt).update(`${scope}:${String(value)}`).digest('hex');
}

export function publicCacheKey(value) {
  return sha256(value);
}

const timestampMillis = (value) => {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return Number(value) || 0;
};

function pruneMemory(map, now = Date.now()) {
  if (map.size < 250) return;
  for (const [key, entry] of map) {
    if (timestampMillis(entry?.expiresAt) <= now) map.delete(key);
  }
}

export class MemoryInspectionStore {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.durable = false;
    this.kind = 'memory';
  }

  async getCachedReport(key) {
    const entry = memoryState.cache.get(key);
    if (!entry || timestampMillis(entry.expiresAt) <= this.now()) {
      memoryState.cache.delete(key);
      return null;
    }
    return entry.report || null;
  }

  async setCachedReport(key, report, ttlMs) {
    pruneMemory(memoryState.cache, this.now());
    memoryState.cache.set(key, { report, expiresAt: this.now() + ttlMs });
  }

  async getOdsCache(key) {
    const entry = memoryState.ods.get(key);
    if (!entry || timestampMillis(entry.expiresAt) <= this.now()) {
      memoryState.ods.delete(key);
      return null;
    }
    return entry.value;
  }

  async setOdsCache(key, value, ttlMs) {
    pruneMemory(memoryState.ods, this.now());
    memoryState.ods.set(key, { value, expiresAt: this.now() + ttlMs });
  }

  async consumeRateLimit({ key, limit, windowMs }) {
    pruneMemory(memoryState.rate, this.now());
    const windowStart = Math.floor(this.now() / windowMs) * windowMs;
    const docKey = `${key}:${windowStart}`;
    const existing = memoryState.rate.get(docKey) || { count: 0, expiresAt: windowStart + windowMs * 2 };
    if (existing.count >= limit) {
      return { allowed: false, remaining: 0, retryAfterMs: windowStart + windowMs - this.now() };
    }
    existing.count += 1;
    memoryState.rate.set(docKey, existing);
    return { allowed: true, remaining: Math.max(0, limit - existing.count), retryAfterMs: 0 };
  }

  async acquireLock(key, owner = randomUUID(), ttlMs = 5 * 60_000) {
    pruneMemory(memoryState.lock, this.now());
    const existing = memoryState.lock.get(key);
    if (existing && timestampMillis(existing.expiresAt) > this.now() && existing.owner !== owner) {
      return { acquired: false, retryAfterMs: timestampMillis(existing.expiresAt) - this.now() };
    }
    memoryState.lock.set(key, { owner, expiresAt: this.now() + ttlMs });
    return { acquired: true, owner };
  }

  async releaseLock(key, owner) {
    const existing = memoryState.lock.get(key);
    if (existing?.owner === owner) memoryState.lock.delete(key);
  }

  async saveInspection(id, report, ttlMs = 30 * 24 * 60 * 60_000) {
    pruneMemory(memoryState.inspections, this.now());
    memoryState.inspections.set(id, { report, expiresAt: this.now() + ttlMs });
  }

  async saveSelfVerification(id, record, { ttlMs = SELF_VERIFICATION.retentionMs } = {}) {
    pruneMemory(memoryState.selfVerifications, this.now());
    const existing = memoryState.selfVerifications.get(id);
    memoryState.selfVerifications.set(id, {
      ...existing,
      ...record,
      selfVerificationId: id,
      createdAt: existing?.createdAt || new Date(this.now()),
      updatedAt: new Date(this.now()),
      expiresAt: existing?.expiresAt || new Date(this.now() + ttlMs),
    });
  }
}

export class FirestoreInspectionStore {
  constructor(db, { now = () => Date.now() } = {}) {
    this.db = db;
    this.now = now;
    this.durable = true;
    this.kind = 'firestore';
  }

  async getCachedReport(key) {
    const snap = await this.db.collection(COLLECTIONS.cache).doc(key).get();
    if (!snap.exists) return null;
    const data = snap.data();
    if (timestampMillis(data.expiresAt) <= this.now()) return null;
    return data.report || null;
  }

  async setCachedReport(key, report, ttlMs) {
    await this.db.collection(COLLECTIONS.cache).doc(key).set({
      report,
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(this.now() + ttlMs),
    });
  }

  async getOdsCache(key) {
    const snap = await this.db.collection(COLLECTIONS.ods).doc(key).get();
    if (!snap.exists) return null;
    const data = snap.data();
    if (timestampMillis(data.expiresAt) <= this.now()) return null;
    return data.value ?? null;
  }

  async setOdsCache(key, value, ttlMs) {
    await this.db.collection(COLLECTIONS.ods).doc(key).set({
      value,
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(this.now() + ttlMs),
    });
  }

  async consumeRateLimit({ key, limit, windowMs }) {
    const now = this.now();
    const windowStart = Math.floor(now / windowMs) * windowMs;
    const docId = sha256(`${key}:${windowStart}`);
    const ref = this.db.collection(COLLECTIONS.rate).doc(docId);

    return this.db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const count = snap.exists ? Number(snap.data().count || 0) : 0;
      if (count >= limit) {
        return { allowed: false, remaining: 0, retryAfterMs: windowStart + windowMs - now };
      }
      transaction.set(ref, {
        count: count + 1,
        windowStart: Timestamp.fromMillis(windowStart),
        expiresAt: Timestamp.fromMillis(windowStart + windowMs * 2),
      }, { merge: true });
      return { allowed: true, remaining: Math.max(0, limit - count - 1), retryAfterMs: 0 };
    });
  }

  async acquireLock(key, owner = randomUUID(), ttlMs = 5 * 60_000) {
    const ref = this.db.collection(COLLECTIONS.lock).doc(key);
    const now = this.now();
    return this.db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const data = snap.exists ? snap.data() : null;
      if (data && timestampMillis(data.expiresAt) > now && data.owner !== owner) {
        return { acquired: false, retryAfterMs: timestampMillis(data.expiresAt) - now };
      }
      transaction.set(ref, {
        owner,
        acquiredAt: Timestamp.fromMillis(now),
        expiresAt: Timestamp.fromMillis(now + ttlMs),
      });
      return { acquired: true, owner };
    });
  }

  async releaseLock(key, owner) {
    const ref = this.db.collection(COLLECTIONS.lock).doc(key);
    await this.db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (snap.exists && snap.data().owner === owner) transaction.delete(ref);
    });
  }

  async saveInspection(id, report, ttlMs = 30 * 24 * 60 * 60_000) {
    await this.db.collection(COLLECTIONS.inspections).doc(id).set({
      report,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(this.now() + ttlMs),
    });
  }

  // Merged rather than replaced: the declaration is written before the crawl so
  // that abandoned and failed attempts are still visible to an administrator,
  // then completed with the inspection outcome.
  async saveSelfVerification(id, record, { initial = false, ttlMs = SELF_VERIFICATION.retentionMs } = {}) {
    await this.db.collection(COLLECTIONS.selfVerifications).doc(id).set({
      ...record,
      selfVerificationId: id,
      updatedAt: FieldValue.serverTimestamp(),
      ...(initial ? {
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(this.now() + ttlMs),
      } : {}),
    }, { merge: true });
  }
}

export function isProductionDeployment() {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV === 'production';
  return process.env.NODE_ENV === 'production';
}

export function createInspectionStore({ db = null, allowMemory = !isProductionDeployment(), now } = {}) {
  if (db) return new FirestoreInspectionStore(db, { now });
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      return new FirestoreInspectionStore(getAdminDb(), { now });
    } catch (error) {
      if (!allowMemory) throw new StoreUnavailableError(error.message);
    }
  }
  if (!allowMemory) throw new StoreUnavailableError();
  return new MemoryInspectionStore({ now });
}

export async function consumeInspectionLimits(store, {
  ip,
  userAgent,
  domain,
  freshScan,
  includeClient = true,
  salt = process.env.PRACTICE_ACCESS_RATE_LIMIT_SALT,
}) {
  // Many NHS staff share one address, and a facilitator may audit a whole
  // network in a session. The per-website limit is what protects practices.
  const subjects = includeClient ? [
    { scope: 'ip', value: ip || 'unknown', limit: 12, windowMs: 15 * 60_000 },
    { scope: 'client', value: `${ip || 'unknown'}|${String(userAgent || '').slice(0, 300)}`, limit: 30, windowMs: 60 * 60_000 },
  ] : [];
  if (freshScan) subjects.push({ scope: 'domain', value: domain, limit: 4, windowMs: 60 * 60_000 });

  for (const subject of subjects) {
    const key = hmacKey(subject.scope, subject.value, salt);
    const result = await store.consumeRateLimit({ key, limit: subject.limit, windowMs: subject.windowMs });
    if (!result.allowed) return { ...result, scope: subject.scope };
  }
  return { allowed: true, remaining: null, retryAfterMs: 0 };
}

/**
 * Self-verification bypasses the automated identity check, so it carries its
 * own tighter per-address allowance on top of the ordinary inspection limits.
 */
export async function consumeSelfVerificationLimit(store, {
  ip,
  salt = process.env.PRACTICE_ACCESS_RATE_LIMIT_SALT,
  limit = SELF_VERIFICATION.perIpLimit,
  windowMs = SELF_VERIFICATION.perIpWindowMs,
} = {}) {
  const key = hmacKey('self-verification', ip || 'unknown', salt);
  return store.consumeRateLimit({ key, limit, windowMs });
}

// Local and preview deployments keep self-verifications in warm process
// memory, so the administrator view can read them back from the same process.
export function listMemorySelfVerifications(limit = 200, now = Date.now()) {
  return [...memoryState.selfVerifications.values()]
    .filter((entry) => timestampMillis(entry.expiresAt) > now)
    .sort((left, right) => timestampMillis(right.createdAt) - timestampMillis(left.createdAt))
    .slice(0, limit);
}

export function readClientIp(req) {
  const header = req?.headers?.['x-vercel-forwarded-for']
    || req?.headers?.['x-forwarded-for']
    || req?.headers?.['x-real-ip']
    || req?.socket?.remoteAddress
    || 'unknown';
  return String(header).split(',')[0].trim().slice(0, 128);
}

export function clearMemoryInspectionStore() {
  Object.values(memoryState).forEach((map) => map.clear());
}
