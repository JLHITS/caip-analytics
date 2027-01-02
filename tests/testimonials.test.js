import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import adminTestimonials from '../api/admin/testimonials.js';
import { createTestimonialHandler } from '../api/send-testimonial.js';
import { adminEmail } from '../api/_lib/adminEmails.js';
import { createBrowser, signedInBrowser } from './helpers/request.js';
import { createTestDatabase } from './helpers/testDatabase.js';

const db = await createTestDatabase();
const admin = await signedInBrowser(db, 'admin@nhs.net', 'admin');
const REQUEST = { stars: 5, text: 'Very useful.\n\nThank you.', name: 'Pat Example', role: 'Practice manager', displayConsent: true };
const emails = [];
let working = [];
const handler = createTestimonialHandler({
  tellAdministrators: async (_db, details) => { emails.push(details); },
  later: (work) => { working.push(work); },
});

const leave = (body, browser = createBrowser(), options = {}) => browser.call(handler, { method: 'POST', body: { ...REQUEST, ...body }, ...options });
const listed = async () => (await admin.call(adminTestimonials)).body.testimonials;

beforeEach(async () => {
  emails.length = 0;
  working = [];
  for (const table of ['testimonials', 'rate_limits', 'audit_log']) await db.query(`DELETE FROM app.${table}`);
});

test('a testimonial is kept, and administrators are told about it', async () => {
  const answer = await leave({});
  assert.deepEqual([answer.status, answer.body], [200, { ok: true }]);
  const [kept] = await listed();
  assert.deepEqual(
    [kept.stars, kept.text, kept.name, kept.role, kept.displayConsent],
    [5, REQUEST.text, 'Pat Example', 'Practice manager', true],
  );
  await Promise.all(working);
  const email = adminEmail({ appUrl: 'https://caip.app', ...emails[0] });
  assert.equal(email.subject, 'New testimonial: 5 out of 5 from Pat Example');
  for (const words of ['Very useful.', 'Thank you.', '★★★★★', 'Practice manager', 'https://caip.app/admin/testimonials']) assert.ok(email.html.includes(words), words);
});

test('a name and role are optional, and nothing is public unless they agree', async () => {
  await leave({ name: undefined, role: '  ', displayConsent: 'yes' });
  const [kept] = await listed();
  assert.deepEqual([kept.name, kept.role, kept.displayConsent], ['', '', false]);
  await Promise.all(working);
  assert.deepEqual(emails[0].table.rows[0].slice(1), ['Not given', 'Not given', 'No']);
});

test('it needs a rating and some words', async () => {
  for (const stars of [0, 6, 'many', null, undefined]) {
    assert.deepEqual((await leave({ stars })).body, { error: 'Please choose a star rating from 1 to 5.' });
  }
  for (const text of ['', '   ', undefined]) assert.deepEqual((await leave({ text })).body, { error: 'Please write a short testimonial before submitting.' });
  assert.deepEqual(await listed(), []);
  await leave({ text: 'x'.repeat(3000), name: 'y'.repeat(300) });
  const [kept] = await listed();
  assert.deepEqual([kept.text.length, kept.name.length], [2000, 120]);
  assert.equal(emails.length, 1);
});

test('an email that fails does not lose the testimonial', async () => {
  const failing = createTestimonialHandler({
    tellAdministrators: async () => { throw new Error('no provider'); },
    later: (work) => { working.push(work); },
  });
  assert.equal((await createBrowser().call(failing, { method: 'POST', body: REQUEST })).status, 200);
  await Promise.all(working);
  assert.equal((await listed()).length, 1);
});

test('one visitor can only leave so many, and only from CAIP', async () => {
  const browser = createBrowser({ address: '10.0.3.1' });
  for (let index = 0; index < 10; index += 1) assert.equal((await leave({}, browser)).status, 200);
  const next = await leave({}, browser);
  assert.equal(next.status, 429);
  assert.match(next.body.error, /Please try again in/);
  assert.equal((await leave({}, createBrowser({ address: '10.0.3.2' }))).status, 200);
  assert.equal((await leave({}, createBrowser({ address: '10.0.3.3' }), { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await createBrowser().call(handler)).status, 405);
  assert.equal((await listed()).length, 11);
});

test('administrators can list and delete them; nobody else can', async () => {
  await leave({ text: 'First' });
  await leave({ text: 'Second', stars: 3 });
  const [second, first] = await listed();
  assert.deepEqual([second.text, first.text], ['Second', 'First'], 'newest first');

  const person = await signedInBrowser(db, 'person@nhs.net');
  const remove = (id, browser = admin) => browser.call(adminTestimonials, { method: 'DELETE', body: { id } });
  for (const [browser, status] of [[createBrowser(), 401], [person, 403]]) {
    assert.equal((await browser.call(adminTestimonials)).status, status);
    assert.equal((await remove(first.id, browser)).status, status);
  }
  assert.deepEqual((await remove(second.id)).body, { deleted: true });
  assert.deepEqual((await listed()).map(({ text }) => text), ['First']);
  assert.equal((await remove(second.id)).status, 404);
  assert.equal((await remove(undefined)).status, 404);
  const { rows } = await db.query('SELECT action, target, detail FROM app.audit_log');
  assert.deepEqual(rows, [{ action: 'Deleted a testimonial', target: '3 out of 5', detail: { id: second.id } }], 'what they said is not copied to the log');
});
