import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import { Buffer } from 'node:buffer';
import { openAlerts } from '../api/_lib/alerts.js';
import { currentRelease, refreshCurrentRelease } from '../api/_lib/national/published.js';
import { listReleases, publishRelease } from '../api/_lib/national/store.js';
import { readZip } from '../api/_lib/releases/archive.js';
import { checkMonth } from '../api/_lib/releases/checks.js';
import { RELEASE_DATASET_IDS, datasetForFileName, monthInText, publicationPage, readTitle } from '../api/_lib/releases/datasets.js';
import { readDataFile, saveDataFile } from '../api/_lib/releases/importFile.js';
import { downloadFile, findFile, nhsAddress } from '../api/_lib/releases/nhsSite.js';
import { addDataFile, advanceRun, cancelRun, listRuns, openRun, publishRun, readRun, retryFile } from '../api/_lib/releases/runs.js';
import { readPublications, runScheduledCheck, wakeScheduledCheck } from '../api/_lib/releases/watch.js';
import { emailsDuring } from './helpers/emails.js';
import { importYearlyData } from './helpers/nationalData.js';
import { sampleCodes } from './helpers/nationalMonths.js';
import { nhsFiles, nhsWebsites, zip } from './helpers/nhsFiles.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const BEFORE = Date.parse('2027-01-02T09:00:00Z');
const RELEASE_DAY = '2027-01-07T09:30:00Z';
const ON_THE_DAY = Date.parse('2027-01-07T09:31:00Z');
const MINUTE = 60_000;

const november = nhsFiles('2026-11');
const releasesOf = (files, { month = '2026-11', isOut = true } = {}) => Object.entries(files).map(([dataset, file]) => ({
  dataset, month, file, isOut, at: dataset === 'workforce' ? '2026-12-17T09:30:00Z' : dataset === 'population' ? '2026-11-12T09:30:00Z' : RELEASE_DAY,
}));
const holdBack = (releases, ...datasets) => releases.map((release) => (
  datasets.includes(release.dataset) ? { ...release, isOut: false } : release
));

let db;
const check = (now, sites) => runScheduledCheck(db, { now, fetchImpl: sites.fetchImpl });
const save = (dataset, month, options) => {
  const [fileName, content] = nhsFiles(month, options)[dataset];
  return saveDataFile(db, readDataFile({ dataset, fileName, content }), { importedBy: 'tests' });
};
const turnOff = (setting) => db.query("INSERT INTO app.settings (key, value) VALUES ($1, 'false')", [setting]);
const releasedMonth = async () => (await currentRelease()).latestMonth;

before(async () => {
  db = await createTestDatabase();
  await importYearlyData(db);
  for (const dataset of RELEASE_DATASET_IDS) await save(dataset, '2026-10');
  await db.query("INSERT INTO app.users (email, role) VALUES ('helper@nhs.net', 'admin'), ('someone@nhs.net', 'user')");
  await publishRelease(db, { throughMonth: '2026-10', publishedBy: 'tests' });
});

// Every test starts with October 2026 on the dashboards and nothing under way.
beforeEach(async () => {
  await db.exec(`
    DELETE FROM national.import_runs; DELETE FROM national.publications; DELETE FROM app.alerts; DELETE FROM app.settings;
    DELETE FROM national.releases WHERE id > 1; UPDATE national.releases SET is_current = true;
    DELETE FROM national.dataset_months WHERE month > '2026-10-01'; DELETE FROM national.population WHERE month > '2026-10-01';`);
  db.cache.values.clear();
  await refreshCurrentRelease();
});

describe('recognising publications and files', () => {
  test('titles on GOV.UK give the dataset and month', () => {
    assert.deepEqual(readTitle('General Practice Workforce, 30 November 2026'), { dataset: 'workforce', month: '2026-11' });
    assert.deepEqual(readTitle('Patients Registered at a GP Practice, January 2027'), { dataset: 'population', month: '2027-01' });
    assert.equal(readTitle('Fit Notes Issued by GP Practices, England, September 2026'), null);
    assert.equal(readTitle('Appointments in General Practice'), null);
  });

  test('NHS page addresses, with the workforce one named after its last day', () => {
    assert.match(publicationPage('appointments', '2026-11'), /\/appointments-in-general-practice\/november-2026$/);
    assert.match(publicationPage('workforce', '2027-02'), /\/general-and-personal-medical-services\/28-february-2027$/);
  });

  test('file names as NHS England writes them', () => {
    const names = {
      'GPAD_Annex1_Practice_Level_Breakdown_Summary_November_2026.xlsx': 'appointments',
      'Cloud%20Based%20Telephony%20Publication%20Summary%20November%202026_v2.xlsx': 'telephony',
      'Submissions via Online Consultation Systems in General Practice - May 2025.xlsx': 'online-consultations',
      'GPWPracticeCSV.112026.zip': 'workforce',
      '1 General Practice – November 2026 Practice Level - Detailed.csv': 'workforce',
      'gp-reg-pat-prac-all.csv': 'population',
      '2 General Practice – November 2026 Practice Level - High level.csv': null,
      'gp-reg-pat-prac-sing-age-male.csv': null,
      'Appointments_GP_Daily_CSV_Nov_26.zip': null,
    };
    Object.entries(names).forEach(([name, dataset]) => assert.equal(datasetForFileName(name), dataset, name));
    assert.equal(monthInText('GPAD_Annex1_Summary_November_2026.xlsx'), '2026-11');
  });

  test('the right link is chosen when a page also links to an older file', () => {
    const html = ['October_2026', 'November_2026'].map((month) => (
      `<a href="https://files.digital.nhs.uk/A/GPAD_Annex1_Practice_Level_Breakdown_Summary_${month}.xlsx">File</a>`
    )).join('');
    assert.match(findFile('appointments', '2026-11', html, 'https://digital.nhs.uk/page').url, /November_2026/);
    assert.equal(findFile('telephony', '2026-11', html, 'https://digital.nhs.uk/page'), null);
  });
});

describe('opening files', () => {
  test('a file inside a ZIP, and nothing from a damaged one', () => {
    const [file] = readZip(zip([['folder/a.csv', 'one,two']]));
    assert.equal(file.name, 'folder/a.csv');
    assert.equal(file.read().toString(), 'one,two');
    assert.throws(() => readZip(Buffer.from('not a zip file at all, just text')), /damaged/);
    assert.throws(() => readZip(zip([['a.csv', 'x']]).subarray(0, 60)), /damaged/);
  });

  test('only NHS England’s own addresses are ever fetched', async () => {
    for (const address of ['http://files.digital.nhs.uk/a.xlsx', 'https://files.digital.nhs.uk.example.com/a.xlsx', 'https://user@digital.nhs.uk/', 'file:///etc/passwd', 'nonsense']) {
      assert.throws(() => nhsAddress(address), /not an address/, address);
    }
    const elsewhere = async () => new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest' } });
    await assert.rejects(downloadFile('https://files.digital.nhs.uk/a.xlsx', { fetchImpl: elsewhere }), /not an address/);
  });
});

describe('the scheduled check', () => {
  test('before release day it notes the dates and then leaves the database alone', async () => {
    const sites = nhsWebsites(releasesOf(november, { isOut: false }).map((release) => ({ ...release, at: RELEASE_DAY })));
    const first = await check(BEFORE, sites);
    assert.deepEqual([first.done, first.missing.length], [[], 5]);
    const [population] = await readPublications(db, '2026-11', BEFORE);
    assert.deepEqual([population.releaseAt, population.isOut, population.fileProblem], [Date.parse(RELEASE_DAY), false, null]);

    const asked = sites.requests.length;
    const unused = { query: () => assert.fail('The database was woken.') };
    assert.deepEqual(await runScheduledCheck(unused, { now: BEFORE + 60 * MINUTE, fetchImpl: sites.fetchImpl }), { idle: true });
    assert.equal(sites.requests.length, asked);
    // The dates are read again each day, and the morning itself is not slept through.
    assert.notEqual((await check(BEFORE + 25 * 60 * MINUTE, sites)).idle, true);
    await check(Date.parse('2027-01-07T08:00:00Z'), sites);
    assert.notEqual((await check(ON_THE_DAY, sites)).idle, true);
  });

  test('nothing is imported while any dataset is still to come', async (t) => {
    const sites = nhsWebsites(holdBack(releasesOf(november), 'telephony'));
    const { result, emails } = await emailsDuring(t, () => check(ON_THE_DAY, sites));
    assert.deepEqual(result.missing, ['telephony']);
    assert.deepEqual(result.done, []);
    assert.deepEqual(await listRuns(db), []);
    assert.deepEqual(emails, []);
    assert.equal(sites.requests.some((url) => url.includes('files.digital')), false);
    // It looks again a few minutes later rather than the next day.
    assert.equal((await check(ON_THE_DAY + 10 * MINUTE, sites)).idle, undefined);
  });

  test('once every dataset is out it imports, checks, publishes and tells administrators', async (t) => {
    const sites = nhsWebsites(releasesOf(november));
    const { result, emails } = await emailsDuring(t, () => check(ON_THE_DAY, sites));
    assert.deepEqual(result.done, [
      'imported population', 'imported telephony', 'imported online-consultations', 'imported workforce', 'imported appointments',
      'finished', 'published',
    ]);
    assert.equal(await releasedMonth(), '2026-11');
    const [run] = await listRuns(db);
    assert.deepEqual([run.status, run.trigger, run.files.every(({ status }) => status === 'imported')], ['published', 'automatic', true]);
    assert.equal(run.files.find(({ dataset }) => dataset === 'workforce').fileName, '1 General Practice – November 2026 Practice Level - Detailed.csv');
    assert.deepEqual(emails.map(({ subject }) => subject), ['November 2026 data is live on CAIP', 'November 2026 data is live on CAIP']);
    assert.match(emails[0].text, /Appointments \| 40 \| [\d,]+ \(\+0\.0%\) appointments/);
    assert.deepEqual(await openAlerts(db), []);
    const { rows: [action] } = await db.query('SELECT * FROM app.audit_log ORDER BY at DESC LIMIT 1');
    assert.deepEqual([action.action, action.target], ['Published national data', 'November 2026']);
  });

  test('figures that moved too far wait for an administrator, who is told once', async (t) => {
    const sites = nhsWebsites(releasesOf({ ...november, telephony: nhsFiles('2026-11', { scale: 3 }).telephony }));
    const { emails } = await emailsDuring(t, () => check(ON_THE_DAY, sites));
    const [run] = await listRuns(db);
    assert.equal(run.status, 'ready');
    assert.equal(await releasedMonth(), '2026-10');
    assert.equal(emails.length, 2);
    assert.match(emails[0].text, /Telephony \| Calls received \| 2,460,000 \(\+200\.0%\)/);

    await wakeScheduledCheck();
    assert.deepEqual((await emailsDuring(t, () => check(ON_THE_DAY + 60 * MINUTE, sites))).emails, []);
    assert.equal((await openAlerts(db)).length, 1);

    await publishRun(db, run.id, { admin: { id: null, email: 'owner@nhs.net' } });
    assert.equal(await releasedMonth(), '2026-11');
    assert.deepEqual(await openAlerts(db), []);
    await assert.rejects(publishRun(db, run.id, { publishedBy: 'tests' }), /not ready to publish/);
  });

  test('with automatic publishing off, a good month waits too', async (t) => {
    await turnOff('publishAutomatically');
    const { emails } = await emailsDuring(t, () => check(ON_THE_DAY, nhsWebsites(releasesOf(november))));
    assert.equal((await listRuns(db))[0].status, 'ready');
    assert.match(emails[0].text, /passed its checks/);
  });

  test('with automatic fetching off, administrators are told and nothing is fetched', async (t) => {
    await turnOff('fetchAutomatically');
    const sites = nhsWebsites(releasesOf(november));
    const { emails } = await emailsDuring(t, () => check(ON_THE_DAY, sites));
    assert.deepEqual(await listRuns(db), []);
    assert.equal(emails[0].subject, 'November 2026 data is ready to fetch');
  });

  test('a month an administrator cancelled is not started again', async (t) => {
    await turnOff('publishAutomatically');
    const sites = nhsWebsites(releasesOf(november));
    await emailsDuring(t, () => check(ON_THE_DAY, sites));
    await cancelRun(db, (await listRuns(db))[0].id);
    await wakeScheduledCheck();
    assert.deepEqual((await emailsDuring(t, () => check(ON_THE_DAY + MINUTE, sites))).result.done, []);
  });

  test('a file that cannot be read stops the month and is reported once', async (t) => {
    const broken = { ...november, appointments: [november.appointments[0], Buffer.from('<html>Sorry</html>')] };
    const sites = nhsWebsites(releasesOf(broken));
    const { result, emails } = await emailsDuring(t, () => check(ON_THE_DAY, sites));
    assert.equal(result.done.at(-1), 'failed appointments');
    assert.equal(emails[0].subject, 'November 2026 data: a file could not be imported');
    const [run] = await listRuns(db);
    assert.deepEqual([run.status, run.files.at(-1).status], ['fetching', 'failed']);
    assert.match(run.files.at(-1).problem, /could not be read as appointments data/);

    // NHS England puts it right, and an administrator asks for another go.
    sites.releases.find(({ dataset }) => dataset === 'appointments').file = november.appointments;
    await retryFile(db, run.id, 'appointments');
    await wakeScheduledCheck();
    await emailsDuring(t, () => check(ON_THE_DAY + 30 * MINUTE, sites));
    assert.equal(await releasedMonth(), '2026-11');
  });

  test('a download that fails is tried three times before giving up', async (t) => {
    const sites = nhsWebsites(releasesOf(november));
    const flaky = { fetchImpl: async (url) => (String(url).includes('Telephony') ? new Response('', { status: 503 }) : sites.fetchImpl(url)) };
    for (const [attempt, expected] of ['postponed telephony', 'postponed telephony', 'failed telephony'].entries()) {
      const { result } = await emailsDuring(t, () => check(ON_THE_DAY + attempt * 10 * MINUTE, flaky));
      assert.ok(result.done.includes(expected), `${attempt}: ${result.done}`);
    }
  });
});

describe('when NHS England’s website turns CAIP away', () => {
  test('administrators are asked for the files, and adding them finishes the month', async (t) => {
    const sites = nhsWebsites(releasesOf(november), { refuses: true });
    const { emails } = await emailsDuring(t, () => check(ON_THE_DAY, sites));
    assert.equal(emails[0].subject, 'November 2026 data is out: please add the files');
    assert.match(emails[0].text, /Workforce \| NHS England page https:\/\/digital\.nhs\.uk\/.*\/30-november-2026/);
    const pages = () => sites.requests.filter((url) => url.startsWith('https://digital.')).length;
    const asked = pages();
    await check(ON_THE_DAY + 30 * MINUTE, sites);
    assert.equal(pages(), asked, 'A page that refused was asked again too soon.');

    let added;
    for (const dataset of ['workforce', 'population', 'appointments', 'telephony', 'online-consultations']) {
      const [fileName, content] = november[dataset];
      added = await addDataFile(db, { fileName, content, addedBy: 'helper@nhs.net' });
      assert.deepEqual([added.dataset, added.month], [dataset, '2026-11']);
    }
    assert.equal((await advanceRun(db, added.runId, { by: 'helper@nhs.net' })).did, 'finished');
    assert.equal((await advanceRun(db, added.runId, { by: 'helper@nhs.net' })).did, 'published');
    assert.equal(await releasedMonth(), '2026-11');
  });
});

describe('files added by hand', () => {
  const add = (dataset, { month = '2026-11', options, ...rest } = {}) => {
    const [fileName, content] = nhsFiles(month, options)[dataset];
    return addDataFile(db, { fileName, content, addedBy: 'owner@nhs.net', ...rest });
  };

  test('telephony needs its list sizes first', async () => {
    await assert.rejects(add('telephony'), /needs the patient list sizes for November 2026/);
    const [run] = await listRuns(db);
    assert.equal(run.files.find(({ dataset }) => dataset === 'telephony').status, 'failed');
    await add('population');
    await add('telephony');
    assert.equal((await readRun(db, run.id)).files.filter(({ status }) => status === 'imported').length, 2);
  });

  test('new list sizes ask for telephony again', async () => {
    await add('population');
    const { runId } = await add('telephony');
    await add('population', { options: { codes: sampleCodes(41) } });
    const telephony = (await readRun(db, runId)).files.find(({ dataset }) => dataset === 'telephony');
    assert.equal(telephony.status, 'waiting');
    assert.match(telephony.problem, /list sizes have changed/);
  });

  test('correcting published list sizes can reuse the same telephony workbook once', async (t) => {
    const month = '2026-10';
    t.after(async () => {
      await save('population', month);
      await save('telephony', month);
    });
    await assert.rejects(add('telephony', { month }), /already has this October 2026 file/);
    const options = { codes: sampleCodes(40).reverse() };
    const { runId } = await add('population', { month, options, replace: true });
    await assert.rejects(add('telephony', { month, options: { scale: 1.1 } }), { status: 409 });
    assert.equal((await add('telephony', { month })).runId, runId);
    const { rows: [practice] } = await db.query(
      "SELECT list_size FROM national.telephony WHERE month = '2026-10-01' AND ods_code = 'A00001'",
    );
    assert.equal(practice.list_size, 7040);
    await assert.rejects(add('telephony', { month }), /already has this October 2026 file/);
    assert.equal((await advanceRun(db, runId, { by: 'owner@nhs.net' })).did, 'finished');
    assert.equal((await advanceRun(db, runId, { by: 'owner@nhs.net' })).did, null);
    assert.equal((await readRun(db, runId)).status, 'ready');
  });

  test('a month too far ahead, a file already held and an unknown file are turned down', async () => {
    await assert.rejects(add('workforce', { month: '2026-12' }), /is for December 2026\. November 2026 has to come first/);
    await assert.rejects(add('appointments', { month: '2026-10' }), /already has this October 2026 file/);
    await assert.rejects(addDataFile(db, { fileName: 'Book1.xlsx', content: Buffer.from('x'), addedBy: 'x' }), /does not recognise Book1\.xlsx/);
    await assert.rejects(
      addDataFile(db, { dataset: 'workforce', fileName: 'staff.csv', content: Buffer.from('PRAC_CODE\nA00001'), addedBy: 'x' }),
      /does not say which month/,
    );
    assert.deepEqual(await listRuns(db), []);
  });

  test('a corrected older month has to be confirmed, then waits to be published', async (t) => {
    t.after(() => save('appointments', '2026-10'));
    const options = { scale: 1.1 };
    await assert.rejects(add('appointments', { month: '2026-10', options }), (error) => error.status === 409 && /from a different file/.test(error.message));
    const { runId } = await add('appointments', { month: '2026-10', options, replace: true });
    await advanceRun(db, runId, { by: 'owner@nhs.net' });
    assert.equal((await advanceRun(db, runId, { by: 'owner@nhs.net' })).did, null, 'A correction published itself.');
    await assert.rejects(cancelRun(db, runId), /already been replaced/);

    const before = await currentRelease();
    await publishRun(db, runId, { admin: { id: null, email: 'owner@nhs.net' } });
    const after = await currentRelease();
    assert.equal(after.latestMonth, '2026-10');
    assert.notEqual(after.indexes.appointments, before.indexes.appointments);
    assert.equal(after.indexes.telephony.length, before.indexes.telephony.length);
    assert.equal((await listReleases(db))[0].note, 'October 2026 brought up to date');
  });
});

describe('sharing the work', () => {
  const start = async () => {
    const sites = nhsWebsites(releasesOf(november));
    await turnOff('fetchAutomatically');
    await check(ON_THE_DAY, sites);
    return { sites, runId: await openRun(db, { month: '2026-11', trigger: 'manual', startedBy: 'owner@nhs.net' }) };
  };

  test('two workers never take the same file, and telephony waits for the list sizes', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { sites, runId } = await start();
    const steps = await Promise.all([1, 2, 3].map(() => advanceRun(db, runId, { by: 'x', fetchImpl: sites.fetchImpl })));
    assert.equal(new Set(steps.map(({ dataset }) => dataset)).size, 3);
    assert.equal(steps.some(({ dataset }) => dataset === 'telephony'), false);
    assert.equal(await openRun(db, { month: '2026-11', trigger: 'automatic', startedBy: 'y' }), runId);
  });

  test('a file abandoned part-way is picked up again, but not for ever', async (t) => {
    t.mock.method(console, 'log', () => {});
    const { sites, runId } = await start();
    const abandon = (attempts) => db.query(
      "UPDATE national.import_files SET status = 'working', attempts = $2, updated_at = now() - interval '7 minutes' WHERE run_id = $1 AND dataset = 'population'",
      [runId, attempts],
    );
    await abandon(1);
    assert.deepEqual(await advanceRun(db, runId, { by: 'x', fetchImpl: sites.fetchImpl }), { did: 'imported', dataset: 'population' });
    await abandon(3);
    await advanceRun(db, runId, { by: 'x', fetchImpl: sites.fetchImpl });
    const [population] = (await readRun(db, runId)).files;
    assert.deepEqual([population.status, population.attempts], ['failed', 3]);
  });
});

test('checks compare with the month before, in percent or percentage points', async () => {
  await save('appointments', '2026-11', { scale: 1.2, codes: sampleCodes(39) });
  const checks = Object.fromEntries((await checkMonth(db, 'appointments', '2026-11')).map((item) => [item.name, item]));
  assert.equal(checks.Practices.change.toFixed(3), '-2.500');
  assert.equal(checks.Practices.ok, false);
  assert.ok(Math.abs(checks.Appointments.change - 14) < 0.5);
  assert.equal(checks.Appointments.ok, true);
  assert.ok(Math.abs(checks['With a GP'].change) < 0.01);
  assert.equal(checks['Last month’s practices still there'].value, 97.5);
});
