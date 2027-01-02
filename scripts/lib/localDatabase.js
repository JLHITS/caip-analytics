// Databases that run on this computer: for tests, the dev server and rehearsals.
// Nothing under `api/` imports this file, so neither driver reaches production.

import { PARSERS, driverTypes } from '../../api/_lib/db/types.js';
import { runTransaction } from '../../api/_lib/db/client.js';

/** Postgres compiled to WebAssembly. In memory unless a folder is given. */
export async function createPgliteDatabase(dataDirectory) {
  const { PGlite } = await import('@electric-sql/pglite');
  const pglite = await PGlite.create(dataDirectory, { parsers: PARSERS });

  const wrap = (runner) => ({
    kind: 'pglite',
    query: async (text, params = [], { arrayMode = false } = {}) => {
      const result = await runner.query(text, params, arrayMode ? { rowMode: 'array' } : undefined);
      return { rows: result.rows, rowCount: result.affectedRows || result.rows.length };
    },
    exec: async (sql) => { await runner.exec(sql); },
  });

  return {
    ...wrap(pglite),
    transaction: (work) => pglite.transaction((tx) => work(wrap(tx))),
    close: () => pglite.close(),
    pglite,
  };
}

/** An ordinary Postgres server, such as one installed on this computer. */
export async function createServerDatabase(connectionString) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString, types: driverTypes, max: 4 });
  return {
    kind: 'postgres',
    query: async (text, params = [], { arrayMode = false } = {}) => {
      const result = await pool.query(arrayMode
        ? { text, values: params, rowMode: 'array' }
        : { text, values: params });
      return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
    },
    exec: async (sql) => { await pool.query(sql); },
    transaction: async (work) => {
      const client = await pool.connect();
      try {
        return await runTransaction(client, work);
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

const isLocalHost = (connectionString) => {
  const { hostname } = new URL(connectionString);
  return !hostname || ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
};

/**
 * Open whatever DATABASE_URL points at:
 *   pglite:            a throwaway database in memory
 *   pglite:./.pglite   a database kept in a folder
 *   postgres://localhost/…   a local server
 *   postgres://….neon.tech/… Neon
 */
export async function openDatabase(connectionString) {
  if (connectionString.startsWith('pglite:')) {
    return createPgliteDatabase(connectionString.slice('pglite:'.length) || undefined);
  }
  if (isLocalHost(connectionString)) return createServerDatabase(connectionString);
  const { createNeonDatabase } = await import('../../api/_lib/db/client.js');
  return { ...createNeonDatabase(connectionString), close: async () => {} };
}
