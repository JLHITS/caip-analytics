import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import site from '../api/site.js';
import { setDatabase } from '../api/_lib/db/client.js';
import { HOUSEKEEPING, tidyUp } from '../api/_lib/housekeeping.js';
import { readSettings, saveSetting } from '../api/_lib/settings.js';
import { refreshSite, refreshSiteTotals } from '../api/_lib/site.js';
import { createBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const owner = (await db.query("SELECT id, email FROM app.users WHERE role = 'owner'")).rows[0];
const get = async () => createBrowser().call(site);

beforeEach(async () => {
  setDatabase(db);
  db.cache.values.clear();
  await db.query('DELETE FROM app.settings');
});

test('settings start at their defaults, are checked, and are recorded when changed', async () => {
  assert.deepEqual(await readSettings(db), {
    signInRequired: false, fetchAutomatically: true, publishAutomatically: true, neonPlan: 'free', surgeryScreenPractices: '',
  });
  await saveSetting(db, owner, 'signInRequired', true);
  await saveSetting(db, owner, 'neonPlan', 'launch');
  const settings = await readSettings(db);
  assert.equal(settings.signInRequired, true);
  assert.equal(settings.neonPlan, 'launch');
  for (const [name, value] of [['signInRequired', 'yes'], ['neonPlan', 'gold'], ['constructor', true], ['unknown', 1]]) {
    await assert.rejects(saveSetting(db, owner, name, value), TypeError);
  }
  const { rows } = await db.query("SELECT actor_email, target, detail FROM app.audit_log WHERE action = 'setting changed' ORDER BY id");
  assert.deepEqual(rows.map((row) => [row.actor_email, row.target, row.detail.value]), [
    [owner.email, 'signInRequired', true], [owner.email, 'neonPlan', 'launch'],
  ]);
});

test('pages are told the news, totals and sign-in rule, and the CDN may keep the answer', async () => {
  const response = await get();
  assert.equal(response.status, 200);
  assert.equal(response.body.signInRequired, false);
  assert.ok(Array.isArray(response.body.news));
  assert.deepEqual(Object.keys(response.body.totals), ['totalChecks', 'totalAnalyses']);
  assert.match(response.headers['vercel-cdn-cache-control'], /s-maxage=60/);
  assert.equal((await createBrowser().call(site, { method: 'POST' })).status, 405);
});

test('a changed setting shows at once after a refresh, and totals update without the database', async () => {
  await get();
  await saveSetting(db, owner, 'signInRequired', true);
  assert.equal((await get()).body.signInRequired, false, 'answered from the cache');
  await refreshSite();
  assert.equal((await get()).body.signInRequired, true);

  setDatabase({ query: async () => { throw new Error('asleep'); } });
  await refreshSiteTotals({ totalChecks: 12, totalAnalyses: 3 });
  assert.deepEqual((await get()).body, { signInRequired: true, news: [], totals: { totalChecks: 12, totalAnalyses: 3 } });
});

test('if the database cannot be reached and nothing is held, the page is told so', async () => {
  setDatabase({ query: async () => { throw new Error('asleep'); } });
  const response = await get();
  assert.equal(response.status, 503);
  assert.equal(response.headers['cache-control'], 'no-store');
});

test('housekeeping removes only what has expired, and one failure does not stop the rest', async () => {
  await db.query(`
    INSERT INTO app.sign_in_codes (email, code_hash, expires_at) VALUES ('a@nhs.net', 'old', now() - interval '2 days'), ('a@nhs.net', 'new', now() + interval '5 minutes')
  `);
  await db.query(`
    INSERT INTO app.sessions (token_hash, user_id, expires_at) VALUES ('old', $1, now() - interval '1 minute'), ('new', $1, now() + interval '1 day')
  `, [owner.id]);
  await db.query("INSERT INTO app.rate_limits (key, count, resets_at) VALUES ('old', 1, now() - interval '1 minute'), ('new', 1, now() + interval '1 hour')");
  const broken = { ...db, query: (sql, params) => (sql.includes('app.sessions') ? Promise.reject(new Error('no')) : db.query(sql, params)) };
  const results = await tidyUp(broken);
  assert.equal(results.length, HOUSEKEEPING.length);
  assert.deepEqual(results.slice(0, 3).map((result) => [result.removed, result.problem]), [[1, undefined], [0, 'no'], [1, undefined]]);
  assert.equal((await tidyUp(db))[1].removed, 1);
  for (const table of ['sign_in_codes', 'sessions', 'rate_limits']) {
    assert.equal((await db.query(`SELECT count(*) AS count FROM app.${table}`)).rows[0].count, 1, table);
  }
});
