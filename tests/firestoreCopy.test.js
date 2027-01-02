import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyAndCheck, copyCollection, toPlain } from '../scripts/copy-from-firestore.js';
import { COLLECTIONS } from '../scripts/firestore-copy/index.js';
import { createTestDatabase } from './helpers/testDatabase.js';

class Timestamp {
  constructor(seconds, nanoseconds = 0) { this.seconds = seconds; this.nanoseconds = nanoseconds; }

  toDate() { return new Date(this.seconds * 1000 + this.nanoseconds / 1e6); }
}

/** Just enough of Firestore: ordered pages of one collection. */
function firestoreWith(documents) {
  const reads = [];
  const snapshot = ({ id, ...data }) => ({ id, ref: { path: `things/${id}` }, data: () => data, get: (field) => data[field] });
  const query = (rows, after = null, limit = Infinity) => ({
    orderBy: () => query(rows, after, limit),
    startAfter: (...cursor) => query(rows, cursor, limit),
    limit: (next) => query(rows, after, next),
    count: () => ({ get: async () => ({ data: () => ({ count: rows.length }) }) }),
    get: async () => {
      const position = after === null ? -1 : rows.findIndex((row) => (
        after.length === 1 ? row.id === after[0].id : row.id === after[1]
      ));
      const page = rows.slice(position + 1, position + 1 + limit);
      reads.push(page.length);
      return { docs: page.map(snapshot) };
    },
  });
  return { reads, collection: () => query(documents), collectionGroup: () => query(documents) };
}

const db = await createTestDatabase();
const things = (count, from = 0) => Array.from({ length: count }, (_, index) => ({
  id: `t${String(index + from).padStart(5, '0')}`, createdAt: new Timestamp(1000 + index + from, 500),
}));

test('Firestore values become ordinary ones, however deep', () => {
  const plain = toPlain({ at: new Timestamp(86400), list: [{ at: new Timestamp(0) }], n: 1, nothing: null, words: 'x' });
  assert.deepEqual(plain, { at: new Date('1970-01-02T00:00:00Z'), list: [{ at: new Date(0) }], n: 1, nothing: null, words: 'x' });
});

test('every page of a collection is saved, and it is read in full each time', async () => {
  const saved = [];
  const job = { collection: 'things', save: async (_, documents) => { saved.push(...documents.map((document) => document.id)); return 1; } };
  const firestore = firestoreWith(things(950));
  assert.deepEqual(await copyCollection({ db, firestore, Timestamp, job }), { name: 'things', read: 950, leftOut: 3 });
  assert.equal(new Set(saved).size, 950);
  assert.deepEqual(firestore.reads, [400, 400, 150]);
  await copyCollection({ db, firestore, Timestamp, job });
  assert.equal(saved.length, 1900);
});

test('a collection that only grows carries on from the last document copied', async () => {
  const saved = [];
  const job = { group: 'things', grows: 'createdAt', save: async (_, documents) => { saved.push(...documents.map((document) => document.id)); } };
  await copyCollection({ db, firestore: firestoreWith(things(410)), Timestamp, job });
  const later = firestoreWith(things(425));
  const result = await copyCollection({ db, firestore: later, Timestamp, job });
  assert.deepEqual(result, { name: 'every things', read: 15, leftOut: 0 });
  assert.equal(new Set(saved).size, 425);
  const { rows: [progress] } = await db.query("SELECT documents, finished_at FROM app.firestore_copies WHERE collection = 'every things'");
  assert.equal(progress.documents, 425);
  assert.ok(progress.finished_at);
});

test('an interrupted copy resumes where it stopped', async () => {
  let fail = true;
  const saved = [];
  const job = {
    collection: 'interrupted',
    grows: 'createdAt',
    save: async (_, documents) => {
      if (fail && saved.length > 0) throw new Error('connection lost');
      saved.push(...documents.map((document) => document.id));
    },
  };
  const firestore = firestoreWith(things(500));
  await assert.rejects(copyCollection({ db, firestore, Timestamp, job }), /connection lost/);
  fail = false;
  assert.equal((await copyCollection({ db, firestore, Timestamp, job })).read, 100);
  assert.equal(new Set(saved).size, 500);
});

test('a copy that missed something says so, and starts again next time', async () => {
  await db.exec('CREATE TABLE app.held_things (id text PRIMARY KEY)');
  const keep = async (documents) => {
    for (const { id } of documents) await db.query('INSERT INTO app.held_things VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  };
  const job = { collection: 'checked', grows: 'createdAt', held: 'app.held_things' };
  const check = async (documents, save) => {
    const { read, leftOut, missing } = await copyAndCheck({ db, firestore: firestoreWith(documents), Timestamp, job: { ...job, save } });
    return [read, leftOut, missing];
  };
  const documents = things(5);

  // Two that could not be used were left out. One more never arrived.
  assert.deepEqual(await check(documents, async (_, found) => { await keep(found.slice(0, 2)); return 2; }), [5, 2, 1]);
  const { rows: [{ finished_at: finishedAt }] } = await db.query("SELECT finished_at FROM app.firestore_copies WHERE collection = 'checked'");
  assert.equal(finishedAt, null);
  assert.deepEqual(await check(documents, async (_, found) => keep(found)), [5, 0, 0]);

  // Something added or deleted while it runs is not a fault.
  for (const change of [() => documents.push(...things(1, 5)), () => documents.pop()]) {
    await db.exec('TRUNCATE app.held_things; DELETE FROM app.firestore_copies');
    const copied = await check(documents, async (_, found) => { await keep(found); change(); });
    assert.equal(copied.at(-1), 0);
  }
});

test('a retired collection is kept as it was, once', async () => {
  const [job] = COLLECTIONS.filter((item) => item.collection === 'beta-access-codes');
  const codes = [{ id: 'ABC', used: true, usedAt: new Timestamp(86400), usedBy: 'A12345' }, { id: 'DEF', used: false }];
  for (let round = 0; round < 2; round += 1) {
    await copyCollection({ db, firestore: firestoreWith(codes), Timestamp, job });
  }
  const { rows } = await db.query(`SELECT id, data FROM ${job.held} ORDER BY id`);
  assert.deepEqual(rows, [
    { id: 'ABC', data: { used: true, usedAt: '1970-01-02T00:00:00.000Z', usedBy: 'A12345' } },
    { id: 'DEF', data: { used: false } },
  ]);
});
