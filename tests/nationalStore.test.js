import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, randomBytes } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import handler from '../api/national-data.js';
import { publishedFile, refreshCurrentRelease } from '../api/_lib/national/published.js';
import { parseQofYear } from '../api/_lib/national/qof.js';
import {
  importMonth, importPopulation, listMonths, listReleases, publishRelease, readCurrentRelease, readSnapshot, restoreRelease,
  saveWorkforceDefinitions,
} from '../api/_lib/national/store.js';
import { buildSnapshot } from '../api/_lib/national/files.js';
import { MAKERS, importAll, importOne, importYearlyData, importedBy } from './helpers/nationalData.js';
import { SAMPLE_CODES, appointmentsMonth, populationPractices, sampleSource } from './helpers/nationalMonths.js';
import { createTestDatabase } from './helpers/testDatabase.js';

let db;

const get = async (file, headers = { 'accept-encoding': 'gzip, br' }, method = 'GET') => {
  const response = { headers: {}, statusCode: 0, body: null };
  const res = {
    setHeader(name, value) { response.headers[name.toLowerCase()] = value; },
    status(code) { response.statusCode = code; return res; },
    json(value) { response.body = value; return res; },
    end(value) { response.body = value; return res; },
    set statusCode(code) { response.statusCode = code; },
  };
  await handler({ method, headers, query: { file } }, res);
  return response;
};

before(async () => {
  db = await createTestDatabase();
  await importYearlyData(db);
  await importAll(db, '2026-05');
});

test('telephony cannot be imported before its list sizes', async () => {
  await assert.rejects(importOne(db, 'telephony', '2026-07'), /needs the patient list sizes for July 2026/);
});

test('a month reads back exactly as imported', async () => {
  for (const [dataset, make] of Object.entries(MAKERS)) {
    const enrichment = { populationByOds: new Map(populationPractices().map((row) => [row.odsCode, row.patients])) };
    const expected = buildSnapshot(dataset, make('May 2026'), dataset === 'telephony' ? enrichment : {});
    assert.equal(JSON.stringify(await readSnapshot(db, dataset, '2026-05')), JSON.stringify(expected), dataset);
  }
  assert.equal(await readSnapshot(db, 'telephony', '2020-01'), null);
});

test('people can look for the practice, PCN or ICB they work for', async () => {
  const { body, headers } = await get('organisations.json');
  assert.deepEqual(JSON.parse(body), {
    practice: SAMPLE_CODES.map((code, index) => [code, `${code} SURGERY`, `AA${index + 1} 1AA`]),
    pcn: [['U00001', 'EXAMPLE PCN', 'Example ICB']],
    icb: [['QAA', 'Example ICB']],
  });
  assert.match(headers['vercel-cdn-cache-control'], /stale-while-revalidate/);
});

test('nothing is public until it is published', async () => {
  assert.equal(await readCurrentRelease(db), null);
  assert.equal((await get('v2/telephony/index.json')).statusCode, 404);
  assert.ok((await listMonths(db)).every((row) => row.ready && !row.published));
});

test('publishing puts every dataset live together', async () => {
  const release = await publishRelease(db, { throughMonth: '2026-05', publishedBy: 'tests', generatedAt: '2026-07-01T09:30:00.000Z' });
  assert.equal(release.latestMonth, '2026-05');
  await refreshCurrentRelease();

  const manifest = JSON.parse((await get('v2/manifest.json')).body);
  assert.deepEqual(
    Object.keys(manifest.datasets),
    ['appointments', 'telephony', 'online-consultations', 'workforce', 'qof', 'population'],
  );
  for (const [dataset, entry] of Object.entries(manifest.datasets)) {
    const { body, headers, statusCode } = await get(`v2/${dataset}/index.json`);
    assert.equal(statusCode, 200);
    assert.match(headers['cache-control'], /max-age=0, must-revalidate/);
    assert.match(headers['vercel-cdn-cache-control'], /stale-if-error/);
    assert.equal(createHash('sha256').update(body).digest('hex'), entry.indexSha256, dataset);
    assert.equal(JSON.parse(body).generatedAt, '2026-07-01T09:30:00.000Z');
  }
  assert.ok((await listMonths(db)).every((row) => row.published));
});

test('every file an index lists can be downloaded and matches its description', async () => {
  const { indexes } = await readCurrentRelease(db);
  const descriptors = [];
  const collect = (value) => {
    if (value?.url && value.sha256) descriptors.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  Object.values(indexes).forEach((text) => collect(JSON.parse(text)));
  assert.equal(descriptors.length, 7 + 1 + 1 + 1);

  for (const descriptor of descriptors) {
    const response = await get(descriptor.url.replace('/data/', ''));
    assert.equal(response.statusCode, 200, descriptor.url);
    assert.equal(response.headers['content-encoding'], 'br');
    assert.match(response.headers['cache-control'], /immutable/);
    const text = brotliDecompressSync(response.body).toString('utf8');
    assert.equal(Buffer.byteLength(text), descriptor.bytes);
    assert.equal(createHash('sha256').update(text).digest('hex'), descriptor.sha256);
  }
});

test('the newest month cannot be published while one dataset is missing', async () => {
  await importPopulation(db, { month: '2026-06', practices: populationPractices(), source: sampleSource('pop.csv'), importedBy });
  for (const dataset of ['telephony', 'online-consultations', 'appointments']) await importOne(db, dataset, '2026-06');
  await assert.rejects(
    publishRelease(db, { throughMonth: '2026-06', publishedBy: 'tests' }),
    /June 2026 workforce data has not been imported yet/,
  );
  assert.equal((await readCurrentRelease(db)).latestMonth, '2026-05');

  await importOne(db, 'workforce', '2026-06');
  await publishRelease(db, { throughMonth: '2026-06', publishedBy: 'tests' });
  const index = JSON.parse((await readCurrentRelease(db)).indexes.appointments);
  assert.deepEqual(index.months.map((entry) => entry.id), ['2026-05', '2026-06']);
});

test('a release can be undone and redone, and history is never dropped by accident', async () => {
  const releases = await listReleases(db);
  const [latest, earlier] = releases;
  await restoreRelease(db, earlier.id);
  assert.equal((await readCurrentRelease(db)).latestMonth, '2026-05');
  assert.deepEqual((await listReleases(db)).filter((release) => release.is_current).map((release) => release.id), [earlier.id]);
  await restoreRelease(db, latest.id);
  await assert.rejects(
    publishRelease(db, { throughMonth: '2026-05', publishedBy: 'tests' }),
    /would remove June 2026/,
  );
  await assert.rejects(restoreRelease(db, 99999), /does not exist/);
});

test('importing a corrected month replaces it, and the old files stay for anyone mid-visit', async () => {
  const before = JSON.parse((await readCurrentRelease(db)).indexes.telephony).months.at(-1);
  await importOne(db, 'telephony', '2026-06', { scale: 2 });
  await publishRelease(db, { throughMonth: '2026-06', publishedBy: 'tests', note: 'Corrected telephony' });
  const after = JSON.parse((await readCurrentRelease(db)).indexes.telephony).months.at(-1);
  assert.notEqual(after.trend.sha256, before.trend.sha256);
  assert.equal(after.trend.records, SAMPLE_CODES.length);
  assert.ok(await publishedFile(before.trend.url.replace('/data/', '')));
});

test('an appointments month with a whole table missing is refused', async () => {
  const monthData = appointmentsMonth('June 2026');
  [monthData.national, ...monthData.practices].forEach((record) => { record.bookingWait = null; });
  await assert.rejects(
    importMonth(db, { dataset: 'appointments', monthData, source: sampleSource('gpad.xlsx'), importedBy }),
    /June 2026 appointments are missing: bookingWait/,
  );
});

test('a month with a repeated practice is refused and changes nothing', async () => {
  const held = JSON.stringify(await readSnapshot(db, 'telephony', '2026-06'));
  await assert.rejects(importOne(db, 'telephony', '2026-06', { codes: ['A00001', 'A00001'] }), /duplicate ODS code/);
  await assert.rejects(importOne(db, 'appointments', '2026-06', { codes: ['A00001', 'A00001'] }));
  assert.equal(JSON.stringify(await readSnapshot(db, 'telephony', '2026-06')), held);
});

test('QOF results, the practice list and the workforce definitions are served too', async () => {
  const qof = JSON.parse((await get('v2/qof/index.json')).body);
  assert.deepEqual(qof.years.map((year) => year.id), ['2024-25', '2025-26']);
  const shard = JSON.parse(brotliDecompressSync((await get(qof.shards['00A'].url.replace('/data/', ''))).body));
  assert.equal(shard.practices.A00001[0].at(-1), 18.75);
  assert.equal(shard.practices.A00001[0][1][11], null);

  const list = JSON.parse((await get('v2/population/index.json')).body);
  const practices = JSON.parse(brotliDecompressSync((await get(list.practices.url.replace('/data/', ''))).body));
  assert.deepEqual(practices.practices[0], ['A00001', 'AA1 1AA', 7001]);

  assert.equal((await get('workforce-definitions.json')).statusCode, 404);
  db.cache.values.clear();
  await saveWorkforceDefinitions(db, { columns: [{ name: 'TOTAL_GP_FTE' }] });
  const definitions = await get('workforce-definitions.json');
  assert.deepEqual(JSON.parse(brotliDecompressSync(definitions.body)), { columns: [{ name: 'TOTAL_GP_FTE' }] });
  assert.match(definitions.headers['cache-control'], /must-revalidate/);
});

test('unknown addresses and methods are refused without touching the database', async () => {
  for (const file of ['', 'v2/telephony/trends/2026-06.json', '../secrets', 'v2/nothing/index.json', 'v2/telephony/trends/2026-06.ffffffffffff.json']) {
    const response = await get(file);
    assert.equal(response.statusCode, 404, file);
    assert.equal(response.headers['cache-control'], 'no-store');
  }
  assert.equal((await get('v2/manifest.json', {}, 'POST')).statusCode, 405);
});

test('published data stays up when the database is down', async () => {
  const { indexes } = await readCurrentRelease(db);
  const file = JSON.parse(indexes.workforce).months[0].snapshot.url.replace('/data/', '');
  await refreshCurrentRelease();
  await get(file);
  const query = db.query;
  const release = db.cache.values.get('national:release');
  db.cache.values.set('national:release', release.replace(/"at":\d+/, '"at":0'));
  db.query = async () => { throw new Error('fetch failed'); };
  try {
    assert.equal((await get('v2/workforce/index.json')).body, indexes.workforce);
    assert.equal((await get(file)).statusCode, 200);
    assert.equal((await get('v2/telephony/trends/2026-06.aaaaaaaaaaaa.json')).statusCode, 503);
  } finally {
    db.query = query;
  }
});

test('files over the cache item limit are split and joined again', async () => {
  const content = randomBytes(2_500_000);
  const sha256 = createHash('sha256').update(content).digest('hex');
  const path = `v2/telephony/snapshots/2026-06.${sha256.slice(0, 12)}.json`;
  await db.query(
    `INSERT INTO national.files (path, dataset, kind, sha256, bytes, brotli_bytes, content)
     VALUES ($1, 'telephony', 'snapshot', $2, 1, $3, decode($4, 'base64'))`,
    [path, sha256, content.length, content.toString('base64')],
  );
  const lengths = () => [...db.cache.values].filter(([key]) => key.startsWith(`national:file:${path}:`)).map(([, value]) => value.length);
  assert.ok((await publishedFile(path)).equals(content));
  assert.ok(lengths().every((length) => length < 2_000_000));
  assert.ok((await publishedFile(path)).equals(content));
});

test('the QOF source files in the repository still load', () => {
  const at = (name) => fileURLToPath(new URL(`../src/assets/qof/${name}`, import.meta.url));
  const details = JSON.parse(readFileSync(at('qof-results-2025-26.meta.json'), 'utf8'));
  const { practices } = parseQofYear(readFileSync(at('qof-results-2025-26.csv'), 'utf8'), details);
  assert.equal(practices.size, details.practices);
  assert.throws(() => parseQofYear('PRACTICE_CODE,LIST\nA00001,1\n', details), /has 1 practices/);
});
