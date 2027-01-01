import test from 'node:test';
import assert from 'node:assert/strict';
import middleware, { REOPENS_AT } from '../middleware.js';

const BEFORE = REOPENS_AT - 60_000;
const visit = (path, init = {}, now = BEFORE) => (
  middleware(new Request(`https://caip.app${path}`, init), undefined, now)
);
const submit = (fields, headers = {}) => visit('/maintenance-access', {
  method: 'POST',
  headers: { origin: 'https://caip.app', ...headers },
  body: new URLSearchParams(fields),
});

test('reopens at 6am UK time on Monday 4 January 2027', () => {
  const text = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(REOPENS_AT);
  assert.match(text, /Monday,? 4 January 2027/);
  assert.match(text, /06:00/);
});

test('pages show the maintenance message until the site reopens', async () => {
  for (const path of ['/', '/C84005', '/admin', '/shared/abc', '/assets/index.js']) {
    const response = await visit(path);
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get('retry-after'), '60');
    assert.match(response.headers.get('cache-control'), /no-store/);
    const html = await response.text();
    assert.match(html, /CAIP\.app is under maintenance/);
    assert.match(html, /Monday at 6am/);
  }
  assert.equal(await visit('/', {}, REOPENS_AT), undefined);
});

test('APIs answer with a JSON maintenance error', async () => {
  const response = await visit('/api/analyze', { method: 'POST', body: '{}' });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /under maintenance/);
});

test('the scheduler, display files, email pictures and one-click unsubscribes keep working', async () => {
  for (const path of [
    '/api/caip-scheduler-tick', '/data/v2/manifest.json', '/surgeryscreen/v1/index.json',
    '/email/caip-tools.png', '/api/email-image?id=1', '/api/unsubscribe?token=abc', '/api/caip-schedule?unsubscribe=abc',
  ]) assert.equal(await visit(path), undefined, path);
  assert.equal((await visit('/api/caip-schedule')).status, 503);
});

test('a wrong password or forged cookie never opens the site', async () => {
  const response = await submit({ password: 'not-the-password', returnTo: '/C84005' });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.match(await response.text(), /That password isn’t right/);
  for (const value of ['1', 'true', 'a'.repeat(64)]) {
    assert.equal((await visit('/', { headers: { cookie: `__Host-caip-maintenance=${value}` } })).status, 503);
  }
  assert.equal((await submit({ password: 'x' }, { origin: 'https://example.com' })).status, 403);
});

test('the return address cannot send someone to another site', async () => {
  for (const returnTo of ['https://example.com', '//example.com', '/\\example.com', '"><script>']) {
    const html = await (await submit({ password: 'wrong', returnTo })).text();
    assert.match(html, /name="returnTo" value="\/"/, returnTo);
  }
});
