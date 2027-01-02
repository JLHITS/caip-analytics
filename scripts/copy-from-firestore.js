// Copies what CAIP kept in Firestore into the Neon database.
//
//   node scripts/copy-from-firestore.js --count   how many documents there are, and stop
//   node scripts/copy-from-firestore.js           copy every collection
//   node scripts/copy-from-firestore.js --new     only collections not copied before
//   node scripts/copy-from-firestore.js --only=news,testimonials
//
// It needs FIREBASE_SERVICE_ACCOUNT and DATABASE_URL. Firestore is only ever
// read. Running it again is safe: see the rules at the top of firestore-copy/index.js.

import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { databaseUrl } from '../api/_lib/db/client.js';
import { COLLECTIONS } from './firestore-copy/index.js';
import { openDatabase } from './lib/localDatabase.js';

const PAGE = 400;

/** Firestore's own types become ordinary JavaScript ones: timestamps become Dates. */
export function toPlain(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date || value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return value.map(toPlain);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toPlain(item)]));
}

const nameOf = (job) => job.collection || `every ${job.group}`;
const sourceOf = (firestore, job) => (job.group ? firestore.collectionGroup(job.group) : firestore.collection(job.collection));
const countOf = async (query) => (await query.count().get()).data().count;

async function readPosition(db, name) {
  const { rows: [row] } = await db.query('SELECT position FROM app.firestore_copies WHERE collection = $1', [name]);
  return row?.position ?? null;
}

const isCopied = async (db, name) => (
  await db.query('SELECT 1 FROM app.firestore_copies WHERE collection = $1 AND finished_at IS NOT NULL', [name])
).rows.length > 0;

async function savePosition(db, name, { copied, position, finished }) {
  await db.query(
    `INSERT INTO app.firestore_copies AS held (collection, documents, position, finished_at)
     VALUES ($1, $2, $3::jsonb, CASE WHEN $4 THEN now() END)
     ON CONFLICT (collection) DO UPDATE SET
       documents = held.documents + excluded.documents,
       position = coalesce(excluded.position, held.position),
       finished_at = excluded.finished_at`,
    [name, copied, position && JSON.stringify(position), finished],
  );
}

/** Copy one collection. Returns how many documents were read and how many were left out. */
export async function copyCollection({ db, firestore, Timestamp, job, log = () => {} }) {
  const name = nameOf(job);
  const source = sourceOf(firestore, job);
  // A collection that only grows is read oldest first, so that the next run can
  // start where this one stopped. Anything else is read from the beginning.
  const ordered = job.grows ? source.orderBy(job.grows).orderBy('__name__') : source.orderBy('__name__');
  const held = job.grows ? await readPosition(db, name) : null;
  let start = held ? [new Timestamp(held.seconds, held.nanoseconds), held.id] : null;
  let read = 0;
  let leftOut = 0;

  for (;;) {
    const page = await (start ? ordered.startAfter(...start) : ordered).limit(PAGE).get();
    const last = page.docs.at(-1);
    if (last) {
      const documents = page.docs.map((document) => ({
        id: document.id, path: document.ref.path, data: toPlain(document.data()),
      }));
      leftOut += (await job.save(db, documents)) || 0;
      read += documents.length;
      start = job.grows ? [last.get(job.grows), last.id] : [last];
    }
    const finished = page.docs.length < PAGE;
    await savePosition(db, name, {
      copied: page.docs.length,
      position: job.grows && last
        ? { seconds: last.get(job.grows).seconds, nanoseconds: last.get(job.grows).nanoseconds, id: last.id }
        : null,
      finished,
    });
    if (finished) return { name, read, leftOut };
    log(`${name}: ${read} so far`);
  }
}

/**
 * Copy one collection and check that nothing was missed: there should be as many
 * rows as documents. `missing` is how many there are not. If any, the next run
 * copies the collection from the beginning, even with --new.
 */
export async function copyAndCheck({ db, firestore, job, ...rest }) {
  const source = sourceOf(firestore, job);
  const before = await countOf(source);
  const copied = await copyCollection({ db, firestore, job, ...rest });
  if (!job.held) return { ...copied, missing: 0 };

  // One added or deleted during the copy may not be held, so the lower count matters.
  const documents = Math.min(before, await countOf(source));
  const { rows: [{ count: held }] } = await db.query(`SELECT count(*) AS count FROM ${job.held}`);
  const missing = Math.max(0, documents - copied.leftOut - held);
  if (missing) await db.query('UPDATE app.firestore_copies SET position = NULL, finished_at = NULL WHERE collection = $1', [copied.name]);
  return { ...copied, documents, held, missing };
}

async function main() {
  const only = process.argv.find((argument) => argument.startsWith('--only='))?.slice('--only='.length).split(',');
  const jobs = COLLECTIONS.filter((job) => !only || only.includes(nameOf(job)));
  const { getAdminDb } = await import('../api/_lib/firebaseAdmin.js');
  const { Timestamp } = await import('firebase-admin/firestore');
  const firestore = getAdminDb();

  if (process.argv.includes('--count')) {
    let total = 0;
    for (const collection of await firestore.listCollections()) {
      const count = await countOf(collection);
      total += count;
      console.log(`${collection.id.padEnd(36)}${count}`);
    }
    console.log(`${'every collection'.padEnd(36)}${total}`);
    return;
  }

  if (!databaseUrl()) throw new Error('Set DATABASE_URL first.');
  const db = await openDatabase(databaseUrl());
  const onlyNew = process.argv.includes('--new');
  let short = 0;
  try {
    for (const job of jobs) {
      if (onlyNew && await isCopied(db, nameOf(job))) {
        console.log(`${nameOf(job)}: copied before`);
        continue;
      }
      const { name, read, leftOut, documents, held, missing } = await copyAndCheck({
        db, firestore, Timestamp, job, log: console.log,
      });
      short += missing;
      console.log(
        `${name}: read ${read}${leftOut ? `, left out ${leftOut}` : ''}`
        + `${job.held ? `, now ${held} rows for ${documents} documents` : ''}${missing ? `, ${missing} MISSING` : ''}`,
      );
    }
  } finally {
    await db.close();
  }
  if (short > 0) throw new Error(`${short} documents did not reach the database.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((error) => {
    console.error(`The copy from Firestore stopped: ${error.message}`);
    process.exit(1);
  });
}
