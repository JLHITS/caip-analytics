import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import adminHandler from '../api/admin/surgeryscreen.js';
import handler from '../api/surgeryscreen.js';
import { refreshSurgeryScreen } from '../api/_lib/surgeryScreen/published.js';
import { saveSetting } from '../api/_lib/settings.js';
import { publishSampleData } from './helpers/nationalData.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

let db;
let admin;
const get = (file, method = 'GET') => createBrowser().call(handler, { method, query: { file } });
const enable = async (codes) => {
  await saveSetting(db, admin, 'surgeryScreenPractices', codes);
  await refreshSurgeryScreen();
};

before(async () => {
  db = await createTestDatabase();
  const { userId } = await signedInBrowser(db, 'jason.gomez@nhs.net');
  admin = { id: userId, email: 'jason.gomez@nhs.net' };
  await publishSampleData(db, ['2026-05', '2026-06']);
});

test('only enabled practices have a summary, and a PCN code enables its practices', async () => {
  await enable('u00001, C99999 nonsense');
  const index = JSON.parse((await get('index.json')).body);
  assert.deepEqual(index.practices, [
    { odsCode: 'A00001', practiceName: 'A00001 Surgery', pcnName: 'Example PCN', latestMonth: '2026-06' },
    { odsCode: 'B00002', practiceName: 'B00002 Surgery', pcnName: 'Example PCN', latestMonth: '2026-06' },
    { odsCode: 'C00003', practiceName: 'C00003 Surgery', pcnName: 'Example PCN', latestMonth: '2026-06' },
  ]);
  assert.deepEqual(index.notFound, ['C99999']);
  assert.deepEqual(index.invalid, ['NONSENSE']);

  const practice = await get('practices/A00001.json');
  assert.equal(practice.status, 200);
  assert.ok(practice.body.endsWith('}\n'));
  const summary = JSON.parse(practice.body);
  assert.equal(summary.latestMonthLabel, 'June 2026');
  assert.equal(summary.appointments.total, 89);
  assert.equal(summary.telephony.inboundCalls, 1000);
  assert.equal(summary.onlineConsultations.submissions, 310);
  assert.deepEqual(summary.national, { area: 'England', rankings: {} });
});

test('a change to the list of practices takes effect at once', async () => {
  await enable('B00002');
  assert.equal((await get('practices/A00001.json')).status, 404);
  assert.equal(JSON.parse((await get('practices/B00002.json')).body).odsCode, 'B00002');
  await enable('');
  assert.deepEqual(JSON.parse((await get('index.json')).body).practices, []);
});

test('administrators choose practices and PCNs, and see what was found for each', async () => {
  const browser = await signedInBrowser(db, 'an.admin@nhs.net', 'admin');
  const change = async (body) => (await browser.call(adminHandler, { method: 'POST', body })).body;
  await enable('nonsense, C99999');
  await change({ add: 'u00001' });
  const { chosen } = await change({ remove: 'nonsense' });
  assert.deepEqual(chosen, [
    { code: 'U00001', isPcn: true, name: 'Example PCN', practices: 3, latestMonth: '2026-06' },
    { code: 'C99999', isPcn: false, name: null, practices: 0, latestMonth: null },
  ]);
  assert.deepEqual((await browser.call(adminHandler)).body.chosen, chosen);
  assert.equal(JSON.parse((await get('index.json')).body).practices.length, 3);

  const { chosen: both } = await change({ add: 'A00001' });
  assert.deepEqual(both.map(({ code, name, practices }) => [code, name, practices]), [
    ['U00001', 'Example PCN', 3], ['A00001', 'A00001 Surgery', 1], ['C99999', null, 0],
  ]);
  for (const body of [{}, { add: 'not a code' }, { add: 'A00001 B00002' }]) {
    assert.equal((await browser.call(adminHandler, { method: 'POST', body })).status, 400);
  }
  assert.equal((await createBrowser().call(adminHandler)).status, 401);
});

test('any site may read the files, and nothing else is served', async () => {
  const index = await get('index.json');
  assert.equal(index.headers['access-control-allow-origin'], '*');
  assert.match(index.headers['vercel-cdn-cache-control'], /s-maxage=3600/);
  for (const file of ['', 'practices/A00001', 'practices/../index.json', 'practices/a00001.json']) {
    const refused = await get(file);
    assert.equal(refused.status, 404, file);
    assert.equal(refused.headers['cache-control'], 'no-store');
  }
  assert.equal((await get('index.json', 'POST')).status, 405);
});

test('the list kept in Vercel is used until an administrator saves one', async () => {
  const { readSettings } = await import('../api/_lib/settings.js');
  await db.query("DELETE FROM app.settings WHERE key = 'surgeryScreenPractices'");
  process.env.SURGERYSCREEN_PRACTICES = 'A00001';
  try {
    assert.equal((await readSettings(db)).surgeryScreenPractices, 'A00001');
  } finally {
    delete process.env.SURGERYSCREEN_PRACTICES;
  }
  assert.equal((await readSettings(db)).surgeryScreenPractices, '');
});
