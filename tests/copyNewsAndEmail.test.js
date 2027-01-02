import { beforeEach, test } from 'node:test';
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deleteNews, saveNews, setNewsActive } from '../api/_lib/news.js';
import { deleteDraft, hideImage, listEmails, listImages, readImage, saveDraft } from '../api/_lib/emailLibraryStore.js';
import { alreadySentTo } from '../api/_lib/mailings.js';
import { confirmSubscription, listSubscribers, subscribe, subscribersTo, unsubscribe } from '../api/_lib/subscriptionStore.js';
import { deleteTestimonial, listTestimonials } from '../api/_lib/testimonials.js';
import { COLLECTIONS } from '../scripts/firestore-copy/index.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const { rows: [admin] } = await db.query("INSERT INTO app.users (email, role) VALUES ('admin@nhs.net', 'admin') RETURNING id, email");
const at = (day, time = '09:30:00') => new Date(`${day}T${time}Z`);

/** Copies documents the way the script does. Returns how many were left out and how many rows there are now. */
async function copy(collection, documents) {
  const { save, held } = COLLECTIONS.find((job) => job.collection === collection);
  const leftOut = await save(db, documents.map(({ id, ...data }) => ({ id, path: `${collection}/${id}`, data })));
  const { rows: [{ count }] } = await db.query(`SELECT count(*) AS count FROM ${held}`);
  return { leftOut: leftOut || 0, rows: count };
}
/** Copies twice and checks that the second time changed nothing. */
async function copyTwice(collection, documents) {
  const first = await copy(collection, documents);
  const table = COLLECTIONS.find((job) => job.collection === collection).held;
  const before = await all(`SELECT * FROM ${table} ORDER BY id`);
  assert.deepEqual(await copy(collection, documents), first);
  assert.deepEqual(await all(`SELECT * FROM ${table} ORDER BY id`), before);
  return first;
}
const all = async (sql, values) => (await db.query(sql, values)).rows;

beforeEach(async () => {
  for (const table of ['email_deliveries', 'email_dispatches', 'email_subscribers', 'saved_emails', 'email_images', 'news', 'testimonials', 'audit_log']) {
    await db.query(`DELETE FROM app.${table}`);
  }
});

/* ---------------------------------- News ---------------------------------- */

const NEWS = { headline: 'New month', body: 'It is out.', active: true, priority: 5, createdAt: at('2026-09-01'), updatedAt: at('2026-09-02') };

test('news is copied as it was, and odd items become something the table accepts', async () => {
  assert.deepEqual(await copyTwice('news', [
    { id: 'a', ...NEWS },
    { id: 'b', headline: ' Nul\0l ', active: 'yes', priority: 2.6 },
    { id: 'c', body: 'Only a body', active: false, priority: 99_999, createdAt: at('2026-09-03') },
    { id: 'd', headline: ' ', body: null, createdAt: at('2026-09-04') },
  ]), { leftOut: 1, rows: 3 });
  assert.deepEqual(await all('SELECT * FROM app.news ORDER BY id'), [
    { id: 'a', headline: 'New month', body: 'It is out.', active: true, priority: 5, created_at: at('2026-09-01'), updated_at: at('2026-09-02') },
    { id: 'b', headline: 'Null', body: '', active: false, priority: 3, created_at: new Date(0), updated_at: new Date(0) },
    { id: 'c', headline: '', body: 'Only a body', active: false, priority: 1000, created_at: at('2026-09-03'), updated_at: at('2026-09-03') },
  ]);
});

test('a later copy brings in changes, but not over anything changed or deleted here', async () => {
  await copy('news', [{ id: 'a', ...NEWS }, { id: 'b', ...NEWS }, { id: 'c', ...NEWS }]);
  await saveNews(db, admin, { id: 'b', headline: 'Changed here', body: 'Words', active: true, priority: 0 });
  await deleteNews(db, admin, 'c');
  const later = { ...NEWS, headline: 'Changed there', active: false, updatedAt: at('2026-10-01') };
  assert.deepEqual(await copyTwice('news', [{ id: 'a', ...later }, { id: 'b', ...later }, { id: 'c', ...later }]), { leftOut: 1, rows: 2 });
  assert.deepEqual(await all('SELECT id, headline, active FROM app.news ORDER BY id'), [
    { id: 'a', headline: 'Changed there', active: false }, { id: 'b', headline: 'Changed here', active: true },
  ]);
  await setNewsActive(db, admin, 'a', true);
  await copy('news', [{ id: 'a', ...later }]);
  assert.deepEqual(await all("SELECT active FROM app.news WHERE id = 'a'"), [{ active: true }]);
});

/* ------------------------------- Subscribers ------------------------------ */

const PERSON = {
  email: 'pat@nhs.net', verified: true, unsubscribeToken: 'leave-pat', odsCode: 'A12345', practiceName: 'Elm Surgery', practices: ['A12345'],
  createdAt: at('2026-03-01'), verifiedAt: at('2026-03-02'), lastNotifiedAt: {}, metadata: { signupSource: 'home' },
};
const people = async () => new Map((await listSubscribers(db)).map((person) => [person.id, person]));

test('subscribers keep their practice, their standing and the links in their emails', async () => {
  assert.deepEqual(await copyTwice('emailSubscriptions', [
    { id: 'pat', ...PERSON },
    { id: 'waiting', ...PERSON, email: ' New@NHS.net', verified: false, verifiedAt: null, verificationToken: 'confirm-new', unsubscribeToken: 'leave-new' },
    { id: 'left', ...PERSON, email: 'left@nhs.net', verified: false, unsubscribeToken: 'leave-left', verificationToken: 'old', odsCode: null, practiceName: null, practices: [], unsubscribedAt: at('2026-05-01') },
    {
      id: 'back', ...PERSON, email: 'back@nhs.net', verified: false, unsubscribeToken: 'leave-back', verificationToken: 'confirm-back',
      unsubscribedAt: at('2026-05-01'), updatedAt: at('2026-06-01'),
    },
  ]), { leftOut: 0, rows: 4 });

  const found = await people();
  const { id, ...pat } = found.get('pat');
  assert.deepEqual([id, pat], ['pat', {
    email: 'pat@nhs.net', status: 'active', odsCode: 'A12345', practiceName: 'Elm Surgery', signupSource: 'home',
    createdAt: at('2026-03-01'), verifiedAt: at('2026-03-02'), unsubscribedAt: null,
  }]);
  assert.deepEqual(['waiting', 'left', 'back'].map((name) => found.get(name).status), ['pending', 'unsubscribed', 'pending']);
  assert.equal(found.get('waiting').email, 'new@nhs.net');
  assert.deepEqual(await all("SELECT legacy FROM app.email_subscribers WHERE id = 'pat'"), [{ legacy: {} }]);

  assert.equal(await confirmSubscription(db, 'confirm-new'), true);
  assert.equal(await confirmSubscription(db, 'confirm-back'), true);
  assert.equal(await confirmSubscription(db, 'old'), false, 'someone who left is not brought back by an old link');
  assert.equal(await unsubscribe(db, 'leave-pat'), true);
  assert.deepEqual([...(await people()).values()].map(({ email, status }) => `${email} ${status}`).sort(), [
    'back@nhs.net active', 'left@nhs.net unsubscribed', 'new@nhs.net active', 'pat@nhs.net unsubscribed',
  ]);
});

test('what the first sign-up form asked still decides who gets the topic emails', async () => {
  await copyTwice('emailSubscriptions', [
    { id: 'news', ...PERSON, email: 'news@nhs.net', subscribedToNews: true, subscribedToAllDataReleases: false },
    { id: 'all', ...PERSON, email: 'all@nhs.net', odsCode: 'B54321', practices: [], subscribedToAllDataReleases: true },
    {
      id: 'two', ...PERSON, email: 'two@nhs.net', odsCode: undefined, practiceName: undefined, practices: ['c11111', 'D22222'],
      practiceNames: ['Oak', 'Ash'], wantsAIAnalysis: true, metadata: { signupSource: 'modal', version: 1 },
    },
  ]);
  const ids = async (topic, odsCode = null) => (await subscribersTo(db, { topic, odsCode })).map(({ id }) => id).sort();
  assert.deepEqual(await ids('news-blast'), ['news']);
  assert.deepEqual(await ids('all-data'), ['all']);
  assert.deepEqual(await ids('data-release', 'A12345'), ['all', 'news']);
  assert.deepEqual(await ids('data-release', 'D22222'), ['all', 'two']);
  const two = (await people()).get('two');
  assert.deepEqual([two.odsCode, two.practiceName], ['C11111', 'Oak']);
  assert.deepEqual(await all("SELECT legacy FROM app.email_subscribers WHERE id = 'two'"), [{
    legacy: { wantsAIAnalysis: true, practices: ['C11111', 'D22222'], practiceNames: ['Oak', 'Ash'], metadata: { version: 1 } },
  }]);
});

test('odd subscriptions are kept if they have an address, and counted if they do not', async () => {
  assert.deepEqual(await copyTwice('emailSubscriptions', [
    { id: 'bare', email: 'bare@nhs.net' },
    { id: 'strange', email: 'strange@nhs.net', verified: 'true', practices: 'A12345', metadata: 'x', lastNotifiedAt: null, createdAt: 'yesterday', odsCode: 7 },
    { id: 'none' }, { id: 'number', email: 12 }, { id: 'broken', email: 'not an address' },
  ]), { leftOut: 3, rows: 2 });
  const found = await people();
  assert.deepEqual([found.get('bare').status, found.get('strange').status, found.get('strange').odsCode], ['pending', 'pending', 'A12345']);
  const [{ token }] = await all("SELECT unsubscribe_tokens[1] AS token FROM app.email_subscribers WHERE id = 'bare'");
  assert.match(token, /^[0-9a-f]{48}$/, 'even they can leave');
});

test('two sign-ups for one address become one person, whose old links all work', async () => {
  const confirmed = { id: 'confirmed', ...PERSON, unsubscribeToken: 'leave-1' };
  const unconfirmed = { id: 'again', ...PERSON, verified: false, verifiedAt: null, unsubscribeToken: 'leave-2', createdAt: at('2026-08-01'), odsCode: 'B54321' };
  for (const documents of [[confirmed, unconfirmed], [unconfirmed, confirmed]]) {
    await db.query('DELETE FROM app.email_subscribers');
    assert.deepEqual(await copyTwice('emailSubscriptions', documents), { leftOut: 1, rows: 1 });
    const [person] = await all('SELECT id, status, ods_code, unsubscribe_tokens FROM app.email_subscribers');
    assert.deepEqual(person, { id: 'confirmed', status: 'active', ods_code: 'A12345', unsubscribe_tokens: ['leave-1', 'leave-2'] });
  }
  // The same when they are not read together.
  await copy('emailSubscriptions', [unconfirmed]);
  assert.equal((await listSubscribers(db))[0].status, 'active');
  await unsubscribe(db, 'leave-2');
  assert.equal((await listSubscribers(db))[0].status, 'unsubscribed');
});

test('a later copy brings in changes to subscribers, but not over anything that happened here', async () => {
  await copy('emailSubscriptions', [
    { id: 'pat', ...PERSON }, { id: 'sam', ...PERSON, email: 'sam@nhs.net', unsubscribeToken: 'leave-sam' },
    { id: 'kim', ...PERSON, email: 'kim@nhs.net', unsubscribeToken: 'leave-kim', verified: false, verificationToken: 'confirm-kim' },
  ]);
  await unsubscribe(db, 'leave-sam');
  await subscribe(db, { email: 'kim@nhs.net', odsCode: 'K99999', practiceName: 'New practice', signupSource: 'home' });
  const left = { verified: false, unsubscribedAt: at('2026-10-01'), odsCode: null, practiceName: null, practices: [] };
  await copyTwice('emailSubscriptions', [
    { id: 'pat', ...PERSON, ...left },
    { id: 'sam', ...PERSON, email: 'sam@nhs.net', unsubscribeToken: 'leave-sam' },
    { id: 'kim', ...PERSON, email: 'kim@nhs.net', unsubscribeToken: 'leave-kim', verified: false, verificationToken: 'confirm-kim' },
  ]);
  const found = await people();
  assert.deepEqual(
    ['pat', 'sam', 'kim'].map((id) => [found.get(id).status, found.get(id).odsCode]),
    [['unsubscribed', null], ['unsubscribed', null], ['pending', 'K99999']],
  );
  // They signed up again there and have not confirmed it yet.
  await copyTwice('emailSubscriptions', [{ id: 'pat', ...PERSON, ...left, odsCode: 'A12345', verificationToken: 'confirm-pat', updatedAt: at('2026-10-02') }]);
  assert.equal((await people()).get('pat').status, 'pending');
  assert.equal(await confirmSubscription(db, 'confirm-pat'), true);
});

/* ------------------------------- Emails sent ------------------------------ */

const DISPATCH = {
  triggeredBy: 'admin@nhs.net', type: 'monthly-update', month: 'September 2026', subscribersTargeted: 2, emailsSent: 1, emailsFailed: 1,
  failures: [{ email: 'sam@nhs.net', error: 'refused' }], genericVariants: 1, newsItemsIncluded: 3,
  createdAt: at('2026-10-08', '10:00:00'), completedAt: at('2026-10-08', '10:02:00'),
};

test('the record of emails sent is copied with all its details', async () => {
  assert.deepEqual(await copyTwice('notificationDispatches', [
    { id: 'monthly', ...DISPATCH },
    {
      id: 'broadcast', triggeredBy: 'admin@nhs.net', type: 'news-digest', emailId: 'email-0001', heading: 'Hello', subject: '', newsIds: ['a'],
      subscribersTargeted: 5, emailsSent: 5, emailsFailed: 0, failures: [], createdAt: at('2026-11-01'), completedAt: at('2026-11-01', '09:31:00'),
    },
    { id: 'topic', triggeredBy: 'admin@nhs.net', type: 'data-release', dataset: 'oc', month: 'May 2026', odsCode: null, newsId: null, subscribersTargeted: 0, createdAt: at('2026-06-01') },
    { id: 'odd' },
  ]), { leftOut: 0, rows: 4 });
  const rows = new Map((await all('SELECT * FROM app.email_dispatches')).map(({ id, ...row }) => [id, row]));
  assert.deepEqual(rows.get('monthly'), {
    type: 'monthly-update', mailing: 'monthly-update:September 2026', sent_by: 'admin@nhs.net',
    detail: { month: 'September 2026', genericVariants: 1, newsItemsIncluded: 3 },
    targeted: 2, sent: 1, failed: 1, failures: [{ email: 'sam@nhs.net', error: 'refused' }],
    started_at: DISPATCH.createdAt, finished_at: DISPATCH.completedAt,
  });
  assert.deepEqual([rows.get('broadcast').mailing, rows.get('broadcast').detail], ['email-0001', { heading: 'Hello', newsIds: ['a'] }]);
  assert.deepEqual([rows.get('topic').mailing, rows.get('topic').detail, rows.get('topic').finished_at], [null, { dataset: 'oc', month: 'May 2026' }, null]);
  assert.deepEqual([rows.get('odd').type, rows.get('odd').sent_by, rows.get('odd').targeted], ['unknown', 'unknown', 0]);
});

test('an email that was still going out is finished by a later copy', async () => {
  await copy('notificationDispatches', [{ id: 'monthly', ...DISPATCH, emailsSent: 0, emailsFailed: 0, failures: [], completedAt: undefined }]);
  await copyTwice('notificationDispatches', [{ id: 'monthly', ...DISPATCH }]);
  const [row] = await all('SELECT sent, failed, finished_at FROM app.email_dispatches');
  assert.deepEqual(row, { sent: 1, failed: 1, finished_at: DISPATCH.completedAt });
});

test('whoever had a monthly update is known, so sending that month again does not send it twice', async () => {
  const notified = (time) => ({ lastNotifiedAt: { monthly: at('2026-10-08', time), news: at('2026-10-09') } });
  await copy('emailSubscriptions', [
    { id: 'had', ...PERSON, ...notified('10:01:59') },
    { id: 'failed', ...PERSON, email: 'sam@nhs.net' },
    { id: 'another-month', ...PERSON, email: 'kim@nhs.net', ...notified('08:00:00') },
    { id: 'odd', ...PERSON, email: 'odd@nhs.net', lastNotifiedAt: { monthly: 'last week' } },
  ]);
  await copyTwice('notificationDispatches', [{ id: 'monthly', ...DISPATCH }]);
  assert.deepEqual([...await alreadySentTo(db, 'monthly-update:September 2026')], ['had']);
});

/* -------------------------- Saved emails and pictures ---------------------- */

const SAVED = {
  status: 'draft', heading: 'Hello', email: '{"label":"update","heading":"Hello","subject":"","previewText":"","doc":{"type":"doc","content":[]}}',
  createdAt: +at('2026-09-01'), updatedAt: +at('2026-09-02'), updatedBy: 'admin@nhs.net',
};

test('saved emails are copied word for word, and a sent one stays sent', async () => {
  assert.deepEqual(await copyTwice('savedEmails', [
    { id: 'draft-0001', ...SAVED },
    { id: 'sent-0001', ...SAVED, status: 'sent', sent: 4, targeted: 5, sentAt: +at('2026-09-03'), updatedAt: +at('2026-09-03') },
    { id: 'stuck-0001', ...SAVED, status: 'sending' },
    { id: 'broken-0001', ...SAVED, email: 'not json' }, { id: 'bad id', ...SAVED }, { id: 'empty-0001' },
  ]), { leftOut: 3, rows: 3 });
  const emails = new Map((await listEmails(db)).map(({ id, ...email }) => [id, email]));
  assert.deepEqual(emails.get('sent-0001'), {
    status: 'sent', email: JSON.parse(SAVED.email), createdAt: at('2026-09-01'), updatedAt: at('2026-09-03'),
    updatedBy: 'admin@nhs.net', sentAt: at('2026-09-03'), targeted: 5, sent: 4, unsent: 0,
  });
  assert.deepEqual([emails.get('draft-0001').status, emails.get('stuck-0001').status], ['draft', 'stopped']);
  assert.deepEqual(await all("SELECT email::text AS email FROM app.saved_emails WHERE id = 'draft-0001'"), [{ email: SAVED.email }]);
});

test('a later copy does not undo a draft changed or deleted here', async () => {
  const drafts = [{ id: 'draft-0001', ...SAVED }, { id: 'draft-0002', ...SAVED }, { id: 'draft-0003', ...SAVED }];
  await copy('savedEmails', drafts);
  await saveDraft(db, { id: 'draft-0001', email: { ...JSON.parse(SAVED.email), heading: 'Changed here' }, by: admin.email });
  await deleteDraft(db, admin, 'draft-0002');
  drafts[2] = { ...drafts[2], email: SAVED.email.replace('Hello', 'Changed there'), updatedAt: +at('2026-09-05') };
  assert.deepEqual(await copyTwice('savedEmails', drafts), { leftOut: 1, rows: 2 });
  assert.deepEqual((await listEmails(db)).map(({ email }) => email.heading).sort(), ['Changed here', 'Changed there']);
});

test('pictures keep their addresses and stay out of the library if they were hidden', async () => {
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
  const picture = { id, type: 'image/png', width: 1, height: 1, name: 'dot.png', size: bytes.length, createdAt: +at('2026-09-01'), createdBy: 'admin@nhs.net', hidden: false, data: new Uint8Array(bytes) };
  assert.deepEqual(await copyTwice('emailImages', [picture, { id: 'f'.repeat(32), data: 'nothing' }, { ...picture, id: 'short' }]), { leftOut: 2, rows: 1 });
  assert.deepEqual((await readImage(db, id)).bytes, bytes);
  assert.equal((await listImages(db))[0].name, 'dot.png');
  await hideImage(db, id);
  await copy('emailImages', [picture]);
  assert.deepEqual(await listImages(db), [], 'hidden here');
  await copy('emailImages', [{ ...picture, createdAt: +at('2026-09-02') }]);
  assert.equal((await listImages(db)).length, 1, 'uploaded again there');
});

/* ------------------------------- Testimonials ------------------------------ */

test('testimonials are copied once, and a deleted one does not come back', async () => {
  const testimonial = { stars: 5, text: 'Very useful', name: 'Pat', role: 'Manager', displayConsent: true, approved: false, createdAt: at('2026-09-01'), userAgent: 'Browser' };
  const documents = [
    { id: 'a', ...testimonial }, { id: 'b', stars: 4, text: ' Good ', createdAt: at('2026-09-02') },
    { id: 'c', ...testimonial, stars: 0 }, { id: 'd', ...testimonial, text: '' },
  ];
  assert.deepEqual(await copyTwice('testimonials', documents), { leftOut: 2, rows: 2 });
  assert.deepEqual(await listTestimonials(db), [
    { id: 'b', stars: 4, text: 'Good', name: '', role: '', displayConsent: false, createdAt: at('2026-09-02') },
    { id: 'a', stars: 5, text: 'Very useful', name: 'Pat', role: 'Manager', displayConsent: true, createdAt: at('2026-09-01') },
  ]);
  await deleteTestimonial(db, admin, 'a');
  assert.deepEqual(await copy('testimonials', documents), { leftOut: 3, rows: 1 });
});
