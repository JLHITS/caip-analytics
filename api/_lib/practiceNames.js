// Practice names for emails. People who signed up from a locked practice page,
// and some early subscribers, were saved with only a practice code.

import { getDb } from './db/client.js';

/** Names by practice code, from the newest published appointments data. */
export async function loadPracticeNameMap() {
  const { rows } = await getDb().query(`
    SELECT details.ods_code, details.name
    FROM national.releases releases
    JOIN national.appointments figures ON figures.month = releases.latest_month
    JOIN national.practice_details details ON details.id = figures.details_id
    WHERE releases.is_current
  `);
  return new Map(rows.map((row) => [row.ods_code, row.name]));
}

/** The best name for a subscriber: the one saved, unless it is only the code. */
export function resolvePracticeName(subscriber, names) {
  const odsCode = String(subscriber?.odsCode || '').trim().toUpperCase();
  const saved = String(subscriber?.practiceName || '').trim();
  if (saved && saved.toUpperCase() !== odsCode) return saved;
  return names?.get(odsCode) || saved || subscriber?.odsCode || null;
}
