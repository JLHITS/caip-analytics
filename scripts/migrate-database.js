// Brings the database at DATABASE_URL up to date with db/migrations.
//
//   npm run db:migrate             apply anything new
//   npm run db:migrate -- --check  list what would be applied, and change nothing
//
// Production runs this during each deployment, before the site is built
// (see scripts/vercel-build.js).

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { databaseUrl } from '../api/_lib/db/client.js';
import { appliedMigrations, migrate, prepareMigrations } from '../api/_lib/db/migrate.js';
import { openDatabase } from './lib/localDatabase.js';

const MIGRATIONS_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');

export function readMigrationFiles(directory = MIGRATIONS_DIRECTORY) {
  return readdirSync(directory)
    .filter((fileName) => fileName.endsWith('.sql'))
    .map((fileName) => ({ fileName, sql: readFileSync(join(directory, fileName), 'utf8') }));
}

async function main() {
  const url = databaseUrl();
  if (!url) throw new Error('Set DATABASE_URL first.');
  const db = await openDatabase(url);
  try {
    if (process.argv.includes('--check')) {
      const applied = new Set((await appliedMigrations(db)).map((row) => row.version));
      const waiting = prepareMigrations(readMigrationFiles()).filter((item) => !applied.has(item.version));
      console.log(waiting.length === 0
        ? 'The database is up to date.'
        : `Waiting to be applied: ${waiting.map((item) => item.fileName).join(', ')}`);
      return;
    }
    const done = await migrate(db, readMigrationFiles(), { log: console.log });
    console.log(done.length === 0 ? 'The database was already up to date.' : `Applied ${done.length} migration(s).`);
  } finally {
    await db.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((error) => {
    console.error(`Database migration failed: ${error.message}`);
    process.exit(1);
  });
}
