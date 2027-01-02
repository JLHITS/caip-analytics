import { Buffer } from 'node:buffer';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { randomBytes } from 'node:crypto';
import { brotliDecompressSync, gzipSync } from 'node:zlib';
import share from '../api/share.js';
import { tidyUp } from '../api/_lib/housekeeping.js';
import { createBrowser, registeredBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const visitor = await registeredBrowser(db, 'test.person@nhs.net');
const colleague = await registeredBrowser(db, 'a.colleague@nhs.net');
const DASHBOARD = { type: 'demand-capacity', config: { surgeryName: 'Example Surgery “Ünïcode”' }, processedData: [{ month: 'August 2026', calls: 12 }] };

const post = (body, options) => visitor.call(share, { method: 'POST', body, ...options });
const send = (dashboard) => post(gzipSync(JSON.stringify(dashboard)));
const open = async (id, browser = visitor) => {
  const response = await browser.call(share, { query: { id }, headers: { 'accept-encoding': 'gzip, br' } });
  return response.status === 200 ? { ...response, body: JSON.parse(brotliDecompressSync(response.body)) } : response;
};
const openComparison = (comparison) => visitor.call(share, { query: { comparison } });
const views = async (table, id) => (await db.query(`SELECT views, last_viewed_at IS NOT NULL AS seen FROM app.${table} WHERE id = $1`, [id])).rows[0];
const expire = (table, id) => db.query(`UPDATE app.${table} SET expires_at = now() - interval '1 minute' WHERE id = $1`, [id]);

beforeEach(() => db.exec('TRUNCATE app.shared_dashboards, app.comparison_sets, app.rate_limits'));

test('a dashboard is shared for a year, and anyone registered sees exactly what was shared', async () => {
  const { status, body } = await send(DASHBOARD);
  assert.equal(status, 200);
  assert.match(body.id, /^[1-9A-HJ-NP-Za-km-z]{8}$/);
  assert.ok(Math.abs((Date.parse(body.expiresAt) - Date.now()) / 86_400_000 - 365) < 0.1);
  assert.deepEqual(await views('shared_dashboards', body.id), { views: 0, seen: false });

  const opened = await open(body.id, colleague);
  assert.deepEqual(opened.body, DASHBOARD);
  assert.equal(opened.headers['content-encoding'], 'br');
  assert.equal(opened.headers['cache-control'], 'private, no-store');
  await open(body.id);
  assert.deepEqual(await views('shared_dashboards', body.id), { views: 2, seen: true });
});

test('a browser that cannot compress may send and receive plain JSON', async () => {
  const { body } = await post(Buffer.from(JSON.stringify(DASHBOARD)));
  const res = Object.assign(new PassThrough(), { headers: {}, setHeader(name, value) { this.headers[name] = value; } });
  const cookie = [...visitor.cookies].map((pair) => pair.join('=')).join('; ');
  const [received] = await Promise.all([text(res), share({ method: 'GET', query: { id: body.id }, headers: { cookie } }, res)]);
  assert.deepEqual(JSON.parse(received), DASHBOARD);
  assert.equal(res.headers['Content-Encoding'], undefined);
});

test('a dashboard may take up 900KB once compressed, and no more', async () => {
  // Random text hardly compresses: one byte is two characters that carry a byte.
  const noise = (kilobytes) => randomBytes(kilobytes * 1024).toString('hex');
  assert.equal((await send({ ...DASHBOARD, processedData: noise(700) })).status, 200);
  const refused = await send({ ...DASHBOARD, processedData: noise(1000) });
  assert.equal(refused.status, 413);
  assert.match(refused.body.error, /^Dashboard too large \(1\d{3}KB\)\. Maximum is 900KB\. Use Excel export instead\.$/);
});

test('only dashboards made by CAIP can be shared', async () => {
  for (const body of [
    Buffer.from('not json'), Buffer.from('null'), Buffer.from('[]'), gzipSync(JSON.stringify({ ...DASHBOARD, type: 'other' })),
    gzipSync('"text"'), Buffer.from([0x1f, 0x8b, 1, 2, 3]),
  ]) assert.equal((await post(body)).status, 400);
  assert.equal((await post(gzipSync(JSON.stringify(DASHBOARD)), { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await db.query('SELECT 1 FROM app.shared_dashboards')).rows.length, 0);
});

test('a link that is wrong or has expired says so, and housekeeping removes what has expired', async () => {
  const [old, current] = [(await send(DASHBOARD)).body.id, (await send(DASHBOARD)).body.id];
  const missing = await open('abcdefgh');
  assert.deepEqual([missing.status, missing.body.error], [404, 'Share link not found. It may have expired or been deleted.']);
  await expire('shared_dashboards', old);
  const expired = await open(old);
  assert.deepEqual([expired.status, expired.body.error], [410, 'This share link has expired.']);

  const removed = Object.fromEntries((await tidyUp(db)).map((task) => [task.name, task.removed]));
  assert.equal(removed['expired shared dashboards'], 1);
  assert.equal((await open(old)).status, 404);
  assert.equal((await open(current)).status, 200);
});

test('sharing and opening need a sign-in and registration', async () => {
  const { body: { id } } = await send(DASHBOARD);
  const unregistered = await signedInBrowser(db, 'not.registered@nhs.net');
  for (const [browser, status, code] of [[createBrowser(), 401, 'signed-out'], [unregistered, 403, 'not-registered']]) {
    for (const request of [{ query: { id } }, { query: { comparison: 'abcdefgh' } }, { method: 'POST', body: gzipSync(JSON.stringify(DASHBOARD)) }]) {
      const refused = await browser.call(share, request);
      assert.deepEqual([refused.status, refused.body.code], [status, code]);
    }
  }
  assert.deepEqual(await views('shared_dashboards', id), { views: 0, seen: false });
  assert.equal((await db.query('SELECT 1 FROM app.shared_dashboards')).rows.length, 1);
});

test('nobody can list or remove shared dashboards, not even an administrator', async () => {
  const { body: { id } } = await send(DASHBOARD);
  const admin = await registeredBrowser(db, 'test.admin@nhs.net');
  await db.query("UPDATE app.users SET role = 'admin' WHERE id = $1", [admin.userId]);
  for (const browser of [visitor, admin]) {
    assert.equal((await open(undefined, browser)).status, 404);
    for (const guess of ['', '%', '*', id.slice(0, 7), id.toLowerCase() === id ? id.toUpperCase() : id.toLowerCase()]) {
      assert.equal((await open(guess, browser)).status, 404);
    }
    for (const method of ['DELETE', 'PUT', 'PATCH']) assert.equal((await browser.call(share, { method, query: { id } })).status, 405);
  }
  assert.equal((await open(id)).status, 200);
});

test('one person can create and open only so many', async () => {
  const { body: { id } } = await send(DASHBOARD);
  await open(id);
  await db.query("UPDATE app.rate_limits SET count = CASE WHEN key LIKE 'open%' THEN 600 ELSE 100 END");
  const refused = await send(DASHBOARD);
  assert.deepEqual([refused.status, refused.body.error], [429, 'Rate limit exceeded. Please try again in 24 hours.']);
  assert.equal((await open(id)).status, 429);
  assert.equal((await open(id, colleague)).status, 200);
});

test('a comparison links 2 to 15 dashboards, and opens in the order they were chosen', async () => {
  const ids = [];
  for (let index = 0; index < 3; index += 1) ids.push((await send(DASHBOARD)).body.id);
  const shareIds = ids.toReversed();
  const { status, body } = await post({ name: '  Three practices ', shareIds });
  assert.equal(status, 200);
  const opened = await openComparison(body.id);
  assert.deepEqual(opened.body, { name: 'Three practices', shareIds, expiresAt: body.expiresAt });
  assert.deepEqual(await views('comparison_sets', body.id), { views: 1, seen: true });

  assert.equal((await post({ name: 'One', shareIds: [ids[0]] })).body.error, 'A comparison requires at least 2 practices.');
  assert.equal((await post({ name: 'Many', shareIds: Array(16).fill(ids[0]) })).body.error, 'Maximum 15 practices allowed in a comparison.');
  for (const nothing of [undefined, {}, { shareIds: ids[0] }]) assert.equal((await post(nothing)).status, 400);
});

test('a comparison is refused, with every reason, unless each dashboard can be compared', async () => {
  const good = (await send(DASHBOARD)).body.id;
  const old = (await send(DASHBOARD)).body.id;
  const triage = (await send({ type: 'triage-slots', data: {} })).body.id;
  await expire('shared_dashboards', old);
  const refused = await post({ name: 'Mixed', shareIds: [good, 'missing1', triage, old] });
  assert.equal(refused.status, 400);
  assert.equal(refused.body.error, `Invalid shares: Share 'missing1' not found; Share '${triage}' is not a Demand & Capacity dashboard; Share '${old}' has expired`);
});

test('a comparison that is wrong or has expired says so', async () => {
  const ids = [(await send(DASHBOARD)).body.id, (await send(DASHBOARD)).body.id];
  const { body: { id } } = await post({ name: 'Two', shareIds: ids });
  const missing = await openComparison('abcdefgh');
  assert.deepEqual([missing.status, missing.body.error], [404, 'Comparison not found. It may have expired or been deleted.']);
  await expire('comparison_sets', id);
  const expired = await openComparison(id);
  assert.deepEqual([expired.status, expired.body.error], [410, 'This comparison has expired.']);
  assert.equal((await tidyUp(db)).find((task) => task.name === 'expired comparisons').removed, 1);
});
