import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import activity from '../api/admin/activity.js';
import people from '../api/admin/people.js';
import { recordAction } from '../api/_lib/auditLog.js';
import { createBrowser, registeredBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const OWNER = 'jason.gomez@nhs.net';
const PERSON = 'test.person@nhs.net';
let db;
before(async () => { db = await createTestDatabase(); });
beforeEach(() => db.exec("DELETE FROM app.users WHERE role <> 'owner'; TRUNCATE app.audit_log"));

const list = async (browser, search) => (await browser.call(people, { query: { search } })).body;
const post = (browser, body) => browser.call(people, { method: 'POST', body });
const idOf = async (email) => (await db.query('SELECT id FROM app.users WHERE email = $1', [email])).rows[0]?.id;

test('the owner gives admin access, and takes it away', async () => {
  const owner = await signedInBrowser(db, OWNER);
  const person = await registeredBrowser(db, PERSON);
  assert.equal((await person.call(people)).status, 403);
  assert.equal((await post(owner, { action: 'give-admin', email: ' Test.Person@NHS.net ' })).status, 200);
  assert.deepEqual((await list(person)).accounts.map(({ email, role }) => [email, role]), [[OWNER, 'owner'], [PERSON, 'admin']]);

  const again = await post(owner, { action: 'give-admin', email: PERSON });
  assert.deepEqual([again.status, again.body.error], [409, `${PERSON} already has admin access.`]);
  assert.equal((await post(owner, { action: 'give-admin', email: 'someone@gmail.com' })).status, 400);
  assert.equal((await post(owner, { action: 'remove-admin', id: person.userId })).status, 200);
  assert.equal((await person.call(people)).status, 403);
});

test('another administrator can look after people, but not administrators', async () => {
  const admin = await signedInBrowser(db, 'an.admin@nhs.net', 'admin');
  const other = await signedInBrowser(db, 'other.admin@nhs.net', 'admin');
  const person = await registeredBrowser(db, PERSON);
  for (const body of [
    { action: 'give-admin', email: PERSON },
    { action: 'remove-admin', id: other.userId },
    { action: 'block', id: other.userId },
    { action: 'delete', id: await idOf(OWNER) },
  ]) assert.equal((await post(admin, body)).status, 403, body.action);

  assert.equal((await post(admin, { action: 'block', id: person.userId })).status, 200);
  assert.ok((await list(admin, 'test')).accounts[0].blockedAt);
  assert.equal((await post(admin, { action: 'unblock', id: person.userId })).status, 200);
  assert.equal((await post(admin, { action: 'delete', id: person.userId })).status, 200);
  assert.equal(await idOf(PERSON), undefined);
  assert.equal((await post(admin, { action: 'delete', id: person.userId })).status, 404);
});

test('the list says how many people there are, and if it stops short', async () => {
  const admin = await signedInBrowser(db, 'an.admin@nhs.net', 'admin');
  await registeredBrowser(db, PERSON);
  await db.query("INSERT INTO app.users (email) SELECT 'colleague.' || n || '@nhs.net' FROM generate_series(1, 200) AS n");
  const { accounts, more, totals } = await list(admin);
  assert.equal(accounts.length, 200);
  assert.equal(more, true);
  assert.deepEqual(totals, { people: 203, registered: 1, admins: 2, recent: 0 });
  assert.equal((await list(admin, 'a00001 surgery')).more, false);
});

test('unknown actions, other sites and visitors are refused', async () => {
  const owner = await signedInBrowser(db, OWNER);
  for (const action of ['nonsense', 'constructor', undefined]) assert.equal((await post(owner, { action })).status, 400);
  const body = { action: 'give-admin', email: PERSON };
  assert.equal((await owner.call(people, { method: 'POST', body, headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await post(createBrowser(), body)).status, 401);
  assert.equal((await owner.call(people, { method: 'DELETE' })).status, 405);
  assert.equal(await idOf(PERSON), undefined);
});

test('the activity log is read a page at a time, newest first', async () => {
  const admin = await signedInBrowser(db, 'an.admin@nhs.net', 'admin');
  const actor = { id: admin.userId, email: 'an.admin@nhs.net' };
  for (let number = 1; number <= 101; number += 1) await recordAction(db, number % 2 ? actor : null, 'Tested', `${number}`, { count: number });
  const page = async (before) => (await admin.call(activity, { query: { before } })).body;
  const newest = await page();
  assert.deepEqual([newest.actions.length, newest.more], [100, true]);
  assert.partialDeepStrictEqual(newest.actions[0], { by: 'an.admin@nhs.net', action: 'Tested', target: '101', detail: { count: 101 } });
  assert.equal(newest.actions[1].by, 'system');
  const oldest = await page(newest.actions.at(-1).id);
  assert.deepEqual([oldest.actions.map(({ target }) => target), oldest.more], [['1'], false]);
  assert.equal((await page("1' OR true")).actions.length, 100);

  const person = await registeredBrowser(db, PERSON);
  assert.equal((await person.call(activity)).status, 403);
  assert.equal((await admin.call(activity, { method: 'POST' })).status, 405);
});
