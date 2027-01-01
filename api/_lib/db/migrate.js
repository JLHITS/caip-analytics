// Applies the numbered SQL files in db/migrations, in order, once each.
//
// Each file runs in its own transaction together with the row that records it,
// so a file is either fully applied or not applied at all. A file that has
// already run must never be edited: write a new one instead. The checksum
// catches that mistake.

import { createHash } from 'node:crypto';

const MIGRATION_LOCK = 7_204_411;

const BOOKKEEPING = `
  CREATE TABLE IF NOT EXISTS public.schema_migrations (
    version integer PRIMARY KEY,
    name text NOT NULL,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  );
`;

export function parseMigrationName(fileName) {
  const match = /^(\d{4})_([a-z0-9_]+)\.sql$/.exec(fileName);
  if (!match) throw new Error(`Migration file name must look like 0001_name.sql: ${fileName}`);
  return { version: Number(match[1]), name: match[2] };
}

export function prepareMigrations(files) {
  const migrations = files
    .map(({ fileName, sql }) => ({
      ...parseMigrationName(fileName),
      fileName,
      sql,
      checksum: createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex'),
    }))
    .sort((a, b) => a.version - b.version);
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new Error(`Migrations must be numbered 1, 2, 3… without gaps: found ${migration.fileName}`);
    }
  });
  return migrations;
}

export async function appliedMigrations(db) {
  const { rows: [{ present }] } = await db.query(
    "SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present",
  );
  if (!present) return [];
  const { rows } = await db.query(
    'SELECT version, name, checksum, applied_at FROM public.schema_migrations ORDER BY version',
  );
  return rows;
}

/** Bring the database up to date. Returns the migrations applied this time. */
export async function migrate(db, files, { log = () => {} } = {}) {
  const migrations = prepareMigrations(files);
  await db.exec(BOOKKEEPING);

  const applied = new Map((await appliedMigrations(db)).map((row) => [row.version, row]));
  for (const row of applied.values()) {
    const file = migrations.find((migration) => migration.version === row.version);
    if (!file) throw new Error(`The database has migration ${row.version} (${row.name}), which this code does not.`);
    if (file.checksum !== row.checksum) {
      throw new Error(`${file.fileName} has changed since it was applied. Add a new migration instead.`);
    }
  }

  const done = [];
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    const ran = await db.transaction(async (tx) => {
      // Two deployments can start together. The second waits here, then finds
      // the work already done.
      await tx.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
      const { rows } = await tx.query(
        'SELECT 1 FROM public.schema_migrations WHERE version = $1',
        [migration.version],
      );
      if (rows.length > 0) return false;
      await tx.exec(migration.sql);
      await tx.query(
        'INSERT INTO public.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
        [migration.version, migration.name, migration.checksum],
      );
      return true;
    });
    if (ran) {
      log(`Applied ${migration.fileName}`);
      done.push(migration.fileName);
    }
  }
  return done;
}
