// A real Postgres in memory for each test file, with the real migrations.

import { setDatabase } from '../../api/_lib/db/client.js';
import { migrate } from '../../api/_lib/db/migrate.js';
import { setSharedCache } from '../../api/_lib/sharedCache.js';
import { readMigrationFiles } from '../../scripts/migrate-database.js';
import { createPgliteDatabase } from '../../scripts/lib/localDatabase.js';

export function createMemoryCache() {
  const values = new Map();
  return {
    values,
    // Through JSON, as in production: what comes back is always a copy.
    get: async (key) => (values.has(key) ? JSON.parse(values.get(key)) : null),
    set: async (key, value) => { values.set(key, JSON.stringify(value)); },
    delete: async (key) => { values.delete(key); },
  };
}

/** Open a fresh database, and make it the one the code under test uses. */
export async function createTestDatabase() {
  const db = await createPgliteDatabase();
  await migrate(db, readMigrationFiles());
  setDatabase(db);
  const cache = createMemoryCache();
  setSharedCache(cache);
  return Object.assign(db, { cache });
}
