// Choices administrators make about how CAIP runs. A setting nobody has changed
// has no row, and uses the default given here. `label` is what the activity log
// calls it.

import process from 'node:process';
import { recordAction } from './auditLog.js';

const yesOrNo = (value) => typeof value === 'boolean';

export const SETTINGS = Object.freeze({
  fetchAutomatically: { label: 'Fetch new months automatically', initial: true, accepts: yesOrNo },
  publishAutomatically: { label: 'Publish new months automatically', initial: true, accepts: yesOrNo },
  neonPlan: { label: 'Neon plan', initial: 'free', accepts: (value) => ['free', 'launch'].includes(value) },
  surgeryScreenPractices: {
    label: 'SurgeryScreen practices',
    // Where the list was kept before administrators could change it themselves.
    get initial() { return process.env.SURGERYSCREEN_PRACTICES || ''; },
    accepts: (value) => typeof value === 'string' && value.length <= 20_000,
  },
});

/** Every setting, by name. */
export async function readSettings(db) {
  const { rows } = await db.query('SELECT key, value FROM app.settings');
  const changed = new Map(rows.map((row) => [row.key, row.value]));
  return Object.fromEntries(Object.entries(SETTINGS).map(([name, { initial }]) => [
    name, changed.has(name) ? changed.get(name) : initial,
  ]));
}

export async function saveSetting(db, admin, name, value) {
  if (!Object.hasOwn(SETTINGS, name) || !SETTINGS[name].accepts(value)) {
    throw new TypeError(`${name} cannot be set to ${JSON.stringify(value)}.`);
  }
  await db.query(
    `INSERT INTO app.settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [name, JSON.stringify(value), admin.id],
  );
  const now = typeof value === 'boolean' ? (value ? 'on' : 'off') : value || 'nothing';
  await recordAction(db, admin, 'Changed a setting', SETTINGS[name].label, { now });
}
