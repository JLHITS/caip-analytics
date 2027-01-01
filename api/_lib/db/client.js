// The one place CAIP connects to its Neon Postgres database.
//
// Everything else asks for `getDb()` and uses three methods:
//
//   await db.query('SELECT … WHERE ods_code = $1', [odsCode])   one statement
//   await db.transaction(async (tx) => { await tx.query(…) })   all or nothing
//   await db.exec(sql)                                          migrations only
//
// Single statements travel over HTTPS, so there is no connection to keep open
// and the database can go to sleep between visits. Transactions open a short
// WebSocket connection and close it again.
//
// Values come back the same way from every driver (see `types.js`): whole
// numbers and decimals as numbers, `date` as 'YYYY-MM-DD', timestamps as Date.

import process from 'node:process';
import { Client, neon } from '@neondatabase/serverless';
import { driverTypes } from './types.js';

export class DatabaseNotConfiguredError extends Error {
  constructor() {
    super('DATABASE_URL is not set, so the CAIP database cannot be reached.');
    this.name = 'DatabaseNotConfiguredError';
    this.code = 'DATABASE_NOT_CONFIGURED';
  }
}

export function databaseUrl(env = process.env) {
  return env.DATABASE_URL || env.POSTGRES_URL || '';
}

const wait = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

// Only failures to reach the database are retried, and only for reads: a write
// that lost its reply may still have happened.
const READ_ONLY = /^\s*(select|with\b(?![\s\S]*\b(insert|update|delete|merge)\b)|show|table|values)\b/i;
const UNREACHABLE = /fetch failed|error connecting to database|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|control plane/i;

const isUnreachable = (error) => (
  !error?.code && UNREACHABLE.test(`${error?.message || ''} ${error?.cause?.code || ''} ${error?.sourceError?.message || ''}`)
);

export function createNeonDatabase(connectionString, { retryDelays = [150, 600] } = {}) {
  if (!connectionString) throw new DatabaseNotConfiguredError();
  const http = neon(connectionString, { fullResults: true });

  const query = async (text, params = [], { arrayMode = false } = {}) => {
    const retries = READ_ONLY.test(text) ? retryDelays : [];
    for (let attempt = 0; ; attempt += 1) {
      try {
        // The driver ignores `types` unless it comes with the statement.
        const result = await http.query(text, params, { arrayMode, types: driverTypes });
        return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
      } catch (error) {
        if (attempt >= retries.length || !isUnreachable(error)) throw error;
        await wait(retries[attempt]);
      }
    }
  };

  const withClient = async (work) => {
    const client = new Client({ connectionString, types: driverTypes });
    await client.connect();
    try {
      return await work(client);
    } finally {
      await client.end().catch(() => {});
    }
  };

  return {
    kind: 'neon',
    query,
    exec: (sql) => withClient(async (client) => { await client.query(sql); }),
    transaction: (work) => withClient((client) => runTransaction(client, work)),
  };
}

/** Shared by every driver that speaks the node-postgres interface. */
export async function runTransaction(client, work) {
  const tx = {
    query: async (text, params = [], { arrayMode = false } = {}) => {
      const result = await client.query(arrayMode
        ? { text, values: params, rowMode: 'array' }
        : { text, values: params });
      return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
    },
    exec: async (sql) => { await client.query(sql); },
  };
  await client.query('BEGIN');
  try {
    const value = await work(tx);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

let current = null;

/** The database for this process, created on first use. */
export function getDb() {
  current ||= createNeonDatabase(databaseUrl());
  return current;
}

/** Point the process at another database: tests, the dev server and scripts. */
export function setDatabase(database) {
  current = database;
  return database;
}

export const isDatabaseConfigured = () => Boolean(current || databaseUrl());
