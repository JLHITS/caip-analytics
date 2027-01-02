import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import adminNews from '../api/admin/news.js';
import site from '../api/site.js';
import { activeNews, newsByIds } from '../api/_lib/news.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const admin = await signedInBrowser(db, 'admin@nhs.net', 'admin');
const ITEM = { headline: 'New month of data', body: 'October is out.\n\nHave a look.', active: true, priority: 0 };

const post = (body, browser = admin) => browser.call(adminNews, { method: 'POST', body });
const save = async (item) => (await post({ action: 'save', item: { ...ITEM, ...item } })).body.item;
const shownToVisitors = async () => (await createBrowser().call(site)).body.news.map(({ headline }) => headline);

beforeEach(async () => {
  db.cache.values.clear();
  await db.query('DELETE FROM app.news');
  await db.query('DELETE FROM app.audit_log');
});

test('visitors see what is shown, the most important first and then the newest', async () => {
  await save({ headline: 'First' });
  await save({ headline: 'Second' });
  await save({ headline: 'Important', priority: 5 });
  await save({ headline: 'Not yet', active: false });
  assert.deepEqual(await shownToVisitors(), ['Important', 'Second', 'First']);
  const [item] = (await createBrowser().call(site)).body.news;
  assert.deepEqual(Object.keys(item), ['id', 'headline', 'body', 'priority', 'createdAt']);
  assert.equal(item.body, ITEM.body);
});

test('every change reaches visitors at once', async () => {
  const { id } = await save({ headline: 'Before' });
  assert.deepEqual(await shownToVisitors(), ['Before']);
  const changed = await save({ id, headline: 'After' });
  assert.equal(changed.id, id);
  assert.ok(changed.updatedAt > changed.createdAt);
  assert.deepEqual(await shownToVisitors(), ['After']);
  assert.equal((await post({ action: 'hide', id })).body.item.active, false);
  assert.deepEqual(await shownToVisitors(), []);
  await post({ action: 'show', id });
  assert.deepEqual(await shownToVisitors(), ['After']);
  await post({ action: 'delete', id });
  assert.deepEqual(await shownToVisitors(), []);

  const { rows } = await db.query('SELECT actor_email, action, target, detail FROM app.audit_log ORDER BY id');
  assert.deepEqual(rows.map((row) => [row.action, row.target]), [
    ['Added a news item', 'Before'], ['Changed a news item', 'After'], ['Hid a news item', 'After'],
    ['Showed a news item', 'After'], ['Deleted a news item', 'After'],
  ]);
  assert.ok(rows.every((row) => row.actor_email === 'admin@nhs.net' && row.detail.id === id));
});

test('administrators see everything, newest first, and how many people an email would reach', async () => {
  await save({ headline: 'Older', priority: 9 });
  await save({ headline: 'Newer', active: false });
  await db.query(`
    INSERT INTO app.email_subscribers (email, status, unsubscribe_tokens)
    VALUES ('a@nhs.net', 'active', '{a}'), ('b@nhs.net', 'pending', '{b}'), ('c@nhs.net', 'unsubscribed', '{c}')
  `);
  const { body } = await admin.call(adminNews);
  assert.deepEqual(body.news.map(({ headline, active }) => [headline, active]), [['Newer', false], ['Older', true]]);
  assert.equal(body.subscribers, 1);
});

test('an item that is not finished is refused, and so is one that has gone', async () => {
  const problem = async (body) => { const { status, body: answer } = await post(body); return [status, answer.error]; };
  const saving = (item) => problem({ action: 'save', item: { ...ITEM, ...item } });
  assert.deepEqual(await saving({ headline: '  ' }), [400, 'Enter a headline.']);
  assert.deepEqual(await saving({ body: '' }), [400, 'Enter what the news is.']);
  assert.deepEqual(await saving({ headline: 'x'.repeat(201) }), [400, 'The headline can be up to 200 characters.']);
  assert.deepEqual(await saving({ body: 'x'.repeat(10_001) }), [400, 'The news can be up to 10,000 characters.']);
  for (const priority of ['5', 1.5, 1001, undefined]) assert.deepEqual(await saving({ priority }), [400, 'The priority must be a whole number.']);
  assert.deepEqual(await problem({ action: 'save' }), [400, 'Enter a headline.']);
  for (const body of [{ action: 'save', item: { ...ITEM, id: 'gone' } }, { action: 'hide', id: 'gone' }, { action: 'delete', id: 'gone' }, { action: 'delete' }]) {
    assert.equal((await post(body)).status, 404);
  }
  for (const action of ['publish', 'constructor', undefined]) assert.equal((await post({ action })).status, 400);
  assert.equal((await db.query('SELECT 1 FROM app.news')).rows.length, 0);
});

test('only administrators can see or change what visitors cannot', async () => {
  const person = await signedInBrowser(db, 'person@nhs.net');
  for (const [browser, status] of [[createBrowser(), 401], [person, 403]]) {
    assert.equal((await browser.call(adminNews)).status, status);
    assert.equal((await post({ action: 'save', item: ITEM }, browser)).status, status);
  }
  assert.equal((await admin.call(adminNews, { method: 'PUT' })).status, 405);
  assert.deepEqual(await activeNews(db), []);
});

test('emails can use chosen items, even ones visitors can no longer see', async () => {
  const hidden = await save({ headline: 'Hidden', active: false });
  const top = await save({ headline: 'Top', priority: 2 });
  await save({ headline: 'Not chosen' });
  assert.deepEqual((await newsByIds(db, [hidden.id, 'unknown', top.id])).map(({ headline }) => headline), ['Top', 'Hidden']);
  assert.deepEqual(await newsByIds(db, []), []);
});
