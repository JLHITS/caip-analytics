import test, { before } from 'node:test';
import assert from 'node:assert/strict';

import endpoint from '../api/admin/data-notes.js';
import nationalData from '../api/national-data.js';
import { listDataNotes, publicNotes } from '../api/_lib/national/notes.js';
import { getAffectedSuppliers, getNewSuppliers, getNhsDataNotes, setNhsDataNotes } from '../src/data/nhsDataNotes.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { importAll } from './helpers/nationalData.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const OC = 'online-consultations';
const titles = (notes) => notes.map((note) => note.title);
let db;
let owner;

before(async () => {
  db = await createTestDatabase();
  owner = await signedInBrowser(db, 'jason.gomez@nhs.net');
  setNhsDataNotes(publicNotes(await listDataNotes(db)));
});

test('notes appear on the tabs and months whose figures they affect', () => {
  const forMonth = (month, dataset) => titles(getNhsDataNotes({ months: [month], datasets: [dataset] }));
  const patients = 'Reduction in total number of registered patients';
  assert.deepEqual(forMonth('August 2026', OC), [patients, 'Incomplete data submissions for August', 'Incomplete practice coverage']);
  assert.deepEqual(forMonth('September 2026', OC), [patients, 'New suppliers', 'Incomplete data for September', 'Incomplete practice coverage']);
  assert.deepEqual(forMonth('October 2026', OC), [patients, 'Incomplete practice coverage', 'Incomplete data for October']);
  for (const month of ['August 2026', 'September 2026', 'October 2026']) {
    for (const dataset of ['appointments', 'telephony', 'workforce']) assert.deepEqual(forMonth(month, dataset), [patients]);
  }
  assert.deepEqual(getNhsDataNotes({ months: ['June 2026'] }), []);
  assert.deepEqual(getNhsDataNotes({ months: ['July 2026'], datasets: ['telephony'] }), []);
});

test('a note NHS England flags for several months is shown once', () => {
  const months = ['July 2026', 'August 2026', 'September 2026', 'October 2026'];
  assert.ok(months.every((month) => titles(getNhsDataNotes({ months: [month], datasets: [OC] })).includes('Incomplete practice coverage')));
  assert.equal(titles(getNhsDataNotes({ months })).filter((title) => title === 'Incomplete practice coverage').length, 1);
});

test('the registered-patient notes quote the NHS England figures', () => {
  for (const [month, figure] of [['August 2026', '198,600'], ['September 2026', '118,255'], ['October 2026', '105,684']]) {
    const [note] = getNhsDataNotes({ months: [month], datasets: ['appointments'] });
    assert.ok(note.summary.includes(`declined by ${figure} in ${month}`), month);
  }
});

test('practices are matched to the suppliers NHS England named', () => {
  const affected = (month, suppliers, dataset = OC) => getAffectedSuppliers({ month, dataset, suppliers });
  assert.deepEqual(
    affected('August 2026', ['ECONSULT HEALTH LIMITED', 'ACCURX LIMITED', 'SILICON PRACTICE LTD', 'RAPID HEALTH']),
    ['ECONSULT HEALTH LIMITED', 'SILICON PRACTICE LTD', 'RAPID HEALTH'],
  );
  // July's only note is about a supplier NHS England did not name, so no practice is flagged.
  assert.deepEqual(affected('July 2026', ['ECONSULT HEALTH LIMITED']), []);
  assert.deepEqual(affected('August 2026', ['ECONSULT HEALTH LIMITED'], 'telephony'), []);
  // Names as published in the September and October 2026 practice-level tables.
  assert.deepEqual(
    affected('September 2026', ['ECONSULT HEALTH LIMITED', 'RAPID HEALTH', 'GP TRIAGE', 'ARCHVALE LTD', 'SILICON PRACTICE LTD', 'ACCURX LIMITED']),
    ['RAPID HEALTH', 'GP TRIAGE', 'ARCHVALE LTD', 'SILICON PRACTICE LTD'],
  );
  assert.deepEqual(
    affected('October 2026', ['ACCURX LIMITED', 'GP TRIAGE', 'OneAdvanced Limited', 'SILICON PRACTICE LTD', 'Smart General Practice Ltd', 'RAPID HEALTH', 'ARCHVALE LTD']),
    ['GP TRIAGE', 'OneAdvanced Limited', 'SILICON PRACTICE LTD', 'Smart General Practice Ltd'],
  );
  assert.deepEqual(
    getNewSuppliers({ month: 'September 2026', dataset: OC, suppliers: ['ARCHVALE LTD', 'ACCURX LIMITED', 'GP TRIAGE'] }),
    ['ARCHVALE LTD', 'GP TRIAGE'],
  );
});

const published = async () => JSON.parse((await createBrowser().call(nationalData, { query: { file: 'notes.json' } })).body).notes;

test('an administrator adds, changes and deletes a note, and visitors see it at once', async () => {
  const before = await published();
  const note = {
    months: ['2026-12', '2026-11', '2026-11'], datasets: [OC, 'telephony'], title: ' Late data ',
    summary: 'Some figures were late.', detail: '', affectedSystems: ['accurx'], newSystems: [],
  };
  const added = await owner.call(endpoint, { method: 'POST', body: { note } });
  assert.equal(added.status, 200);
  assert.deepEqual((await published()).at(-1), {
    id: added.body.note.id, months: ['November 2026', 'December 2026'], datasets: ['telephony', OC], title: 'Late data',
    summary: 'Some figures were late.', detail: '', affectedSystems: ['accurx'], newSystems: [],
  });

  await owner.call(endpoint, { method: 'POST', body: { note: { ...added.body.note, title: 'Corrected' } } });
  assert.equal((await published()).at(-1).title, 'Corrected');
  await owner.call(endpoint, { method: 'DELETE', body: { id: added.body.note.id } });
  assert.deepEqual(await published(), before);

  const again = await owner.call(endpoint, { method: 'DELETE', body: { id: added.body.note.id } });
  assert.deepEqual([again.status, again.body.error], [400, 'That note has already been deleted.']);
  const { rows } = await db.query("SELECT action FROM app.audit_log WHERE action LIKE '% a data note' ORDER BY id");
  assert.deepEqual(rows.map((row) => row.action), ['Added a data note', 'Changed a data note', 'Deleted a data note']);
});

test('an incomplete note is refused, and so is anyone who is not an administrator', async () => {
  const good = { months: ['2026-11'], datasets: [OC], title: 'Title', summary: 'Summary' };
  for (const [change, problem] of [
    [{ months: [] }, /month or months/], [{ months: ['November'] }, /months from the list/], [{ datasets: ['qof'] }, /datasets from the list/],
    [{ datasets: [] }, /at least one dataset/], [{ title: ' ' }, /Enter the title/], [{ summary: 'x'.repeat(1001) }, /up to 1,000 characters/],
    [{ affectedSystems: ['<script>'] }, /systems from the list/], [{ id: 9999 }, /has been deleted/],
  ]) {
    const refused = await owner.call(endpoint, { method: 'POST', body: { note: { ...good, ...change } } });
    assert.equal(refused.status, 400);
    assert.match(refused.body.error, problem);
  }
  assert.equal((await createBrowser().call(endpoint)).status, 401);
  const person = await signedInBrowser(db, 'a.person@nhs.net');
  assert.equal((await person.call(endpoint, { method: 'POST', body: { note: good } })).status, 403);
});

test('the editor is offered the months held and the newest suppliers', async () => {
  await importAll(db, '2026-05');
  const { body } = await owner.call(endpoint);
  assert.deepEqual(body.months, ['2026-05']);
  assert.deepEqual(body.suppliers, ['ACCURX', 'TPP, "SystmOne"']);
  assert.equal(body.notes.length, 9);
});
