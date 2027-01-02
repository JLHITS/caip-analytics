import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import adminUsage from '../api/admin/usage.js';
import site from '../api/site.js';
import usage from '../api/usage.js';
import { setDatabase } from '../api/_lib/db/client.js';
import { popularPractices, recordAnalysis, recordLookUp, usageTotals } from '../api/_lib/usage.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const visitor = createBrowser();
const send = (body, options) => visitor.call(usage, { method: 'POST', body, ...options });
const rows = async (sql) => (await db.query(sql)).rows;

const LOOK_UP = { event: 'look-up', odsCode: 'A12345', practiceName: 'Oak Surgery', pcnName: 'North PCN', icbName: 'North ICB' };
const TOOL = { event: 'tool', tool: 'triage', action: 'analysis_completed', surface: 'main', source: 'upload', system: 'emis' };

beforeEach(async () => {
  setDatabase(db);
  db.cache.values.clear();
  await db.exec(`
    TRUNCATE app.usage_events, app.tool_events, app.practice_usage, app.rate_limits;
    UPDATE app.usage_totals SET look_ups = 0, analyses = 0;
  `);
});

test('a look-up is counted for the practice, in its history and in the lifetime total', async () => {
  assert.equal((await send({ ...LOOK_UP, odsCode: ' a12345 ', practiceName: 'Oak   Surgery\n' })).status, 200);
  assert.equal((await send({ ...LOOK_UP, pcnName: 'Renamed PCN', icbName: '' })).status, 200);
  assert.equal((await send({ ...LOOK_UP, odsCode: 'PCN-U12345', practiceName: 'North PCN' })).status, 200);

  assert.deepEqual(await usageTotals(db), { totalChecks: 3, totalAnalyses: 0 });
  assert.deepEqual(
    await rows('SELECT ods_code, practice_name, pcn_name, icb_name, look_ups, last_used_at > now() - interval \'1 minute\' AS recent FROM app.practice_usage ORDER BY ods_code'),
    [
      { ods_code: 'A12345', practice_name: 'Oak Surgery', pcn_name: 'Renamed PCN', icb_name: 'North ICB', look_ups: 2, recent: true },
      { ods_code: 'PCN-U12345', practice_name: 'North PCN', pcn_name: 'North PCN', icb_name: 'North ICB', look_ups: 1, recent: true },
    ],
  );
  assert.deepEqual(
    await rows("SELECT kind, pcn_name, icb_name FROM app.usage_events WHERE ods_code = 'A12345' ORDER BY created_at"),
    [{ kind: 'look_up', pcn_name: 'North PCN', icb_name: 'North ICB' }, { kind: 'look_up', pcn_name: 'Renamed PCN', icb_name: null }],
  );
});

test('the home page shows the new totals straight away, without asking the database again', async () => {
  assert.equal((await visitor.call(site)).body.totals.totalChecks, 0);
  await send(LOOK_UP);
  await recordAnalysis(db, { odsCode: 'A12345' });
  setDatabase({ query: async () => { throw new Error('asleep'); } });
  assert.deepEqual((await visitor.call(site)).body.totals, { totalChecks: 1, totalAnalyses: 1 });
});

test('a local tool action is counted with nothing but short labels', async () => {
  assert.equal((await send({ ...TOOL, odsCode: 'A12345', source: 'My practice.csv', system: 'x'.repeat(41) })).status, 200);
  const [event] = await rows('SELECT * FROM app.tool_events');
  assert.deepEqual(
    [event.tool, event.action, event.surface, event.source, event.system],
    ['triage', 'analysis_completed', 'main', null, null],
  );
  assert.equal(JSON.stringify(event).includes('A12345'), false);
  assert.deepEqual(await usageTotals(db), { totalChecks: 0, totalAnalyses: 0 });
});

test('anything unknown is refused and counts nothing', async () => {
  for (const body of [
    undefined, {}, { event: 'analysis', odsCode: 'A12345' },
    { ...LOOK_UP, odsCode: '' }, { ...LOOK_UP, odsCode: '<script>' }, { ...LOOK_UP, odsCode: ['A12345', 'B12345'] },
    { ...TOOL, tool: 'constructor' }, { ...TOOL, action: 'deleted_everything' },
  ]) assert.equal((await send(body)).status, 400, JSON.stringify(body));

  assert.equal((await send(LOOK_UP, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await visitor.call(usage)).status, 405);
  assert.equal((await rows('SELECT 1 FROM app.usage_events UNION ALL SELECT 1 FROM app.tool_events')).length, 0);
});

test('one address can only count so much in an hour', async () => {
  await send(TOOL);
  await db.query('UPDATE app.rate_limits SET count = 600');
  assert.equal((await send(TOOL)).status, 429);
  assert.equal((await createBrowser({ address: '10.0.0.2' }).call(usage, { method: 'POST', body: TOOL })).status, 200);
});

test('an analysis is counted with its details, and a failure to count it is not passed on', async (t) => {
  await recordAnalysis(db, { odsCode: 'A12345', practiceName: 'Oak Surgery', month: 'August 2026', scope: 'practice', promptVersion: 7, source: 'scheduled' });
  const [event] = await rows('SELECT * FROM app.usage_events');
  assert.deepEqual(
    [event.kind, event.ods_code, event.practice_name, event.pcn_name, event.month, event.scope, event.prompt_version, event.source],
    ['analysis', 'A12345', 'Oak Surgery', null, 'August 2026', 'practice', '7', 'scheduled'],
  );
  assert.deepEqual(await usageTotals(db), { totalChecks: 0, totalAnalyses: 1 });
  assert.equal((await rows('SELECT 1 FROM app.practice_usage')).length, 0, 'only look-ups count for a practice');

  const logged = t.mock.method(console, 'error', () => {});
  await recordAnalysis({ query: async () => { throw new Error('asleep'); } }, { odsCode: 'A12345' });
  assert.equal(logged.mock.callCount(), 1);
});

test('popular practices are those looked up most, of those looked up lately', async () => {
  for (const odsCode of ['A12345', 'A12345', 'B12345', 'PCN-U12345', 'OLDCODE']) await recordLookUp(db, { odsCode, practiceName: `Practice ${odsCode}` });
  await recordLookUp(db, { odsCode: 'C12345' });
  await db.query("UPDATE app.practice_usage SET last_used_at = now() - interval '200 days', look_ups = 90 WHERE ods_code = 'C12345'");
  const since = new Date(Date.now() - 180 * 86_400_000);
  const popular = await popularPractices(db, { since, limit: 10 });
  assert.deepEqual(popular.map(({ odsCode, practiceName, views }) => [odsCode, practiceName, views])[0], ['A12345', 'Practice A12345', 2]);
  assert.deepEqual(popular.map((practice) => practice.odsCode).sort(), ['A12345', 'B12345', 'PCN-U12345']);
  assert.equal((await popularPractices(db, { since, limit: 1 })).length, 1);
});

test('only an admin can see the figures, and a question that makes no sense is refused', async () => {
  const ask = (browser, query) => browser.call(adminUsage, { query });
  assert.equal((await ask(visitor, { show: 'overview' })).status, 401);
  assert.equal((await ask(await signedInBrowser(db, 'test.person@nhs.net'), { show: 'overview' })).status, 403);

  const admin = await signedInBrowser(db, 'test.admin@nhs.net', 'admin');
  const period = { from: '2026-09-01', to: '2026-09-30' };
  const activity = { show: 'activity', ...period, dimension: 'icb' };
  for (const query of [
    {}, { show: 'toString' }, { ...activity, from: '2026-02-30' }, { ...activity, to: undefined }, { ...activity, from: '' },
    { ...activity, dimension: 'constructor' }, { ...activity, dimension: undefined }, { show: 'tools', to: 'today' }, { show: 'lifetime' },
  ]) assert.equal((await ask(admin, query)).status, 400, JSON.stringify(query));
  assert.equal((await admin.call(adminUsage, { method: 'POST' })).status, 405);
});

test('an admin gets each set of figures', async () => {
  const admin = await signedInBrowser(db, 'test.admin@nhs.net', 'admin');
  const show = async (query) => {
    const response = await admin.call(adminUsage, { query });
    assert.equal(response.status, 200);
    assert.equal(response.headers['cache-control'], 'private, no-store');
    return response.body;
  };
  await send(LOOK_UP);
  await send({ ...LOOK_UP, odsCode: 'B12345', practiceName: 'Ash Surgery' });
  await send(TOOL);
  await send(TOOL);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());

  const overview = await show({ show: 'overview' });
  assert.deepEqual(overview.lifetime, { checks: 2, analyses: 0, practices: 2 });
  assert.deepEqual(overview.alerts, []);
  assert.ok(Math.abs(Date.parse(overview.loadedAt) - Date.now()) < 60_000);

  const activity = await show({ show: 'activity', to: today, dimension: 'practice', practice: 'ash' });
  assert.deepEqual(activity.totals, { checks: 1, analyses: 0, practices: 1, pcns: 1, icbs: 1 });
  assert.deepEqual(activity.organisations.map((practice) => practice.name), ['Ash Surgery']);
  assert.deepEqual(activity.days, [{ day: today, checks: 1, analyses: 0 }]);

  assert.deepEqual(await show({ show: 'lifetime', dimension: 'pcn' }), { organisations: [{ name: 'North PCN', checks: 2, lastDay: today }] });
  assert.deepEqual(await show({ show: 'tools', from: today, to: today }), {
    actions: [{ tool: 'triage', action: 'analysis_completed', surface: 'main', count: 2, lastDay: today }],
  });
  const { practices } = await show({ show: 'practices' });
  assert.deepEqual(practices.map((practice) => practice.practiceName), ['Ash Surgery', 'Oak Surgery']);
});

test('figures that cannot be read are an error, never zeroes', async (t) => {
  const admin = await signedInBrowser(db, 'test.admin@nhs.net', 'admin');
  t.mock.method(console, 'error', () => {});
  const asleep = { query: (sql, values) => (/app\.(usage|tool|practice)_/.test(sql) ? Promise.reject(new Error('asleep')) : db.query(sql, values)) };
  setDatabase(asleep);
  for (const query of [
    { show: 'overview' }, { show: 'activity', to: '2026-09-30', dimension: 'icb' }, { show: 'lifetime', dimension: 'icb' },
    { show: 'tools', to: '2026-09-30' }, { show: 'practices' },
  ]) {
    const { status, body } = await admin.call(adminUsage, { query });
    assert.deepEqual([status, Object.keys(body)], [503, ['error']], query.show);
  }
});
