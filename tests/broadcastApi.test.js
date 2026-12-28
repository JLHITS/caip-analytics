import test from 'node:test';
import { Buffer } from 'node:buffer';
import { setImmediate } from 'node:timers';
import assert from 'node:assert/strict';
import { createEmailImageHandler } from '../api/email-image.js';
import { createEmailLibraryHandler } from '../api/email-library.js';
import { createSendBroadcastHandler } from '../api/send-broadcast.js';
import { createEmailLibrary } from '../api/_lib/emailLibraryStore.js';
import { createFakeFirestore } from './helpers/fakeFirestore.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const admin = async () => ({ uid: 'u1', email: 'admin@nhs.net', admin: true });
const refuse = async (_req, res) => { res.status(401).json({ error: 'no' }); return null; };
const quiet = { error() {} };
const EMAIL = { label: 'update', heading: 'Hello', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] } };

async function call(handler, req) {
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; } };
  await handler({ headers: {}, query: {}, ...req }, res);
  return res;
}
const setUp = () => {
  const db = createFakeFirestore();
  let time = 1000;
  const library = createEmailLibrary({ getDb: () => db, now: () => (time += 1) });
  const api = createEmailLibraryHandler({ authenticate: admin, library, logger: quiet });
  return { db, library, post: (body) => call(api, { method: 'POST', body }), get: (view) => call(api, { method: 'GET', query: { view } }) };
};
const sender = (library, over = {}) => {
  const seen = { batches: [], tests: [], logs: [] };
  const handler = createSendBroadcastHandler({
    authenticate: admin, library, logger: quiet, news: async () => [],
    subscribers: async () => [{ id: 's1', email: 'a@nhs.net', unsubscribeToken: 't1' }, { id: 's2', email: 'b@nhs.net', unsubscribeToken: 't2' }],
    log: async (entry) => { seen.logs.push(entry); return 'd1'; }, updateLog: async (_id, entry) => { seen.logs.push(entry); }, markNotified: async (ids) => { seen.notified = ids; },
    send: async (message) => { seen.tests.push(message); },
    sendAll: async (people, make) => { seen.batches.push(people.map(make)); return { sent: people.length, failed: 0, failures: [] }; },
    ...over,
  });
  return { seen, post: (body) => call(handler, { method: 'POST', body }) };
};

test('the library and the send route are for administrators only', async () => {
  for (const handler of [createEmailLibraryHandler({ authenticate: refuse }), createSendBroadcastHandler({ authenticate: refuse })]) {
    assert.equal((await call(handler, { method: 'POST', body: { action: 'upload-image', data: PNG } })).statusCode, 401);
  }
});

test('an uploaded picture gets a lasting public address', async () => {
  const { db, library, post, get } = setUp();
  const { body: { image } } = await post({ action: 'upload-image', data: PNG, name: 'shot.png' });
  assert.match(image.src, /^\/api\/email-image\?id=[0-9a-f]{32}$/);
  assert.deepEqual([image.width, image.height, image.name], [1, 1, 'shot.png']);
  assert.equal((await post({ action: 'upload-image', data: PNG })).body.image.id, image.id, 'the same picture is stored once');
  assert.equal(db.list('emailImages').length, 1);

  const show = createEmailImageHandler({ library, logger: quiet });
  const shown = await call(show, { method: 'GET', query: { id: image.id } });
  assert.equal(shown.headers['Content-Type'], 'image/png');
  assert.match(shown.headers['Cache-Control'], /immutable/);
  assert.equal(shown.body.toString('base64'), PNG);

  await post({ action: 'hide-image', id: image.id });
  assert.deepEqual((await get('images')).body.images, []);
  assert.equal((await call(show, { method: 'GET', query: { id: image.id } })).statusCode, 200, 'emails already sent still show it');
  for (const id of ['../x', undefined, 'f'.repeat(32)]) assert.equal((await call(show, { method: 'GET', query: { id } })).statusCode, 404);
});

test('only real, reasonably sized pictures are stored', async () => {
  const { db, post } = setUp();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64');
  for (const data of [svg, 'not base64!', undefined]) assert.equal((await post({ action: 'upload-image', data, name: 'x.png' })).statusCode, 400);
  assert.equal((await post({ action: 'upload-image', data: Buffer.alloc(900_001, 1).toString('base64') })).statusCode, 413);
  assert.equal(db.list('emailImages').length, 0);
});

test('drafts can be saved, listed and deleted', async () => {
  const { post, get } = setUp();
  await post({ action: 'save-draft', id: 'draft-0001', email: EMAIL });
  await post({ action: 'save-draft', id: 'draft-0001', email: { ...EMAIL, heading: 'Changed', extra: 'dropped' } });
  const { body: { emails } } = await get('emails');
  assert.equal(emails.length, 1);
  assert.deepEqual([emails[0].status, emails[0].heading, emails[0].email.heading, emails[0].email.extra], ['draft', 'Changed', 'Changed', undefined]);
  await post({ action: 'delete-draft', id: 'draft-0001' });
  assert.deepEqual((await get('emails')).body.emails, []);
});

test('an email goes to every subscriber once, and stays as a record', async () => {
  const { library, post: edit } = setUp();
  const { seen, post } = sender(library);
  const first = await post({ id: 'draft-0001', email: EMAIL });
  assert.deepEqual([first.statusCode, first.body.sent, first.body.targeted], [200, 2, 2]);
  assert.match(seen.batches[0][1].html, /unsubscribe=t2/);
  assert.equal(seen.batches[0][1].headers['List-Unsubscribe'], '<https://caip.app/api/unsubscribe?token=t2>');
  assert.deepEqual(seen.notified, ['s1', 's2']);

  const again = await post({ id: 'draft-0001', email: EMAIL });
  assert.equal(again.statusCode, 409);
  assert.equal(seen.batches.length, 1);
  assert.equal((await edit({ action: 'save-draft', id: 'draft-0001', email: EMAIL })).statusCode, 409);
  assert.equal((await edit({ action: 'delete-draft', id: 'draft-0001' })).statusCode, 409);
});

test('a second press while the first is still sending does nothing', async () => {
  const { library } = setUp();
  let finish;
  const { seen, post } = sender(library, { sendAll: () => new Promise((resolve) => { seen.started = (seen.started || 0) + 1; finish = () => resolve({ sent: 2, failed: 0, failures: [] }); }) });
  const first = post({ id: 'draft-0001', email: EMAIL });
  while (!finish) await new Promise(setImmediate);
  assert.equal((await post({ id: 'draft-0001', email: EMAIL })).statusCode, 409);
  finish();
  assert.equal((await first).statusCode, 200);
  assert.equal(seen.started, 1);
});

test('if nobody got it, it can be sent again', async () => {
  const { db, library } = setUp();
  const failures = [{ email: 'a@nhs.net', error: 'down' }, { email: 'b@nhs.net', error: 'down' }];
  const down = await sender(library, { sendAll: async () => ({ sent: 0, failed: 2, failures }) }).post({ id: 'draft-0001', email: EMAIL });
  assert.equal(down.body.failed, 2);
  assert.equal(db.get('savedEmails/draft-0001').status, 'draft');
  assert.equal((await sender(library, { log: async () => { throw new Error('database down'); } }).post({ id: 'draft-0001', email: EMAIL })).statusCode, 500);
  assert.equal((await sender(library).post({ id: 'draft-0001', email: EMAIL })).statusCode, 200);
});

test('a test goes to one address and is not logged as a broadcast', async () => {
  const { db, library } = setUp();
  const { seen, post } = sender(library);
  assert.equal((await post({ testEmail: 'Me@Example.com', email: EMAIL })).body.email, 'me@example.com');
  assert.equal(seen.tests.length, 1);
  assert.deepEqual([seen.batches, seen.logs, db.list('savedEmails')], [[], [], []]);
  assert.equal((await post({ testEmail: 'nope', email: EMAIL })).statusCode, 400);
});

test('an unfinished email is refused with the reason', async () => {
  const { library } = setUp();
  const { seen, post } = sender(library);
  const res = await post({ id: 'draft-0001', email: { ...EMAIL, heading: '' } });
  assert.deepEqual([res.statusCode, res.body.error], [400, 'Add a headline.']);
  assert.equal(seen.batches.length, 0);
  assert.equal((await post({ dryRun: true })).body.targeted, 2);
});
