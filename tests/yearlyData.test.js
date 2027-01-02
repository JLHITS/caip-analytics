import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listReleases, publishRelease, readCurrentRelease } from '../api/_lib/national/store.js';
import { updateYearlyData } from '../scripts/lib/yearlyData.js';
import { DEPRIVATION, importAll, importedBy, qofFiles } from './helpers/nationalData.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const DEFINITIONS = '0 General Practice Detailed Practice-Level CSV. Overall Definitions.xlsx';
let db;
let assets;

const addResults = (year, changes = {}) => {
  const { csv, details } = qofFiles(year);
  writeFileSync(join(assets, 'qof', `qof-results-${year}.csv`), csv);
  writeFileSync(join(assets, 'qof', `qof-results-${year}.meta.json`), JSON.stringify({ ...details, ...changes }, null, 2));
};
/** Run it as a deployment would. Returns what it said it did. */
const deploy = async () => {
  const said = [];
  await updateYearlyData(db, assets, { importedBy, log: (line) => said.push(line) });
  return said;
};
const current = async () => {
  const release = await readCurrentRelease(db);
  return { id: release.id, month: release.latestMonth, years: JSON.parse(release.indexes.qof).years.map(({ id }) => id) };
};

before(async () => {
  db = await createTestDatabase();
  assets = mkdtempSync(join(tmpdir(), 'caip-yearly-'));
  for (const folder of ['qof', 'workforce']) mkdirSync(join(assets, folder));
  copyFileSync(join('src/assets/workforce', DEFINITIONS), join(assets, 'workforce', DEFINITIONS));
  writeFileSync(join(assets, 'qof', 'practice-deprivation-imd2025.csv'), DEPRIVATION);
  addResults('2024-25');
  addResults('2025-26');
});
after(() => rmSync(assets, { recursive: true }));

test('an empty database gets every year, and nothing is published before there is a month to show', async () => {
  assert.deepEqual(await deploy(), ['Deprivation scores: imd2025', 'QOF 2024-25: 3 practices', 'QOF 2025-26: 3 practices']);
  assert.deepEqual(await listReleases(db), []);
  const { rows: [definitions] } = await db.query("SELECT bytes FROM national.files WHERE path = 'workforce-definitions.json'");
  assert.ok(definitions.bytes > 10_000);
});

test('a deployment with nothing new changes nothing', async () => {
  await importAll(db, '2026-05');
  await publishRelease(db, { throughMonth: '2026-05', publishedBy: importedBy });
  const before = await current();
  const written = () => db.query("SELECT created_at FROM national.files WHERE path = 'workforce-definitions.json'").then(({ rows }) => rows);
  const definitions = await written();

  assert.deepEqual(await deploy(), ['No new QOF results.']);
  assert.deepEqual(await current(), before);
  assert.deepEqual(await written(), definitions);
});

test('new results go on the dashboards beside the month already there', async () => {
  const before = await current();
  addResults('2026-27');
  assert.deepEqual(await deploy(), ['QOF 2026-27: 3 practices', 'The new QOF results are on the dashboards.']);
  assert.deepEqual(await current(), { id: before.id + 1, month: '2026-05', years: ['2025-26', '2026-27'] });
  assert.equal((await listReleases(db))[0].note, 'New QOF results');
  assert.deepEqual(await deploy(), ['No new QOF results.']);
});

test('corrected results replace the ones showing', async () => {
  const before = await current();
  addResults('2026-27', { extractSha256: 'b'.repeat(64) });
  assert.equal((await deploy()).length, 2);
  assert.equal((await current()).id, before.id + 1);
});

test('results that were loaded by a deployment that then failed are still published', async () => {
  const before = await current();
  addResults('2027-28');
  const failing = { ...db, transaction: (work) => db.transaction((tx) => work({
    ...tx,
    query: (sql, values) => (sql.includes('INSERT INTO national.releases') ? Promise.reject(new Error('Gone')) : tx.query(sql, values)),
  })) };
  await assert.rejects(updateYearlyData(failing, assets, { importedBy, log() {} }), /Gone/);
  assert.deepEqual(await current(), before);

  assert.deepEqual(await deploy(), ['The new QOF results are on the dashboards.']);
  assert.deepEqual((await current()).years, ['2026-27', '2027-28']);
});
