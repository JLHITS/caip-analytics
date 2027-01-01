// Values every copy of the site's server code can share, held in Vercel's
// Runtime Cache. They outlive deployments.
//
// The database goes to sleep when nobody needs it, and its waking hours are
// limited by the Neon plan. Whatever the public site asks for over and over is
// answered from here, which also keeps those pages working if the database is
// ever unreachable.
//
// The cache can drop anything at any time, so nothing may depend on it holding.

import { getCache } from '@vercel/functions';

const DAY = 24 * 60 * 60;

let override = null;

/** Tests supply their own cache. */
export function useSharedCache(cache) {
  override = cache;
}

const cache = () => override || getCache({ namespace: 'caip' });

/** A cached value, or null. A cache that is down counts as empty. */
export async function readCache(key) {
  try {
    return (await cache().get(key)) ?? null;
  } catch (error) {
    console.warn(`Cache read failed for ${key}: ${error.message}`);
    return null;
  }
}

export async function writeCache(key, value, { ttl = 30 * DAY } = {}) {
  try {
    await cache().set(key, value, { ttl });
  } catch (error) {
    console.warn(`Cache write failed for ${key}: ${error.message}`);
  }
}

export async function clearCache(key) {
  try {
    await cache().delete(key);
  } catch (error) {
    console.warn(`Cache delete failed for ${key}: ${error.message}`);
  }
}

/**
 * The value for `key`, loaded at most once every `freshFor` seconds. If loading
 * fails, the last good value is used for as long as the cache still has it.
 */
export async function remember(key, freshFor, load) {
  const held = await readCache(key);
  if (held && Date.now() - held.at < freshFor * 1000) return held.value;
  try {
    const value = await load();
    await keep(key, value);
    return value;
  } catch (error) {
    if (!held) throw error;
    console.warn(`Using the last good copy of ${key}: ${error.message}`);
    return held.value;
  }
}

/** Replace what `remember` returns, for when the value has just been changed. */
export const keep = (key, value) => writeCache(key, { at: Date.now(), value });
