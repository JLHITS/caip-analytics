import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { insertRows } from '../api/_lib/db/bulkInsert.js';
import { DatabaseNotConfiguredError, createNeonDatabase, databaseUrl } from '../api/_lib/db/client.js';
import { appliedMigrations, migrate, prepareMigrations } from '../api/_lib/db/migrate.js';
import { readMigrationFiles } from '../scripts/migrate-database.js';
import { neonOver } from './helpers/neonStandIn.js';
import { createEmptyDatabase, createTestDatabase } from './helpers/testDatabase.js';

const shared = createTestDatabase();

test('the migrations build the whole schema, once', async () => {
  const db = await createEmptyDatabase();
  const files = readMigrationFiles();
  assert.deepEqual(await appliedMigrations(db), []);
  assert.equal((await migrate(db, files)).length, files.length);
  assert.deepEqual(await migrate(db, files), []);

  const { rows } = await db.query(`
    SELECT table_schema || '.' || table_name AS name FROM information_schema.tables
    WHERE table_schema IN ('app', 'national') ORDER BY 1
  `);
  const names = rows.map((row) => row.name);
  for (const expected of ['app.users', 'app.sessions', 'national.appointments', 'national.releases']) {
    assert.ok(names.includes(expected), `${expected} is missing`);
  }
});

test('every table that can appear in Database health has a description', async () => {
  const db = await shared;
  const { rows } = await db.query(`
    SELECT n.nspname || '.' || c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND n.nspname IN ('app', 'national')
      AND coalesce(trim(obj_description(c.oid, 'pg_class')), '') = ''
    ORDER BY 1
  `);
  assert.deepEqual(rows, [], 'Add a COMMENT ON TABLE for each table shown here');
});

test('a migration that has already run cannot be edited, skipped or misnumbered', async () => {
  const db = await createEmptyDatabase();
  const first = { fileName: '0001_first.sql', sql: 'CREATE TABLE one (id integer);' };
  await migrate(db, [first]);
  await assert.rejects(migrate(db, [{ ...first, sql: 'CREATE TABLE two (id integer);' }]), /has changed since it was applied/);
  await assert.rejects(migrate(db, []), /which this code does not/);
  assert.throws(() => prepareMigrations([first, { fileName: '0003_third.sql', sql: '' }]), /without gaps/);
  assert.throws(() => prepareMigrations([{ fileName: 'first.sql', sql: '' }]), /must look like/);
});

test('a migration that fails leaves nothing behind', async () => {
  const db = await createEmptyDatabase();
  const broken = { fileName: '0001_broken.sql', sql: 'CREATE TABLE half (id integer); SELECT nothing FROM nowhere;' };
  await assert.rejects(migrate(db, [broken]));
  const { rows: [{ found }] } = await db.query("SELECT to_regclass('half') IS NOT NULL AS found");
  assert.equal(found, false);
  assert.deepEqual(await appliedMigrations(db), []);
});

test('values are the same whichever driver carries them', async () => {
  const local = await createEmptyDatabase();
  for (const db of [local, neonOver(local.pglite)]) {
    const { rows: [row] } = await db.query(`
      SELECT 9007199254740991::bigint AS count, 12.5::numeric AS amount, 0.1::double precision AS share,
             DATE '2026-07-01' AS month, ARRAY[DATE '2026-07-01', NULL] AS months, now() AS moment, true AS yes,
             $1::text[] AS names, $2::json AS document, $3::bytea AS content, $4::timestamptz AS sent, NULL::text AS nothing
    `, [['a', 'O\'Brien, "b"'], '{"b":1,"a":2}', Buffer.from([0, 255, 92]), new Date('2026-07-01T09:30:00Z')]);
    assert.equal(row.count, 9007199254740991);
    assert.equal(row.amount, 12.5);
    assert.equal(row.share, 0.1);
    assert.equal(row.month, '2026-07-01');
    assert.deepEqual(row.months, ['2026-07-01', null]);
    assert.ok(row.moment instanceof Date);
    assert.equal(row.yes, true);
    assert.deepEqual(row.names, ['a', 'O\'Brien, "b"']);
    assert.equal(JSON.stringify(row.document), '{"b":1,"a":2}');
    assert.deepEqual([...row.content], [0, 255, 92]);
    assert.equal(row.sent.toISOString(), '2026-07-01T09:30:00.000Z');
    assert.equal(row.nothing, null);
  }
});

test('a broken rule is reported with its code and name by the Neon driver too', async () => {
  const db = await shared;
  await assert.rejects(
    db.query("INSERT INTO app.users (email) VALUES ('someone@gmail.com')"),
    (error) => error.code === '23514' && error.constraint === 'users_email_nhs_net',
  );
});

test('thousands of rows go in exactly, including blanks and lists', async () => {
  const db = await shared;
  await db.exec('CREATE TABLE sample (id integer, share double precision, name text, tags text[]);');
  const columns = [
    { name: 'id', type: 'integer' }, { name: 'share', type: 'double precision' },
    { name: 'name', type: 'text' }, { name: 'tags', type: 'text[]' },
  ];
  const rows = Array.from({ length: 6000 }, (_, index) => [
    index, index % 5 === 0 ? null : index / 7, index % 3 === 0 ? null : `O'Brien, "${index}" {NULL}`, index % 2 ? [] : ['x, y', `"${index}"`],
  ]);
  assert.equal(await insertRows(db, 'sample', columns, rows), rows.length);
  const { rows: saved } = await db.query('SELECT id, share, name, tags FROM sample ORDER BY id', [], { arrayMode: true });
  assert.deepEqual(saved, rows);
});

test('the owner is the only owner, and only NHS.net addresses can have accounts', async () => {
  const db = await shared;
  const { rows } = await db.query("SELECT email FROM app.users WHERE role = 'owner'");
  assert.deepEqual(rows, [{ email: 'jason.gomez@nhs.net' }]);
  const add = (email, role = 'user') => db.query('INSERT INTO app.users (email, role) VALUES ($1, $2)', [email, role]);
  await assert.rejects(add('someone.else@nhs.net', 'owner'), /users_single_owner/);
  await assert.rejects(add('someone@gmail.com'), /users_email_nhs_net/);
  await assert.rejects(add('someone@nhs.net.example.com'), /users_email_nhs_net/);
  await assert.rejects(add('Someone@nhs.net'), /users_email_nhs_net/);
  await assert.rejects(db.query("UPDATE app.users SET blocked_at = now() WHERE role = 'owner'"), /users_owner_never_blocked/);
  await add('someone@nhs.net');
});

test('the connection string comes from either name Vercel uses', () => {
  assert.equal(databaseUrl({ DATABASE_URL: 'one', POSTGRES_URL: 'two' }), 'one');
  assert.equal(databaseUrl({ POSTGRES_URL: 'two' }), 'two');
  assert.equal(databaseUrl({}), '');
  assert.throws(() => createNeonDatabase(''), DatabaseNotConfiguredError);
});
