// Server-side ODS code -> practice name resolver.
//
// Older subscriptions (and locked-practice signups where no display name was
// available) store either no practiceName or a practiceName equal to the ODS
// code. That makes monthly emails show a bare ODS code instead of a readable
// practice name. We resolve a proper name from the published appointments data
// (which carries gpName per ODS) at send time so every email is personalised,
// regardless of what is stored on the subscription document.

import { getAppUrl } from './sendEmail.js';

const MONTH_INDEX = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
};

function monthRank(month) {
  const [name, year] = String(month || '').trim().split(/\s+/);
  const m = MONTH_INDEX[String(name || '').toLowerCase()];
  const y = Number(year);
  if (m === undefined || !Number.isFinite(y)) return -1;
  return y * 12 + m;
}

let cachedMap = null;

/**
 * Build (and cache for this function instance) a Map of ODS code -> practice
 * name from the latest published appointments dataset. Fetches the static JSON
 * served by the app; on any failure returns an empty map so callers fall back
 * to whatever they have.
 */
export async function loadPracticeNameMap() {
  if (cachedMap) return cachedMap;

  const map = new Map();
  const appUrl = getAppUrl();

  try {
    const idxRes = await fetch(`${appUrl}/data/appointments-index.json`);
    if (!idxRes.ok) return map;
    const idx = await idxRes.json();

    const files = idx.files || {};
    const months = Object.keys(files);
    if (months.length === 0) return map;

    const latestMonth = months.reduce(
      (latest, m) => (monthRank(m) > monthRank(latest) ? m : latest),
      months[0]
    );

    const dataRes = await fetch(`${appUrl}/data/${files[latestMonth]}`);
    if (!dataRes.ok) return map;
    const data = await dataRes.json();

    const practices = Array.isArray(data.practices) ? data.practices : [];
    for (const p of practices) {
      const ods = String(p.odsCode || p.practiceCode || '').trim().toUpperCase();
      const name = String(p.gpName || p.practiceName || p.name || '').trim();
      if (ods && name) map.set(ods, name);
    }

    cachedMap = map;
  } catch {
    // Network/parse failure — return whatever we managed to collect.
  }

  return map;
}

/**
 * Pick the best display name for a subscriber: a stored name that is not just
 * the ODS code wins; otherwise the resolved directory name; otherwise the ODS
 * code itself as a last resort.
 */
export function resolvePracticeName(sub, nameMap) {
  const ods = String(sub?.odsCode || '').trim().toUpperCase();
  const stored = String(sub?.practiceName || '').trim();

  if (stored && stored.toUpperCase() !== ods) return stored;
  if (ods && nameMap?.get(ods)) return nameMap.get(ods);
  return stored || sub?.odsCode || null;
}
