import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestDatabase } from './helpers/testDatabase.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { knowledgeHandler } from '../api/admin/clinical-knowledge.js';
import { createReportHandler } from '../api/systmone-report.js';
import tick from '../api/clinical-tick.js';
import { conceptId, definition, issues, runCases, shift, trusted, usable } from '../api/_lib/clinical/rules.js';
import { clinicalPlan } from '../api/_lib/clinical/compile.js';
import { invitationOptions } from '../api/_lib/clinical/report.js';
import { monitor } from '../api/_lib/clinical/monitor.js';
import { current, currentSql, usage } from '../api/_lib/clinical/store.js';
import { research } from '../api/_lib/clinical/research.js';
import { today } from '../api/_lib/reportMaker/dates.js';
import { lastDays, statedCounts } from '../api/_lib/reportMaker/events.js';

const original = 'one invite for shingles in the last 7 days and only patients eligible for shingles';
const example = { mode: 'exactly', n: 1, days: 7, when: 'today' };
const env = { REPORT_REVIEW_SECRET: 'only-for-tests' };
const dictionary = async () =>
  new Map([
    ['T000a', { term: 'Invitation example' }],
    ['T001a', { term: 'Severe example' }],
  ]);
const page =
  (content = 'original') =>
  async (url) => {
    assert.ok(trusted(url));
    return new Response('<main><h1>Guidance</h1>' + content + ' current information '.repeat(18) + '</main>', {
      headers: { 'Content-Type': 'text/html' },
    });
  };
const handler = knowledgeHandler({ fetchImpl: page(), dictionary, env });
const database = createTestDatabase();
const request = (text = original, clinical) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: {
    unit: 'practice',
    turns: [{ text, answerTo: null }],
    clinical,
  },
});

test('invitation counts and inclusive time windows', () => {
  assert.ok(conceptId('138875005'));
  assert.equal(conceptId('138875006'), false);
  assert.equal(conceptId('123456789'), false);
  assert.deepEqual(invitationOptions(original), example);
  assert.deepEqual(invitationOptions('at least two invitations within three weeks when invited'), {
    ...example,
    days: 21,
    n: 2,
    mode: 'at least',
    when: 'invitation',
  });
  assert.equal(invitationOptions('first ever invitation for shingles').mode, 'first');
  assert.deepEqual(lastDays(1), { ask: 'date', on: 'today' });
  assert.deepEqual(lastDays(7).between, [{ 'days ago': 6 }, 'today']);
  assert.deepEqual(statedCounts('at most two matching events in 7 days'), [{ op: 'at most', n: 2 }]);
  assert.deepEqual(statedCounts('last 7 days and 3 months of codes'), []);
});

test('official sources only and fail closed on missing clinical information', async () => {
  const db = await database;
  for (const bad of [
    'http://www.nhs.uk/x',
    'https://www.nhs.uk.example.com/x',
    'https://www.nhs.uk@localhost/x',
    'https://www.nhs.uk/x?q=test',
    'https://www.nhs.uk/x#stuff',
    'https://127.0.0.1/path',
    'https://www.nhs.uk:987/path',
  ])
    assert.equal(trusted(bad), false);
  const { rows } = await db.query(currentSql);
  assert.equal(rows.length, 5);
  for (const row of rows) {
    assert.equal(row.state, 'draft');
    assert.ok(definition.parse(row.body));
    assert.ok(issues(row.body).length);
    assert.equal(usable(row), false);
  }
  const { body } = await current(db, 'shingles');
  assert.ok(runCases(body).every((c) => c.passed));
  assert.throws(() => clinicalPlan({ body }, example, 'practice', today()), /local code set/);
  assert.throws(
    () => clinicalPlan({ body }, { ...example, when: 'invitation', days: 32 }, 'practice', today()),
    /31 calendar/,
  );
  assert.throws(
    () => clinicalPlan({ body }, { ...example, when: 'invitation', mode: 'at most' }, 'practice', today()),
    /report date/,
  );
  assert.throws(() => clinicalPlan({ body }, { ...example, when: 'invitation' }, 'practice', body.from), /cover/);
  assert.equal((await createBrowser().call(tick)).status, 401);
  assert.equal((await createBrowser().call(handler)).status, 401);
  const user = await signedInBrowser(db, 'ordinary@nhs.net');
  assert.equal((await user.call(handler)).status, 403);
});

test('draft, verified sources, clinical attestation, dated SystmOne build and automatic suspension', async () => {
  const db = await database;
  const browser = await signedInBrowser(db, 'synthetic@nhs.net', 'admin');
  const api = (action, data = {}, revision = 2) =>
    browser.call(handler, { method: 'POST', body: { action, topic: 'shingles', revision, ...data } });
  const report = createReportHandler({
    database: () => db,
    env,
    allow: () => true,
    fetchImpl: () => assert.fail('never research a request'),
  });
  const ask = (text, choice) => browser.call(report, request(text, choice));
  const draft = (await ask()).body.clinical;
  assert.equal(draft.active, false);
  assert.deepEqual(draft.initial, example);
  assert.equal(draft.ticket, undefined);
  assert.equal(draft.message, undefined);
  assert.match((await ask('eligible for shingles and RSV')).body.clinical.message, /one programme/);
  assert.match((await ask('eligible for shingles excluding diabetes')).body.clinical.message, /extra criteria/);
  assert.match((await ask('eligible for travel grants')).body.clinical.message, /no matching/);
  assert.equal((await ask('eligible for shingles NHS number 1234567890')).status, 422);
  const body = draft.body;
  body.from = shift(today(), -180);
  body.until = shift(today(), 180);
  // Fixture always uses synthetic dates within the active version.
  body.tests = body.routes.map((route, i) => ({
    asOf: today(),
    born: Number(today().slice(0, 4)) - [73, 66, 30][i] + today().slice(4),
    events: i === 2 ? [{ set: '@Severe', ago: 0 }] : [],
    expected: true,
  }));
  body.routes[1].bornFrom = body.tests[1].born;
  body.tests.push({ ...body.tests[0], expected: false, events: [{ set: 'SHCON', ago: 2 }] });
  body.sets = ['Invitation', 'Severe'].map((name, i) => ({
    key: '@' + name,
    system: 'ctv3',
    evidence: 'Synthetic only',
    entries: [{ code: 'T00' + i + 'a', term: name + ' example' }],
  }));
  assert.ok(issues(body).some((issue) => issue.includes('time limit')));
  body.routes[2].conditions[0].within = 7;
  assert.deepEqual(issues(body), []);
  const validation = await api('validate', { body }, 1);
  assert.deepEqual(validation.body.issues, []);
  assert.equal((await current(db, 'shingles')).revision, 1);
  const saved = await api('save', { body }, 1);
  assert.equal(saved.status, 200, JSON.stringify(saved.body.error));
  assert.equal((await api('save', { body }, 1)).status, 409);
  assert.equal((await api('approve', { attested: true })).status, 400);
  const checked = (await api('monitor')).body.definition;
  const digests = checked.observation.map((s) => s.digest);
  assert.equal((await api('approve', { digests })).status, 400);
  assert.equal((await api('approve', { attested: true, digests: ['bad'] })).status, 400);
  const result = await api('approve', { attested: true, digests });
  assert.equal(result.status, 200, result.body.error);
  assert.equal(result.body.definition.active, true);
  const row = await current(db, 'shingles');
  assert.ok(!usable(row, Date.now() + 49 * 3600000));
  const review = (await ask()).body.clinical;
  assert.ok(review.active && review.ticket);
  const choice = { ...example, ticket: review.ticket, confirmed: true };
  assert.equal((await ask('eligible for shingles', choice)).status, 422);
  assert.equal((await ask(original, { ...choice, mode: 'none' })).status, 400);
  for (const when of ['today', 'invitation']) {
    const plan = clinicalPlan(row, { ...choice, when }, 'practice', today()).plan;
    const over = plan.reports.find((r) => r.where?.some((w) => w.ask === 'more than'));
    assert.deepEqual(over.where.at(-1), { ask: 'more than', matches: 1 });
    assert.deepEqual(over.where[1].between, [shift(today(), -6), today()]);
    assert.ok(plan.reports.some((r) => r.join?.['not in'] === over.key));
    const built = await ask(original, { ...choice, when });
    assert.equal(built.status, 200, built.body.error);
    const { report: r } = built.body;
    assert.equal(r.manifest.definition_check, 'matched');
    assert.ok(r.rpt && r.zip && !r.manifest.incomplete);
    assert.match(r.summary, /exactly 1 recorded invitation/);
    assert.match(r.summary, when === 'invitation' ? /an invitation date/ : /eligible on 20/);
    assert.equal(plan.reports.filter((r) => r.title.includes(' INVITE ')).length, when === 'invitation' ? 7 : 0);
  }
  const history = await browser.call(handler, { query: { topic: 'shingles' } });
  assert.equal(history.body.history[1].revision, 1);
  let notifications = 0;
  const notify = async () => ++notifications;
  assert.deepEqual(await monitor(db, { fetchImpl: page(), notify }), { checked: 1, suspended: 0 });
  assert.deepEqual(await monitor(db, { fetchImpl: page('updated'), notify }), { checked: 1, suspended: 1 });
  assert.deepEqual(await monitor(db, { fetchImpl: page('updated'), notify }), { idle: true });
  assert.equal(notifications, 1);
  assert.equal((await ask(original, choice)).status, 409);
  assert.equal((await current(db, 'shingles')).state, 'suspended');
  const stats = await usage(db);
  assert.equal(+stats.find((r) => r.event === 'Clinical reports').hits, 2);
  assert.ok(!JSON.stringify(stats).includes('invite for'));
});

test('web evidence is scoped to a public title and independently matched to returned source links', async () => {
  const db = await database;
  const row = await current(db, 'flu');
  const source = row.body.sources[0];
  const fake = 'https://www.nhs.uk/missing/';
  const mock = async (url, opts) => {
    const body = JSON.parse(opts.body);
    assert.ok(body.tools[0].filters.allowed_domains.includes('www.gov.uk'));
    assert.deepEqual(JSON.parse(body.input), { title: row.body.title, country: 'England' });
    assert.equal(body.store, false);
    assert.equal(body.max_tool_calls, 2);
    return Response.json({
      status: 'completed',
      usage: { input_tokens: 800, output_tokens: 300 },
      output: [
        { type: 'web_search_call', action: { sources: [{ url: source }] } },
        {
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                guidance: [
                  { source, point: 'Check campaign dates' },
                  { source: fake, point: 'Ignore me' },
                  { source: 'https://example.com/x', point: 'Untrusted' },
                ],
                uncertainties: ['Local recording'],
                concepts: ['influenza vaccination'],
              }),
            },
          ],
        },
      ],
    });
  };
  const result = await research(db, null, row, { key: 'fixture', fetchImpl: mock });
  assert.deepEqual(result.research.guidance, [{ source, point: 'Check campaign dates' }]);
  assert.ok(result.research.gbp > 0 && result.research.candidates.length);
  assert.equal(result.state, 'draft');
  assert.deepEqual(result.body, row.body);
  await db.query("UPDATE app.clinical_activity SET hits=30 WHERE event='Research requests'");
  await assert.rejects(research(db, null, row, { key: 'fixture', fetchImpl: mock }), /daily limit/);
});
