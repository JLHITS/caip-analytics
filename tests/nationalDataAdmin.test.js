import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { before, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import dataHandler from '../api/admin/national-data.js';
import fileHandler from '../api/admin/national-data-file.js';
import tickHandler from '../api/data-release-tick.js';
import { currentRelease } from '../api/_lib/national/published.js';
import { publishRelease } from '../api/_lib/national/store.js';
import { RELEASE_DATASET_IDS } from '../api/_lib/releases/datasets.js';
import { readDataFile, saveDataFile } from '../api/_lib/releases/importFile.js';
import { importYearlyData } from './helpers/nationalData.js';
import { nhsFiles, nhsWebsites } from './helpers/nhsFiles.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const november = nhsFiles('2026-11');
const sites = nhsWebsites(Object.entries(november).map(([dataset, file]) => (
  { dataset, month: '2026-11', file, isOut: true, at: '2027-01-01T09:30:00Z' }
)));

let db;
let admin;
const act = (action, details = {}) => admin.call(dataHandler, { method: 'POST', body: { action, ...details } });
const state = async () => (await admin.call(dataHandler)).body;

/** Send a file the way the portal does: in parts, then ask for it to be imported. */
async function upload([fileName, content], { partSize = 50_000, ...details } = {}) {
  const id = randomUUID();
  const parts = Math.ceil(content.length / partSize);
  for (let part = 0; part < parts; part += 1) {
    const saved = await admin.call(fileHandler, {
      method: 'POST', query: { upload: id, part: String(part) }, body: content.subarray(part * partSize, (part + 1) * partSize),
    });
    assert.equal(saved.status, 200);
  }
  return admin.call(fileHandler, { method: 'POST', body: { upload: id, parts, fileName, ...details } });
}

before(async () => {
  db = await createTestDatabase();
  await importYearlyData(db);
  const october = nhsFiles('2026-10');
  for (const dataset of RELEASE_DATASET_IDS) {
    const [fileName, content] = october[dataset];
    await saveDataFile(db, readDataFile({ dataset, fileName, content }), { importedBy: 'tests' });
  }
  await publishRelease(db, { throughMonth: '2026-10', publishedBy: 'tests' });
  admin = await signedInBrowser(db, 'helper@nhs.net', 'admin');
});

test('only administrators can see or change anything', async () => {
  const visitor = createBrowser();
  const user = await signedInBrowser(db, 'someone@nhs.net');
  for (const handler of [dataHandler, fileHandler]) {
    assert.equal((await visitor.call(handler, { method: 'POST', body: { action: 'check' } })).status, 401);
    assert.equal((await user.call(handler, { method: 'POST', body: { action: 'check' } })).status, 403);
  }
  assert.equal((await act('constructor')).status, 400);
});

test('the scheduled address answers only to the scheduler', async (t) => {
  t.after(() => { delete process.env.CRON_SECRET; });
  const call = (authorization) => createBrowser().call(tickHandler, { headers: authorization ? { authorization } : {} });
  assert.equal((await call()).status, 401);
  assert.equal((await call('Bearer undefined')).status, 401);
  process.env.CRON_SECRET = 'a-long-secret';
  assert.equal((await call('Bearer a-wrong-secret')).status, 401);
});

test('looking, fetching and publishing by hand', async (t) => {
  assert.equal((await state()).nextMonth, '2026-11');
  const early = await act('fetch');
  assert.equal(early.status, 409);
  assert.match(early.body.error, /Still missing: patient list sizes, telephony/);

  t.mock.method(globalThis, 'fetch', sites.fetchImpl);
  t.mock.method(console, 'error', () => {});
  assert.equal((await act('check')).status, 200);
  assert.equal((await state()).publications.every(({ fileUrl, isOut }) => fileUrl && isOut), true);

  await db.query("INSERT INTO app.settings (key, value) VALUES ('publishAutomatically', 'false')");
  const { body: { runId } } = await act('fetch');
  const steps = [];
  let answer;
  do {
    answer = await act('advance', { runId });
    steps.push(answer.body.step.did);
  } while (answer.body.step.did);
  assert.deepEqual(steps, ['imported', 'imported', 'imported', 'imported', 'imported', 'finished', null]);
  assert.equal(answer.body.run.status, 'ready');
  assert.equal((await currentRelease()).latestMonth, '2026-10');

  assert.equal((await act('publish', { runId })).status, 200);
  const after = await state();
  assert.deepEqual([after.latestMonth, after.nextMonth], ['2026-11', '2026-12']);
  assert.deepEqual(after.releases.map(({ month, isCurrent }) => [month, isCurrent]), [['2026-11', true], ['2026-10', false]]);
  assert.equal(after.months.find(({ dataset, month }) => dataset === 'telephony' && month === '2026-11').importedBy, 'helper@nhs.net');

  // And back again.
  await act('restore', { releaseId: after.releases[1].id });
  assert.equal((await currentRelease()).latestMonth, '2026-10');
  await act('restore', { releaseId: after.releases[0].id });
  const { rows } = await db.query('SELECT action FROM app.audit_log ORDER BY at');
  assert.deepEqual(rows.map(({ action }) => action), [
    'Started fetching national data', 'Published national data', 'Went back to an earlier release', 'Went back to an earlier release',
  ]);
});

test('links are matched to datasets by their file names', async () => {
  const link = (name) => `https://files.digital.nhs.uk/0A/1B2C3D/${encodeURIComponent(name)}`;
  const december = nhsFiles('2026-12');
  assert.deepEqual((await act('links', { urls: [link(december.telephony[0]), '', link(december.workforce[0])] })).body, { message: 'Added telephony, workforce.' });
  const { publications } = await state();
  assert.equal(publications.find(({ dataset }) => dataset === 'telephony').fileName, 'Cloud Based Telephony Publication Summary December 2026.xlsx');
  const refused = {
    'https://example.com/GPWPracticeCSV.122026.zip': /not an address on/,
    'https://digital.nhs.uk/data-and-information': /link to the file itself/,
    [link('Something else.xlsx')]: /does not recognise/,
    [link(november.appointments[0])]: /is for November 2026, not December 2026/,
  };
  for (const [url, message] of Object.entries(refused)) {
    const { status, body } = await act('links', { urls: [url] });
    assert.equal(status, 400);
    assert.match(body.error, message);
  }
});

test('a file arrives in parts, compressed or not, and leaves nothing behind', async () => {
  const december = nhsFiles('2026-12');
  const first = await upload(december.appointments);
  assert.equal(first.status, 200);
  assert.deepEqual([first.body.dataset, first.body.month], ['appointments', '2026-12']);
  const [name, text] = december.population;
  const second = await upload([name, gzipSync(text)]);
  assert.equal(second.body.run.files.filter(({ status }) => status === 'imported').length, 2);

  const correction = await upload(nhsFiles('2026-10', { scale: 1.1 })['online-consultations']);
  assert.match(correction.body.error, /already has this October 2026 file/);
  const changed = nhsFiles('2026-10', { scale: 1.1 }).telephony;
  const asked = await upload(changed);
  assert.deepEqual([asked.status, asked.body.canReplace], [409, true]);
  assert.equal((await upload(changed, { replace: true })).body.month, '2026-10');

  const unknown = await upload(['unknown.xlsx', text]);
  assert.deepEqual([unknown.status, unknown.body.needsDataset], [422, true]);
  assert.equal((await admin.call(fileHandler, { method: 'POST', body: { upload: 'x', parts: 1, fileName: 'a.csv' } })).status, 400);
  const missing = await admin.call(fileHandler, { method: 'POST', body: { upload: randomUUID(), parts: 2, fileName: 'a.csv' } });
  assert.match(missing.body.error, /Part of the file is missing/);
});
