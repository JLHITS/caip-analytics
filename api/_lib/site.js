// What every page needs as it opens: the news, the usage counters and the newest
// month of data. Read by everyone, so it is answered from the shared cache.

import { invalidateByTag } from '@vercel/functions';
import { isoMonthToLabel } from '../../src/data/appointmentTrendSchema.js';
import { getDb } from './db/client.js';
import { currentRelease } from './national/published.js';
import { activeNews } from './news.js';
import { keep, readCache, remember, writeCache } from './sharedCache.js';
import { usageTotals } from './usage.js';

export const SITE_TAG = 'site';
const KEY = 'site';
const HOUR = 60 * 60;

async function load() {
  const db = getDb();
  const [news, totals, release] = await Promise.all([activeNews(db), usageTotals(db), currentRelease()]);
  return { news, totals, latestMonth: release ? isoMonthToLabel(release.latestMonth) : null };
}

export const siteContent = () => remember(KEY, HOUR, load);

/** Call after changing news or publishing a month, so visitors see it at once. */
export async function refreshSite() {
  await keep(KEY, await load());
  await invalidateByTag(SITE_TAG).catch((error) => {
    // Outside Vercel there is no CDN to clear. Elsewhere it catches up within a minute.
    console.warn(`The CDN was not cleared: ${error.message}`);
  });
}

/**
 * Call with the new totals after counting something. Saves asking for them again.
 * The rest is no newer than it was, so it is still read again on time.
 */
export async function refreshSiteTotals(totals) {
  const held = await readCache(KEY);
  if (held) await writeCache(KEY, { ...held, value: { ...held.value, totals } });
}
