import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import process from 'node:process';
import databaseHandler from '../api/admin/database.js';
import healthTick from '../api/health-tick.js';
import { openAlerts, pastAlerts } from '../api/_lib/alerts.js';
import { scheduledJob } from '../api/_lib/cron.js';
import { createNeonDatabase, setDatabase } from '../api/_lib/db/client.js';
import { clearTrouble, isTroubleNoted, noteFault, noteTrouble, readFault } from '../api/_lib/health/faults.js';
import { checkHealth, runScheduledHealthCheck } from '../api/_lib/health/monitor.js';
import { currentRelease, refreshCurrentRelease } from '../api/_lib/national/published.js';
import { publishRelease } from '../api/_lib/national/store.js';
import { RELEASE_DATASET_IDS } from '../api/_lib/releases/datasets.js';
import { readDataFile, saveDataFile } from '../api/_lib/releases/importFile.js';
import { REFUSED } from '../api/_lib/releases/nhsSite.js';
import { emailsDuring } from './helpers/emails.js';
import { importYearlyData } from './helpers/nationalData.js';
import { nhsFiles } from './helpers/nhsFiles.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const NOW = Date.parse('2027-01-15T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;
const OWNER = 'jason.gomez@nhs.net';
const ADMINISTRATORS = ['helper@nhs.net', OWNER];
const ENV = { NEON_API_KEY: 'test-key', NEON_PROJECT_ID: 'example-project-1' };

/** Neon's API and NHS England's website, as the checks see them. */
function internet({ computeHours = 10, transferBytes = GB, storageLimit = 50 * GB, subscription = 'free_v3', neonStatus = 200, nhsStatus = 206 } = {}) {
  return async (address, { headers }) => {
    const { hostname, pathname } = new URL(address);
    if (hostname === 'files.digital.nhs.uk') {
      assert.equal(headers.Range, 'bytes=0-0');
      return new Response(nhsStatus === 206 ? 'x' : null, { status: nhsStatus });
    }
    assert.equal(hostname + pathname, 'console.neon.tech/api/v2/projects/example-project-1');
    assert.equal(headers.Authorization, 'Bearer test-key');
    return Response.json({ project: {
      compute_time_seconds: computeHours * 3600, data_transfer_bytes: Math.round(transferBytes), branch_logical_size_limit_bytes: storageLimit,
      consumption_period_start: '2027-01-01T00:00:00Z', consumption_period_end: '2027-02-01T00:00:00Z', owner: { subscription_type: subscription },
    } }, { status: neonStatus });
  };
}

let db;
const check = async ({ now = NOW, env = ENV, ...sites } = {}) => {
  const { status, results } = await checkHealth(db, { trigger: 'tests', now, env, fetchImpl: internet(sites) });
  return { status, ...Object.fromEntries(results.map((result) => [result.id, result])) };
};
const scheduled = (database, now, sites) => runScheduledHealthCheck(database, { now, env: ENV, fetchImpl: internet(sites) });

before(async () => {
  db = await createTestDatabase();
  await importYearlyData(db);
  const october = nhsFiles('2026-10');
  for (const dataset of RELEASE_DATASET_IDS) {
    const [fileName, content] = october[dataset];
    await saveDataFile(db, readDataFile({ dataset, fileName, content }), { importedBy: 'tests' });
  }
  await publishRelease(db, { throughMonth: '2026-10', publishedBy: 'tests' });
  await db.query("INSERT INTO app.users (email, role) VALUES ('helper@nhs.net', 'admin'), ('someone@nhs.net', 'user')");
});

beforeEach(async () => {
  await db.exec('DELETE FROM app.health_checks; DELETE FROM app.alerts; DELETE FROM app.settings; DELETE FROM national.publications');
  db.cache.values.clear();
  await clearTrouble();
  await refreshCurrentRelease();
});

describe('what is checked', () => {
  test('a healthy site', async () => {
    await db.query(`INSERT INTO national.publications (dataset, month, title, page_url, file_url)
      VALUES ('telephony', '2026-11-01', 'Telephony', 'https://digital.nhs.uk/page', 'https://files.digital.nhs.uk/a.xlsx')`);
    const found = await check();
    assert.equal(found.status, 'ok');
    assert.deepEqual(Object.values(found).filter((result) => result.id && result.status !== 'ok'), []);
    assert.match(found.plan.summary, /^Free plan\. This month’s use is counted until 1 Feb 2027/);
    assert.match(found.compute.summary, /^10 hours of 100 hours used this month\.$/);
    assert.equal(found.transfer.reading, '1 GB of 5 GB');
    assert.match(found['national-data'].summary, /^October 2026 is on the dashboards, with all \d+ files in place\.$/);
    assert.match(found['nhs-website'].summary, /download its files/);
    assert.equal(found.cost, undefined);
    const { rows: [saved] } = await db.query('SELECT status, trigger, compute_seconds, transfer_bytes, storage_bytes > 0 AS sized FROM app.health_checks');
    assert.deepEqual(saved, { status: 'ok', trigger: 'tests', compute_seconds: 36_000, transfer_bytes: GB, sized: true });
  });

  test('storage filling up', async () => {
    const { storage: { used } } = await check();
    const warned = await check({ storageLimit: used / 0.8 });
    assert.equal(warned.storage.status, 'warning');
    assert.match(warned.storage.advice, /Launch plan/);
    assert.equal((await check({ storageLimit: used / 0.95 })).storage.status, 'critical');
  });

  test('an allowance that will run out before the month does', async () => {
    await check({ now: NOW - 3 * DAY, computeHours: 30, transferBytes: GB });
    const found = await check({ computeHours: 60, transferBytes: 1.1 * GB });
    // Ten hours a day leaves four days.
    assert.equal(found.compute.status, 'warning');
    assert.match(found.compute.summary, /runs out on 19 Jan 2027, and the database then stops until the month ends\.$/);
    assert.equal(found.transfer.status, 'ok');
    assert.match(found.transfer.summary, /Heading for about 1\.6 GB by the end of the month/);
    assert.equal((await check({ computeHours: 91 })).compute.status, 'critical');
  });

  test('a paid plan has a cost instead of limits', async () => {
    const found = await check({ subscription: 'launch_v3', computeHours: 150 });
    assert.equal(found.compute.status, 'ok');
    assert.equal(found.compute.limit, undefined);
    assert.match(found.cost.summary, /^About \$1[56]\.\d\d so far this month/);
    assert.equal((await check({ subscription: 'launch_v3', computeHours: 300 })).cost.status, 'warning');
  });

  test('without a key, or with one Neon refuses', async () => {
    const without = await check({ env: {} });
    assert.deepEqual([without.status, without.plan.status, without.compute.status], ['ok', 'unknown', 'unknown']);
    const refused = await check({ neonStatus: 401 });
    assert.equal(refused.plan.status, 'warning');
    assert.match(refused.plan.summary, /did not accept the API key/);
    assert.equal((await check({ neonStatus: 500 })).plan.status, 'unknown');
  });

  test('a missing file, and an older release still on show', async () => {
    const release = await currentRelease();
    db.cache.values.set('national:release', JSON.stringify({ at: Date.now(), value: { ...release, id: 99 } }));
    assert.match((await check())['national-data'].summary, /An older copy was still being shown/);
    assert.equal((await currentRelease()).id, release.id);

    await db.exec("UPDATE national.files SET path = 'away/' || path WHERE dataset = 'telephony'");
    const found = await check();
    await db.exec("UPDATE national.files SET path = replace(path, 'away/', '') WHERE dataset = 'telephony'");
    assert.equal(found['national-data'].status, 'critical');
    assert.match(found['national-data'].summary, /files are missing, starting with/);
  });

  test('NHS England’s website turning CAIP away', async () => {
    const publish = (month, url, problem) => db.query(
      `INSERT INTO national.publications (dataset, month, title, page_url, file_url, file_problem)
       VALUES ('telephony', $1, 'Telephony', 'https://digital.nhs.uk/page', $2, $3)`, [month, url, problem],
    );
    assert.equal((await check())['nhs-website'].status, 'unknown');
    await publish('2026-11-01', 'https://files.digital.nhs.uk/a.xlsx', null);
    assert.equal((await check({ nhsStatus: 403 }))['nhs-website'].status, 'warning');
    assert.equal((await check({ nhsStatus: 500 }))['nhs-website'].status, 'unknown');
    await publish('2026-12-01', null, REFUSED);
    assert.match((await check())['nhs-website'].advice, /National data page/);
  });

  test('wrong codes tried on an administrator', async () => {
    const guess = (email, attempts) => db.query(
      "INSERT INTO app.sign_in_codes (email, code_hash, expires_at, failed_attempts) VALUES ($1, 'x', now(), $2)", [email, attempts],
    );
    await guess(OWNER, 2);
    await guess('someone@nhs.net', 5);
    assert.equal((await check())['sign-in'].status, 'ok');
    await guess(OWNER, 5);
    await guess(OWNER, 5);
    assert.match((await check())['sign-in'].summary, /jason\.gomez@nhs\.net \(2 times\)/);
    await db.query('DELETE FROM app.sign_in_codes');
  });

  test('an email service turning email away', async (t) => {
    const keys = { EMAIL_LOG_ONLY: '', RESEND_API_KEY: 'a', BREVO_API_KEY: 'b' };
    const before = Object.fromEntries(Object.keys(keys).map((name) => [name, process.env[name]]));
    const restore = () => Object.entries(before).forEach(([name, value]) => {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    });
    t.after(restore);
    Object.assign(process.env, keys);
    // Nothing may leave this computer.
    t.mock.method(globalThis, 'fetch', async () => Response.json({}));
    assert.match((await check()).email.summary, /^Resend sends CAIP’s email, and Brevo takes over/);
    await noteFault('email:resend', 'Resend send failed (429): You have reached your daily email sending quota.');
    const found = await check();
    assert.equal(found.email.status, 'warning');
    assert.match(found.email.summary, /^Resend has turned email away once, last at .*daily email sending quota\.$/);
    await noteFault('email:brevo', 'Brevo send failed (401): Key not found');
    assert.equal((await check()).email.status, 'critical');
  });
});

describe('telling administrators', () => {
  test('once when something starts, again when it gets worse, and not when it ends', async (t) => {
    const at = (computeHours) => emailsDuring(t, () => check({ computeHours }));
    const first = await at(80);
    assert.deepEqual(first.emails.map(({ to }) => to).sort(), ADMINISTRATORS);
    assert.equal(first.emails[0].subject, 'CAIP needs attention: Compute hours');
    assert.match(first.emails[0].text, /80 hours of 100 hours used this month/);
    assert.match(first.emails[0].text, /caip\.app\/admin\/database/);
    assert.deepEqual((await at(82)).emails, []);
    assert.equal((await at(92)).emails.length, 2);
    assert.deepEqual((await openAlerts(db)).map(({ key, level }) => [key, level]), [['health:compute', 'critical']]);
    assert.deepEqual((await at(5)).emails, []);
    assert.deepEqual(await openAlerts(db), []);
    assert.match((await pastAlerts(db))[0].message, /^Compute hours: 92 hours/);
    assert.equal((await at(80)).emails.length, 2);
  });

  test('not knowing is neither a new problem nor the end of one', async (t) => {
    await emailsDuring(t, () => check({ computeHours: 95 }));
    await check({ env: {} });
    assert.equal((await openAlerts(db)).length, 1);
  });
});

describe('the schedule', () => {
  const asleep = { query: async () => assert.fail('The database was woken.') };

  test('checks every six hours, and leaves the database alone in between', async () => {
    await db.query("INSERT INTO app.sign_in_codes (email, code_hash, expires_at) VALUES ('old@nhs.net', 'x', now() - interval '2 days')");
    const first = await scheduled(db, NOW);
    assert.equal(first.status, 'ok');
    assert.equal(first.removed, 1);
    assert.deepEqual(await scheduled(asleep, NOW + 5.5 * HOUR), { idle: true });
    assert.equal((await scheduled(db, NOW + 6 * HOUR - 1000)).status, 'ok');
  });

  test('sooner when a job has failed twice running', async (t) => {
    t.mock.method(console, 'error', () => {});
    process.env.CRON_SECRET = 'secret';
    const cron = createBrowser();
    const call = (handler) => cron.call(handler, { headers: { authorization: 'Bearer secret' } });
    await scheduled(db, NOW);
    let isBroken = true;
    const job = scheduledJob('data-release', async () => {
      if (isBroken) throw new Error('GOV.UK changed its lists.');
      return { idle: true };
    });
    assert.equal((await cron.call(job)).status, 401);
    assert.equal((await call(job)).status, 500);
    assert.deepEqual(await scheduled(asleep, NOW + HOUR), { idle: true });
    await call(job);
    const { result, emails } = await emailsDuring(t, () => scheduled(db, NOW + HOUR));
    assert.deepEqual(result.attention, ['jobs']);
    assert.match(emails[0].text, /The national data check has failed 2 times since .*: GOV\.UK changed its lists\./);
    isBroken = false;
    assert.equal((await call(job)).status, 200);
    assert.equal(await readFault('job:data-release'), null);
  });

  test('the address is for the scheduler only', async () => {
    assert.equal((await createBrowser().call(healthTick)).status, 401);
  });
});

describe('when the database is out of reach', () => {
  const broken = (error) => ({ query: async () => { throw error; } });
  const unreachable = broken(new Error('Error connecting to database: TypeError: fetch failed'));
  const suspended = broken(new Error('Server error (HTTP status 402): Your project has exceeded the compute time quota.'));

  test('administrators are told if it lasts, once a day, and when it is back', async (t) => {
    await scheduled(db, NOW - DAY);
    const at = (database, now) => emailsDuring(t, () => scheduled(database, now));
    assert.deepEqual((await at(unreachable, NOW)).emails, []);
    const { result, emails } = await at(unreachable, NOW + HOUR / 2);
    assert.equal(result.status, 'out of reach');
    assert.deepEqual(emails.map(({ to }) => to).sort(), ADMINISTRATORS);
    assert.match(emails[0].text, /could not be reached at 15 Jan 2027, 12:00 and still cannot be/);
    assert.deepEqual((await at(unreachable, NOW + HOUR)).emails, []);
    assert.equal((await at(unreachable, NOW + DAY + HOUR)).emails.length, 2);
    assert.equal((await at(db, NOW + 2 * DAY)).emails[0].subject, 'CAIP’s database is working again');
    assert.deepEqual((await at(db, NOW + 3 * DAY)).emails, []);
  });

  test('at once if Neon has suspended it', async (t) => {
    await scheduled(db, NOW - DAY);
    const { emails } = await emailsDuring(t, () => scheduled(suspended, NOW));
    assert.equal(emails[0].subject, 'CAIP’s database has been suspended by Neon');
  });

  test('a fault in CAIP itself is not taken for an outage', async () => {
    const mistaken = broken(Object.assign(new Error('column "x" does not exist'), { code: '42703' }));
    await assert.rejects(scheduled(mistaken, NOW), /does not exist/);
  });

  test('the first visitor to notice brings the next check forward', async (t) => {
    const { neonConfig } = await import('@neondatabase/serverless');
    const answer = neonConfig.fetchFunction;
    t.after(() => { neonConfig.fetchFunction = answer; });
    const real = createNeonDatabase('postgresql://test:test@down.local/caip', { retryDelays: [], onDown: noteTrouble });
    neonConfig.fetchFunction = async () => new Response('{"message":"no such table","code":"42P01"}', { status: 400 });
    await assert.rejects(real.query('SELECT 1'));
    assert.equal(await isTroubleNoted(), false);
    neonConfig.fetchFunction = async () => new Response('exceeded the data transfer quota', { status: 402 });
    await assert.rejects(real.query('SELECT 1'));
    assert.equal(await isTroubleNoted(), true);
  });
});

test('the portal', async () => {
  const admin = await signedInBrowser(db, 'helper@nhs.net');
  const visitor = await signedInBrowser(db, 'someone@nhs.net');
  assert.equal((await visitor.call(databaseHandler)).status, 403);
  const empty = await admin.call(databaseHandler);
  assert.equal(empty.body.latest, null);
  const { status, body } = await admin.call(databaseHandler, { method: 'POST' });
  assert.equal(status, 200);
  assert.equal(body.latest.trigger, 'helper@nhs.net');
  assert.deepEqual(body.emailed, [OWNER, 'helper@nhs.net']);
  assert.equal(body.hasNeonKey, false);
  assert.ok(body.tables.length > 0);
  for (const { name, about } of body.tables) assert.ok(about?.trim(), name);
  setDatabase({ query: async () => { throw new Error('fetch failed'); } });
  const broken = await admin.call(databaseHandler);
  setDatabase(db);
  assert.equal(broken.status, 503);
});
