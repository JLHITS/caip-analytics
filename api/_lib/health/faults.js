// Remembers what went wrong while CAIP was running, for the next health check to
// report. Kept in the shared cache, because the database may be what is wrong.

import { clearCache, readCache, writeCache } from '../sharedCache.js';

const TROUBLE_KEY = 'health:trouble';
const DAY = 24 * 60 * 60;
const MINUTE_MS = 60_000;
let notedAt = 0;

/** Ask for a health check soon, instead of at its usual time. */
export async function noteTrouble() {
  // A database that is down fails every request. Once a minute is enough.
  if (Date.now() - notedAt < MINUTE_MS) return;
  notedAt = Date.now();
  await writeCache(TROUBLE_KEY, notedAt, { ttl: DAY });
}

export const isTroubleNoted = async () => (await readCache(TROUBLE_KEY)) !== null;

export async function clearTrouble() {
  notedAt = 0;
  await clearCache(TROUBLE_KEY);
}

/** Count a failure. Forgotten a day after the last one. Returns how many there have been. */
export async function noteFault(id, message) {
  const before = await readCache(`fault:${id}`);
  const fault = {
    times: (before?.times || 0) + 1, message: String(message).slice(0, 300), since: before?.since || Date.now(), at: Date.now(),
  };
  await writeCache(`fault:${id}`, fault, { ttl: DAY });
  return fault.times;
}

/** `{ times, message, since, at }`, or null. */
export const readFault = (id) => readCache(`fault:${id}`);

export async function clearFault(id) {
  if (await readFault(id)) await clearCache(`fault:${id}`);
}
