// What every page needs as it opens: the news, the usage counters and whether
// people must sign in. Read by everyone, so it is answered from the shared cache.

import { invalidateByTag } from '@vercel/functions';
import { getDb } from './db/client.js';
import { activeNews } from './news.js';
import { readSettings } from './settings.js';
import { keep, readCache, remember } from './sharedCache.js';
import { usageTotals } from './usage.js';

export const SITE_TAG = 'site';
const KEY = 'site';
const HOUR = 60 * 60;

async function load() {
  const db = getDb();
  const [settings, news, totals] = await Promise.all([readSettings(db), activeNews(db), usageTotals(db)]);
  return { signInRequired: settings.signInRequired, news, totals };
}

export const siteContent = () => remember(KEY, HOUR, load);

/** Call after changing news or a setting, so visitors see it at once. */
export async function refreshSite() {
  await keep(KEY, await load());
  await invalidateByTag(SITE_TAG).catch((error) => {
    // Outside Vercel there is no CDN to clear. Elsewhere it catches up within a minute.
    console.warn(`The CDN was not cleared: ${error.message}`);
  });
}

/** Call with the new totals after counting something. Saves asking for them again. */
export async function refreshSiteTotals(totals) {
  const held = await readCache(KEY);
  if (held) await keep(KEY, { ...held.value, totals });
}
