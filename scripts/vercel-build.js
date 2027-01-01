// What Vercel runs for every deployment (see buildCommand in vercel.json).
//
// A production deployment first brings the database up to date, so new code
// never meets an old schema. The site that is already live keeps running while
// this happens, so a migration must not remove anything that version still uses.
//
// Preview deployments share the production database, so they leave it alone.

import { spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import process from 'node:process';
import { databaseUrl } from '../api/_lib/db/client.js';

const run = (command, args, { optional = false } = {}) => {
  const { status } = spawnSync(command, args, {
    stdio: 'inherit',
    // Node compresses files on four threads unless told otherwise.
    env: { ...process.env, UV_THREADPOOL_SIZE: String(Math.max(4, availableParallelism())) },
  });
  if (status !== 0 && !optional) process.exit(status || 1);
};

if (process.env.VERCEL_ENV === 'production') {
  if (!databaseUrl()) {
    console.error('DATABASE_URL is missing. Connect the Neon database to this project in Vercel → Storage.');
    process.exit(1);
  }
  run(process.execPath, ['scripts/migrate-database.js']);

  // Filling the database for the first time. Both are safe to repeat, and both go
  // once the move is finished.
  run(process.execPath, ['scripts/national-data.js', 'setup', '--through=2026-10']);
  run(process.execPath, ['scripts/copy-from-firestore.js', '--count'], { optional: true });
}
run('npm', ['run', 'build']);
