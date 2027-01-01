import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createAccountHandler } from '../api/account.js';
import { grantAdmin, listAccounts, removeAccount, revokeAdmin, setBlocked } from '../api/_lib/auth/accounts.js';
import { currentUser, requireAdmin, requireOwner } from '../api/_lib/auth/guards.js';
import { describeDevice } from '../api/_lib/auth/sessions.js';
import { isNhsNetEmail as serverRule } from '../api/_lib/nhsEmail.js';
import { isNhsNetEmail as browserRule } from '../src/utils/nhsEmail.js';
import { createTestDatabase } from './helpers/testDatabase.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';

const OWNER = 'jason.gomez@nhs.net';
const PERSON = 'test.person@nhs.net';

let db;
let sent;
const account = createAccountHandler({ send: async (message) => { sent.push(message); } });
const post = (browser, body, options) => browser.call(account, { method: 'POST', body, ...options });
const lastCode = () => sent.at(-1).text.match(/(\d{3}) (\d{3})/).slice(1).join('');
const wrongCode = () => String((Number(lastCode()) + 1) % 1_000_000).padStart(6, '0');

async function signIn(browser, email) {
  assert.equal((await post(browser, { action: 'send-code', email })).status, 200);
  return post(browser, { action: 'sign-in', email, code: lastCode() });
}

before(async () => { db = await createTestDatabase(); });
beforeEach(async () => {
  sent = [];
  await db.exec("DELETE FROM app.users WHERE role <> 'owner'; DELETE FROM app.sessions; DELETE FROM app.sign_in_codes; DELETE FROM app.rate_limits; DELETE FROM app.audit_log;");
});

test('a six-digit code signs someone in for 14 days, and they can register', async () => {
  const browser = createBrowser();
  const result = await signIn(browser, '  Test.Person@NHS.net ');
  assert.equal(result.status, 200);
  assert.equal(result.body.account.email, PERSON);
  assert.equal(result.body.account.registered, false);
  assert.equal(result.body.account.isAdmin, false);

  const [session, hint] = result.cookies;
  assert.match(session, /^caip-session=[\w-]{43}; Path=\/; Max-Age=1209600; SameSite=Lax; HttpOnly$/);
  assert.match(hint, /^caip-signed-in=1; Path=\/; Max-Age=1209600; SameSite=Lax$/);
  const days = (Date.parse(result.body.account.signedInUntil) - Date.now()) / 86_400_000;
  assert.ok(Math.abs(days - 14) < 0.01);

  assert.equal((await post(browser, { action: 'save-details', name: '', jobRole: 'GP' })).status, 400);
  const saved = await post(browser, { action: 'save-details', name: 'Test  Person', jobRole: 'GP', odsCode: 'a12345', practiceName: 'Example Surgery' });
  assert.deepEqual(
    [saved.body.account.name, saved.body.account.odsCode, saved.body.account.practiceName, saved.body.account.registered],
    ['Test Person', 'A12345', 'Example Surgery', true],
  );
  assert.equal((await browser.call(account)).body.account.name, 'Test Person');
});

test('the email holds the code and no link to sign in with', async () => {
  await post(createBrowser(), { action: 'send-code', email: PERSON });
  const [message] = sent;
  assert.equal(message.to, PERSON);
  assert.match(message.subject, /^\d{3} \d{3} is your CAIP sign-in code$/);
  assert.doesNotMatch(message.text, /https?:/);
  const links = [...message.html.matchAll(/href="([^"]+)"/g)].map(([, link]) => link);
  assert.ok(links.every((link) => link === 'https://caip.app'));
  const { rows } = await db.query('SELECT * FROM app.sign_in_codes');
  assert.ok(!JSON.stringify(rows).includes(lastCode()));
});

test('only NHS.net addresses are accepted', async () => {
  for (const rule of [serverRule, browserRule]) {
    for (const good of ['a.b@nhs.net', "pat.o'neil2@NHS.NET", 'x@nhs.net', ' first-last_1@nhs.net ']) assert.ok(rule(good), good);
    for (const bad of ['a@nhs.uk', 'a@stoke.nhs.uk', 'a@nhs.net.evil.com', 'a@sub.nhs.net', 'a+b@nhs.net', 'a@b@nhs.net', 'a,b@nhs.net', '.a@nhs.net', '', null]) {
      assert.ok(!rule(bad), String(bad));
    }
  }
  const refused = await post(createBrowser(), { action: 'send-code', email: 'someone@gmail.com' });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /NHS\.net/);
  assert.equal(sent.length, 0);
});

test('a code stops working after five wrong tries, one use or ten minutes', async () => {
  const browser = createBrowser();
  await post(browser, { action: 'send-code', email: PERSON });
  const right = lastCode();
  const wrong = wrongCode();
  const first = await post(browser, { action: 'sign-in', email: PERSON, code: wrong });
  assert.match(first.body.error, /4 more tries/);
  for (let tries = 0; tries < 4; tries += 1) await post(browser, { action: 'sign-in', email: PERSON, code: wrong });
  assert.match((await post(browser, { action: 'sign-in', email: PERSON, code: right })).body.error, /expired or has been used/);
  assert.equal(browser.cookies.size, 0);

  assert.equal((await signIn(browser, PERSON)).status, 200);
  assert.equal((await post(createBrowser(), { action: 'sign-in', email: PERSON, code: lastCode() })).status, 400);

  await post(browser, { action: 'send-code', email: PERSON });
  await db.exec("UPDATE app.sign_in_codes SET expires_at = now() - interval '1 second'");
  assert.equal((await post(browser, { action: 'sign-in', email: PERSON, code: lastCode() })).status, 400);
});

test('guesses sent at the same moment are still limited to five', async () => {
  await post(createBrowser(), { action: 'send-code', email: PERSON });
  const wrong = wrongCode();
  await Promise.all(Array.from({ length: 20 }, () => post(createBrowser(), { action: 'sign-in', email: PERSON, code: wrong })));
  const { rows: [{ failed_attempts: attempts }] } = await db.query('SELECT failed_attempts FROM app.sign_in_codes');
  assert.equal(attempts, 5);
});

test('an earlier code still works if a second one is asked for, and a code belongs to one address', async () => {
  const browser = createBrowser();
  await post(browser, { action: 'send-code', email: PERSON });
  const first = lastCode();
  await post(browser, { action: 'send-code', email: PERSON });
  assert.equal((await post(browser, { action: 'sign-in', email: 'other.person@nhs.net', code: first })).status, 400);
  assert.equal((await post(browser, { action: 'sign-in', email: PERSON, code: first })).status, 200);
});

test('codes cannot be used to flood an inbox', async () => {
  const statuses = [];
  for (let request = 0; request < 9; request += 1) {
    statuses.push((await post(createBrowser({ address: `10.0.0.${request}` }), { action: 'send-code', email: PERSON })).status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 200, 200, 429]);
  assert.equal(sent.length, 8);
  assert.equal((await post(createBrowser(), { action: 'send-code', email: 'other.person@nhs.net' })).status, 200);
});

test('a code that could not be sent is withdrawn', async () => {
  const broken = createAccountHandler({ send: async () => { throw new Error('provider down'); } });
  const result = await createBrowser().call(broken, { method: 'POST', body: { action: 'send-code', email: PERSON } });
  assert.equal(result.status, 502);
  assert.equal((await db.query('SELECT 1 FROM app.sign_in_codes')).rowCount, 0);
});

test('signing out ends the session on the server as well', async () => {
  const browser = createBrowser();
  const other = createBrowser();
  await signIn(browser, PERSON);
  await signIn(other, PERSON);
  const stolen = new Map(browser.cookies);
  assert.equal((await post(browser, { action: 'list-devices' })).body.devices.length, 2);
  await post(browser, { action: 'sign-out' });
  assert.equal(browser.cookies.size, 0);
  stolen.forEach((value, name) => browser.cookies.set(name, value));
  assert.equal((await browser.call(account)).body.account, null);

  assert.ok((await other.call(account)).body.account);
  await post(other, { action: 'sign-out-everywhere' });
  assert.equal((await db.query('SELECT 1 FROM app.sessions')).rowCount, 0);
});

test('a session ends after its 14 days', async () => {
  const browser = createBrowser();
  await signIn(browser, PERSON);
  await db.exec("UPDATE app.sessions SET expires_at = now() - interval '1 second'");
  assert.equal((await browser.call(account)).body.account, null);
});

test('requests started by other websites are refused', async () => {
  const browser = await signedInBrowser(db, PERSON);
  const body = { action: 'sign-out-everywhere' };
  assert.equal((await post(browser, body, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await post(browser, body, { headers: { 'sec-fetch-site': 'same-site' } })).status, 403);
  assert.equal((await post(browser, body, { headers: { 'sec-fetch-site': undefined, origin: 'https://evil.example' } })).status, 403);
  assert.equal((await post(browser, body, { headers: { 'sec-fetch-site': undefined, origin: 'https://caip.app' } })).status, 200);
});

const guardResult = async (browser, guard, options) => (await browser.call(async (req, res) => {
  const user = await guard(req, res);
  if (user) res.status(200).json({ email: user.email });
}, options)).status;

test('the guards let in the right people only', async () => {
  const nobody = createBrowser();
  const user = await signedInBrowser(db, PERSON);
  const admin = await signedInBrowser(db, 'an.admin@nhs.net', 'admin');
  const owner = await signedInBrowser(db, OWNER);
  const results = async (guard) => Promise.all([nobody, user, admin, owner].map((browser) => guardResult(browser, guard)));
  assert.deepEqual(await results(requireAdmin), [401, 403, 200, 200]);
  assert.deepEqual(await results(requireOwner), [401, 403, 403, 200]);
  assert.equal(await guardResult(owner, requireAdmin, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }), 403);
});

test('admin access can be given before the first sign-in, and taken away at once', async () => {
  const owner = (await signedInBrowser(db, OWNER)).call(async (req, res) => res.status(200).json(await currentUser(req)));
  const ownerAccount = (await owner).body;
  const granted = await grantAdmin(db, ownerAccount, 'new.admin@nhs.net');
  await assert.rejects(grantAdmin(db, ownerAccount, 'new.admin@nhs.net'), /already has admin access/);
  await assert.rejects(grantAdmin(db, ownerAccount, OWNER), /already has admin access/);
  const admin = await signedInBrowser(db, 'new.admin@nhs.net');
  assert.equal(await guardResult(admin, requireAdmin), 200);

  await revokeAdmin(db, ownerAccount, granted.id);
  assert.equal(await guardResult(admin, requireAdmin), 403);
  await assert.rejects(revokeAdmin(db, ownerAccount, ownerAccount.id), /owner’s access cannot be changed/);

  const { rows } = await db.query('SELECT actor_email, action, target FROM app.audit_log ORDER BY id');
  assert.deepEqual(rows.map((row) => row.action), ['Gave admin access', 'Removed admin access']);
  assert.ok(rows.every((row) => row.actor_email === OWNER && row.target === 'new.admin@nhs.net'));
});

test('a blocked person is signed out everywhere and cannot sign back in', async () => {
  const browser = await signedInBrowser(db, PERSON);
  const admin = { id: null, email: 'an.admin@nhs.net', isAdmin: true, isOwner: false };
  await setBlocked(db, admin, browser.userId, true);
  assert.equal((await browser.call(account)).body.account, null);
  const again = await signIn(createBrowser(), PERSON);
  assert.equal(again.status, 403);
  assert.equal((await db.query('SELECT 1 FROM app.sessions')).rowCount, 0);
  await setBlocked(db, admin, browser.userId, false);
  assert.equal((await signIn(createBrowser(), PERSON)).status, 200);

  const other = await signedInBrowser(db, 'other.admin@nhs.net', 'admin');
  await assert.rejects(setBlocked(db, admin, other.userId, true), /Only the owner/);
  await assert.rejects(removeAccount(db, admin, other.userId), /Only the owner/);
});

test('people can be searched, and can delete their own account', async () => {
  const browser = await signedInBrowser(db, PERSON);
  await post(browser, { action: 'save-details', name: 'Test Person', jobRole: 'GP' });
  assert.deepEqual((await listAccounts(db, { search: 'test person' })).accounts.map((item) => item.email), [PERSON]);
  assert.deepEqual((await listAccounts(db, { search: '%' })).accounts, []);
  const { totals } = await listAccounts(db);
  assert.deepEqual([totals.people, totals.registered, totals.admins], [2, 1, 1]);

  await post(browser, { action: 'save-practices', savedPractices: ['A12345'] });
  assert.deepEqual((await browser.call(account)).body.account.preferences, { savedPractices: ['A12345'] });
  assert.equal((await post(browser, { action: 'save-practices', savedPractices: ['<b>'] })).status, 400);

  assert.equal((await post(browser, { action: 'delete-account' })).status, 200);
  assert.equal((await db.query('SELECT 1 FROM app.users WHERE email = $1', [PERSON])).rowCount, 0);
  const owner = await signedInBrowser(db, OWNER);
  assert.equal((await post(owner, { action: 'delete-account' })).status, 403);
});

test('visitors who are not signed in never reach the database', async () => {
  const query = db.query;
  db.query = async () => { throw new Error('the database was used'); };
  try {
    const browser = createBrowser();
    assert.deepEqual((await browser.call(account)).body, { account: null });
    assert.equal((await post(browser, { action: 'nonsense' })).status, 400);
    assert.equal((await post(browser, { action: 'constructor' })).status, 400);
    assert.equal((await post(browser, { action: 'save-details' })).status, 401);
  } finally {
    db.query = query;
  }
});

test('devices are described in words people recognise', () => {
  assert.equal(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64) Chrome/130.0 Safari/537.36 Edg/130.0'), 'Edge on Windows');
  assert.equal(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1'), 'Safari on iPhone');
  assert.equal(describeDevice(undefined), 'Unknown device');
});
